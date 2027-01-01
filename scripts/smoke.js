'use strict';

/**
 * 冒烟测试：启动一个临时端口 + 临时数据库的服务器，跑完整学习流程。
 * 运行：node scripts/smoke.js
 */

const { spawn } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { QUESTIONS, TOPICS } = require('../src/seed-data');

const PORT = 3299;
const BASE = `http://127.0.0.1:${PORT}`;
const dbFile = path.join(os.tmpdir(), `gaoshu-smoke-${process.pid}-${Date.now()}.db`);
const qById = new Map(QUESTIONS.map((q) => [q.id, q]));

let passed = 0;
function assert(cond, msg) {
  if (!cond) {
    console.error('✗ ' + msg);
    throw new Error(msg);
  }
  passed += 1;
  console.log('✓ ' + msg);
}

let cookie = '';
async function request(pathname, { method = 'GET', body, auth = true } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (auth && cookie) headers.Cookie = cookie;
  const res = await fetch(BASE + pathname, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const setCookie = res.headers.get('set-cookie');
  if (setCookie) {
    const pair = setCookie.split(';')[0];
    const prefix = 'gs_session=';
    if (pair.startsWith(prefix)) {
      const val = pair.slice(prefix.length);
      cookie = val ? pair : '';
    }
  }
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch { /* 非 JSON */ }
  return { status: res.status, data, text };
}

async function waitForServer(child) {
  for (let i = 0; i < 100; i++) {
    if (child.exitCode !== null) throw new Error('服务器提前退出（' + child.exitCode + '）');
    try {
      const res = await fetch(BASE + '/api/health');
      if (res.ok) return;
    } catch { /* 还没起来 */ }
    await new Promise((r) => setTimeout(r, 120));
  }
  throw new Error('服务器启动超时');
}

function correctAnswer(src) {
  if (src.kind === 'choice') return src.answer;
  if (src.kind === 'multi') return src.answer.split('').map((c) => c.charCodeAt(0) - 65);
  if (src.kind === 'essay') return '1';
  return src.accept[0];
}

/** 按题型生成“答对/答错”的提交字段（解答题要带 selfCorrect 自评） */
function answerBody(src, correct = true) {
  if (src.kind === 'essay') return { answer: correct ? '1' : '0', selfCorrect: correct };
  if (correct) return { answer: correctAnswer(src) };
  if (src.kind === 'choice') return { answer: (src.answer + 1) % src.options.length };
  return { answer: 'wrong-answer' };
}

(async () => {
  const child = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
    env: { ...process.env, PORT: String(PORT), GAOSHU_PGDATA: ':memory:' },
    stdio: 'ignore',
  });
  try {
    await waitForServer(child);

    let r = await request('/api/health', { auth: false });
    assert(r.status === 200 && r.data.questions === QUESTIONS.length, '题库种子加载完整（' + QUESTIONS.length + ' 题）');
    assert(r.data.topics === TOPICS.length, '共 ' + TOPICS.length + ' 个知识点（高数 5 + 德法 7）');
    assert(QUESTIONS.every((q) => String(q.explanation || '').trim()), '全部题目都有解析（含德法 319 题）');
    assert(QUESTIONS.filter((q) => q.subject === 'math').length === 74, '高数题库 74 题（老师复习题优先 + 保留巩固题）');
    assert(QUESTIONS.filter((q) => q.subject === 'math' && q.freq === 1).length === 28, '老师复习题 28 项高优先');
    assert(QUESTIONS.filter((q) => q.subject === 'math' && q.kind === 'essay').length === 4, '高数含 4 道解答题（看步骤自评）');
    assert(!TOPICS.some((t) => (t.subject || 'math') === 'math' && t.id === 'app') && !QUESTIONS.some((q) => q.topic === 'app'), '定积分应用题已从突击范围移除');

    r = await request('/', { auth: false });
    assert(r.status === 200 && r.text.includes('小黄备考'), '首页可以打开');
    r = await request('/app.js', { auth: false });
    assert(r.status === 200 && r.text.includes('viewDashboard'), '前端脚本可以加载');
    r = await request('/style.css', { auth: false });
    assert(r.status === 200 && r.text.includes('.question-card'), '样式表可以加载');
    r = await request('/mathfmt.js', { auth: false });
    assert(r.status === 200 && r.text.includes('renderText'), '数学排版脚本可以加载');
    r = await request('/katex/katex.min.js', { auth: false });
    assert(r.status === 200 && r.text.length > 10000, 'KaTeX 数学渲染库可以加载');
    r = await request('/katex/katex.min.css', { auth: false });
    assert(r.status === 200 && r.text.includes('.katex'), 'KaTeX 样式可以加载');
    r = await request('/katex/fonts/KaTeX_Main-Regular.woff2', { auth: false });
    assert(r.status === 200 && r.text.length > 1000, 'KaTeX 字体可以加载');

    r = await request('/api/me', { auth: false });
    assert(r.status === 401, '未登录访问 /api/me 返回 401');

    r = await request('/api/network', { auth: false });
    assert(r.status === 200 && r.data.port === PORT && Array.isArray(r.data.urls), '手机访问地址接口正常');

    const username = 'smoke_' + Date.now().toString(36);
    r = await request('/api/register', {
      method: 'POST', auth: false,
      body: { username, password: 'test1234' },
    });
    assert(r.status === 200 && r.data.user.username === username, '注册成功并自动登录');
    assert(r.data.user.examDate === null, '注册时不填考试日期（登录后再按科目设置）');

    r = await request('/api/register', { method: 'POST', auth: false, body: { username, password: 'test1234' } });
    assert(r.status === 409, '重复用户名被拒绝');

    r = await request('/api/register', { method: 'POST', auth: false, body: { username: 'x', password: 'test1234' } });
    assert(r.status === 400, '非法用户名被拒绝');

    r = await request('/api/me');
    const mustTotal = QUESTIONS.filter((q) => q.subject === 'math' && q.freq === 1).length;
    assert(r.data.overview.mustTotal === mustTotal, '高频必考题数量正确（' + mustTotal + ' 题）');
    assert(r.data.topics.length === 5 && r.data.overview.mustMastery === 0, '新账号初始掌握度为 0（高数 5 章）');
    assert(r.data.user.subject === 'math' && r.data.subject.id === 'math', '新账号默认在备考高数');
    assert(Array.isArray(r.data.subjects) && r.data.subjects.length === 2, '提供高数/德法两个备考科目');
    assert(r.data.subjects.find((s) => s.id === 'defa').total === QUESTIONS.filter((q) => q.subject === 'defa').length, '德法科目题量正确');
    assert(!('answer' in (r.data.topics[0] || {})), '知识点数据不泄露答案');

    // ── 摸底测验 ──
    const diagIds = [];
    let diagCount = 0;
    for (let i = 0; i < 20; i++) {
      const qs = diagIds.join(',');
      r = await request('/api/session/next?mode=diagnostic' + (qs ? '&exclude=' + encodeURIComponent(qs) : ''));
      if (r.data.done) break;
      const q = r.data.question;
      assert(q && q.answer === undefined && q.explanation === undefined && q.accept === undefined, '题目不泄露答案：' + q.id);
      assert(q.freq === 1, '摸底只出高频题：' + q.id);
      const src = qById.get(q.id);
      const ar = await request('/api/attempt', {
        method: 'POST',
        body: { questionId: q.id, ...answerBody(src), confidence: 'sure', mode: 'diagnostic', elapsedMs: 1200 },
      });
      assert(ar.status === 200 && ar.data.correct === true, '摸底判题正确：' + q.id);
      diagIds.push(q.id);
      diagCount += 1;
    }
    assert(diagCount === 10, '摸底共 10 题（每章 2 题，共 5 章）');
    r = await request('/api/session/next?mode=diagnostic&exclude=' + encodeURIComponent(diagIds.join(',')));
    assert(r.data.done === true, '摸底答完后结束');
    await request('/api/diagnostic/done', { method: 'POST' });

    r = await request('/api/me');
    assert(r.data.user.diagnosticDone === true, '摸底标记完成');
    assert(r.data.topics.every((t) => t.mustSeen >= 2), '每章至少接触 2 道高频题');
    assert(r.data.overview.mustMastery > 0 && r.data.overview.mustMastery <= 100, '摸底后保底掌握度 > 0');

    // ── 交错练习：连续出题换知识点 ──
    {
      const first = await request('/api/session/next?mode=daily');
      const topic1 = first.data.question.topicId;
      const second = await request(
        '/api/session/next?mode=daily&lastTopic=' + encodeURIComponent(topic1)
      );
      assert(second.data.question.topicId !== topic1, '连续出题会换知识点（交错练习）');
    }

    // ── 每日新题：答对 ──
    r = await request('/api/session/next?mode=daily');
    assert(!r.data.done && r.data.question.isNew === true && r.data.question.mode === 'daily', '每日计划先出新题');
    let q = r.data.question;
    let src = qById.get(q.id);
    let ar = await request('/api/attempt', {
      method: 'POST',
      body: { questionId: q.id, ...answerBody(src), confidence: 'sure', mode: 'daily', elapsedMs: 800 },
    });
    assert(ar.data.correct && ar.data.nextDueLabel === '明天', '答对后安排到明天复习');
    assert(ar.data.today.newDone === 1, '今日新题计数 +1');

    // ── 每日新题：故意答错 ──
    r = await request('/api/session/next?mode=daily');
    q = r.data.question;
    src = qById.get(q.id);
    ar = await request('/api/attempt', {
      method: 'POST',
      body: { questionId: q.id, ...answerBody(src, false), confidence: 'sure', mode: 'daily', elapsedMs: 1500 },
    });
    assert(ar.data.correct === false && ar.data.box === 0, '答错降盒到 0');
    assert(ar.data.nextDueLabel === '10 分钟后', '答错 10 分钟后回炉');
    const wrongId = q.id;

    r = await request('/api/mistakes');
    assert(r.data.mistakes.some((m) => m.id === wrongId), '答错进入错题本');

    // ── 刷满今日 10 道新题 ──
    for (let guard = 0; guard < 20; guard++) {
      r = await request('/api/me');
      if (r.data.overview.today.newDone >= 10) break;
      const qr = await request('/api/session/next?mode=daily');
      if (qr.data.done) break;
      const qq = qr.data.question;
      const ss = qById.get(qq.id);
      await request('/api/attempt', {
        method: 'POST',
        body: { questionId: qq.id, ...answerBody(ss), confidence: 'sure', mode: 'daily', elapsedMs: 500 },
      });
    }
    r = await request('/api/me');
    assert(r.data.overview.today.newDone === 10, '每日新题达到上限 10 后停止');
    r = await request('/api/session/next?mode=daily');
    assert(r.data.done === true && r.data.reason === 'new_limit', '新题额度用完时明确返回 new_limit');

    // ── 保底专练 ──
    r = await request('/api/session/next?mode=pass');
    assert(!r.data.done && r.data.question.freq === 1 && r.data.question.mode === 'pass', '保底专练只出高频题');
    q = r.data.question;
    src = qById.get(q.id);
    ar = await request('/api/attempt', {
      method: 'POST',
      body: { questionId: q.id, ...answerBody(src), confidence: 'sure', mode: 'pass', elapsedMs: 600 },
    });
    assert(ar.data.correct === true, '保底专练判题正确');

    // ── 弱项专练 ──
    r = await request('/api/session/next?mode=weak');
    assert(!r.data.done && r.data.question.mode === 'weak', '弱项专练能出题');

    // ── 错题回炉 ──
    r = await request('/api/session/next?mode=mistakes');
    assert(!r.data.done && r.data.question.id === wrongId, '错题回炉出到刚错的题');
    src = qById.get(r.data.question.id);
    ar = await request('/api/attempt', {
      method: 'POST',
      body: { questionId: wrongId, ...answerBody(src), confidence: 'sure', mode: 'mistakes', elapsedMs: 700 },
    });
    assert(ar.data.correct === true, '错题重做答对');
    r = await request('/api/mistakes');
    assert(!r.data.mistakes.some((m) => m.id === wrongId), '做对后移出错题本');

    // ── 统计 ──
    r = await request('/api/stats');
    assert(r.data.daily.length === 14 && r.data.confidence.length === 3 && r.data.topics.length === 5, '统计接口结构正确');
    assert(r.data.totals.attempts === 22, '累计答题数正确（10 + 10 + 1 + 1）');
    assert(r.data.topics.every((t) => t.mastery >= 0 && t.mastery <= 100), '掌握度都在 0–100 之间');

    // ── 设置 ──
    r = await request('/api/settings', {
      method: 'PUT',
      body: { dailyNew: 12, dailyReview: 30, examDate: '2026-12-30' },
    });
    assert(r.status === 200 && r.data.user.dailyNew === 12 && r.data.user.dailyReview === 30 && r.data.user.examDate === '2026-12-30', '设置保存成功');
    r = await request('/api/settings', { method: 'PUT', body: { dailyNew: 0 } });
    assert(r.status === 400, '非法设置被拒绝');
    r = await request('/api/session/next?mode=daily');
    assert(!r.data.done && r.data.question.isNew === true, '提高每日上限后可以继续学新题');

    // ── 登录态 ──
    await request('/api/logout', { method: 'POST' });
    r = await request('/api/me');
    assert(r.status === 401, '退出后会话失效');
    r = await request('/api/login', { method: 'POST', auth: false, body: { username, password: 'wrongpass' } });
    assert(r.status === 401, '错误密码被拒绝');
    r = await request('/api/login', { method: 'POST', auth: false, body: { username, password: 'test1234' } });
    assert(r.status === 200 && r.data.user.username === username, '重新登录成功');
    r = await request('/api/me');
    assert(r.status === 200 && r.data.overview.totalAttempts === 22, '重新登录后进度还在');

    // ── 切换备考科目：德法（进度完全隔离 + 多选题判题）──
    r = await request('/api/settings', { method: 'PUT', body: { subject: 'defa' } });
    assert(r.status === 200 && r.data.user.subject === 'defa', '切换到备考德法');
    r = await request('/api/me');
    assert(r.data.user.subject === 'defa' && r.data.subject.id === 'defa', '/api/me 返回当前科目为德法');
    assert(r.data.topics.length === 7, '德法共 7 个章节');
    assert(r.data.overview.totalAttempts === 0 && r.data.overview.today.newDone === 0, '切到德法后高数进度不掺进来');
    assert(r.data.overview.mustTotal === QUESTIONS.filter((q) => q.subject === 'defa').length, '德法重点题数量正确');
    const mathSummary = r.data.subjects.find((s) => s.id === 'math');
    assert(mathSummary.mastery > 0, '高数的掌握度仍在（科目小结里可见）');
    assert(r.data.user.examDate === null && r.data.overview.daysToExam === null, '德法考试日期初始为空（不沿用高数的 2026-12-30）');
    assert(mathSummary.examDate === '2026-12-30', '高数的考试日期仍保留在科目小结里');
    r = await request('/api/settings', { method: 'PUT', body: { examDate: '2026-12-28' } });
    assert(r.status === 200 && r.data.user.examDate === '2026-12-28', '给德法单独设置考试日期');
    r = await request('/api/me');
    assert(r.data.user.examDate === '2026-12-28' && r.data.overview.daysToExam !== null, '德法按自己的考试日期倒计时');
    assert(r.data.subjects.find((s) => s.id === 'math').examDate === '2026-12-30', '设置德法日期不影响高数日期');
    assert(r.data.subjects.find((s) => s.id === 'defa').examDate === '2026-12-28', '德法科目小结带自己的考试日期');

    r = await request('/api/session/next?mode=daily');
    assert(!r.data.done && r.data.question.id.startsWith('df-'), '德法出题只会出德法题库');
    assert(!('answer' in r.data.question) && !('explanation' in r.data.question), '德法题目不泄露答案');

    const multiQ = QUESTIONS.find((q) => q.subject === 'defa' && q.kind === 'multi');
    const multiAnswer = multiQ.answer.split('').map((c) => c.charCodeAt(0) - 65);
    r = await request('/api/attempt', {
      method: 'POST',
      body: { questionId: multiQ.id, answer: multiAnswer, confidence: 'sure', mode: 'daily', elapsedMs: 300 },
    });
    assert(r.status === 200 && r.data.correct === true, '多选题选对判为正确');
    assert(Array.isArray(r.data.correctIndexes) && !('correctAnswer' in r.data && r.data.correctAnswer === undefined), '多选题返回正确选项信息');
    assert(typeof r.data.explanation === 'string' && r.data.explanation.length > 0, '德法题提交后返回解析');
    r = await request('/api/attempt', {
      method: 'POST',
      body: { questionId: multiQ.id, answer: [multiAnswer[0]], confidence: 'sure', mode: 'daily', elapsedMs: 300 },
    });
    assert(r.status === 200 && r.data.correct === false, '多选题漏选判为错误');
    r = await request('/api/attempt', {
      method: 'POST',
      body: { questionId: multiQ.id, answer: [], confidence: 'sure', mode: 'daily', elapsedMs: 300 },
    });
    assert(r.status === 400, '多选题空答案被拒绝');

    r = await request('/api/stats');
    assert(r.data.subject === 'defa' && r.data.topics.length === 7 && r.data.totals.attempts === 2, '德法统计只算德法答题');
    r = await request('/api/mistakes');
    assert(r.data.mistakes.some((m) => m.id === multiQ.id), '德法错题本只收德法错题');
    assert(r.data.mistakes.every((m) => m.id.startsWith('df-')), '错题本不混入高数题');

    r = await request('/api/settings', { method: 'PUT', body: { subject: 'math' } });
    assert(r.status === 200 && r.data.user.subject === 'math', '切回备考高数');
    assert(r.data.user.examDate === '2026-12-30', '切回高数后考试日期显示回高数自己的');
    r = await request('/api/me');
    assert(r.data.user.examDate === '2026-12-30' && r.data.overview.daysToExam !== null, '高数按自己的考试日期倒计时');
    assert(r.data.subjects.find((s) => s.id === 'defa').examDate === '2026-12-28', '德法考试日期仍保留');
    assert(r.data.overview.totalAttempts === 22, '切回高数后高数进度原样保留');
    assert(r.data.overview.today.newDone === 10, '今日高数计划计数没被德法影响');
    r = await request('/api/mistakes');
    assert(r.data.mistakes.every((m) => !m.id.startsWith('df-')), '高数错题本不混入德法题');
    r = await request('/api/settings', { method: 'PUT', body: { subject: 'no-such-subject' } });
    assert(r.status === 400, '不存在的科目被拒绝');

    // ── 解答题（复习题里的证明/大题，看步骤自评）──
    const nonEssayReviewIds = QUESTIONS.filter((q) => q.subject === 'math' && q.freq === 1 && q.kind !== 'essay').map((q) => q.id);
    r = await request('/api/session/next?mode=pass&exclude=' + encodeURIComponent(nonEssayReviewIds.join(',')));
    assert(!r.data.done && r.data.question.kind === 'essay', '保底专练能出到解答题');
    assert(typeof r.data.question.answer === 'string' && r.data.question.answer.length > 0 && typeof r.data.question.explanation === 'string' && r.data.question.explanation.length > 0, '解答题下发题目时附带参考答案与步骤');
    r = await request('/api/attempt', { method: 'POST', body: { questionId: 'rvw-der-05', selfCorrect: true, answer: '1', confidence: 'unsure', mode: 'pass', elapsedMs: 100 } });
    assert(r.status === 200 && r.data.correct === true && r.data.explanation.length > 0 && r.data.correctAnswer.length > 0, '解答题“我会做”判对并返回步骤');
    r = await request('/api/attempt', { method: 'POST', body: { questionId: 'rvw-der-05', selfCorrect: false, answer: '0', confidence: 'unsure', mode: 'pass', elapsedMs: 100 } });
    assert(r.status === 200 && r.data.correct === false && r.data.nextDueLabel === '10 分钟后', '解答题“没做出来”判错并 10 分钟后回炉');
    r = await request('/api/attempt', { method: 'POST', body: { questionId: 'rvw-der-05', mode: 'pass' } });
    assert(r.status === 400, '解答题未自评被拒绝');
    r = await request('/api/mistakes');
    assert(r.data.mistakes.some((m) => m.id === 'rvw-der-05'), '解答题自评“没做出来”进入错题本');

    // ── 注销账户（含数据清理）──
    await request('/api/logout', { method: 'POST' });
    const goneName = 'gone_' + Date.now().toString(36);
    r = await request('/api/register', { method: 'POST', auth: false, body: { username: goneName, password: 'test1234' } });
    assert(r.status === 200, '准备注销测试账号');

    // ── 摸底进度持久化 + 手动重新开始摸底 ──
    r = await request('/api/me');
    assert(r.data.overview.diagnostic && r.data.overview.diagnostic.answered === 0 && r.data.overview.diagnostic.total === 0, '新账号摸底进度为 0');
    r = await request('/api/session/next?mode=diagnostic');
    const diagFirst = r.data.question;
    assert(diagFirst && diagFirst.mode === 'diagnostic', '开始摸底拿到第一题');
    const dfirstSrc = qById.get(diagFirst.id);
    await request('/api/attempt', {
      method: 'POST',
      body: { questionId: diagFirst.id, ...answerBody(dfirstSrc), confidence: 'sure', mode: 'diagnostic', elapsedMs: 100 },
    });
    r = await request('/api/me');
    assert(r.data.overview.diagnostic.answered === 1 && r.data.overview.diagnostic.total === 10 && r.data.overview.diagnostic.inProgress === true, '摸底进度保存为 1/10');
    assert(r.data.user.diagnosticDone === false, '摸底没做完时不会被标成已完成');
    r = await request('/api/session/next?mode=diagnostic');
    const diagSecondId = r.data.question && r.data.question.id;
    assert(diagSecondId && diagSecondId !== diagFirst.id, '继续摸底出下一题');
    // 模拟手机熄屏/被大退后重新打开：不带 exclude、不给任何前端状态，直接继续
    r = await request('/api/session/next?mode=diagnostic');
    assert(r.data.question && r.data.question.id === diagSecondId, '重新打开后接着当前没做完的那道题继续');
    r = await request('/api/diagnostic/restart', { method: 'POST' });
    assert(r.status === 200 && r.data.ok === true, '用户可以选择重新开始摸底');
    r = await request('/api/me');
    assert(r.data.overview.diagnostic.answered === 0 && r.data.overview.diagnostic.total === 0 && !r.data.overview.diagnostic.inProgress, '重新开始后摸底进度清零');
    r = await request('/api/session/next?mode=diagnostic');
    assert(r.status === 200 && r.data.question && r.data.question.mode === 'diagnostic', '重新摸底重新出题');
    r = await request('/api/me');
    assert(r.data.overview.totalAttempts === 1, '注销前账号有答题记录');
    r = await request('/api/account/delete', { method: 'POST', body: { password: 'wrongpass' } });
    assert(r.status === 403, '注销时密码错误被拒绝');
    r = await request('/api/me');
    assert(r.status === 200, '密码错误时账号还在');
    r = await request('/api/account/delete', { method: 'POST', body: { password: 'test1234' } });
    assert(r.status === 200 && r.data.ok === true, '注销账户成功');
    r = await request('/api/me');
    assert(r.status === 401, '注销后会话失效');
    r = await request('/api/login', { method: 'POST', auth: false, body: { username: goneName, password: 'test1234' } });
    assert(r.status === 401, '注销后旧账号无法登录');
    r = await request('/api/register', { method: 'POST', auth: false, body: { username: goneName, password: 'test1234' } });
    assert(r.status === 200, '注销后用户名可以重新注册');
    r = await request('/api/me');
    assert(r.status === 200 && r.data.overview.totalAttempts === 0, '注销把答题记录一起清掉了');

    console.log(`\n全部 ${passed} 项通过 ✅`);
  } finally {
    child.kill();
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
})().catch((err) => {
  console.error('\n测试失败：' + err.message);
  process.exitCode = 1;
});
