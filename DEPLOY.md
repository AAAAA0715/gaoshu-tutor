# 部署到公网（Render 免费版 · 适合期末这一两周）

## 为什么用这个方案

- 只需要 **GitHub 账号**登录 Render；不用学校邮箱、不用学信网、不用 Azure、不用信用卡（若注册过程中要你绑卡，先停一下告诉我）
- 一个 **免费 Web Service + 一个免费 Postgres**，按 Render 官方文档：
  - Free Postgres **创建后 30 天到期**——正好覆盖期末这两周，之后别继续用正式数据
  - Free Web Service **闲置 15 分钟会休眠**，下次请求约 1 分钟冷启动；休眠时本地文件会丢，所以本项目用 Postgres 存数据，不用本地文件
  - 每个 workspace 每月 750 免费实例小时；免费实例 0.1 CPU / 512 MB，10 个同学够用
- 部署后得到固定网址，形如 `https://gaoshu-tutor.onrender.com`，手机任意网络/浏览器都能打开
- 仓库里的 `.github/workflows/keepalive.yml` 每 10 分钟访问一次，尽量让服务不休眠（GitHub Actions 免费）

## 部署步骤（网页点几下就行）

1. 打开 <https://dashboard.render.com/register> → 用 **GitHub** 登录（授权 Render 访问你的仓库）
2. 在 Render 控制台点右上角 **New +**（新建）
3. 选 **Blueprint**（蓝图）
4. 选择仓库 `AAAAA0715/gaoshu-tutor`，点 **Connect / Apply**
5. Render 会读取 `render.yaml`，自动创建：
   - Web Service：`gaoshu-tutor`（build：`npm install`，start：`npm start`，health check：`/api/health`）
   - Postgres：`gaoshu-db`（free，singapore）
   - 并把数据库的 `DATABASE_URL` 自动注入到 Web Service
6. 等部署完成（首次约 2–5 分钟），面板会显示访问地址 `https://gaoshu-tutor.onrender.com`
   - 如果名字别的账号占了，Render 可能给名字加后缀；以面板显示的实际地址为准
   - 实际地址如果不是 `gaoshu-tutor.onrender.com`，把 `.github/workflows/keepalive.yml` 里的网址改成你的地址（改完 push 一下）
7. 用手机打开地址试一下：第一次可能要等约 1 分钟（冷启动），之后正常刷
8. 发给同学：每人注册自己的账号就行（10 人同时在线已压测）

## 注意

- **别把数据库升级成付费**；免费库 30 天后过期、宽限 14 天后会连同数据删除
- 免费实例可能被 Render 随时重启/维护；重启后数据在 Postgres 里不会丢
- 免费套餐每月 750 实例小时，若整月一直醒着约 744 小时，接近上限；我们只用两周，横跨 12 月/1 月两个账期，够用
- 站点是公开的，密码别用常用密码；不要发违法违规内容
- 2 周后不用了：Render 控制台里删除 Web Service 和 Postgres 就行

## 出问题怎么办

- 打不开/一直转圈：Render 冷启动约 1 分钟，等等刷新；长时间不行去 Render 面板看 Logs
- Build 失败：看日志；大概率是依赖没装好（`npm install`）或 Node 版本，`package.json` 已声明 `node >= 20`
- 数据库连不上：确认 Web Service 和 Postgres 都在 **singapore** 区域；`DATABASE_URL` 是 Render 自动注入的
- 本地验证代码：`npm install` 后 `node scripts/smoke.js`（80 项）；`node scripts/loadtest.js`（10 人并发）

## 备选方案

- **自己的 Linux 服务器 / 云服务器**：上传仓库 → `sudo bash deploy/install.sh`（脚本会装依赖；没设 `DATABASE_URL` 时用本地 PGlite 文件数据库），地址 `http://服务器IP:3210`；Docker 可用 `Dockerfile`。
- **Azure for Students**：需要学校邮箱或学生认证材料，流程长；现在不推荐折腾。
- **微信小程序**：需要 AppID（实名）、HTTPS 域名（境内备案）、审核；先把公网网页做好，微信里直接打开即可。
