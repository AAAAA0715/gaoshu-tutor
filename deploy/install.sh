#!/usr/bin/env bash
# 在 Linux 服务器上安装并启动「鲸鱼高数」
# 用法：把整个 gaoshu-tutor 文件夹上传到服务器后，执行：
#   sudo bash deploy/install.sh
# 可选：sudo PORT=3210 bash deploy/install.sh

set -euo pipefail

APP_DIR="$(cd "$(dirname "$0")/.." && pwd)"
PORT="${PORT:-3210}"

need_node() {
  node -e '
    const [a, b] = process.versions.node.split(".").map(Number);
    process.exit(a > 22 || (a === 22 && b >= 5) ? 0 : 1);
  ' >/dev/null 2>&1
}

if ! command -v node >/dev/null 2>&1 || ! need_node; then
  echo "需要 Node.js >= 22.5（内置 SQLite），当前不满足，尝试安装 Node 22 ..."
  if command -v apt-get >/dev/null 2>&1; then
    curl -fsSL https://deb.nodesource.com/setup_22.x -o /tmp/nodesource_setup.sh
    bash /tmp/nodesource_setup.sh
    apt-get install -y nodejs
  else
    echo "无法自动安装，请先手动安装 Node.js >= 22.5（如用 nvm：nvm install 22）后再运行本脚本。"
    exit 1
  fi
fi

NODE_BIN="$(command -v node)"
echo "使用 Node: $($NODE_BIN -v) ($NODE_BIN)"

# 安装依赖（pg / pglite）；没设置 DATABASE_URL 时用内置的本地 PGlite 数据库
cd "$APP_DIR"
NODE_ENV=production npm install --omit=dev --no-audit --no-fund

mkdir -p "$APP_DIR/data"
sed -e "s#__APP_DIR__#$APP_DIR#g" \
    -e "s#__NODE__#$NODE_BIN#g" \
    -e "s#__PORT__#$PORT#g" \
    "$APP_DIR/deploy/gaoshu.service" > /etc/systemd/system/gaoshu.service

systemctl daemon-reload
systemctl enable gaoshu
systemctl restart gaoshu

# 本机防火墙（如果装了 ufw）
if command -v ufw >/dev/null 2>&1; then
  ufw allow "${PORT}/tcp" >/dev/null 2>&1 || true
fi

sleep 1
echo
echo "本机自检：$(curl -fsS "http://127.0.0.1:${PORT}/api/health" || echo 失败)"
IP="$(hostname -I 2>/dev/null | awk '{print $1}')"
echo
echo "=============================================="
echo "  部署完成！"
echo "  手机/电脑访问：http://${IP}:${PORT}"
echo "  注意：云服务器安全组要放行 TCP ${PORT} 端口"
echo "  查看日志：journalctl -u gaoshu -f"
echo "  数据文件：${APP_DIR}/data/gaoshu.db（记得备份）"
echo "=============================================="
