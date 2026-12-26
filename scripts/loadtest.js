'use strict';

/**
 * 并发自测：模拟 10 个同学同时注册、拉题、提交答案。
 * 运行：node scripts/loadtest.js
 */

const { spawn } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { QUESTIONS } = require('../src/seed-data');

const PORT = 3297;
const BASE = `http://127.0.0.1:${PORT}`;
const DB_FILE = path.join(os.tmpdir(), `gaoshu-load-${process.pid}-${Date.now()}.db`);
const qById = new Map(QUESTIONS.map((q) => [q.id, q]));
const USERS = 10;
const ROUNDS = 20;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitUp() {
  for (let i = 0; i < 100; i++) {
    try {
      const r = await fetch(BASE + '/api/health');
      if (r.ok) return;
    } catch { /* 还没起来 */ }
    await sleep(120);
  }
  throw new Error('服务器启动超时');
}

async function oneUser(index) {
  const username = `load_${Date.now().toString(36)}_${index}`;
  let r = await fetch(BASE + '/api/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password: 'test1234' }),
  });
  if (!r.ok) return { ok: 0, fail: 1, why: 'register ' + r.status };
  const cookie = (r.headers.get('set-cookie') || '').split(';')[0];

  let ok = 0;
  let fail = 0;
  const used = [];
  for (let k = 0; k < ROUNDS; k++) {
    const qRes = await fetch(
      BASE + '/api/session/next?mode=pass' + (used.length ? '&exclude=' + used.join(',') : ''),
      { headers: { Cookie: cookie } }
    );
    if (!qRes.ok) { fail += 1; continue; }
    const data = await qRes.json();
    if (data.done) { used.length = 0; continue; }
    const src = qById.get(data.question.id);
    let extra;
    if (src.kind === 'essay') extra = { answer: '1', selfCorrect: true };
    else if (src.kind === 'choice') extra = { answer: src.answer };
    else if (src.kind === 'multi') extra = { answer: src.answer.split('').map((c) => c.charCodeAt(0) - 65) };
    else extra = { answer: src.accept[0] };
    const aRes = await fetch(BASE + '/api/attempt', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({
        questionId: data.question.id, ...extra, confidence: 'sure', mode: 'pass', elapsedMs: 500,
      }),
    });
    if (aRes.ok) { ok += 1; used.push(data.question.id); }
    else fail += 1;
  }
  const me = await fetch(BASE + '/api/me', { headers: { Cookie: cookie } });
  if (!me.ok) fail += 1;
  return { ok, fail };
}

(async () => {
  const server = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
    env: { ...process.env, PORT: String(PORT), GAOSHU_PGDATA: ':memory:' },
    stdio: 'ignore',
  });
  try {
    await waitUp();
    const t0 = Date.now();
    const results = await Promise.all(Array.from({ length: USERS }, (_, i) => oneUser(i)));
    const ms = Date.now() - t0;
    const ok = results.reduce((s, r) => s + r.ok, 0);
    const fail = results.reduce((s, r) => s + r.fail, 0);
    console.log(`${USERS} 人并发，每人 ${ROUNDS} 次提交：成功 ${ok}，失败 ${fail}，总耗时 ${ms}ms`);
    if (fail > 0 || ok < USERS * ROUNDS) {
      console.error('并发测试未通过');
      process.exitCode = 1;
    } else {
      console.log('并发测试通过 ✅（10 人同时在线刷题没问题）');
    }
  } finally {
    server.kill();
    await sleep(200);
  }
})().catch((err) => {
  console.error('并发测试失败：' + err.message);
  process.exitCode = 1;
});
