'use strict';

const { query, one, many, DAY, dayStr, addDays, diffDays } = require('./db');
const { SUBJECTS } = require('./seed-data');

// ── 算法常量 ─────────────────────────────────────────
// 题目掌握盒：0 生疏 → 4 掌握。答对升一盒，答错降盒。
const BOX_MAX = 4;
// 答对后的基础间隔（天），盒 4 之后继续答对则间隔翻倍（7 → 14 → 28…）
const LADDER = { 1: 1, 2: 3, 3: 7 };
const WRONG_INTERVAL_DAYS = 10 / 1440; // 答错后 10 分钟重现（当天可回炉）
const MIN_INTERVAL_DAYS = 0.25;        // 6 小时
const MAX_INTERVAL_DAYS = 60;
const CONFIDENCES = ['sure', 'unsure', 'guess'];
const MODES = ['daily', 'weak', 'mistakes', 'diagnostic', 'pass'];
const LETTERS = 'ABCD';
const SUBJECT_IDS = new Set(SUBJECTS.map((s) => s.id));

function normalizeSubject(id) {
  return SUBJECT_IDS.has(id) ? id : SUBJECTS[0].id;
}

function subjectInfo(id) {
  return SUBJECTS.find((s) => s.id === normalizeSubject(id)) || SUBJECTS[0];
}

/** 从候选题里只保留当前最低考频档（1 = 高频必考优先），实现“先保底、再进阶” */
function lowestFreqPool(rows) {
  if (!rows.length) return rows;
  let min = Infinity;
  for (const r of rows) if ((r.freq ?? 2) < min) min = r.freq ?? 2;
  return rows.filter((r) => (r.freq ?? 2) === min);
}

function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

function round1(x) {
  return Math.round(x * 10) / 10;
}

function normalizeAnswer(s) {
  return String(s ?? '')
    .toLowerCase()
    .replace(/[\u2212\u2013\u2014\uff0d]/g, '-')
    .replace(/\s+/g, '')
    .replace(/[。，,；;：:]+$/g, '');
}

// ── 用户 ─────────────────────────────────────────────
const USER_COLS = 'id, username, exam_date, daily_new, daily_review, diagnostic_done, created_at, current_subject';

async function getUser(userId) {
  return one(`SELECT ${USER_COLS} FROM users WHERE id = $1`, [userId]);
}

async function getUserByName(username) {
  return one(`SELECT ${USER_COLS}, pass_hash, salt FROM users WHERE username = $1`, [username]);
}

function publicUser(row) {
  if (!row) return null;
  return {
    username: row.username,
    examDate: row.exam_date || null,
    dailyNew: Number(row.daily_new),
    dailyReview: Number(row.daily_review),
    diagnosticDone: !!row.diagnostic_done,
    subject: normalizeSubject(row.current_subject),
  };
}

async function getSubjectState(userId, subject) {
  return one(
    'SELECT diagnostic_done, exam_date, diagnostic_plan, diagnostic_started_at FROM user_subject_state WHERE user_id = $1 AND subject = $2',
    [userId, subject]
  );
}

/** 解析摸底计划（题目 id 数组）；损坏/不存在时返回 null */
function parseDiagnosticPlan(st) {
  if (!st || !st.diagnostic_plan) return null;
  try {
    const arr = JSON.parse(st.diagnostic_plan);
    return Array.isArray(arr) ? arr.filter((x) => typeof x === 'string') : null;
  } catch {
    return null;
  }
}

/** 生成一次摸底计划：每章最多 2 道高频题；优先没做过的，不够再用做过的（供“重新摸底”用） */
async function buildDiagnosticPlan(userId, subject) {
  const rows = await many(
    `SELECT q.id, q.topic_id, u.times_seen AS times_seen
     FROM questions q
     JOIN topics t ON t.id = q.topic_id
     LEFT JOIN user_questions u ON u.question_id = q.id AND u.user_id = $2
     WHERE q.subject = $1 AND q.freq = 1
     ORDER BY t.sort, q.difficulty, q.id`,
    [subject, userId]
  );
  const byTopic = new Map();
  for (const r of rows) {
    if (!byTopic.has(r.topic_id)) byTopic.set(r.topic_id, []);
    byTopic.get(r.topic_id).push(r);
  }
  const plan = [];
  for (const list of byTopic.values()) {
    const unseen = list.filter((r) => !r.times_seen);
    const seen = list.filter((r) => r.times_seen);
    plan.push(...[...unseen, ...seen].slice(0, 2).map((r) => r.id));
  }
  return plan;
}

async function saveDiagnosticPlan(userId, subject, plan) {
  const startedAt = Date.now();
  await query(
    `INSERT INTO user_subject_state (user_id, subject, diagnostic_done, diagnostic_plan, diagnostic_started_at)
     VALUES ($1, $2, 0, $3, $4)
     ON CONFLICT (user_id, subject) DO UPDATE SET
       diagnostic_done = 0, diagnostic_plan = EXCLUDED.diagnostic_plan, diagnostic_started_at = EXCLUDED.diagnostic_started_at`,
    [userId, subject, JSON.stringify(plan), startedAt]
  );
  return startedAt;
}

async function initiateDiagnosticPlan(userId, subject) {
  const plan = await buildDiagnosticPlan(userId, subject);
  if (!plan.length) {
    await finishDiagnostic(userId, subject);
    return { plan: [], startedAt: 0 };
  }
  const startedAt = await saveDiagnosticPlan(userId, subject, plan);
  return { plan, startedAt };
}

/** 本次摸底（计划创建之后）已经作答过的题 */
async function answeredDiagnosticIds(userId, startedAt) {
  if (!startedAt) return new Set();
  const rows = await many(
    `SELECT DISTINCT question_id FROM attempts
     WHERE user_id = $1 AND mode = 'diagnostic' AND created_at >= $2`,
    [userId, startedAt]
  );
  return new Set(rows.map((r) => r.question_id));
}

/** 当前科目下的公开用户信息（考试日期、摸底状态都取当前科目的） */
async function getPublicUser(userId) {
  const user = await getUser(userId);
  if (!user) return null;
  const subject = normalizeSubject(user.current_subject);
  const st = await getSubjectState(userId, subject);
  return {
    ...publicUser(user),
    examDate: (st && st.exam_date) || null,
    diagnosticDone: !!(st && Number(st.diagnostic_done)),
  };
}

async function updateSettings(userId, body) {
  const user = await getUser(userId);
  if (!user) throw httpError(404, '用户不存在');
  let subject = normalizeSubject(user.current_subject);
  if (body.subject !== undefined) {
    const s = String(body.subject);
    if (!SUBJECT_IDS.has(s)) throw httpError(400, '没有这个备考科目');
    subject = s;
  }
  const state = await getSubjectState(userId, subject);
  // 考试日期按科目分别保存：不传 examDate 就保持本科目原来的日期
  let examDate = (state && state.exam_date) || null;
  if (body.examDate !== undefined) {
    if (body.examDate === null || body.examDate === '') {
      examDate = null;
    } else {
      const s = String(body.examDate).trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(Date.parse(s + 'T00:00:00+08:00'))) {
        throw httpError(400, '考试日期格式不对，应为 YYYY-MM-DD');
      }
      examDate = s;
    }
  }
  let dailyNew = Number(user.daily_new);
  if (body.dailyNew !== undefined) {
    const n = Number(body.dailyNew);
    if (!Number.isInteger(n) || n < 1 || n > 50) throw httpError(400, '每日新题数需在 1–50 之间');
    dailyNew = n;
  }
  let dailyReview = Number(user.daily_review);
  if (body.dailyReview !== undefined) {
    const n = Number(body.dailyReview);
    if (!Number.isInteger(n) || n < 1 || n > 100) throw httpError(400, '每日复习数需在 1–100 之间');
    dailyReview = n;
  }
  await query(
    'UPDATE users SET daily_new = $1, daily_review = $2, current_subject = $3 WHERE id = $4',
    [dailyNew, dailyReview, subject, userId]
  );
  await query(
    `INSERT INTO user_subject_state (user_id, subject, exam_date) VALUES ($1, $2, $3)
     ON CONFLICT (user_id, subject) DO UPDATE SET exam_date = EXCLUDED.exam_date`,
    [userId, subject, examDate]
  );
  return getPublicUser(userId);
}

async function finishDiagnostic(userId, subject) {
  const user = await getUser(userId);
  const s = normalizeSubject(subject || (user && user.current_subject));
  await query(
    `INSERT INTO user_subject_state (user_id, subject, diagnostic_done) VALUES ($1, $2, 1)
     ON CONFLICT (user_id, subject) DO UPDATE SET diagnostic_done = 1, diagnostic_plan = NULL, diagnostic_started_at = NULL`,
    [userId, s]
  );
}

/** 用户主动点“重新开始摸底”：清空当前科目的摸底进度（已做过的答题记录保留） */
async function restartDiagnostic(userId, subject) {
  const user = await getUser(userId);
  const s = normalizeSubject(subject || (user && user.current_subject));
  await query(
    `INSERT INTO user_subject_state (user_id, subject, diagnostic_done, diagnostic_plan, diagnostic_started_at)
     VALUES ($1, $2, 0, NULL, NULL)
     ON CONFLICT (user_id, subject) DO UPDATE SET
       diagnostic_done = 0, diagnostic_plan = NULL, diagnostic_started_at = NULL`,
    [userId, s]
  );
}

async function diagnosticDoneFor(userId, subject) {
  const row = await one(
    'SELECT diagnostic_done FROM user_subject_state WHERE user_id = $1 AND subject = $2',
    [userId, subject]
  );
  return !!(row && Number(row.diagnostic_done));
}

// ── 题库读取 ─────────────────────────────────────────
async function getQuestionRow(questionId) {
  return one(
    `SELECT q.*, t.name AS topic_name FROM questions q JOIN topics t ON t.id = q.topic_id WHERE q.id = $1`,
    [questionId]
  );
}

async function allQuestionsWithState(userId, subject) {
  return many(
    `SELECT q.*, t.name AS topic_name, t.sort AS topic_sort,
            u.box AS box, u.interval_days AS interval_days, u.due_at AS due_at,
            u.times_seen AS times_seen, u.last_result AS last_result, u.last_attempt_at AS last_attempt_at
     FROM questions q
     JOIN topics t ON t.id = q.topic_id
     LEFT JOIN user_questions u ON u.question_id = q.id AND u.user_id = $1
     WHERE q.subject = $2
     ORDER BY t.sort, q.difficulty, q.id`,
    [userId, subject]
  );
}

function toPublicQuestion(row, isNew, extra = {}) {
  const q = {
    id: row.id,
    topicId: row.topic_id,
    topicName: row.topic_name,
    kind: row.kind,
    stem: row.stem,
    options: row.options ? JSON.parse(row.options) : null,
    difficulty: row.difficulty,
    freq: row.freq ?? 2,
    isNew: !!isNew,
    box: row.box ?? 0,
    ...extra,
  };
  if (row.kind === 'essay') {
    // 解答题：先自己做完，再看参考答案与步骤自评，所以答案/步骤随题下发
    q.answer = row.answer;
    q.explanation = row.explanation;
  }
  return q;
}

// ── 掌握度 ───────────────────────────────────────────
function strengthOf(row, nowTs) {
  if (!row || !row.times_seen || row.box == null || row.box <= 0) return 0;
  const interval = Math.max(Number(row.interval_days) || 1, 0.01);
  const overdueDays = Math.max(0, (nowTs - Number(row.due_at)) / DAY);
  const decay = Math.exp(-0.35 * overdueDays / interval);
  return Math.min(1, (Number(row.box) / BOX_MAX) * decay);
}

/** 各知识点掌握度：0–100，由题目掌握盒 + 逾期衰减求平均得到（只算当前科目） */
async function topicStatsForUser(userId, subject, nowTs = Date.now()) {
  const s = normalizeSubject(subject);
  const topics = await many('SELECT id, name FROM topics WHERE subject = $1 ORDER BY sort', [s]);
  const rows = await allQuestionsWithState(userId, s);
  const map = new Map();
  for (const t of topics) {
    map.set(t.id, {
      id: t.id, name: t.name, total: 0, seen: 0, due: 0, strength: 0,
      mustTotal: 0, mustSeen: 0, mustStrength: 0,
    });
  }
  for (const r of rows) {
    const t = map.get(r.topic_id);
    if (!t) continue;
    t.total += 1;
    const isMust = (r.freq ?? 2) === 1;
    if (isMust) t.mustTotal += 1;
    if (r.times_seen > 0) {
      t.seen += 1;
      if (Number(r.due_at) <= nowTs) t.due += 1;
      const st = strengthOf(r, nowTs);
      t.strength += st;
      if (isMust) {
        t.mustSeen += 1;
        t.mustStrength += st;
      }
    }
  }
  return topics.map((t) => {
    const m = map.get(t.id);
    return {
      id: m.id,
      name: m.name,
      total: m.total,
      seen: m.seen,
      due: m.due,
      mastery: m.total ? round1((100 * m.strength) / m.total) : 0,
      mustTotal: m.mustTotal,
      mustSeen: m.mustSeen,
      mustMastery: m.mustTotal ? round1((100 * m.mustStrength) / m.mustTotal) : 0,
    };
  });
}

// ── 每日计数（按科目）────────────────────────────────
async function dailyCounts(userId, day, subject) {
  const r = await one(
    `SELECT COALESCE(SUM(CASE WHEN a.was_new = 1 THEN 1 ELSE 0 END), 0) AS "newDone",
            COALESCE(SUM(CASE WHEN a.was_new = 0 THEN 1 ELSE 0 END), 0) AS "reviewDone"
     FROM attempts a
     JOIN topics t ON t.id = a.topic_id AND t.subject = $3
     WHERE a.user_id = $1 AND a.day = $2 AND a.mode = 'daily'`,
    [userId, day, subject]
  );
  return { newDone: Number(r.newDone) || 0, reviewDone: Number(r.reviewDone) || 0 };
}

async function getToday(userId, nowTs = Date.now(), subject) {
  const user = await getUser(userId);
  const s = normalizeSubject(subject || (user && user.current_subject));
  const day = dayStr(nowTs);
  const dc = await dailyCounts(userId, day, s);
  const all = await one(
    `SELECT COUNT(*) AS attempts, COALESCE(SUM(a.correct), 0) AS correct
     FROM attempts a JOIN topics t ON t.id = a.topic_id AND t.subject = $3
     WHERE a.user_id = $1 AND a.day = $2`,
    [userId, day, s]
  );
  return {
    attempts: Number(all.attempts) || 0,
    correct: Number(all.correct) || 0,
    newDone: dc.newDone,
    reviewDone: dc.reviewDone,
    newLeft: Math.max(0, Number(user.daily_new) - dc.newDone),
    reviewLeft: Math.max(0, Number(user.daily_review) - dc.reviewDone),
  };
}

// ── 选题 ─────────────────────────────────────────────
/** 按知识点交错选：知识点按掌握度从弱到强排，上一题练过哪个，就从它后面接着轮 */
function pickInterleaved(candidates, statMap, lastTopic, compare) {
  const groups = new Map();
  for (const c of candidates) {
    if (!groups.has(c.topic_id)) groups.set(c.topic_id, []);
    groups.get(c.topic_id).push(c);
  }
  const topicIds = [...groups.keys()].sort(
    (a, b) => (statMap.get(a)?.mastery ?? 0) - (statMap.get(b)?.mastery ?? 0)
  );
  let idx = 0;
  if (lastTopic) {
    const li = topicIds.indexOf(lastTopic);
    if (li >= 0) idx = (li + 1) % topicIds.length;
  }
  const group = groups.get(topicIds[idx]);
  group.sort(compare);
  return group[0];
}

async function nextDaily(userId, subject, exclude, lastTopic, nowTs) {
  const user = await getUser(userId);
  const day = dayStr(nowTs);
  const dc = await dailyCounts(userId, day, subject);
  const newLeft = Math.max(0, Number(user.daily_new) - dc.newDone);
  const reviewLeft = Math.max(0, Number(user.daily_review) - dc.reviewDone);

  const rows = (await allQuestionsWithState(userId, subject)).filter((r) => !exclude.has(r.id));
  const stats = await topicStatsForUser(userId, subject, nowTs);
  const statMap = new Map(stats.map((s) => [s.id, s]));
  const dueRows = rows.filter((r) => r.times_seen > 0 && Number(r.due_at) <= nowTs);
  const unseenRows = rows.filter((r) => !r.times_seen);

  if (reviewLeft > 0 && dueRows.length > 0) {
    const pick = pickInterleaved(
      lowestFreqPool(dueRows), statMap, lastTopic,
      (a, b) => (Number(a.due_at) - Number(b.due_at)) || (a.difficulty - b.difficulty) || a.id.localeCompare(b.id)
    );
    return { done: false, question: toPublicQuestion(pick, false, { mode: 'daily' }) };
  }
  if (newLeft > 0 && unseenRows.length > 0) {
    const pick = pickInterleaved(
      lowestFreqPool(unseenRows), statMap, lastTopic,
      (a, b) => (a.difficulty - b.difficulty) || a.id.localeCompare(b.id)
    );
    return { done: false, question: toPublicQuestion(pick, true, { mode: 'daily' }) };
  }
  let reason = 'nothing_due';
  if (dueRows.length > 0 && reviewLeft <= 0) reason = 'review_limit';
  else if (unseenRows.length > 0 && newLeft <= 0) reason = 'new_limit';
  else if (dueRows.length === 0 && unseenRows.length === 0) reason = 'all_done';
  return { done: true, reason };
}

async function nextWeak(userId, subject, exclude, nowTs) {
  const stats = await topicStatsForUser(userId, subject, nowTs);
  const rows = (await allQuestionsWithState(userId, subject)).filter((r) => !exclude.has(r.id));
  const byTopic = new Map();
  for (const r of rows) {
    if (!byTopic.has(r.topic_id)) byTopic.set(r.topic_id, []);
    byTopic.get(r.topic_id).push(r);
  }
  const ordered = [...stats].sort((a, b) => a.mustMastery - b.mustMastery || a.mastery - b.mastery);
  for (const t of ordered) {
    const list = byTopic.get(t.id);
    if (!list || !list.length) continue;
    const freqs = [...new Set(list.map((r) => r.freq ?? 2))].sort((a, b) => a - b);
    for (const f of freqs) {
      const tier = list.filter((r) => (r.freq ?? 2) === f);
      const due = tier.filter((r) => r.times_seen > 0 && Number(r.due_at) <= nowTs);
      if (due.length) {
        due.sort((a, b) => (Number(a.due_at) - Number(b.due_at)) || a.id.localeCompare(b.id));
        return { done: false, question: toPublicQuestion(due[0], false, { mode: 'weak' }) };
      }
      const unseen = tier.filter((r) => !r.times_seen);
      if (unseen.length) {
        unseen.sort((a, b) => (a.difficulty - b.difficulty) || a.id.localeCompare(b.id));
        return { done: false, question: toPublicQuestion(unseen[0], true, { mode: 'weak' }) };
      }
      const weakBox = tier.filter((r) => (r.box ?? 0) < BOX_MAX);
      if (weakBox.length) {
        weakBox.sort((a, b) => ((a.box ?? 0) - (b.box ?? 0)) || ((Number(a.due_at) || 0) - (Number(b.due_at) || 0)));
        return { done: false, question: toPublicQuestion(weakBox[0], false, { mode: 'weak' }) };
      }
    }
  }
  return { done: true, reason: 'no_candidates' };
}

/** 保底专练：只刷高频必考题，先把最常考的题型练到掌握 */
async function nextPass(userId, subject, exclude, lastTopic, nowTs) {
  const rows = (await allQuestionsWithState(userId, subject)).filter((r) => !exclude.has(r.id) && (r.freq ?? 2) === 1);
  const stats = await topicStatsForUser(userId, subject, nowTs);
  const statMap = new Map(stats.map((s) => [s.id, s]));
  const due = rows.filter((r) => r.times_seen > 0 && Number(r.due_at) <= nowTs);
  if (due.length) {
    const pick = pickInterleaved(
      due, statMap, lastTopic,
      (a, b) => (Number(a.due_at) - Number(b.due_at)) || (a.difficulty - b.difficulty) || a.id.localeCompare(b.id)
    );
    return { done: false, question: toPublicQuestion(pick, false, { mode: 'pass' }) };
  }
  const unseen = rows.filter((r) => !r.times_seen);
  if (unseen.length) {
    const pick = pickInterleaved(
      unseen, statMap, lastTopic,
      (a, b) => (a.difficulty - b.difficulty) || a.id.localeCompare(b.id)
    );
    return { done: false, question: toPublicQuestion(pick, true, { mode: 'pass' }) };
  }
  const weak = rows.filter((r) => (r.box ?? 0) < BOX_MAX);
  if (weak.length) {
    const pick = pickInterleaved(
      weak, statMap, lastTopic,
      (a, b) => ((a.box ?? 0) - (b.box ?? 0)) || ((Number(a.due_at) || 0) - (Number(b.due_at) || 0)) || a.id.localeCompare(b.id)
    );
    return { done: false, question: toPublicQuestion(pick, false, { mode: 'pass' }) };
  }
  return { done: true, reason: 'no_candidates' };
}

async function nextMistakes(userId, subject, exclude) {
  const rows = (await allQuestionsWithState(userId, subject)).filter(
    (r) => !exclude.has(r.id) && r.times_seen > 0 && r.last_result === 0
  );
  rows.sort((a, b) => ((Number(a.due_at) || 0) - (Number(b.due_at) || 0)) || a.id.localeCompare(b.id));
  if (!rows.length) return { done: true, reason: 'no_mistakes' };
  return { done: false, question: toPublicQuestion(rows[0], false, { mode: 'mistakes' }) };
}

async function nextDiagnostic(userId, subject, exclude) {
  const state = await getSubjectState(userId, subject);
  if (state && Number(state.diagnostic_done)) return { done: true, reason: 'done' };
  let plan = parseDiagnosticPlan(state);
  let startedAt = (state && Number(state.diagnostic_started_at)) || 0;
  if (!plan || !plan.length || !startedAt) {
    const created = await initiateDiagnosticPlan(userId, subject);
    plan = created.plan;
    startedAt = created.startedAt;
    if (!plan.length) return { done: true, reason: 'done' };
  }
  const rows = await allQuestionsWithState(userId, subject);
  const byId = new Map(rows.map((r) => [r.id, r]));
  const answered = await answeredDiagnosticIds(userId, startedAt);
  for (const id of plan) {
    if (answered.has(id) || exclude.has(id)) continue;
    const row = byId.get(id);
    if (!row) continue;
    // 没提交过的当前题仍然排在最前面；重新打开页面/熄屏回来继续，还是这道题
    return { done: false, question: toPublicQuestion(row, !row.times_seen, { mode: 'diagnostic' }) };
  }
  // 计划的题全部做完了（或题被删了）：自动标记摸底完成
  await finishDiagnostic(userId, subject);
  return { done: true, reason: 'done' };
}

async function getNext(userId, params = {}) {
  const mode = MODES.includes(params.mode) ? params.mode : 'daily';
  const exclude = new Set(
    String(params.exclude || '').split(',').map((s) => s.trim()).filter(Boolean)
  );
  const lastTopic = params.lastTopic || null;
  const nowTs = Date.now();
  const user = await getUser(userId);
  const subject = normalizeSubject(user && user.current_subject);
  let result;
  if (mode === 'daily') result = await nextDaily(userId, subject, exclude, lastTopic, nowTs);
  else if (mode === 'weak') result = await nextWeak(userId, subject, exclude, nowTs);
  else if (mode === 'mistakes') result = await nextMistakes(userId, subject, exclude);
  else if (mode === 'pass') result = await nextPass(userId, subject, exclude, lastTopic, nowTs);
  else result = await nextDiagnostic(userId, subject, exclude);
  if (result.done) {
    result.mode = mode;
    result.subject = subject;
    result.today = await getToday(userId, nowTs, subject);
    result.counts = (await topicStatsForUser(userId, subject, nowTs)).map((t) => ({
      id: t.id, name: t.name, mastery: t.mastery,
    }));
  }
  return result;
}

// ── 判题与记录 ───────────────────────────────────────
function formatDue(ts, nowTs = Date.now()) {
  const diff = ts - nowTs;
  if (diff <= 0) return '现在';
  const min = Math.round(diff / 60000);
  if (min < 60) return `${Math.max(1, min)} 分钟后`;
  const hours = diff / 3600000;
  if (hours < 20) return `${Math.round(hours)} 小时后`;
  const days = diff / DAY;
  if (days < 2) return '明天';
  return `${Math.round(days)} 天后`;
}

function formatChoicePicks(options, idxs) {
  return idxs.map((i) => `${LETTERS[i]}. ${options[i]}`).join(' / ');
}

async function submitAttempt(userId, payload = {}) {
  const questionId = String(payload.questionId || '');
  if (!questionId) throw httpError(400, '缺少题目');
  const q = await getQuestionRow(questionId);
  if (!q) throw httpError(404, '题目不存在');

  let confidence = payload.confidence;
  if (!CONFIDENCES.includes(confidence)) confidence = 'unsure';
  const mode = MODES.includes(payload.mode) ? payload.mode : 'daily';
  let elapsedMs = Number(payload.elapsedMs);
  if (!Number.isFinite(elapsedMs) || elapsedMs < 0) elapsedMs = 0;
  elapsedMs = Math.min(Math.round(elapsedMs), 3600000);

  const rawAnswer = payload.answer;
  const isEssay = q.kind === 'essay';
  if (!isEssay && (rawAnswer === null || rawAnswer === undefined || rawAnswer === '' ||
      (Array.isArray(rawAnswer) && rawAnswer.length === 0))) {
    throw httpError(400, '请先作答');
  }

  let correct = false;
  let yourAnswerText = '';
  let correctAnswerText = '';
  let correctIndex = null;
  let correctIndexes = null;
  let yourIndexes = null;
  let options = null;

  if (q.kind === 'choice') {
    options = JSON.parse(q.options);
    const idx = Number(payload.answer);
    correctIndex = Number(q.answer);
    const valid = Number.isInteger(idx) && idx >= 0 && idx < options.length;
    correct = valid && idx === correctIndex;
    yourAnswerText = valid ? options[idx] : String(payload.answer);
    correctAnswerText = options[correctIndex];
  } else if (q.kind === 'multi') {
    options = JSON.parse(q.options);
    let picked = rawAnswer;
    if (!Array.isArray(picked)) {
      picked = String(picked ?? '').toUpperCase().split('').filter((c) => /[A-D]/.test(c)).map((c) => c.charCodeAt(0) - 65);
    }
    const idxs = [...new Set(picked.map(Number).filter((i) => Number.isInteger(i) && i >= 0 && i < options.length))].sort((a, b) => a - b);
    const correctIdx = String(q.answer).toUpperCase().split('').map((c) => c.charCodeAt(0) - 65)
      .filter((i) => i >= 0 && i < options.length).sort((a, b) => a - b);
    yourIndexes = idxs;
    correctIndexes = correctIdx;
    correct = idxs.length > 0 && idxs.length === correctIdx.length && idxs.every((v, i) => v === correctIdx[i]);
    yourAnswerText = idxs.length ? formatChoicePicks(options, idxs) : String(rawAnswer);
    correctAnswerText = formatChoicePicks(options, correctIdx);
  } else if (q.kind === 'essay') {
    if (typeof payload.selfCorrect !== 'boolean') {
      throw httpError(400, '解答题请先选择“我会做”或“没做出来”');
    }
    correct = payload.selfCorrect === true;
    yourAnswerText = correct ? '我会做' : '没做出来';
    correctAnswerText = String(q.answer || '');
  } else {
    const accept = JSON.parse(q.accept || '[]');
    const normalized = normalizeAnswer(payload.answer);
    correct = normalized !== '' && accept.some((a) => normalizeAnswer(a) === normalized);
    yourAnswerText = String(payload.answer).trim();
    correctAnswerText = String(q.answer);
  }

  const nowTs = Date.now();
  const day = dayStr(nowTs);
  const prev = await one('SELECT * FROM user_questions WHERE user_id = $1 AND question_id = $2',
    [userId, questionId]);
  const wasNew = !prev;
  let box = prev ? Number(prev.box) : 0;
  let reps = prev ? Number(prev.reps) : 0;
  let lapses = prev ? Number(prev.lapses) : 0;
  let intervalDays;

  if (correct) {
    const nb = Math.min(BOX_MAX, box + 1);
    let base;
    if (nb >= BOX_MAX) {
      const prevInterval = prev && Number(prev.interval_days) > 0 ? Number(prev.interval_days) : LADDER[3];
      base = Math.max(LADDER[3], prevInterval * 2);
    } else {
      base = LADDER[nb] || 1;
    }
    const factor = confidence === 'sure' ? 1 : confidence === 'unsure' ? 0.6 : 0.35;
    intervalDays = base * factor;
    if (confidence === 'sure') intervalDays = Math.max(1, intervalDays);
    intervalDays = Math.max(MIN_INTERVAL_DAYS, Math.min(MAX_INTERVAL_DAYS, intervalDays));
    box = nb;
    reps += 1;
  } else {
    lapses += 1;
    box = confidence === 'sure' ? 0 : Math.max(0, box - 2);
    intervalDays = WRONG_INTERVAL_DAYS;
  }

  const dueAt = nowTs + Math.round(intervalDays * DAY);

  await query(
    `INSERT INTO user_questions
       (user_id, question_id, box, interval_days, due_at, reps, lapses, times_seen,
        last_result, last_confidence, last_attempt_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, 1, $8, $9, $10)
     ON CONFLICT (user_id, question_id) DO UPDATE SET
       box = EXCLUDED.box, interval_days = EXCLUDED.interval_days, due_at = EXCLUDED.due_at,
       reps = EXCLUDED.reps, lapses = EXCLUDED.lapses, times_seen = user_questions.times_seen + 1,
       last_result = EXCLUDED.last_result, last_confidence = EXCLUDED.last_confidence,
       last_attempt_at = EXCLUDED.last_attempt_at`,
    [userId, questionId, box, intervalDays, dueAt, reps, lapses, correct ? 1 : 0, confidence, nowTs]
  );

  await query(
    `INSERT INTO attempts
       (user_id, question_id, topic_id, kind, answer, correct, confidence, elapsed_ms, mode, was_new, created_at, day)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
    [
      userId, questionId, q.topic_id, q.kind, yourAnswerText,
      correct ? 1 : 0, confidence, elapsedMs, mode, wasNew ? 1 : 0, nowTs, day,
    ]
  );

  const qSubject = normalizeSubject(q.subject);
  const stats = await topicStatsForUser(userId, qSubject, nowTs);
  const topic = stats.find((t) => t.id === q.topic_id);

  return {
    correct,
    questionId,
    yourAnswer: yourAnswerText,
    correctAnswer: correctAnswerText,
    correctIndex,
    correctIndexes,
    yourIndexes,
    options,
    explanation: q.explanation,
    topicId: q.topic_id,
    topicName: q.topic_name,
    isNew: wasNew,
    box,
    intervalDays: round1(intervalDays * 24 * 10) / 10,
    nextDueAt: dueAt,
    nextDueLabel: formatDue(dueAt, nowTs),
    mastery: topic ? topic.mastery : null,
    today: await getToday(userId, nowTs, qSubject),
  };
}

// ── 汇总 ─────────────────────────────────────────────
async function getMe(userId) {
  const user = await getUser(userId);
  if (!user) throw httpError(404, '用户不存在');
  const nowTs = Date.now();
  const day = dayStr(nowTs);
  const subject = normalizeSubject(user.current_subject);
  const info = subjectInfo(subject);
  const userPublic = publicUser(user);
  userPublic.subject = subject;
  const currentState = await getSubjectState(userId, subject);
  userPublic.examDate = (currentState && currentState.exam_date) || null;
  userPublic.diagnosticDone = !!(currentState && Number(currentState.diagnostic_done));

  // 摸底进度（页面刷新/重新打开后用于显示“继续摸底”）
  let diagnostic = { answered: 0, total: 0, inProgress: false };
  if (!userPublic.diagnosticDone) {
    const plan = parseDiagnosticPlan(currentState);
    const startedAt = (currentState && Number(currentState.diagnostic_started_at)) || 0;
    if (plan && plan.length && startedAt) {
      const answeredSet = await answeredDiagnosticIds(userId, startedAt);
      const answered = plan.filter((id) => answeredSet.has(id)).length;
      if (answered >= plan.length) {
        // 上次已经答满但没来得及点完：直接视为摸底完成
        await finishDiagnostic(userId, subject);
        userPublic.diagnosticDone = true;
      } else {
        diagnostic = { answered, total: plan.length, inProgress: answered > 0 };
      }
    }
  }

  const topics = await topicStatsForUser(userId, subject, nowTs);
  const today = await getToday(userId, nowTs, subject);

  const totalQ = topics.reduce((s, t) => s + t.total, 0);
  const totalMastery = totalQ
    ? round1(topics.reduce((s, t) => s + t.mastery * t.total, 0) / totalQ)
    : 0;

  const totals = await one(
    `SELECT COUNT(*) AS attempts, COALESCE(SUM(a.correct), 0) AS correct
     FROM attempts a JOIN topics t ON t.id = a.topic_id
     WHERE a.user_id = $1 AND t.subject = $2`,
    [userId, subject]
  );
  const totalAttempts = Number(totals.attempts) || 0;
  const totalCorrect = Number(totals.correct) || 0;

  const days = (await many(
    `SELECT DISTINCT a.day FROM attempts a JOIN topics t ON t.id = a.topic_id
     WHERE a.user_id = $1 AND t.subject = $2 ORDER BY a.day DESC`,
    [userId, subject]
  )).map((r) => r.day);
  const daySet = new Set(days);
  let cursor = daySet.has(day) ? day : (daySet.has(addDays(day, -1)) ? addDays(day, -1) : null);
  let streak = 0;
  while (cursor && daySet.has(cursor)) {
    streak += 1;
    cursor = addDays(cursor, -1);
  }

  const sure = await one(
    `SELECT COUNT(*) AS total, COALESCE(SUM(a.correct), 0) AS correct
     FROM attempts a JOIN topics t ON t.id = a.topic_id
     WHERE a.user_id = $1 AND t.subject = $2 AND a.confidence = 'sure'`,
    [userId, subject]
  );
  const guess = await one(
    `SELECT COUNT(*) AS total, COALESCE(SUM(a.correct), 0) AS correct
     FROM attempts a JOIN topics t ON t.id = a.topic_id
     WHERE a.user_id = $1 AND t.subject = $2 AND a.confidence = 'guess'`,
    [userId, subject]
  );
  const mistakesRow = await one(
    `SELECT COUNT(*) AS c FROM user_questions u JOIN questions q ON q.id = u.question_id
     WHERE u.user_id = $1 AND u.times_seen > 0 AND u.last_result = 0 AND q.subject = $2`,
    [userId, subject]
  );

  const dueCount = topics.reduce((s, t) => s + t.due, 0);
  const newAvailable = topics.reduce((s, t) => s + (t.total - t.seen), 0);
  const mustTotal = topics.reduce((s, t) => s + t.mustTotal, 0);
  const mustSeen = topics.reduce((s, t) => s + t.mustSeen, 0);
  const mustMastery = mustTotal
    ? round1(topics.reduce((s, t) => s + t.mustMastery * t.mustTotal, 0) / mustTotal)
    : 0;

  // 各备考科目的小结（用于顶部切换和科目卡片）
  const subjects = [];
  for (const s of SUBJECTS) {
    const ts = s.id === subject ? topics : await topicStatsForUser(userId, s.id, nowTs);
    const total = ts.reduce((a, t) => a + t.total, 0);
    const seen = ts.reduce((a, t) => a + t.seen, 0);
    const mastery = total ? round1(ts.reduce((a, t) => a + t.mastery * t.total, 0) / total) : 0;
    const st = s.id === subject ? currentState : await getSubjectState(userId, s.id);
    subjects.push({
      id: s.id, name: s.name, label: s.label, short: s.short, desc: s.desc,
      total, seen, mastery,
      examDate: (st && st.exam_date) || null,
    });
  }

  return {
    user: userPublic,
    subject: { id: info.id, name: info.name, label: info.label, short: info.short, desc: info.desc },
    subjects,
    overview: {
      daysToExam: userPublic.examDate ? diffDays(day, userPublic.examDate) : null,
      streak,
      totalAttempts,
      totalCorrect,
      accuracy: totalAttempts ? Math.round((totalCorrect / totalAttempts) * 100) : 0,
      totalMastery,
      dueCount,
      newAvailable,
      mustMastery,
      mustTotal,
      mustSeen,
      mistakesCount: Number(mistakesRow.c) || 0,
      today,
      diagnostic,
      calibration: {
        sureTotal: Number(sure.total) || 0,
        sureWrong: (Number(sure.total) || 0) - (Number(sure.correct) || 0),
        guessTotal: Number(guess.total) || 0,
        guessRight: Number(guess.correct) || 0,
      },
    },
    topics,
  };
}

async function getStats(userId) {
  const nowTs = Date.now();
  const day = dayStr(nowTs);
  const user = await getUser(userId);
  const subject = normalizeSubject(user && user.current_subject);
  const topics = await topicStatsForUser(userId, subject, nowTs);
  const since = addDays(day, -13);
  const rows = await many(
    `SELECT a.day AS day, COUNT(*) AS attempts, COALESCE(SUM(a.correct), 0) AS correct
     FROM attempts a JOIN topics t ON t.id = a.topic_id
     WHERE a.user_id = $1 AND a.day >= $2 AND t.subject = $3 GROUP BY a.day`,
    [userId, since, subject]
  );
  const dayMap = new Map(rows.map((r) => [r.day, r]));
  const daily = [];
  for (let i = 13; i >= 0; i--) {
    const d = addDays(day, -i);
    const r = dayMap.get(d);
    daily.push({
      day: d,
      attempts: r ? Number(r.attempts) : 0,
      correct: r ? Number(r.correct) : 0,
    });
  }
  const confidence = [];
  for (const c of CONFIDENCES) {
    const r = await one(
      `SELECT COUNT(*) AS total, COALESCE(SUM(a.correct), 0) AS correct
       FROM attempts a JOIN topics t ON t.id = a.topic_id
       WHERE a.user_id = $1 AND a.confidence = $2 AND t.subject = $3`,
      [userId, c, subject]
    );
    confidence.push({ confidence: c, total: Number(r.total) || 0, correct: Number(r.correct) || 0 });
  }
  const totals = await one(
    `SELECT COUNT(*) AS attempts, COALESCE(SUM(a.correct), 0) AS correct
     FROM attempts a JOIN topics t ON t.id = a.topic_id
     WHERE a.user_id = $1 AND t.subject = $2`,
    [userId, subject]
  );
  return {
    subject,
    topics,
    daily,
    confidence,
    totals: {
      attempts: Number(totals.attempts) || 0,
      correct: Number(totals.correct) || 0,
    },
  };
}

function answerTextFor(q, storedAnswer) {
  if (q.kind === 'choice') {
    const opts = JSON.parse(q.options);
    const idx = Number(storedAnswer);
    return opts[idx] != null ? opts[idx] : String(storedAnswer || '');
  }
  return String(storedAnswer || '');
}

async function getMistakes(userId) {
  const user = await getUser(userId);
  const subject = normalizeSubject(user && user.current_subject);
  const rows = await many(
    `SELECT q.*, t.name AS topic_name, u.box AS box, u.lapses AS lapses, u.due_at AS due_at,
            u.last_attempt_at AS last_attempt_at, u.last_confidence AS last_confidence
     FROM user_questions u
     JOIN questions q ON q.id = u.question_id
     JOIN topics t ON t.id = q.topic_id
     WHERE u.user_id = $1 AND u.times_seen > 0 AND u.last_result = 0 AND q.subject = $2
     ORDER BY u.due_at ASC, u.last_attempt_at DESC`,
    [userId, subject]
  );
  const out = [];
  for (const r of rows) {
    const opts = r.options ? JSON.parse(r.options) : null;
    const last = await one(
      `SELECT answer, confidence FROM attempts WHERE user_id = $1 AND question_id = $2 ORDER BY id DESC LIMIT 1`,
      [userId, r.id]
    );
    let correctIndex = null;
    let correctIndexes = null;
    let correctAnswer;
    if (r.kind === 'choice') {
      correctIndex = Number(r.answer);
      correctAnswer = opts[correctIndex];
    } else if (r.kind === 'multi') {
      correctIndexes = String(r.answer).toUpperCase().split('').map((c) => c.charCodeAt(0) - 65)
        .filter((i) => i >= 0 && i < opts.length);
      correctAnswer = formatChoicePicks(opts, correctIndexes);
    } else {
      correctAnswer = String(r.answer);
    }
    out.push({
      id: r.id,
      topicId: r.topic_id,
      topicName: r.topic_name,
      kind: r.kind,
      stem: r.stem,
      options: opts,
      correctIndex,
      correctIndexes,
      correctAnswer,
      yourAnswer: last ? answerTextFor(r, last.answer) : '',
      confidence: r.last_confidence || (last ? last.confidence : null),
      explanation: r.explanation,
      box: Number(r.box),
      lapses: Number(r.lapses),
      dueAt: Number(r.due_at),
      lastAttemptAt: r.last_attempt_at == null ? null : Number(r.last_attempt_at),
    });
  }
  return out;
}

/** 注销账号：一次性删掉这个账号的会话、题目状态、答题记录、科目状态和账号本身（题库不动） */
async function deleteAccount(userId) {
  await query(
    `WITH s AS (DELETE FROM sessions WHERE user_id = $1),
          uq AS (DELETE FROM user_questions WHERE user_id = $1),
          a AS (DELETE FROM attempts WHERE user_id = $1),
          st AS (DELETE FROM user_subject_state WHERE user_id = $1)
     DELETE FROM users WHERE id = $1`,
    [userId]
  );
}

module.exports = {
  CONFIDENCES,
  MODES,
  SUBJECTS,
  normalizeSubject,
  subjectInfo,
  httpError,
  normalizeAnswer,
  getUser,
  getUserByName,
  publicUser,
  getPublicUser,
  updateSettings,
  finishDiagnostic,
  restartDiagnostic,
  deleteAccount,
  topicStatsForUser,
  getToday,
  getNext,
  submitAttempt,
  getMe,
  getStats,
  getMistakes,
};
