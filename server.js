'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { query, one, initDb, closeDb } = require('./src/db');
const L = require('./src/learning');

const PORT = Number(process.env.PORT) || 3210;
// 默认监听所有网卡：电脑用 127.0.0.1，手机（同一 Wi-Fi）用局域网地址
const HOST = process.env.HOST || '0.0.0.0';
const SESSION_DAYS = 30;
const COOKIE_NAME = 'gs_session';
const PUBLIC_DIR = path.join(__dirname, 'public');

const STATIC_FILES = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/index.html': ['index.html', 'text/html; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/mathfmt.js': ['mathfmt.js', 'text/javascript; charset=utf-8'],
  '/style.css': ['style.css', 'text/css; charset=utf-8'],
};

// ── 小工具 ───────────────────────────────────────────
function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
}

/** 本机的局域网访问地址（给手机用），排除回环和链路本地地址 */
function lanUrls(port) {
  const urls = [];
  const interfaces = os.networkInterfaces();
  for (const list of Object.values(interfaces)) {
    for (const addr of list || []) {
      if (addr.family === 'IPv4' && !addr.internal && !addr.address.startsWith('169.254.')) {
        urls.push(`http://${addr.address}:${port}`);
      }
    }
  }
  return urls;
}

function parseCookies(req) {
  const out = {};
  const raw = req.headers.cookie || '';
  for (const part of raw.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

function setSessionCookie(res, token) {
  res.setHeader('Set-Cookie',
    `${COOKIE_NAME}=${token}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${SESSION_DAYS * 24 * 3600}`);
}

function clearSessionCookie(res) {
  res.setHeader('Set-Cookie', `${COOKIE_NAME}=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0`);
}

function readBody(req, limit = 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) {
        reject(L.httpError(413, '请求内容太大'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw) return resolve({});
      try {
        const data = JSON.parse(raw);
        resolve(data && typeof data === 'object' && !Array.isArray(data) ? data : {});
      } catch {
        reject(L.httpError(400, '请求格式不对'));
      }
    });
    req.on('error', reject);
  });
}

// ── 账号与会话 ───────────────────────────────────────
function hashPassword(password, salt) {
  return crypto.scryptSync(password, salt, 64).toString('hex');
}

function safeEqualHex(a, b) {
  const ba = Buffer.from(a, 'hex');
  const bb = Buffer.from(b, 'hex');
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}

async function createSession(userId) {
  const token = crypto.randomBytes(32).toString('hex');
  const expiresAt = Date.now() + SESSION_DAYS * 86400000;
  await query('INSERT INTO sessions (token, user_id, expires_at) VALUES ($1, $2, $3)',
    [token, userId, expiresAt]);
  return token;
}

async function currentUser(req) {
  const token = parseCookies(req)[COOKIE_NAME];
  if (!token) return null;
  const row = await one('SELECT user_id, expires_at FROM sessions WHERE token = $1', [token]);
  if (!row) return null;
  if (Number(row.expires_at) < Date.now()) {
    await query('DELETE FROM sessions WHERE token = $1', [token]);
    return null;
  }
  return (await L.getUser(row.user_id)) || null;
}

async function requireUser(req) {
  const user = await currentUser(req);
  if (!user) throw L.httpError(401, '请先登录');
  return user;
}

// ── API ──────────────────────────────────────────────
async function handleApi(req, res, url, pathname) {
  const method = req.method;

  if (method === 'GET' && pathname === '/api/health') {
    const q = await one('SELECT COUNT(*) AS c FROM questions');
    const t = await one('SELECT COUNT(*) AS c FROM topics');
    return sendJson(res, 200, { ok: true, questions: Number(q.c), topics: Number(t.c) });
  }

  if (method === 'GET' && pathname === '/api/network') {
    return sendJson(res, 200, { port: PORT, urls: lanUrls(PORT) });
  }

  if (method === 'POST' && pathname === '/api/register') {
    const body = await readBody(req);
    const username = String(body.username ?? '').trim();
    const password = String(body.password ?? '');
    if (!/^[\w\u4e00-\u9fa5]{2,20}$/.test(username)) {
      throw L.httpError(400, '用户名需为 2–20 位中文、字母、数字或下划线');
    }
    if (password.length < 6 || password.length > 64) {
      throw L.httpError(400, '密码长度需为 6–64 位');
    }
    if (await L.getUserByName(username)) {
      throw L.httpError(409, '这个用户名已经被注册了');
    }
    const salt = crypto.randomBytes(16).toString('hex');
    const passHash = hashPassword(password, salt);
    let userId;
    try {
      const row = await one(
        'INSERT INTO users (username, pass_hash, salt, created_at) VALUES ($1, $2, $3, $4) RETURNING id',
        [username, passHash, salt, Date.now()]
      );
      userId = Number(row.id);
    } catch (err) {
      if (err.code === '23505') throw L.httpError(409, '这个用户名已经被注册了');
      throw err;
    }
    if (body.examDate) await L.updateSettings(userId, { examDate: body.examDate });
    const token = await createSession(userId);
    setSessionCookie(res, token);
    return sendJson(res, 200, { user: await L.getPublicUser(userId) });
  }

  if (method === 'POST' && pathname === '/api/login') {
    const body = await readBody(req);
    const username = String(body.username ?? '').trim();
    const password = String(body.password ?? '');
    const row = await L.getUserByName(username);
    let ok = false;
    if (row) {
      const computed = hashPassword(password, row.salt);
      ok = safeEqualHex(row.pass_hash, computed);
    }
    if (!ok) throw L.httpError(401, '用户名或密码不对');
    await query('DELETE FROM sessions WHERE expires_at < $1', [Date.now()]);
    const token = await createSession(row.id);
    setSessionCookie(res, token);
    return sendJson(res, 200, { user: await L.getPublicUser(row.id) });
  }

  if (method === 'POST' && pathname === '/api/logout') {
    const token = parseCookies(req)[COOKIE_NAME];
    if (token) await query('DELETE FROM sessions WHERE token = $1', [token]);
    clearSessionCookie(res);
    return sendJson(res, 200, { ok: true });
  }

  const user = await requireUser(req);

  if (method === 'GET' && pathname === '/api/me') {
    return sendJson(res, 200, await L.getMe(user.id));
  }

  if (method === 'GET' && pathname === '/api/session/next') {
    const params = {
      mode: url.searchParams.get('mode') || 'daily',
      exclude: url.searchParams.get('exclude') || '',
      lastTopic: url.searchParams.get('lastTopic') || null,
    };
    return sendJson(res, 200, await L.getNext(user.id, params));
  }

  if (method === 'POST' && pathname === '/api/attempt') {
    const body = await readBody(req);
    return sendJson(res, 200, await L.submitAttempt(user.id, body));
  }

  if (method === 'GET' && pathname === '/api/mistakes') {
    return sendJson(res, 200, { mistakes: await L.getMistakes(user.id) });
  }

  if (method === 'GET' && pathname === '/api/stats') {
    return sendJson(res, 200, await L.getStats(user.id));
  }

  if (method === 'PUT' && pathname === '/api/settings') {
    const body = await readBody(req);
    const updated = await L.updateSettings(user.id, body);
    return sendJson(res, 200, { user: updated });
  }

  if (method === 'POST' && pathname === '/api/diagnostic/done') {
    await L.finishDiagnostic(user.id);
    return sendJson(res, 200, { ok: true, user: await L.getPublicUser(user.id) });
  }

  if (method === 'POST' && pathname === '/api/diagnostic/restart') {
    await L.restartDiagnostic(user.id);
    return sendJson(res, 200, { ok: true, user: await L.getPublicUser(user.id) });
  }

  if (method === 'POST' && pathname === '/api/account/delete') {
    const body = await readBody(req);
    const password = String(body.password ?? '');
    const row = await one('SELECT pass_hash, salt FROM users WHERE id = $1', [user.id]);
    const ok = !!row && safeEqualHex(row.pass_hash, hashPassword(password, row.salt));
    if (!ok) throw L.httpError(403, '密码不对，账号没有注销');
    await L.deleteAccount(user.id);
    clearSessionCookie(res);
    return sendJson(res, 200, { ok: true });
  }

  throw L.httpError(404, '没有这个接口');
}

// ── HTTP 入口 ────────────────────────────────────────
const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const pathname = url.pathname;

    if (pathname.startsWith('/api/')) {
      await handleApi(req, res, url, pathname);
      return;
    }

    if (req.method === 'GET' && STATIC_FILES[pathname]) {
      const [file, type] = STATIC_FILES[pathname];
      const data = fs.readFileSync(path.join(PUBLIC_DIR, file));
      res.writeHead(200, {
        'Content-Type': type,
        'Cache-Control': 'no-store',
        'Content-Length': data.length,
      });
      res.end(data);
      return;
    }

    // KaTeX 数学排版资源（从 node_modules/katex/dist 提供，供前端渲染公式）
    if (req.method === 'GET' && pathname.startsWith('/katex/')) {
      const rel = pathname.slice('/katex/'.length);
      const allowed = /^(katex\.min\.(js|css)|fonts\/[A-Za-z0-9._-]+\.(woff2|woff|ttf))$/;
      const distDir = path.join(__dirname, 'node_modules', 'katex', 'dist');
      if (allowed.test(rel)) {
        const filePath = path.join(distDir, rel);
        if (fs.existsSync(filePath)) {
          const ext = path.extname(rel).slice(1);
          const types = { js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', woff2: 'font/woff2', woff: 'font/woff', ttf: 'font/ttf' };
          const data = fs.readFileSync(filePath);
          res.writeHead(200, {
            'Content-Type': types[ext] || 'application/octet-stream',
            'Cache-Control': 'public, max-age=86400',
            'Content-Length': data.length,
          });
          res.end(data);
          return;
        }
      }
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('404');
      return;
    }

    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('404');
  } catch (err) {
    const status = err.status || 500;
    if (status >= 500) console.error('[500]', err);
    if (!res.headersSent) {
      sendJson(res, status, { error: status >= 500 ? '服务器出错了' : err.message });
    } else {
      res.end();
    }
  }
});

async function start() {
  const dbInfo = await initDb();
  server.listen(PORT, HOST, () => {
    console.log(`小黄备考已启动：http://127.0.0.1:${PORT}`);
    if (!process.env.RENDER && (HOST === '0.0.0.0' || HOST === '::')) {
      const urls = lanUrls(PORT);
      if (urls.length) console.log(`手机（同一 Wi-Fi）访问地址：${urls.join('  ')}`);
    }
    console.log(`数据库：${dbInfo}`);
  });
}

if (require.main === module) {
  start().catch((err) => {
    console.error('启动失败：', err);
    process.exit(1);
  });
  process.on('SIGTERM', async () => {
    try { await closeDb(); } catch { /* ignore */ }
    process.exit(0);
  });
}

module.exports = server;
