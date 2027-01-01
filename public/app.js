'use strict';

/* ────────────────────────────────────────────────
   小黄备考 · 前端（零依赖，单页应用）
   ──────────────────────────────────────────────── */

const state = {
  me: null,
  view: 'dashboard',
  authTab: 'login',
  practice: null,
  mistakes: null,
  stats: null,
  network: null,
  accountDeleteOpen: false,
};

const CONF_LABEL = { sure: '确定', unsure: '不太确定', guess: '蒙的' };

function readSavedConfidence() {
  try {
    const v = localStorage.getItem('gs_last_confidence');
    return ['sure', 'unsure', 'guess'].includes(v) ? v : null;
  } catch { return null; }
}

function saveConfidence(c) {
  try { localStorage.setItem('gs_last_confidence', c); } catch { /* ignore */ }
}
const MODE_LABEL = {
  daily: '今日刷题',
  weak: '弱项专练',
  mistakes: '错题重做',
  diagnostic: '摸底测验',
  pass: '保底专练',
};
const MODE_CAP = { daily: Infinity, weak: 8, mistakes: 10, diagnostic: 12, pass: 10 };
const REASON_TEXT = {
  review_limit: '今天的复习额度用完了，先消化一下，明天到期题会变少。',
  new_limit: '今天的新题额度用完了，先把学会的复习稳。',
  all_done: '题库里的题已经全部练过一轮了。',
  nothing_due: '暂时没有到期要复习的题，可以先学点新题。',
  no_candidates: '这个模式下暂时没有可以练的题了。',
  no_mistakes: '错题本是空的，太强了。',
  done: '这一轮完成了。',
};
const LETTERS = 'ABCD';

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

/** 高数题目/解析用 KaTeX 排成教材样式；德法保持普通文字 */
function mathText(s) {
  if (state.me && state.me.user && state.me.user.subject === 'math' && window.MathFmt) {
    return window.MathFmt.renderText(String(s ?? ''));
  }
  return esc(s);
}

async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch(path, {
    method,
    credentials: 'same-origin',
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  let data = null;
  try { data = await res.json(); } catch { /* ignore */ }
  if (!res.ok) {
    const err = new Error((data && data.error) || '请求失败，稍后再试');
    err.status = res.status;
    throw err;
  }
  return data;
}

let toastTimer = null;
function toast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2200);
}

function clampPct(n) {
  return Math.max(0, Math.min(100, Number(n) || 0));
}

async function refreshMe() {
  try {
    state.me = await api('/api/me');
    return true;
  } catch (err) {
    if (err.status === 401) {
      state.me = null;
      return false;
    }
    throw err;
  }
}

async function loadNetwork() {
  try {
    state.network = await api('/api/network');
  } catch {
    // 拿不到网络信息不影响正常使用
  }
}

async function copyText(text) {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch { /* 走降级方案 */ }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.top = '-1000px';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    ta.setSelectionRange(0, text.length);
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}

/* ── 外壳与导航 ─────────────────────────────────── */

function navItem(view, label, extra = '') {
  const active = state.view === view ? ' active' : '';
  return `<button class="nav-btn${active}" data-action="nav" data-view="${view}" ${extra}>${label}</button>`;
}

function subjectTabsHTML() {
  const me = state.me;
  if (!me || !Array.isArray(me.subjects) || me.subjects.length < 2) return '';
  const cur = me.user.subject;
  return `<div class="subject-tabs" role="group" aria-label="选择备考科目">${me.subjects.map((s) => `
    <button class="subject-tab${s.id === cur ? ' active' : ''}" data-action="switch-subject" data-subject="${esc(s.id)}" aria-pressed="${s.id === cur}">${esc(s.label)}</button>`).join('')}
  </div>`;
}

function shellHTML() {
  const me = state.me;
  const practiceActive = state.view === 'practice' ? ' active' : '';
  return `
  <header class="topbar">
    <div class="brand">
      <span class="brand-logo">🐳</span>
      <span class="brand-text"><b>小黄备考</b><small>期末保底刷题</small></span>
    </div>
    <nav class="nav">
      ${navItem('dashboard', '今日')}
      <button class="nav-btn${practiceActive}" data-action="practice" data-mode="daily">刷题</button>
      ${navItem('mistakes', '错题本')}
      ${navItem('stats', '统计')}
      ${navItem('settings', '设置')}
    </nav>
    ${subjectTabsHTML()}
    <div class="user-chip">
      <span class="avatar">${esc((me.user.username || '?').slice(0, 1))}</span>
      <span class="user-name">${esc(me.user.username)}</span>
    </div>
  </header>
  <main id="view" class="view"></main>
  <footer class="foot">刷题数据跟着账号走 · 手机电脑进度同步 · 小黄备考<br><span class="foot-maker">制作人：虎鲸HA</span></footer>`;
}

function renderShell() {
  document.getElementById('app').innerHTML = shellHTML();
}

function renderAuth() {
  document.getElementById('app').innerHTML = authHTML();
}

function goView(view) {
  state.view = view;
  if (view !== 'settings') state.accountDeleteOpen = false;
  if (view === 'stats') state.stats = null;
  if (view === 'mistakes') state.mistakes = null;
  renderShell();
  renderView();
  if (view === 'settings' && !state.network) {
    loadNetwork().then(() => {
      if (state.view === 'settings') renderView();
    });
  }
  if (view === 'dashboard') {
    refreshMe().then((ok) => {
      if (!ok) { renderAuth(); return; }
      if (state.view === 'dashboard') renderView();
    }).catch(() => {});
  } else if (view === 'stats') {
    loadStats();
  } else if (view === 'mistakes') {
    loadMistakes();
  }
}

function renderView() {
  const view = document.getElementById('view');
  if (!view) return;
  let html = '';
  if (state.view === 'dashboard') html = viewDashboard();
  else if (state.view === 'practice') html = viewPractice();
  else if (state.view === 'mistakes') html = viewMistakes();
  else if (state.view === 'stats') html = viewStats();
  else if (state.view === 'settings') html = viewSettings();
  view.innerHTML = html;
}

/* ── 登录/注册 ─────────────────────────────────── */

function authHTML() {
  const tab = state.authTab || 'login';
  return `
  <div class="auth-page">
    <div class="card auth-card">
      <div class="auth-brand">
        <div class="logo">🐳</div>
        <div>
          <h1>小黄备考</h1>
          <p>期末保底 · 高数 / 德法</p>
        </div>
      </div>
      <div class="auth-tabs">
        <button class="auth-tab ${tab === 'login' ? 'active' : ''}" data-action="auth-tab" data-tab="login">登录</button>
        <button class="auth-tab ${tab === 'register' ? 'active' : ''}" data-action="auth-tab" data-tab="register">注册</button>
      </div>
      <form id="authForm" class="form">
        <label class="field">
          <span>用户名</span>
          <input name="username" autocomplete="username" maxlength="20" placeholder="2–20 位：中文 / 字母 / 数字 / 下划线" required>
        </label>
        <label class="field">
          <span>密码</span>
          <input name="password" type="password" autocomplete="${tab === 'login' ? 'current-password' : 'new-password'}" maxlength="64" placeholder="至少 6 位" required>
        </label>
        ${tab === 'register' ? `
        <label class="field">
          <span>确认密码</span>
          <input name="password2" type="password" autocomplete="new-password" maxlength="64" placeholder="再输一遍" required>
        </label>` : ''}
        <div class="form-error" id="authError"></div>
        <button class="btn primary block" type="submit">${tab === 'login' ? '登录' : '注册并开始'}</button>
      </form>
      <ul class="auth-points">
        <li>登录后可选「备考高数」或「备考德法」</li>
        <li>两个科目的进度、错题本、统计完全分开</li>
        <li>考试日期登录后在设置里按科目填，不填也行</li>
        <li>高频必考题优先，间隔重复 + 错题回炉</li>
      </ul>
    </div>
    <p class="auth-foot">大学期末备考 · 高数 / 德法 · 制作人：虎鲸HA</p>
    ${state.network && state.network.urls && state.network.urls.length
      ? `<p class="auth-foot lan-hint">手机连同一个 Wi-Fi，输入 <code>${esc(state.network.urls[0])}</code> 也能打开</p>`
      : ''}
  </div>`;
}

async function handleAuthSubmit(e) {
  e.preventDefault();
  const form = e.target;
  const fd = new FormData(form);
  const tab = state.authTab || 'login';
  const errEl = document.getElementById('authError');
  const username = String(fd.get('username') || '').trim();
  const password = String(fd.get('password') || '');
  if (errEl) errEl.textContent = '';
  try {
    if (tab === 'register') {
      if (password !== String(fd.get('password2') || '')) {
        if (errEl) errEl.textContent = '两次输入的密码不一样';
        return;
      }
      await api('/api/register', { method: 'POST', body: { username, password } });
    } else {
      await api('/api/login', { method: 'POST', body: { username, password } });
    }
    const ok = await refreshMe();
    if (!ok) throw new Error('登录状态没保存上，再试一次');
    state.view = 'dashboard';
    state.accountDeleteOpen = false;
    renderShell();
    renderView();
  } catch (err) {
    if (errEl) errEl.textContent = err.message || '出错了';
  }
}

async function doLogout() {
  try { await api('/api/logout', { method: 'POST' }); } catch { /* ignore */ }
  state.me = null;
  state.practice = null;
  state.accountDeleteOpen = false;
  state.view = 'dashboard';
  state.authTab = 'login';
  renderAuth();
}

/* ── 首页 ──────────────────────────────────────── */

function progressPct(done, total) {
  return total > 0 ? clampPct((done / total) * 100) : 0;
}

function viewDashboard() {
  const me = state.me;
  if (!me) return '';
  const { user, overview: o, topics } = me;
  const subj = me.subject;
  const t = o.today;
  const now = new Date();
  const week = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][now.getDay()];
  const dateLabel = `${now.getMonth() + 1}月${now.getDate()}日`;
  const hour = now.getHours();
  const greet = hour < 11 ? '早上好' : hour < 14 ? '中午好' : hour < 18 ? '下午好' : '晚上好';

  let examText;
  if (o.daysToExam === null) examText = '还没设置本科目的考试日期';
  else if (o.daysToExam > 0) examText = `距离期末考试还有 <b>${o.daysToExam}</b> 天`;
  else if (o.daysToExam === 0) examText = '<b>今天就是期末考试</b>，稳住';
  else examText = `考试日期已经过去 ${-o.daysToExam} 天（可以去设置里改）`;

  const totalQ = topics.reduce((s, x) => s + x.total, 0);
  const seenQ = topics.reduce((s, x) => s + x.seen, 0);
  const quotaUsed = t.newLeft + t.reviewLeft === 0;

  const dg = o.diagnostic || { answered: 0, total: 0, inProgress: false };
  const diagBanner = !user.diagnosticDone ? (dg.inProgress ? `
    <section class="card diag-banner">
      <div>
        <h3>摸底做到一半（已做 ${dg.answered}/${dg.total} 题）</h3>
        <p class="muted">进度已经帮你存好了，点击“继续摸底”会接着上次那道题做；想重来也可以自己选“重新开始摸底”。</p>
      </div>
      <div class="diag-actions">
        <button class="btn primary" data-action="practice" data-mode="diagnostic">继续摸底</button>
        <button class="btn ghost" data-action="restart-diagnostic">重新开始摸底</button>
      </div>
    </section>` : `
    <section class="card diag-banner">
      <div>
        <h3>先花几分钟摸底</h3>
        <p class="muted">高数每章抽 2 道老师复习题，德法抽对应科目重点题；测完直接按你的水平安排复习（不占今日新题额度）。中途熄屏/退出也不用怕，进度会自动保存。</p>
      </div>
      <div class="diag-actions">
        <button class="btn primary" data-action="practice" data-mode="diagnostic">开始摸底</button>
        <button class="btn ghost" data-action="skip-diagnostic">先跳过</button>
      </div>
    </section>`) : '';

  const topicRows = topics.map((x) => `
    <div class="topic-row">
      <div class="topic-head">
        <span class="topic-name">${esc(x.name)}</span>
        <span class="topic-meta">已练 ${x.seen}/${x.total} · 高频 ${x.mustSeen}/${x.mustTotal} · 待复习 ${x.due}</span>
        <b class="topic-pct">${x.mastery}%</b>
      </div>
      <div class="bar"><i style="width:${clampPct(x.mastery)}%"></i></div>
    </div>`).join('');

  return `
  ${diagBanner}
  <section class="card hero">
    <div class="hero-text">
      <p class="eyebrow">${dateLabel} · ${week}</p>
      <h1>${greet}，${esc(user.username)}</h1>
      <p class="hero-sub"><span class="subject-badge">${esc(subj ? subj.label : '')}</span> ${examText} · 连续打卡 <b>${o.streak}</b> 天</p>
      <div class="chips">
        <span class="chip">已练 ${seenQ}/${totalQ} 题</span>
        <span class="chip must-chip">高频保底 ${o.mustMastery}%（${o.mustSeen}/${o.mustTotal}）</span>
        <span class="chip">错题本 ${o.mistakesCount} 题</span>
        <span class="chip">累计正确率 ${o.accuracy}%</span>
      </div>
    </div>
    <div class="ring" style="--p:${clampPct(o.totalMastery)}">
      <div class="ring-inner"><b>${o.totalMastery}%</b><span>总掌握度</span></div>
    </div>
  </section>

  <div class="grid-2">
    <section class="card plan-card">
      <div class="card-head"><h2>今日计划</h2><span class="muted">先复习，再学新题</span></div>
      <div class="plan-row">
        <div class="plan-label"><span>到期复习</span><span class="muted">今日已做 ${t.reviewDone} / ${user.dailyReview}</span></div>
        <div class="plan-num">${t.reviewDone}<small> / ${user.dailyReview}</small></div>
        <div class="bar"><i style="width:${progressPct(t.reviewDone, user.dailyReview)}%"></i></div>
      </div>
      <div class="plan-row">
        <div class="plan-label"><span>新题</span><span class="muted">今日已做 ${t.newDone} / ${user.dailyNew}</span></div>
        <div class="plan-num">${t.newDone}<small> / ${user.dailyNew}</small></div>
        <div class="bar"><i style="width:${progressPct(t.newDone, user.dailyNew)}%"></i></div>
      </div>
      <p class="plan-note">到期要复习的共 <b>${o.dueCount}</b> 道 · 题库里还没学的新题 <b>${o.newAvailable}</b> 道${quotaUsed ? ' · 今日额度已用完' : ''}</p>
      <div class="plan-actions">
        <button class="btn primary" data-action="practice" data-mode="daily">开始今日刷题</button>
        <button class="btn ghost" data-action="practice" data-mode="weak">弱项专练</button>
      </div>
    </section>

    <section class="card must-card">
      <div class="card-head"><h2>保底进度</h2><span class="tag must">最常考</span></div>
      <div class="must-pct">${o.mustMastery}<small>%</small></div>
      <p class="muted">高频必考题已接触 <b>${o.mustSeen}/${o.mustTotal}</b> 道。先把这些练到答对又记得住，该拿的分就能稳住。</p>
      <div class="bar big"><i style="width:${clampPct(o.mustMastery)}%"></i></div>
      <ul class="must-list">
        <li>高频题优先出题，之后再上进阶题</li>
        <li>答错 10 分钟后回炉，并自动进错题本</li>
        <li>答对后按 1 → 3 → 7 天间隔复习</li>
      </ul>
      <button class="btn primary block" data-action="practice" data-mode="pass">只刷高频必考题</button>
    </section>
  </div>

  <section class="card">
    <div class="card-head"><h2>知识点掌握</h2><span class="muted">掌握度 = 题目掌握 + 是否临近遗忘</span></div>
    <div class="topic-list">${topicRows}</div>
  </section>

  <section class="card tips-card">
    <h2>为什么这样刷更高效</h2>
    <div class="tips-grid">
      <div><b>间隔重复</b><p>答对后间隔 1 → 3 → 7 天再复习，答错 10 分钟后重现，正好在快忘的时候捡回来。</p></div>
      <div><b>高频优先</b><p>先刷最常考的基础题型，熟练了再上进阶题；时间不够时优先保住会考的分。</p></div>
      <div><b>交错练习</b><p>不同知识点轮着出题，避免“单章都会、混在一起就不会”。</p></div>
      <div><b>自信度校准</b><p>每题标记“确定 / 不太确定 / 蒙的”；自认为确定却做错的题会被降盒重练。</p></div>
    </div>
  </section>`;
}

/* ── 刷题 ──────────────────────────────────────── */

/** 换题时保留滚动位置：等页面重新渲染后，在下一帧恢复 */
function restoreScroll(y) {
  if (typeof y !== 'number') return;
  requestAnimationFrame(() => {
    window.scrollTo(0, y);
    requestAnimationFrame(() => window.scrollTo(0, y));
  });
}

function startPractice(mode) {
  state.view = 'practice';
  state.practice = {
    mode,
    question: null,
    selected: null,
    confidence: readSavedConfidence() || 'unsure',
    fillValue: '',
    showSolution: false,
    feedback: null,
    answered: 0,
    correct: 0,
    exclude: [],
    lastTopic: null,
    qStart: Date.now(),
    questionScrollY: null,
    done: false,
    finishing: false,
    reason: null,
    error: null,
    loading: true,
  };
  renderShell();
  renderView();
  window.scrollTo(0, 0);
  loadNext();
}

async function loadNext() {
  const p = state.practice;
  if (!p || p.done) return;
  // 从上一题跳到下一题时，恢复“做题时”的滚动位置（提交那一刻记下的，第一题/出错重试时不保留）
  const keepScroll = p.question ? (typeof p.questionScrollY === 'number' ? p.questionScrollY : window.scrollY) : null;
  p.loading = true;
  p.question = null;
  p.feedback = null;
  p.selected = null;
  p.fillValue = '';
  p.showSolution = false;
  // 自信度沿用上一题的选择（不重置回“不太确定”）
  p.error = null;
  renderView();
  restoreScroll(keepScroll);
  try {
    const params = new URLSearchParams({ mode: p.mode });
    if (p.exclude.length) params.set('exclude', p.exclude.join(','));
    if (p.lastTopic) params.set('lastTopic', p.lastTopic);
    const data = await api('/api/session/next?' + params.toString());
    if (state.practice !== p) return;
    p.loading = false;
    if (data.done) {
      p.reason = data.reason || 'done';
      finishPractice();
      return;
    }
    p.question = data.question;
    p.questionScrollY = null;
    if (p.question.kind === 'multi') p.selected = [];
    p.qStart = Date.now();
    renderView();
    restoreScroll(keepScroll);
    if (p.question.kind === 'fill') {
      const input = document.getElementById('fillInput');
      if (input) input.focus();
    }
  } catch (err) {
    if (state.practice !== p) return;
    p.loading = false;
    if (err.status === 401) { handleUnauthorized(); return; }
    p.error = err.message || '加载题目失败';
    renderView();
  }
}

async function finishPractice() {
  const p = state.practice;
  if (!p) return;
  if (p.finishing) return;
  p.finishing = true;
  p.done = true;
  p.question = null;
  p.feedback = null;
  renderView();
  window.scrollTo(0, 0);
  try {
    if (p.mode === 'diagnostic') await api('/api/diagnostic/done', { method: 'POST' });
    await refreshMe();
  } catch { /* 摘要仍然可以看 */ }
  p.finishing = false;
  if (state.view === 'practice' && state.practice === p) renderView();
}

async function submitAnswer() {
  const p = state.practice;
  if (!p || !p.question || p.feedback || p.submitting) return;
  const q = p.question;
  let answer;
  if (q.kind === 'choice') {
    if (p.selected == null) { toast('先选一个答案'); return; }
    answer = p.selected;
  } else if (q.kind === 'multi') {
    if (!Array.isArray(p.selected) || !p.selected.length) { toast('先选出你的答案（可以多选）'); return; }
    answer = [...p.selected].sort((a, b) => a - b);
  } else {
    const el = document.getElementById('fillInput');
    if (el) p.fillValue = el.value;
    answer = String(p.fillValue || '').trim();
    if (!answer) { toast('先填上你的答案'); return; }
  }
  // 记下做题时看题的滚动位置，下一题沿用，不用重新往下翻
  p.questionScrollY = window.scrollY;
  p.submitting = true;
  try {
    const res = await api('/api/attempt', {
      method: 'POST',
      body: {
        questionId: q.id,
        answer,
        confidence: p.confidence,
        elapsedMs: Date.now() - p.qStart,
        mode: p.mode,
      },
    });
    if (state.practice !== p) return;
    p.feedback = res;
    p.answered += 1;
    if (res.correct) p.correct += 1;
    p.exclude.push(q.id);
    p.lastTopic = q.topicId;
    renderView();
  } catch (err) {
    if (err.status === 401) { handleUnauthorized(); return; }
    toast(err.message || '提交失败');
  } finally {
    p.submitting = false;
  }
}

async function submitEssay(selfCorrect) {
  const p = state.practice;
  if (!p || !p.question || p.feedback || p.submitting) return;
  const q = p.question;
  p.questionScrollY = window.scrollY;
  p.submitting = true;
  try {
    const res = await api('/api/attempt', {
      method: 'POST',
      body: {
        questionId: q.id,
        selfCorrect: !!selfCorrect,
        answer: selfCorrect ? '1' : '0',
        confidence: 'unsure',
        elapsedMs: Date.now() - p.qStart,
        mode: p.mode,
      },
    });
    if (state.practice !== p) return;
    p.feedback = res;
    p.answered += 1;
    if (res.correct) p.correct += 1;
    p.exclude.push(q.id);
    p.lastTopic = q.topicId;
    renderView();
  } catch (err) {
    if (err.status === 401) { handleUnauthorized(); return; }
    toast(err.message || '提交失败');
  } finally {
    p.submitting = false;
  }
}

function nextQuestion() {
  const p = state.practice;
  if (!p) return;
  if (p.answered >= MODE_CAP[p.mode]) {
    p.reason = 'done';
    finishPractice();
    return;
  }
  loadNext();
}

function exitPractice() {
  state.practice = null;
  state.view = 'dashboard';
  renderShell();
  renderView();
  refreshMe().then((ok) => {
    if (!ok) { renderAuth(); return; }
    if (state.view === 'dashboard') renderView();
  }).catch(() => {});
}

function renderQuestionBody(p, q) {
  const fb = p.feedback;
  if (q.kind === 'essay') {
    if (!p.showSolution && !fb) {
      return `<div class="essay-wrap">
        <p class="muted small">建议先在纸上完整写一遍思路，再查看解析对照自评。</p>
        <button class="btn ghost block" type="button" data-action="show-solution">查看解析与步骤</button>
      </div>`;
    }
    return `<div class="essay-solution">
        <b>参考答案与主要步骤</b>
        ${q.answer ? `<p><b>结果：</b>${mathText(q.answer)}</p>` : ''}
        <div class="essay-steps">${mathText(q.explanation || '')}</div>
      </div>
      ${!fb ? `<div class="self-grade-row">
        <button class="btn primary" type="button" data-action="self-grade" data-correct="1" ${p.submitting ? 'disabled' : ''}>我会做</button>
        <button class="btn ghost" type="button" data-action="self-grade" data-correct="0" ${p.submitting ? 'disabled' : ''}>没做出来</button>
      </div>` : ''}`;
  }
  if (q.kind === 'choice' || q.kind === 'multi') {
    const isMulti = q.kind === 'multi';
    const picked = isMulti ? (Array.isArray(p.selected) ? p.selected : []) : [p.selected];
    const yourPicks = fb && Array.isArray(fb.yourIndexes) ? fb.yourIndexes : picked;
    const correctPicks = fb && Array.isArray(fb.correctIndexes) ? fb.correctIndexes : [];
    return `<div class="options">${q.options.map((opt, i) => {
      let cls = 'option';
      if (fb) {
        const isCorrect = isMulti ? correctPicks.includes(i) : i === fb.correctIndex;
        const isYour = isMulti ? yourPicks.includes(i) : i === p.selected;
        if (isCorrect) cls += ' correct';
        else if (isYour) cls += ' wrong';
      } else if (picked.includes(i)) {
        cls += ' selected';
      }
      return `<button class="${cls}" data-action="select-option" data-index="${i}" ${fb ? 'disabled' : ''}>
        <span class="letter">${LETTERS[i] || i + 1}</span><span class="opt-text">${mathText(opt)}</span>
      </button>`;
    }).join('')}</div>`;
  }
  return `<div class="fill-wrap">
    <input id="fillInput" class="fill-input" autocomplete="off" spellcheck="false"
      data-input="fill" placeholder="输入答案，例如 -tan x、e^2、-1"
      value="${esc(p.fillValue || '')}" ${fb ? 'disabled' : ''}>
  </div>`;
}

function viewPractice() {
  const p = state.practice;
  if (!p) return '';
  if (p.done) return practiceSummaryHTML();
  if (p.error) {
    return `
    <div class="practice-bar">
      <button class="btn ghost small" data-action="exit-practice">← 退出</button>
      <span class="practice-mode">${MODE_LABEL[p.mode] || ''}</span>
    </div>
    <div class="card summary-card">
      <div class="summary-emoji">😵</div>
      <h2>题目没加载出来</h2>
      <p class="muted">${esc(p.error)}</p>
      <div class="summary-actions">
        <button class="btn primary" data-action="practice-retry">再试一次</button>
        <button class="btn ghost" data-action="exit-practice">返回首页</button>
      </div>
    </div>`;
  }
  if (p.loading || !p.question) {
    return `
    <div class="practice-bar">
      <button class="btn ghost small" data-action="exit-practice">← 退出</button>
      <span class="practice-mode">${MODE_LABEL[p.mode] || ''}</span>
    </div>
    <div class="card summary-card"><p class="muted">正在挑题…</p></div>`;
  }

  const q = p.question;
  const fb = p.feedback;
  const confBtns = ['sure', 'unsure', 'guess'].map((c) => `
    <button class="conf-btn ${p.confidence === c ? 'active' : ''}" data-action="select-conf" data-conf="${c}" ${fb ? 'disabled' : ''}>
      ${CONF_LABEL[c]}
    </button>`).join('');

  const feedbackHTML = fb ? (q.kind === 'essay' ? `
    <div class="feedback ${fb.correct ? 'ok' : 'bad'}">
      <div class="fb-title">${fb.correct ? '✓ 已标记为“我会做”' : '✗ 已标记为“没做出来”'}</div>
      <div class="fb-meta">
        下次复习：<b>${esc(fb.nextDueLabel)}</b>${fb.mastery != null ? ` · 本知识点掌握度 ${fb.mastery}%` : ''}
      </div>
      <div class="fb-actions">
        <button class="btn primary" data-action="next-question">下一题 →</button>
        <span class="kbd-hint">按 Enter 继续</span>
      </div>
    </div>` : `
    <div class="feedback ${fb.correct ? 'ok' : 'bad'}">
      <div class="fb-title">${fb.correct ? '✓ 答对了' : '✗ 答错了'}</div>
      <div class="fb-line">
        正确答案：<b>${q.kind === 'choice' ? `${LETTERS[fb.correctIndex]}. ` : ''}${mathText(fb.correctAnswer)}</b>
        ${!fb.correct ? `<span class="your-answer">你选的：${mathText(fb.yourAnswer || '—')}</span>` : ''}
      </div>
      ${fb.explanation ? `<div class="fb-expl"><b>解析</b><p>${mathText(fb.explanation)}</p></div>` : ''}
      <div class="fb-meta">
        下次复习：<b>${esc(fb.nextDueLabel)}</b>${fb.mastery != null ? ` · 本知识点掌握度 ${fb.mastery}%` : ''}
      </div>
      <div class="fb-actions">
        <button class="btn primary" data-action="next-question">下一题 →</button>
        <span class="kbd-hint">按 Enter 继续</span>
      </div>
    </div>`) : '';

  return `
  <div class="practice-bar">
    <button class="btn ghost small" data-action="exit-practice">← 退出</button>
    <span class="practice-mode">${MODE_LABEL[p.mode] || ''}</span>
    <span class="practice-count">第 ${p.feedback ? Math.max(1, p.answered) : p.answered + 1} 题${p.answered ? ` · 已对 ${p.correct}` : ''}</span>
  </div>
  <div class="card question-card">
    <div class="q-tags">
      <span class="tag topic">${esc(q.topicName)}</span>
      ${q.freq === 1 ? '<span class="tag must">高频必考</span>' : '<span class="tag adv">常考进阶</span>'}
      ${q.kind === 'multi' ? '<span class="tag ghost-tag">多选</span>' : ''}
      ${q.kind === 'essay' ? '<span class="tag ghost-tag">解答题</span>' : ''}
      <span class="tag ${q.isNew ? 'new' : 'due'}">${q.isNew ? '新题' : '复习'}</span>
      <span class="tag ghost-tag">难度 ${'★'.repeat(q.difficulty || 1)}</span>
    </div>
    <div class="q-stem">${mathText(q.stem)}</div>
    ${renderQuestionBody(p, q)}
    ${q.kind === 'essay' ? '' : `
    <div class="conf-wrap">
      <span class="conf-label">这题有把握吗？</span>
      <div class="conf-btns">${confBtns}</div>
    </div>
    ${!fb ? `<button class="btn primary block" data-action="submit-answer" ${p.submitting ? 'disabled' : ''}>${p.submitting ? '提交中…' : '提交答案'}</button>
    <p class="kbd-hint center">${q.kind === 'multi' ? '多选题：选出所有正确选项后按 Enter 提交' : '选择答案后按 Enter 提交'}</p>` : ''}`}
    ${feedbackHTML}
  </div>`;
}

function practiceSummaryHTML() {
  const p = state.practice;
  const title = {
    daily: '今日刷题完成', weak: '弱项专练完成', mistakes: '错题回炉完成',
    diagnostic: '摸底完成', pass: '保底专练完成',
  }[p.mode] || '本轮完成';
  const acc = p.answered ? Math.round((p.correct / p.answered) * 100) : 0;
  let reasonText = '';
  if (p.answered === 0) reasonText = REASON_TEXT[p.reason] || REASON_TEXT.done;
  else if (p.mode === 'diagnostic') reasonText = '已经按摸底结果排好复习计划，高频题会优先安排。';
  else reasonText = '这一轮刷完啦，明天记得回来复习到期题。';
  return `
  <div class="practice-bar">
    <button class="btn ghost small" data-action="exit-practice">← 返回首页</button>
    <span class="practice-mode">${MODE_LABEL[p.mode] || ''}</span>
  </div>
  <div class="card summary-card">
    <div class="summary-emoji">${p.mode === 'diagnostic' ? '🔍' : '🎉'}</div>
    <h2>${title}</h2>
    <p class="muted">${reasonText}</p>
    <div class="summary-stats">
      <div><b>${p.answered}</b><span>答题</span></div>
      <div><b>${p.correct}</b><span>答对</span></div>
      <div><b>${acc}%</b><span>正确率</span></div>
    </div>
    <div class="summary-actions">
      <button class="btn primary" data-action="exit-practice">返回首页</button>
      ${p.mode !== 'diagnostic' ? '<button class="btn ghost" data-action="restart-practice">再来一轮</button>' : ''}
    </div>
  </div>`;
}

/* ── 错题本 ────────────────────────────────────── */

async function loadMistakes() {
  try {
    const data = await api('/api/mistakes');
    state.mistakes = data.mistakes || [];
  } catch (err) {
    if (err.status === 401) { handleUnauthorized(); return; }
    state.mistakes = [];
    toast(err.message || '错题本加载失败');
  }
  if (state.view === 'mistakes') renderView();
}

function viewMistakes() {
  if (state.mistakes === null) return '<div class="card summary-card"><p class="muted">正在翻错题本…</p></div>';
  const list = state.mistakes;
  if (!list.length) {
    return `
    <div class="card summary-card">
      <div class="summary-emoji">📭</div>
      <h2>错题本是空的</h2>
      <p class="muted">刷题时答错的题会自动进来，过 10 分钟再回炉。</p>
      <div class="summary-actions"><button class="btn primary" data-action="practice" data-mode="daily">去刷今日题</button></div>
    </div>`;
  }
  const items = list.map((m) => {
    const correct = m.kind === 'choice' ? `${LETTERS[m.correctIndex] || ''}. ${m.correctAnswer}` : m.correctAnswer;
    return `
    <details class="mistake-item">
      <summary>
        <span class="tag topic">${esc(m.topicName)}</span>
        <span class="mistake-stem">${mathText(m.stem)}</span>
        <span class="mistake-arrow">▾</span>
      </summary>
      <div class="mistake-body">
        <div class="fb-line">正确答案：<b>${mathText(correct)}</b>${m.yourAnswer ? `<span class="your-answer">你上次答的：${mathText(m.yourAnswer)}</span>` : ''}</div>
        ${m.explanation ? `<div class="fb-expl"><b>解析</b><p>${mathText(m.explanation)}</p></div>` : ''}
        <div class="fb-meta">还错 ${m.lapses} 次 · 掌握盒 ${m.box}/4${m.confidence ? ` · 上次把握：${CONF_LABEL[m.confidence] || ''}` : ''}</div>
      </div>
    </details>`;
  }).join('');
  return `
  <div class="page-head">
    <div>
      <h1>错题本 <small>${list.length} 道</small></h1>
      <p class="muted">最近一次还做错的题；回炉做对就会从本子上消失。</p>
    </div>
    <button class="btn primary" data-action="practice" data-mode="mistakes">重做错题</button>
  </div>
  <div class="mistake-list">${items}</div>`;
}

/* ── 统计 ──────────────────────────────────────── */

async function loadStats() {
  try {
    state.stats = await api('/api/stats');
  } catch (err) {
    if (err.status === 401) { handleUnauthorized(); return; }
    toast(err.message || '统计加载失败');
  }
  if (state.view === 'stats') renderView();
}

function viewStats() {
  const s = state.stats;
  if (!s) return '<div class="card summary-card"><p class="muted">正在统计…</p></div>';
  const maxAttempts = Math.max(1, ...s.daily.map((d) => d.attempts));
  const chart = s.daily.map((d) => `
    <div class="chart-col" title="${d.day}：${d.attempts} 题，对 ${d.correct} 题">
      <div class="chart-bar-wrap"><div class="chart-bar" style="height:${d.attempts ? Math.max(4, Math.round((d.attempts / maxAttempts) * 100)) : 0}%"></div></div>
      <span class="chart-label">${d.day.slice(5).replace('-', '/')}</span>
    </div>`).join('');

  const total = s.totals.attempts;
  const acc = total ? Math.round((s.totals.correct / total) * 100) : 0;
  const confRows = s.confidence.map((c) => {
    const rate = c.total ? Math.round((c.correct / c.total) * 100) : 0;
    return `<div class="conf-row">
      <span class="conf-name">${CONF_LABEL[c.confidence]}</span>
      <span class="conf-bar"><i style="width:${progressPct(c.correct, c.total || 1)}%"></i></span>
      <span class="conf-meta">${c.correct}/${c.total} · ${rate}%</span>
    </div>`;
  }).join('');

  const sure = s.confidence.find((c) => c.confidence === 'sure');
  const sureWrong = sure ? sure.total - sure.correct : 0;
  const sureTotal = sure ? sure.total : 0;

  const topicRows = s.topics.map((t) => `
    <div class="topic-row">
      <div class="topic-head">
        <span class="topic-name">${esc(t.name)}</span>
        <span class="topic-meta">已练 ${t.seen}/${t.total} · 高频 ${t.mustSeen}/${t.mustTotal}</span>
        <b class="topic-pct">${t.mastery}%</b>
      </div>
      <div class="bar"><i style="width:${clampPct(t.mastery)}%"></i></div>
    </div>`).join('');

  return `
  <div class="page-head">
    <div>
      <h1>学习统计</h1>
      <p class="muted">总共刷了 ${total} 题，累计正确率 ${acc}%。</p>
    </div>
  </div>
  <div class="grid-2">
    <section class="card">
      <div class="card-head"><h2>近 14 天刷题量</h2><span class="muted">最高 ${maxAttempts} 题/天</span></div>
      <div class="chart">${chart}</div>
    </section>
    <section class="card">
      <div class="card-head"><h2>自信度校准</h2><span class="muted">选“确定”的题正确率</span></div>
      <div class="conf-rows">${confRows}</div>
      <p class="calib-note ${sureWrong > 0 ? 'warn' : ''}">
        ${sureTotal ? `你在“确定”的情况下答错了 <b>${sureWrong}</b> 道题。这类“假会”最危险，系统会把它们降盒后优先回炉。` : '多标记几次“确定/不太确定/蒙的”，这里就能看出你的自信和实际正确率差多少。'}
      </p>
    </section>
  </div>
  <section class="card">
    <div class="card-head"><h2>各知识点掌握度</h2><span class="muted">越低越该先补</span></div>
    <div class="topic-list">${topicRows}</div>
  </section>`;
}

/* ── 设置 ──────────────────────────────────────── */

function viewSettings() {
  const user = state.me.user;
  const subj = state.me.subject;
  const subjects = state.me.subjects || [];
  return `
  <div class="page-head">
    <div>
      <h1>设置</h1>
      <p class="muted">把考试日期和目标定下来，计划会更好排。</p>
    </div>
  </div>
  <section class="card">
    <div class="card-head"><h2>备考科目</h2><span class="muted">进度互不影响</span></div>
    <div class="subject-choices">
      ${subjects.map((s) => `
      <button class="subject-choice${s.id === user.subject ? ' active' : ''}" data-action="switch-subject" data-subject="${esc(s.id)}" aria-pressed="${s.id === user.subject}">
        <b>${esc(s.label)}</b>
        <span>${esc(s.name)}</span>
        <small>已练 ${s.seen}/${s.total} · 掌握度 ${s.mastery}%${s.examDate ? ` · 考试 ${esc(s.examDate.slice(5).replace('-', '/'))}` : ''}</small>
      </button>`).join('')}
    </div>
    <p class="muted small">高数和德法的刷题记录、错题本、统计、连续打卡都按科目分开算；切换后不会混在一起。</p>
  </section>
  <div class="grid-2">
    <section class="card">
      <h2>学习设置</h2>
      <form id="settingsForm" class="form">
        <label class="field">
          <span>期末考试日期 <em>当前：${esc(subj ? subj.label : '')}</em></span>
          <input type="date" name="examDate" value="${esc(user.examDate || '')}">
        </label>
        <div class="field-row">
          <label class="field">
            <span>每日新题上限</span>
            <input type="number" name="dailyNew" min="1" max="50" value="${user.dailyNew}">
          </label>
          <label class="field">
            <span>每日复习上限</span>
            <input type="number" name="dailyReview" min="1" max="100" value="${user.dailyReview}">
          </label>
        </div>
        <p class="muted small">高数和德法的考试日期分开记；切换科目后这里显示对应科目的日期。</p>
        <div class="form-msg" id="settingsMsg"></div>
        <button class="btn primary" type="submit">保存设置</button>
      </form>
      <div class="rediagnostic-box">
        <p class="muted small">摸底进度会自动保存，中途退出不用重来；想重新摸底可以在这里清空当前科目的摸底进度重做（不删除已做过的答题记录）。</p>
        <button class="btn ghost small" type="button" data-action="restart-diagnostic">重新摸底测试</button>
      </div>
    </section>
    <section class="card">
      <h2>账号</h2>
      <div class="account-box">
        <div><b>${esc(user.username)}</b><span class="muted">当前账号</span></div>
        <button class="btn ghost" data-action="logout">退出登录</button>
      </div>
      <p class="muted small">刷题记录会跟着账号走，下一次登录还能接着学。</p>
      <div class="scope-box">
        <b>当前题库范围 · ${esc(subj ? subj.label : '')}</b>
        <p>${esc(subj ? subj.desc : '')}</p>
      </div>
      <div class="danger-zone">
        <b>注销账户</b>
        <p class="muted small">注销后账号、两个科目的刷题进度、错题本、统计都会被永久删除，不能恢复。</p>
        ${state.accountDeleteOpen ? `
        <form id="deleteAccountForm" class="form">
          <label class="field">
            <span>输入当前密码确认</span>
            <input type="password" name="password" autocomplete="current-password" maxlength="64" required placeholder="当前账号密码">
          </label>
          <div class="form-msg error" id="deleteMsg"></div>
          <div class="danger-actions">
            <button class="btn danger" type="submit">确认注销账户</button>
            <button class="btn ghost" type="button" data-action="cancel-delete-account">取消</button>
          </div>
        </form>` : `<button class="btn danger-outline small" data-action="open-delete-account">注销账户…</button>`}
      </div>
    </section>
  </div>
  ${phoneAccessHTML()}`;
}

function phoneAccessHTML() {
  const net = state.network;
  const urls = net && Array.isArray(net.urls) ? net.urls : [];
  return `
  <section class="card phone-card">
    <div class="card-head"><h2>手机 / 平板访问</h2><span class="tag topic">同一 Wi-Fi</span></div>
    ${urls.length ? `
      <p class="muted">手机、平板连和这台电脑同一个 Wi-Fi，在浏览器地址栏输入下面任意一个地址就能用（建议收藏，或添加到手机主屏幕）：</p>
      <div class="url-list">
        ${urls.map((u) => `<div class="url-chip"><code>${esc(u)}</code><button class="btn ghost small" data-action="copy-url" data-url="${esc(u)}">复制</button></div>`).join('')}
      </div>
      <p class="muted small">电脑上就用 <code>http://127.0.0.1:${net.port}</code>。如果手机打不开，多半是电脑防火墙拦了 ${net.port} 端口，需要放行一次。</p>
    ` : `<p class="muted">没检测到局域网地址。确认电脑连上了 Wi-Fi 或网线后，重启一下服务再看这里。</p>`}
    <p class="muted small">进度保存在服务器上：手机和电脑登录同一个账号，刷题记录是同步的。电脑关机或睡着了，手机也会打不开。</p>
  </section>`;
}

async function handleDeleteAccountSubmit(e) {
  e.preventDefault();
  const fd = new FormData(e.target);
  const password = String(fd.get('password') || '');
  const msg = document.getElementById('deleteMsg');
  if (msg) msg.textContent = '';
  if (!password) {
    if (msg) { msg.textContent = '请输入密码'; msg.className = 'form-msg error'; }
    return;
  }
  const btn = e.target.querySelector('button[type="submit"]');
  if (btn) btn.disabled = true;
  try {
    await api('/api/account/delete', { method: 'POST', body: { password } });
    state.me = null;
    state.practice = null;
    state.mistakes = null;
    state.stats = null;
    state.accountDeleteOpen = false;
    state.view = 'dashboard';
    state.authTab = 'login';
    renderAuth();
    toast('账号已注销');
  } catch (err) {
    if (msg) { msg.textContent = err.message || '注销失败'; msg.className = 'form-msg error'; }
    if (btn) btn.disabled = false;
  }
}

async function handleSettingsSubmit(e) {
  e.preventDefault();
  const fd = new FormData(e.target);
  const msg = document.getElementById('settingsMsg');
  try {
    const res = await api('/api/settings', {
      method: 'PUT',
      body: {
        examDate: String(fd.get('examDate') || ''),
        dailyNew: Number(fd.get('dailyNew')),
        dailyReview: Number(fd.get('dailyReview')),
      },
    });
    if (state.me) state.me.user = res.user;
    if (msg) { msg.textContent = '保存好了'; msg.className = 'form-msg ok'; }
    toast('设置已保存');
  } catch (err) {
    if (msg) { msg.textContent = err.message || '保存失败'; msg.className = 'form-msg error'; }
  }
}

/* ── 事件委托 ──────────────────────────────────── */

function handleUnauthorized() {
  state.me = null;
  state.practice = null;
  state.accountDeleteOpen = false;
  state.view = 'dashboard';
  renderAuth();
}

document.addEventListener('click', async (e) => {
  const btn = e.target.closest('[data-action]');
  if (!btn) return;
  const action = btn.dataset.action;

  if (action === 'auth-tab') {
    state.authTab = btn.dataset.tab === 'register' ? 'register' : 'login';
    renderAuth();
    return;
  }
  if (action === 'switch-subject') {
    const sid = btn.dataset.subject;
    if (!state.me || state.me.user.subject === sid) return;
    btn.disabled = true;
    try {
      await api('/api/settings', { method: 'PUT', body: { subject: sid } });
      const ok = await refreshMe();
      if (!ok) { handleUnauthorized(); return; }
      state.practice = null;
      state.mistakes = null;
      state.stats = null;
      state.accountDeleteOpen = false;
      state.view = 'dashboard';
      renderShell();
      renderView();
      const s = (state.me.subjects || []).find((x) => x.id === sid);
      toast('已切换到' + (s ? s.label : '新科目'));
    } catch (err) {
      btn.disabled = false;
      if (err.status === 401) handleUnauthorized(); else toast(err.message || '切换失败');
    }
    return;
  }
  if (action === 'nav') {
    if (state.view === 'practice' && state.practice) state.practice = null;
    goView(btn.dataset.view);
    return;
  }
  if (action === 'logout') { doLogout(); return; }
  if (action === 'open-delete-account') {
    state.accountDeleteOpen = true;
    renderView();
    const input = document.querySelector('#deleteAccountForm input[name="password"]');
    if (input) input.focus();
    return;
  }
  if (action === 'cancel-delete-account') {
    state.accountDeleteOpen = false;
    renderView();
    return;
  }
  if (action === 'copy-url') {
    const ok = await copyText(btn.dataset.url || '');
    toast(ok ? '网址已复制' : '复制失败，长按网址手动复制');
    return;
  }
  if (action === 'practice') {
    startPractice(btn.dataset.mode || 'daily');
    return;
  }
  if (action === 'skip-diagnostic') {
    try {
      await api('/api/diagnostic/done', { method: 'POST' });
      await refreshMe();
      renderView();
    } catch (err) {
      if (err.status === 401) handleUnauthorized(); else toast(err.message || '操作失败');
    }
    return;
  }
  if (action === 'restart-diagnostic') {
    if (!window.confirm('重新开始摸底会清空当前科目的摸底进度并重新出题（已做过的答题记录保留）。确定要重新开始吗？')) return;
    btn.disabled = true;
    try {
      await api('/api/diagnostic/restart', { method: 'POST' });
      const ok = await refreshMe();
      if (!ok) { handleUnauthorized(); return; }
      startPractice('diagnostic');
    } catch (err) {
      btn.disabled = false;
      if (err.status === 401) handleUnauthorized(); else toast(err.message || '操作失败');
    }
    return;
  }
  if (action === 'exit-practice') { exitPractice(); return; }
  if (action === 'restart-practice') {
    const p = state.practice;
    if (p) startPractice(p.mode);
    return;
  }
  if (action === 'practice-retry') { loadNext(); return; }
  if (action === 'show-solution') {
    const pr = state.practice;
    if (pr && pr.question && !pr.feedback) { pr.showSolution = true; renderView(); }
    return;
  }
  if (action === 'self-grade') { submitEssay(btn.dataset.correct === '1'); return; }

  const p = state.practice;
  if (!p) return;
  if (action === 'select-option') {
    if (p.feedback) return;
    const idx = Number(btn.dataset.index);
    if (p.question.kind === 'multi') {
      const cur = Array.isArray(p.selected) ? p.selected : [];
      p.selected = cur.includes(idx) ? cur.filter((x) => x !== idx) : [...cur, idx].sort((a, b) => a - b);
    } else {
      p.selected = idx;
    }
    renderView();
    return;
  }
  if (action === 'select-conf') {
    if (p.feedback) return;
    p.confidence = btn.dataset.conf;
    saveConfidence(p.confidence);
    renderView();
    return;
  }
  if (action === 'submit-answer') { submitAnswer(); return; }
  if (action === 'next-question') { nextQuestion(); return; }
});

document.addEventListener('input', (e) => {
  if (e.target && e.target.id === 'fillInput') {
    const p = state.practice;
    if (p) p.fillValue = e.target.value;
  }
});

document.addEventListener('submit', (e) => {
  if (e.target.id === 'authForm') {
    e.preventDefault();
    handleAuthSubmit(e);
  } else if (e.target.id === 'settingsForm') {
    e.preventDefault();
    handleSettingsSubmit(e);
  } else if (e.target.id === 'deleteAccountForm') {
    e.preventDefault();
    handleDeleteAccountSubmit(e);
  }
});

document.addEventListener('keydown', (e) => {
  if (state.view !== 'practice') return;
  const p = state.practice;
  if (!p || p.done || !p.question) return;
  const tag = (e.target && e.target.tagName) || '';
  if (tag === 'INPUT' && p.question.kind !== 'fill') return;
  // 还没选答案时，Enter 让焦点所在的选项/把握按钮正常响应键盘操作
  if (tag === 'BUTTON' && e.key === 'Enter' && (p.question.kind === 'choice' || p.question.kind === 'multi') && !p.feedback) return;

  if (p.feedback) {
    if (e.key === 'Enter') { e.preventDefault(); nextQuestion(); }
    return;
  }
  if (p.question.kind === 'choice' || p.question.kind === 'multi') {
    const map = { '1': 0, '2': 1, '3': 2, '4': 3, a: 0, b: 1, c: 2, d: 3 };
    const k = e.key.toLowerCase();
    if (k in map && map[k] < p.question.options.length && !p.submitting) {
      const idx = map[k];
      if (p.question.kind === 'multi') {
        const cur = Array.isArray(p.selected) ? p.selected : [];
        p.selected = cur.includes(idx) ? cur.filter((x) => x !== idx) : [...cur, idx].sort((a, b) => a - b);
      } else {
        p.selected = idx;
      }
      renderView();
    } else if (e.key === 'Enter' && !p.submitting) {
      e.preventDefault();
      submitAnswer();
    }
  } else if (p.question.kind === 'fill' && e.key === 'Enter') {
    e.preventDefault();
    submitAnswer();
  }
});

/* ── 启动 ──────────────────────────────────────── */

(async function init() {
  try {
    await loadNetwork();
    const ok = await refreshMe();
    if (ok) {
      state.view = 'dashboard';
      renderShell();
      renderView();
    } else {
      renderAuth();
    }
  } catch {
    renderAuth();
  }
})();
