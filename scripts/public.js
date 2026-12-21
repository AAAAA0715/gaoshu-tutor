'use strict';

/**
 * 一键开公网 HTTPS 地址（临时隧道，电脑需要开着）：
 *   1. 本机服务没启动就先启动（后台常驻）
 *   2. 先试 cloudflared 快速隧道，不行就换 localhost.run 的 SSH 隧道
 *   3. 把公网地址醒目打印出来，并写进 data/public-url.txt
 *
 * 运行：node scripts/public.js （或双击 start-public.cmd）
 * 注意：运行期间请保持这个窗口开着；关掉窗口或电脑睡眠，地址就失效。
 */

const { spawn } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');

const ROOT = path.join(__dirname, '..');
const PORT = Number(process.env.PORT) || 3210;
const CF = path.join(ROOT, 'tools', 'cloudflared.exe');
const SSH = process.platform === 'win32' ? 'C:\\Windows\\System32\\OpenSSH\\ssh.exe' : 'ssh';
const DATA = path.join(ROOT, 'data');
const SERVER_LOG = path.join(DATA, 'server.log');
const URL_FILE = path.join(DATA, 'public-url.txt');
const PID_FILE = path.join(DATA, 'tunnel.pid.json');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function serverUp() {
  try {
    const res = await fetch(`http://127.0.0.1:${PORT}/api/health`, { signal: AbortSignal.timeout(2000) });
    return res.ok;
  } catch {
    return false;
  }
}

async function ensureServer() {
  if (await serverUp()) {
    console.log('本机服务已在运行：http://127.0.0.1:' + PORT);
    return;
  }
  const logFd = fs.openSync(SERVER_LOG, 'a');
  const srv = spawn(process.execPath, [path.join(ROOT, 'server.js')], {
    cwd: ROOT,
    detached: true,
    windowsHide: true,
    stdio: ['ignore', logFd, logFd],
    env: process.env,
  });
  srv.unref();
  for (let i = 0; i < 40 && !(await serverUp()); i++) await sleep(250);
  if (!(await serverUp())) {
    console.error('本机服务没起来，可以手动运行 node server.js 看报错。');
    process.exit(1);
  }
  console.log('本机服务已启动：http://127.0.0.1:' + PORT);
}

function killPreviousTunnel() {
  try {
    const prev = JSON.parse(fs.readFileSync(PID_FILE, 'utf8'));
    if (prev && prev.pid) {
      process.kill(prev.pid);
      console.log('已停掉上一次的隧道进程（pid ' + prev.pid + '）');
    }
  } catch { /* 没有旧隧道，或者已经退出 */ }
}

const PROVIDERS = [
  {
    name: 'cloudflared',
    label: 'Cloudflare 快速隧道',
    available: () => fs.existsSync(CF),
    cmd: CF,
    args: ['tunnel', '--url', `http://127.0.0.1:${PORT}`, '--no-autoupdate'],
    findUrl: (text) => {
      const m = text.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/);
      return m ? m[0] : null;
    },
    failed: (text) => /provisioning failed|failed to request quick Tunnel/i.test(text),
    waitMs: 30000,
  },
  {
    name: 'localhost.run',
    label: 'localhost.run SSH 隧道',
    available: () => fs.existsSync(SSH),
    cmd: SSH,
    args: [
      '-T',
      '-o', 'BatchMode=yes',
      '-o', 'StrictHostKeyChecking=no',
      '-o', 'UserKnownHostsFile=NUL',
      '-o', 'ServerAliveInterval=30',
      '-o', 'ServerAliveCountMax=3',
      '-o', 'ExitOnForwardFailure=yes',
      '-R', `80:localhost:${PORT}`,
      'nokey@localhost.run',
    ],
    findUrl: (text) => {
      const m = text.match(/https:\/\/[a-z0-9-]+\.(?:app\.)?lhr\.life/);
      return m ? m[0] : null;
    },
    failed: (text) => /Permission denied|Could not request remote forwarding|Connection refused|Connection reset/i.test(text),
    waitMs: 45000,
  },
];

/** 前台运行一个隧道；拿到地址后继续守着，直到隧道退出或被 Ctrl+C */
function runTunnel(p) {
  return new Promise((resolve) => {
    const child = spawn(p.cmd, p.args, {
      cwd: ROOT,
      stdio: ['inherit', 'pipe', 'pipe'],
      env: process.env,
    });
    let url = null;
    let buffer = '';
    let finished = false;
    const finish = (result) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      resolve(result);
    };
    const timer = setTimeout(() => {
      if (url) return;
      console.log(`\n[${p.label}] ${p.waitMs / 1000} 秒内没拿到地址，换下一个方案。`);
      try { child.kill(); } catch { /* ignore */ }
      finish({ url: null });
    }, p.waitMs);

    const onData = (chunk) => {
      const text = chunk.toString();
      process.stdout.write(text);
      if (url) return;
      buffer += text;
      const found = p.findUrl(buffer);
      if (found) {
        url = found;
        fs.writeFileSync(URL_FILE, url + '\n', 'utf8');
        try {
          fs.writeFileSync(PID_FILE, JSON.stringify({ pid: child.pid, provider: p.name, url, startedAt: Date.now() }));
        } catch { /* ignore */ }
        console.log('\n\n==================== 公网地址 ====================');
        console.log('  ' + url);
        console.log('  手机任意网络 / 浏览器直接打开这个地址');
        console.log('  保持这个窗口开着；关掉窗口或电脑睡眠后地址失效');
        console.log('==================================================\n');
        finish({ url, child });
      } else if (p.failed(buffer)) {
        console.log(`\n[${p.label}] 这次没开通，换下一个方案。`);
        try { child.kill(); } catch { /* ignore */ }
        finish({ url: null });
      }
    };
    child.stdout.on('data', onData);
    child.stderr.on('data', onData);
    child.on('exit', (code) => {
      if (url) {
        console.log(`\n[${p.label}] 隧道已关闭（退出码 ${code}）。重新运行本脚本可以拿一个新地址。`);
        finish({ url, child });
      } else {
        console.log(`\n[${p.label}] 进程退出（退出码 ${code}），没有拿到地址。`);
        finish({ url: null });
      }
    });
    child.on('error', (err) => {
      console.log(`\n[${p.label}] 启动失败：${err.message}`);
      finish({ url: null });
    });
  });
}

(async () => {
  fs.mkdirSync(DATA, { recursive: true });
  await ensureServer();
  killPreviousTunnel();

  for (const p of PROVIDERS) {
    if (!p.available()) {
      console.log(`跳过 ${p.label}（本机没有对应程序）`);
      continue;
    }
    console.log(`\n正在尝试 ${p.label} ...`);
    const result = await runTunnel(p);
    if (result.url) {
      // 拿到地址：自检一次；之后子进程还活着，Node 会继续守着，直到隧道退出
      try {
        const res = await fetch(result.url + '/api/health', { signal: AbortSignal.timeout(20000) });
        console.log('公网自检：' + (res.ok ? '可以打开 ✅' : '返回 ' + res.status));
      } catch {
        console.log('公网自检暂时没通，等几秒再刷新试试。');
      }
      console.log('（保持这个窗口开着；按 Ctrl+C 关闭隧道）');
      return;
    }
  }
  console.error('\n所有隧道方案都没成功。可以稍后再试一次，或者检查网络/防火墙。');
  process.exitCode = 1;
})().catch((err) => {
  console.error('开公网地址失败：' + (err && err.message ? err.message : err));
  process.exitCode = 1;
});
