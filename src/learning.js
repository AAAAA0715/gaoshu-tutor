'use strict';

const { query, one, many, DAY, dayStr, addDays, diffDays } = require('./db');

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
const USER_COLS = 'id, username, exam_date, daily_new, daily_review, diagnostic_done, created_at';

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
  };
}

async function updateSettings(userId, body) {
  const user = await getUser(userId);
  if (!user) throw httpError(404, '用户不存在');
  let examDate = user.exam_date;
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
  await query('UPDATE users SET exam_date = $1, daily_new = $2, daily_review = $3 WHERE id = $4',
    [examDate, dailyNew, dailyReview, userId]);
  return publicUser(await getUser(userId));
}

async function finishDiagnostic(userId) {
  await query('UPDATE users SET diagnostic_done = 1 WHERE id = $1', [userId]);
}

// ── 题库读取 ─────────────────────────────────────────
async function getQuestionRow(questionId) {
  return one(
    `SELECT q.*, t.name AS topic_name FROM questions q JOIN topics t ON t.id = q.topic_id WHERE q.id = $1`,
    [questionId]
  );
}

async function allQuestionsWithState(userId) {
  return many(
    `SELECT q.*, t.name AS topic_name, t.sort AS topic_sort,
            u.box AS box, u.interval_days AS interval_days, u.due_at AS due_at,
            u.times_seen AS times_seen, u.last_result AS last_result, u.last_attempt_at AS last_attempt_at
     FROM questions q
     JOIN topics t ON t.id = q.topic_id
     LEFT JOIN user_questions u ON u.question_id = q.id AND u.user_id = $1
     ORDER BY t.sort, q.difficulty, q.id`,
    [userId]
  );
}

function toPublicQuestion(row, isNew, extra = {}) {
  return {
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
}

// ── 掌握度 ───────────────────────────────────────────
function strengthOf(row, nowTs) {
  if (!row || !row.times_seen || row.box == null || row.box <= 0) return 0;
  const interval = Math.max(Number(row.interval_days) || 1, 0.01);
  const overdueDays = Math.max(0, (nowTs - Number(row.due_at)) / DAY);
  const decay = Math.exp(-0.35 * overdueDays / interval);
  return Math.min(1, (Number(row.box) / BOX_MAX) * decay);
}

/** 各知识点掌握度：0–100，由题目掌握盒 + 逾期衰减求平均得到 */
async function topicStatsForUser(userId, nowTs = Date.now()) {
  const topics = await many('SELECT id, name FROM topics ORDER BY sort');
  const rows = await allQuestionsWithState(userId);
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
      const s = strengthOf(r, nowTs);
      t.strength += s;
      if (isMust) {
        t.mustSeen += 1;
        t.mustStrength += s;
      }
    }
  }
  return topics.map((t) => {
    const s = map.get(t.id);
    return {
      id: s.id,
      name: s.name,
      total: s.total,
      seen: s.seen,
      due: s.due,
      mastery: s.total ? round1((100 * s.strength) / s.total) : 0,
      mustTotal: s.mustTotal,
      mustSeen: s.mustSeen,
      mustMastery: s.mustTotal ? round1((100 * s.mustStrength) / s.mustTotal) : 0,
    };
  });
}

// ── 每日计数 ─────────────────────────────────────────
async function dailyCounts(userId, day) {
  const r = await one(
    `SELECT COALESCE(SUM(CASE WHEN was_new = 1 THEN 1 ELSE 0 END), 0) AS "newDone",
            COALESCE(SUM(CASE WHEN was_new = 0 THEN 1 ELSE 0 END), 0) AS "reviewDone"
     FROM attempts WHERE user_id = $1 AND day = $2 AND mode = 'daily'`,
    [userId, day]
  );
  return { newDone: Number(r.newDone) || 0, reviewDone: Number(r.reviewDone) || 0 };
}

async function getToday(userId, nowTs = Date.now()) {
  const user = await getUser(userId);
  const day = dayStr(nowTs);
  const dc = await dailyCounts(userId, day);
  const all = await one(
    `SELECT COUNT(*) AS attempts, COALESCE(SUM(correct), 0) AS correct
     FROM attempts WHERE user_id = $1 AND day = $2`,
    [userId, day]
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

async function nextDaily(userId, exclude, lastTopic, nowTs) {
  const user = await getUser(userId);
  const day = dayStr(nowTs);
  const dc = await dailyCounts(userId, day);
  const newLeft = Math.max(0, Number(user.daily_new) - dc.newDone);
  const reviewLeft = Math.max(0, Number(user.daily_review) - dc.reviewDone);

  const rows = (await allQuestionsWithState(userId)).filter((r) => !exclude.has(r.id));
  const stats = await topicStatsForUser(userId, nowTs);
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

async function nextWeak(userId, exclude, nowTs) {
  const stats = await topicStatsForUser(userId, nowTs);
  const rows = (await allQuestionsWithState(userId)).filter((r) => !exclude.has(r.id));
  const byTopic = new Map();
  for (const r of rows) {
    if (!byTopic.has(r.topic_id)) byTopic.set(r.topic_id, []);
    byTopic.get(r.topic_id).push(r);
  }
  const ordered = [...stats].sort((a, b) => a.mustMastery - b.mustMastery || a.mastery - b.mastery);
  for (const t of ordered) {
    const list = byTopic.get(t.id);
    if (!list || !list.length) continue;
    // 先高频档，高频档都稳了再落到常考/进阶档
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
async function nextPass(userId, exclude, lastTopic, nowTs) {
  const rows = (await allQuestionsWithState(userId)).filter((r) => !exclude.has(r.id) && (r.freq ?? 2) === 1);
  const stats = await topicStatsForUser(userId, nowTs);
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

async function nextMistakes(userId, exclude) {
  const rows = (await allQuestionsWithState(userId)).filter(
    (r) => !exclude.has(r.id) && r.times_seen > 0 && r.last_result === 0
  );
  rows.sort((a, b) => ((Number(a.due_at) || 0) - (Number(b.due_at) || 0)) || a.id.localeCompare(b.id));
  if (!rows.length) return { done: true, reason: 'no_mistakes' };
  return { done: false, question: toPublicQuestion(rows[0], false, { mode: 'mistakes' }) };
}

async function nextDiagnostic(userId, exclude) {
  const all = await allQuestionsWithState(userId);
  const exclCount = new Map();
  for (const r of all) {
    if (exclude.has(r.id)) exclCount.set(r.topic_id, (exclCount.get(r.topic_id) || 0) + 1);
  }
  const byTopic = new Map();
  for (const r of all) {
    // 摸底优先用高频必考题，摸的是“保底范围”的底
    if (r.times_seen > 0 || exclude.has(r.id) || (r.freq ?? 2) !== 1) continue;
    if (!byTopic.has(r.topic_id)) byTopic.set(r.topic_id, []);
    byTopic.get(r.topic_id).push(r);
  }
  const topicIds = [...byTopic.keys()]
    .filter((t) => (exclCount.get(t) || 0) < 2)
    .sort((a, b) => ((exclCount.get(a) || 0) - (exclCount.get(b) || 0))
      || (byTopic.get(a)[0].topic_sort - byTopic.get(b)[0].topic_sort));
  if (!topicIds.length) return { done: true, reason: 'done' };
  const list = byTopic.get(topicIds[0]);
  list.sort((a, b) => (a.difficulty - b.difficulty) || a.id.localeCompare(b.id));
  return { done: false, question: toPublicQuestion(list[0], true, { mode: 'diagnostic' }) };
}

async function getNext(userId, params = {}) {
  const mode = MODES.includes(params.mode) ? params.mode : 'daily';
  const exclude = new Set(
    String(params.exclude || '').split(',').map((s) => s.trim()).filter(Boolean)
  );
  const lastTopic = params.lastTopic || null;
  const nowTs = Date.now();
  let result;
  if (mode === 'daily') result = await nextDaily(userId, exclude, lastTopic, nowTs);
  else if (mode === 'weak') result = await nextWeak(userId, exclude, nowTs);
  else if (mode === 'mistakes') result = await nextMistakes(userId, exclude);
  else if (mode === 'pass') result = await nextPass(userId, exclude, lastTopic, nowTs);
  else result = await nextDiagnostic(userId, exclude);
  if (result.done) {
    result.mode = mode;
    result.today = await getToday(userId, nowTs);
    result.counts = (await topicStatsForUser(userId, nowTs)).map((t) => ({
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

  if (payload.answer === null || payload.answer === undefined || payload.answer === '') {
    throw httpError(400, '请先作答');
  }

  let correct = false;
  let yourAnswerText = '';
  let correctAnswerText = '';
  let correctIndex = null;
  let options = null;

  if (q.kind === 'choice') {
    options = JSON.parse(q.options);
    const idx = Number(payload.answer);
    correctIndex = Number(q.answer);
    const valid = Number.isInteger(idx) && idx >= 0 && idx < options.length;
    correct = valid && idx === correctIndex;
    yourAnswerText = valid ? options[idx] : String(payload.answer);
    correctAnswerText = options[correctIndex];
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

  const stats = await topicStatsForUser(userId, nowTs);
  const topic = stats.find((t) => t.id === q.topic_id);

  return {
    correct,
    questionId,
    yourAnswer: yourAnswerText,
    correctAnswer: correctAnswerText,
    correctIndex,
    options,
    explanation: q.explanation,
    topicId: q.topic_id,
    topicName: q.topic_name,
    isNew: wasNew,
    box,
    intervalDays: round1(intervalDays * 24 * 10) / 10, // 保留一位小数的小时数
    nextDueAt: dueAt,
    nextDueLabel: formatDue(dueAt, nowTs),
    mastery: topic ? topic.mastery : null,
    today: await getToday(userId, nowTs),
  };
}

// ── 汇总 ─────────────────────────────────────────────
async function getMe(userId) {
  const user = await getUser(userId);
  if (!user) throw httpError(404, '用户不存在');
  const nowTs = Date.now();
  const day = dayStr(nowTs);
  const topics = await topicStatsForUser(userId, nowTs);
  const today = await getToday(userId, nowTs);

  const totalQ = topics.reduce((s, t) => s + t.total, 0);
  const totalMastery = totalQ
    ? round1(topics.reduce((s, t) => s + t.mastery * t.total, 0) / totalQ)
    : 0;

  const totals = await one(
    `SELECT COUNT(*) AS attempts, COALESCE(SUM(correct), 0) AS correct FROM attempts WHERE user_id = $1`,
    [userId]
  );
  const totalAttempts = Number(totals.attempts) || 0;
  const totalCorrect = Number(totals.correct) || 0;

  const days = (await many(
    `SELECT DISTINCT day FROM attempts WHERE user_id = $1 ORDER BY day DESC`, [userId]
  )).map((r) => r.day);
  const daySet = new Set(days);
  let cursor = daySet.has(day) ? day : (daySet.has(addDays(day, -1)) ? addDays(day, -1) : null);
  let streak = 0;
  while (cursor && daySet.has(cursor)) {
    streak += 1;
    cursor = addDays(cursor, -1);
  }

  const sure = await one(
    `SELECT COUNT(*) AS total, COALESCE(SUM(correct), 0) AS correct
     FROM attempts WHERE user_id = $1 AND confidence = 'sure'`,
    [userId]
  );
  const guess = await one(
    `SELECT COUNT(*) AS total, COALESCE(SUM(correct), 0) AS correct
     FROM attempts WHERE user_id = $1 AND confidence = 'guess'`,
    [userId]
  );
  const mistakesRow = await one(
    `SELECT COUNT(*) AS c FROM user_questions WHERE user_id = $1 AND times_seen > 0 AND last_result = 0`,
    [userId]
  );

  const dueCount = topics.reduce((s, t) => s + t.due, 0);
  const newAvailable = topics.reduce((s, t) => s + (t.total - t.seen), 0);
  const mustTotal = topics.reduce((s, t) => s + t.mustTotal, 0);
  const mustSeen = topics.reduce((s, t) => s + t.mustSeen, 0);
  const mustMastery = mustTotal
    ? round1(topics.reduce((s, t) => s + t.mustMastery * t.mustTotal, 0) / mustTotal)
    : 0;

  return {
    user: publicUser(user),
    overview: {
      daysToExam: user.exam_date ? diffDays(day, user.exam_date) : null,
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
  const topics = await topicStatsForUser(userId, nowTs);
  const since = addDays(day, -13);
  const rows = await many(
    `SELECT day, COUNT(*) AS attempts, COALESCE(SUM(correct), 0) AS correct
     FROM attempts WHERE user_id = $1 AND day >= $2 GROUP BY day`,
    [userId, since]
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
      `SELECT COUNT(*) AS total, COALESCE(SUM(correct), 0) AS correct
       FROM attempts WHERE user_id = $1 AND confidence = $2`,
      [userId, c]
    );
    confidence.push({ confidence: c, total: Number(r.total) || 0, correct: Number(r.correct) || 0 });
  }
  const totals = await one(
    `SELECT COUNT(*) AS attempts, COALESCE(SUM(correct), 0) AS correct FROM attempts WHERE user_id = $1`,
    [userId]
  );
  return {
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
  const rows = await many(
    `SELECT q.*, t.name AS topic_name, u.box AS box, u.lapses AS lapses, u.due_at AS due_at,
            u.last_attempt_at AS last_attempt_at, u.last_confidence AS last_confidence
     FROM user_questions u
     JOIN questions q ON q.id = u.question_id
     JOIN topics t ON t.id = q.topic_id
     WHERE u.user_id = $1 AND u.times_seen > 0 AND u.last_result = 0
     ORDER BY u.due_at ASC, u.last_attempt_at DESC`,
    [userId]
  );
  const out = [];
  for (const r of rows) {
    const opts = r.options ? JSON.parse(r.options) : null;
    const last = await one(
      `SELECT answer, confidence FROM attempts WHERE user_id = $1 AND question_id = $2 ORDER BY id DESC LIMIT 1`,
      [userId, r.id]
    );
    const correctIndex = r.kind === 'choice' ? Number(r.answer) : null;
    out.push({
      id: r.id,
      topicId: r.topic_id,
      topicName: r.topic_name,
      kind: r.kind,
      stem: r.stem,
      options: opts,
      correctIndex,
      correctAnswer: r.kind === 'choice' ? opts[correctIndex] : String(r.answer),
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

module.exports = {
  CONFIDENCES,
  MODES,
  httpError,
  normalizeAnswer,
  getUser,
  getUserByName,
  publicUser,
  updateSettings,
  finishDiagnostic,
  topicStatsForUser,
  getToday,
  getNext,
  submitAttempt,
  getMe,
  getStats,
  getMistakes,
};
