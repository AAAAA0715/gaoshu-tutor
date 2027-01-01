'use strict';

/**
 * 无头 Edge 界面自检：手机视口 + 电脑视口各截几张图，验证响应式布局。
 * 运行：node scripts/ui-check.js
 * 产物：shots/*.png（临时测试库，不碰正式数据）
 */

const { spawn, spawnSync } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { QUESTIONS } = require('../src/seed-data');

// 除解答题之外的老师复习题 id（用来把出题范围逼到解答题上）
const nonEssayReviewIds = QUESTIONS
  .filter((q) => q.subject === 'math' && q.freq === 1 && q.kind !== 'essay')
  .map((q) => q.id)
  .join(',');

const PORT = 3298;
const DEBUG_PORT = 9333;
const BASE = `http://127.0.0.1:${PORT}`;
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const ROOT = path.join(__dirname, '..');
const SHOTS = path.join(ROOT, 'shots');
const PROFILE = path.join(ROOT, '.tmp-edge-profile');
const DB_FILE = path.join(os.tmpdir(), `gaoshu-ui-${process.pid}-${Date.now()}.db`);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class CDP {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.id = 0;
    this.pending = new Map();
    this.handlers = new Map();
  }
  async open() {
    this.ws = new WebSocket(this.wsUrl);
    await new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve, { once: true });
      this.ws.addEventListener('error', reject, { once: true });
    });
    this.ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id) {
        const p = this.pending.get(msg.id);
        if (p) {
          this.pending.delete(msg.id);
          if (msg.error) p.reject(new Error(msg.error.message));
          else p.resolve(msg.result);
        }
      } else if (msg.method) {
        for (const fn of this.handlers.get(msg.method) || []) fn(msg.params);
      }
    });
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  on(method, fn) {
    if (!this.handlers.has(method)) this.handlers.set(method, []);
    this.handlers.get(method).push(fn);
  }
  waitEvent(method, timeout = 15000) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('等待事件超时：' + method)), timeout);
      const fn = (params) => {
        clearTimeout(timer);
        this.handlers.set(method, (this.handlers.get(method) || []).filter((x) => x !== fn));
        resolve(params);
      };
      this.on(method, fn);
    });
  }
  close() { try { this.ws.close(); } catch { /* ignore */ } }
}

async function waitJson(url, tries = 100) {
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url);
      if (res.ok) return await res.json();
    } catch { /* 还没起来 */ }
    await sleep(150);
  }
  throw new Error('等待超时：' + url);
}

(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
  fs.rmSync(PROFILE, { recursive: true, force: true });
  const server = spawn(process.execPath, [path.join(ROOT, 'server.js')], {
    env: { ...process.env, PORT: String(PORT), GAOSHU_PGDATA: ':memory:' },
    stdio: 'ignore',
  });
  let edge = null;
  let page = null;
  try {
    await waitJson(`${BASE}/api/health`);
    edge = spawn(EDGE, [
      '--headless=new', '--disable-gpu', '--no-sandbox', '--no-first-run', '--disable-extensions',
      '--hide-scrollbars', `--user-data-dir=${PROFILE}`, `--remote-debugging-port=${DEBUG_PORT}`,
      '--window-size=1280,900', 'about:blank',
    ], { stdio: 'ignore' });

    const list = await waitJson(`http://127.0.0.1:${DEBUG_PORT}/json/list`, 150);
    const target = list.find((t) => t.type === 'page');
    if (!target) throw new Error('找不到页面 target');
    page = new CDP(target.webSocketDebuggerUrl);
    await page.open();
    await page.send('Page.enable');
    await page.send('Runtime.enable');

    async function viewport(width, height, mobile) {
      await page.send('Emulation.setDeviceMetricsOverride', {
        width, height, deviceScaleFactor: 1, mobile,
        screenWidth: width, screenHeight: height,
      });
      await page.send('Emulation.setTouchEmulationEnabled', { enabled: !!mobile });
    }
    async function evaluate(expression) {
      const r = await page.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) {
        throw new Error('页面脚本异常：' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
      }
      return r.result.value;
    }
    async function goto(url) {
      const loaded = page.waitEvent('Page.loadEventFired');
      await page.send('Page.navigate', { url });
      await loaded;
      await sleep(450);
    }
    async function waitFor(selector, tries = 60) {
      for (let i = 0; i < tries; i++) {
        if (await evaluate(`!!document.querySelector(${JSON.stringify(selector)})`)) return;
        await sleep(120);
      }
      throw new Error('页面元素没出现：' + selector);
    }
    async function shot(name) {
      const { data } = await page.send('Page.captureScreenshot', { format: 'png' });
      const file = path.join(SHOTS, name);
      fs.writeFileSync(file, Buffer.from(data, 'base64'));
      console.log('saved', name, fs.statSync(file).size, 'bytes');
    }

    // ── 手机视口：登录页 ──
    await viewport(390, 844, true);
    await goto(BASE + '/');
    await waitFor('#authForm');
    await shot('mobile-login.png');
    await evaluate(`document.querySelector('[data-action="auth-tab"][data-tab="register"]').click()`);
    await waitFor('#authForm');
    const hasRegDate = await evaluate(`!!document.querySelector('#authForm input[name="examDate"]')`);
    if (hasRegDate) throw new Error('注册页不应该再有考试日期输入框');
    await shot('mobile-register.png');

    // 注册（同源 fetch，自动带 cookie）
    const status = await evaluate(`(async () => {
      const res = await fetch('/api/register', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'uitest_' + Date.now(), password: 'test1234' })
      });
      return res.status;
    })()`);
    if (status !== 200) throw new Error('注册失败：' + status);

    // ── 手机视口：首页 ──
    await goto(BASE + '/');
    await waitFor('.hero');
    await waitFor('.ring');
    await shot('mobile-dashboard.png');

    // 首页横向溢出检查
    const overflow = await evaluate(`document.documentElement.scrollWidth - window.innerWidth`);
    console.log('mobile dashboard horizontal overflow px:', overflow);
    if (overflow > 1) throw new Error('手机首页出现横向滚动：' + overflow + 'px');

    // ── 手机视口：刷题页 ──
    await evaluate(`document.querySelector('[data-action="practice"][data-mode="diagnostic"]').click()`);
    await waitFor('.question-card');
    await shot('mobile-practice.png');
    const overflow2 = await evaluate(`document.documentElement.scrollWidth - window.innerWidth`);
    console.log('mobile practice horizontal overflow px:', overflow2);
    if (overflow2 > 1) throw new Error('手机刷题页出现横向滚动：' + overflow2 + 'px');

    // 选项 + 提交，看解析态
    await evaluate(`document.querySelector('[data-action="select-conf"][data-conf="sure"]').click()`);
    const kind = await evaluate(`document.querySelector('.fill-input') ? 'fill' : 'choice'`);
    if (kind === 'choice') {
      await evaluate(`document.querySelectorAll('.option')[0].click()`);
    } else {
      await evaluate(`(() => { const el = document.querySelector('.fill-input'); el.value = '0'; el.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    }
    // 做题时先往下翻到看题舒服的位置，再提交（临时加高页面，模拟长题干，确保有滚动空间）
    const submitScroll = await evaluate(`(() => {
      const spacer = document.createElement('div');
      spacer.style.height = '900px';
      document.getElementById('view').appendChild(spacer);
      const max = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
      window.scrollTo(0, Math.min(120, max));
      return window.scrollY;
    })()`);
    await evaluate(`document.querySelector('[data-action="submit-answer"]').click()`);
    await waitFor('.feedback');
    await shot('mobile-feedback.png');
    // 看解析时往下翻到最底，再进入下一题：应回到刚才“看题时”的滚动位置
    await evaluate(`window.scrollTo(0, Math.max(0, document.documentElement.scrollHeight - window.innerHeight))`);
    await evaluate(`document.querySelector('[data-action="next-question"]').click()`);
    await waitFor('.question-card');
    await sleep(160);
    const scrollAfter = await evaluate(`window.scrollY`);
    const newMax = await evaluate(`Math.max(0, document.documentElement.scrollHeight - window.innerHeight)`);
    const expectedScroll = Math.min(submitScroll, newMax);
    console.log('scroll submit/after (newMax):', submitScroll, scrollAfter, newMax);
    if (submitScroll > 20 && Math.abs(scrollAfter - expectedScroll) > 2) {
      throw new Error('下一题滚动位置被重置：' + submitScroll + ' -> ' + scrollAfter + '（新页面最大 ' + newMax + '）');
    }
    const activeConf = await evaluate(`(document.querySelector('.conf-btn.active') || {}).textContent || ''`);
    if (!activeConf.includes('确定')) throw new Error('下一题自信度没有沿用上一题：' + activeConf);
    await shot('mobile-confidence-carry.png');

    // ── 手机视口：老师复习题里的解答题（看解析 → 自评“我会做”）──
    const essayInfo = await evaluate(`(async () => {
      const r = await fetch('/api/session/next?mode=pass&exclude=' + encodeURIComponent(${JSON.stringify(nonEssayReviewIds)}));
      const data = await r.json();
      if (!data.question || data.question.kind !== 'essay') return { ok: false, question: data.question || null, done: data.done };
      state.view = 'practice';
      state.practice = {
        mode: 'pass', question: data.question, selected: null, confidence: 'unsure', fillValue: '',
        showSolution: false, feedback: null, answered: 0, correct: 0, exclude: [], lastTopic: null,
        qStart: Date.now(), questionScrollY: null, done: false, finishing: false, reason: null, error: null, loading: false,
      };
      renderShell(); renderView();
      return { ok: true, id: data.question.id };
    })()`);
    if (!essayInfo.ok) throw new Error('没拿到解答题：' + JSON.stringify(essayInfo));
    await waitFor('.essay-wrap');
    const essayTags = await evaluate(`(document.querySelector('.q-tags') || {}).textContent || ''`);
    if (!essayTags.includes('解答题')) throw new Error('解答题没有题型标签：' + essayTags);
    await shot('mobile-essay-question.png');
    await evaluate(`document.querySelector('[data-action="show-solution"]').click()`);
    await waitFor('.essay-solution');
    const solText = await evaluate(`(document.querySelector('.essay-solution') || {}).textContent || ''`);
    if (!solText.includes('参考答案与主要步骤') || solText.length < 40) throw new Error('解答题解析没显示完整');
    await shot('mobile-essay-solution.png');
    await evaluate(`document.querySelector('[data-action="self-grade"][data-correct="1"]').click()`);
    await waitFor('.feedback');
    const essayFb = await evaluate(`(document.querySelector('.feedback') || {}).textContent || ''`);
    if (!essayFb.includes('我会做')) throw new Error('解答题自评反馈不对：' + essayFb);
    await shot('mobile-essay-feedback.png');

    // ── 手机视口：数学公式排版抽查（就是截图里那道 ∫₀^π sin x dx）──
    const mathSample = await evaluate(`(() => {
      state.view = 'practice';
      state.practice = {
        mode: 'daily',
        question: { id: 'def-04', topicId: 'def', topicName: '定积分', kind: 'choice', stem: '∫₀^π sin x dx = ?', options: ['0', '1', '2', 'π'], difficulty: 1, freq: 2, isNew: false, box: 0, mode: 'daily' },
        selected: null, confidence: 'unsure', fillValue: '', showSolution: false, feedback: null,
        answered: 0, correct: 0, exclude: [], lastTopic: null, qStart: Date.now(),
        questionScrollY: null, done: false, finishing: false, reason: null, error: null, loading: false,
      };
      renderShell(); renderView();
      return document.querySelectorAll('.q-stem .katex').length;
    })()`);
    if (!mathSample) throw new Error('数学公式没有用 KaTeX 渲染出来');
    await shot('mobile-math-format.png');

    // ── 电脑视口：首页 ──
    await viewport(1280, 900, false);
    await goto(BASE + '/');
    await waitFor('.hero');
    const diagResumeInfo = await evaluate(`({
      text: (document.querySelector('.diag-banner') || {}).textContent || '',
      buttons: Array.from(document.querySelectorAll('.diag-banner button')).map((b) => b.textContent.trim()).join(','),
    })`);
    if (!diagResumeInfo.text.includes('摸底做到一半') || !diagResumeInfo.buttons.includes('继续摸底') || !diagResumeInfo.buttons.includes('重新开始摸底')) {
      throw new Error('摸底进度没有在首页显示继续/重新开始选项：' + JSON.stringify(diagResumeInfo));
    }
    await shot('desktop-dashboard.png');
    const overflow3 = await evaluate(`document.documentElement.scrollWidth - window.innerWidth`);
    console.log('desktop dashboard horizontal overflow px:', overflow3);
    if (overflow3 > 1) throw new Error('电脑首页出现横向滚动：' + overflow3 + 'px');

    // ── 电脑视口：刷题页 ──
    await evaluate(`document.querySelector('[data-action="practice"][data-mode="daily"]').click()`);
    await waitFor('.question-card');
    await shot('desktop-practice.png');

    // ── 电脑视口：切换到备考德法 ──
    await evaluate(`document.querySelector('[data-action="switch-subject"][data-subject="defa"]').click()`);
    let badge = '';
    for (let i = 0; i < 60; i++) {
      badge = await evaluate(`(document.querySelector('.subject-badge') || {}).textContent || ''`);
      if (badge.includes('备考德法')) break;
      await sleep(120);
    }
    if (!badge.includes('备考德法')) throw new Error('科目切换没生效：' + badge);
    await waitFor('.hero');
    await shot('desktop-defa-dashboard.png');
    const overflow4 = await evaluate(`document.documentElement.scrollWidth - window.innerWidth`);
    console.log('desktop defa dashboard horizontal overflow px:', overflow4);
    if (overflow4 > 1) throw new Error('电脑德法首页出现横向滚动：' + overflow4 + 'px');

    await evaluate(`document.querySelector('[data-action="practice"][data-mode="daily"]').click()`);
    await waitFor('.question-card');
    await shot('desktop-defa-practice.png');

    // ── 手机视口：德法首页 ──
    await viewport(390, 844, true);
    await goto(BASE + '/');
    await waitFor('.hero');
    const activeTab = await evaluate(`(document.querySelector('.subject-tab.active') || {}).textContent || ''`);
    if (!activeTab.includes('德法')) throw new Error('手机切换科目显示不对：' + activeTab);
    await shot('mobile-defa-dashboard.png');
    const overflow5 = await evaluate(`document.documentElement.scrollWidth - window.innerWidth`);
    console.log('mobile defa dashboard horizontal overflow px:', overflow5);
    if (overflow5 > 1) throw new Error('手机德法首页出现横向滚动：' + overflow5 + 'px');

    // ── 手机视口：多选题交互（先制造一道德法多选题错题，再进错题重做）──
    await evaluate(`(async () => {
      const res = await fetch('/api/attempt', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ questionId: 'df-intro-m01', answer: [0], confidence: 'sure', mode: 'daily', elapsedMs: 100 }),
      });
      return res.status;
    })()`);
    await evaluate(`document.querySelector('[data-action="nav"][data-view="mistakes"]').click()`);
    await waitFor('.mistake-list');
    await evaluate(`document.querySelector('[data-action="practice"][data-mode="mistakes"]').click()`);
    await waitFor('.question-card');
    const tagsText = await evaluate(`(document.querySelector('.q-tags') || {}).textContent || ''`);
    if (!tagsText.includes('多选')) throw new Error('多选题没有「多选」标签：' + tagsText);
    await evaluate(`document.querySelectorAll('.option')[0].click()`);
    await evaluate(`document.querySelectorAll('.option')[1].click()`);
    const selCount = await evaluate(`document.querySelectorAll('.option.selected').length`);
    if (selCount !== 2) throw new Error('多选题没有支持多选：选中 ' + selCount + ' 项');
    await shot('mobile-defa-multi.png');
    await evaluate(`document.querySelector('[data-action="submit-answer"]').click()`);
    await waitFor('.feedback');
    const fbText = await evaluate(`(document.querySelector('.feedback') || {}).textContent || ''`);
    if (!fbText.includes('正确答案')) throw new Error('多选提交后没显示反馈');
    if (!fbText.includes('解析')) throw new Error('德法题反馈里没有显示解析');
    await shot('mobile-defa-multi-feedback.png');

    // ── 手机视口：设置 → 注销账户（密码校验 + 注销成功回到登录页）──
    await evaluate(`document.querySelector('[data-action="nav"][data-view="settings"]').click()`);
    await waitFor('[data-action="open-delete-account"]');
    await evaluate(`document.querySelector('[data-action="open-delete-account"]').click()`);
    await waitFor('#deleteAccountForm');
    await shot('mobile-settings-delete.png');
    await evaluate(`(() => { const el = document.querySelector('#deleteAccountForm input[name="password"]'); el.value = 'wrongpass'; el.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await evaluate(`document.querySelector('#deleteAccountForm button[type="submit"]').click()`);
    let wrongMsg = '';
    for (let i = 0; i < 50; i++) {
      wrongMsg = await evaluate(`(document.getElementById('deleteMsg') || {}).textContent || ''`);
      if (wrongMsg) break;
      await sleep(120);
    }
    if (!wrongMsg.includes('密码不对')) throw new Error('注销密码校验提示没出来：' + wrongMsg);
    await evaluate(`(() => { const el = document.querySelector('#deleteAccountForm input[name="password"]'); el.value = 'test1234'; el.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await evaluate(`document.querySelector('#deleteAccountForm button[type="submit"]').click()`);
    await waitFor('#authForm');
    await shot('mobile-after-delete.png');

    console.log('界面自检通过 ✅');
  } finally {
    if (page) page.close();
    if (edge) {
      try { spawnSync('taskkill', ['/PID', String(edge.pid), '/T', '/F'], { stdio: 'ignore' }); } catch { /* ignore */ }
      try { edge.kill(); } catch { /* ignore */ }
    }
    server.kill();
    await sleep(500);
    for (let i = 0; i < 10; i++) {
      try {
        fs.rmSync(PROFILE, { recursive: true, force: true });
        break;
      } catch {
        await sleep(300);
      }
    }
  }
})().catch((err) => {
  console.error('界面自检失败：' + err.message);
  process.exitCode = 1;
});
