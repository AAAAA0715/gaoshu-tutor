# 部署到公网（Railway 免费试用版 · 适合期末这一两周）

> ✅ 2026-12-21 已部署完成：<https://gaoshu-tutor-production.up.railway.app> （项目 illustrated-embrace：服务 gaoshu-tutor + Postgres；自定义域名/重新部署步骤见下）

> Render 免费版现在要绑信用卡验证身份，学生没有卡就别走了。改用 Railway：官方文档写明 **Free/Trial 不需要信用卡**，新账号有 30 天试用 + 一次性 $5 额度，正好覆盖这两周。需要信用卡的平台都先跳过。

## 为什么是 Railway

- 只要 **GitHub 账号**登录，不用学校邮箱、不用学信网、不用绑卡
- 新账号 30 天 Trial：**$5 一次性额度，服务不休眠**；正式 Free 计划每月也有 $5 额度（服务空闲 5–10 分钟会休眠，数据保留）
- 支持一键加 PostgreSQL，正好接我们现在的数据库代码
- 免费范围：每个项目最多 3 个服务、单服务最高 1 vCPU / 0.5 GB RAM、1 个 0.5 GB 卷；我们这点用量，Node 服务 + Postgres 两周远低于 $5
- 得到网址形如 `https://gaoshu-tutor-production-xxxx.up.railway.app`

## 部署步骤

1. 打开 <https://railway.com>，点 **Login** → **Login with GitHub**，授权 Railway 访问你的 GitHub
2. 控制台点 **New Project** → **Deploy from GitHub repo** → 选 `AAAAA0715/gaoshu-tutor`
   - Railway 会自动识别仓库里的 `Dockerfile`（Node 22 + `npm install` + `node server.js`），开始构建部署
   - 不用填构建命令；`PORT` Railway 会自己注入，我们的 `server.js` 已读取 `process.env.PORT`
3. 在同一个项目里点 **New / + Create** → **Database** → **PostgreSQL**，等它创建好
4. 点你的 Web 服务 → **Variables**（变量）→ 新增变量：
   - 名称：`DATABASE_URL`
   - 值：用 **Add Reference**（添加引用）选 Postgres 服务的 `DATABASE_URL`；等价于手写 `${{Postgres.DATABASE_URL}}`（服务名以实际为准）
   - 保存后 Railway 会自动重新部署
5. 点 Web 服务 → **Settings** → **Networking** → **Generate Domain**（生成域名），得到 `https://xxxx.up.railway.app`
6. 打开这个网址，等构建完成（首次约 2–4 分钟）；看到登录页就成功了
7. 把网址发给同学，每人注册自己的账号即可（10 人同时在线已压测过）

## 注意

- 不要绑定银行卡、不要升级 Hobby 计划；试用期过后会自动转 Free 计划（每月 $5 额度，服务会休眠但数据保留）
- 新账号可能是 "Limited Trial"（取决于 GitHub 账号年龄/活跃度）：只是限制服务访问外网的端口，我们只连 Railway 自己的 Postgres，不影响
- 如果 Railway 提示要绑卡/付款，先停一下告诉我，别填
- 试用期 30 天、$5 用完后服务会停；我们只用两周，到期后可以不管或删除项目
- 站点是公开的，密码别用常用的；2 周后不用就在 Railway 项目里删除
- 本地验证：`npm install` 后 `node scripts/smoke.js`（80 项）、`node scripts/loadtest.js`（10 人并发）

## 其它备选

- 自己的云服务器 / 学生轻量服务器：上传仓库后 `sudo bash deploy/install.sh`（会装依赖，没设 `DATABASE_URL` 时用本地 PGlite 文件库），地址 `http://服务器IP:3210`；Docker 也可用 `Dockerfile`
- 纯静态 GitHub Pages 版：完全免费不要卡，但账号和进度只能存各自浏览器（不支持跨设备同步），需要重写前端；实在不想折腾第三方账号时的保底选择
- 微信小程序：需要 AppID（实名）、HTTPS 域名（境内备案）、审核；先把公网网页做好，微信里直接打开即可
