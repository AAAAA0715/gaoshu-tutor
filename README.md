# 鲸鱼高数 · 期末保底刷题系统

一个给高数期末复习用的小网站：注册账号 → 摸底 → 按“最常考优先”安排每天的题 → 记录掌握度 → 错题自动回炉。

- 面向：**湖北经济学院 · 软件工程大一上**，《高等数学（上）（第二版）》余胜春、陈贵词 主编，科学出版社 2021（ISBN 9787030694935）
- 题库：57 题，覆盖教材上册 6 章（函数与极限、导数与微分、微分中值定理与导数的应用、不定积分、定积分、定积分的应用），其中 **38 道标记为“高频必考”**，19 道为常考/进阶
- 技术：Node.js（≥20）+ PostgreSQL（线上用 Render Postgres 等托管库；本地用嵌入式 PGlite，无需装数据库）+ 原生 HTML/CSS/JS

## 本地启动

```powershell
cd gaoshu-tutor
npm install
node server.js
```

启动后终端会打印两种地址：

- **电脑浏览器**：<http://127.0.0.1:3210>
- **手机 / 平板（同一 Wi-Fi）**：终端里打印的 `http://<局域网IP>:3210`，登录后也能在「设置 → 手机 / 平板访问」里看到并复制

本地默认用 `data/pgdata` 里的嵌入式 PGlite 数据库保存账号与进度（不用装 PostgreSQL）。手机和电脑打开的是同一个服务、同一个数据库，同一账号进度同步。手机端做了适配（响应式布局、大号点击区域、输入框不触发 iOS 自动缩放、刘海屏安全区）。

## 公网地址（推荐 Render 免费托管）

同一 Wi-Fi 直连在校园网/防火墙下常打不开；免费临时隧道（`start-public.cmd`）域名会轮换、限速，也不稳定。**短期（一两周）用 Render 免费 Web Service + 免费 Postgres 最省事**：只需 GitHub 账号登录，不用学校邮箱、不用信用卡，得到形如 `https://gaoshu-tutor.onrender.com` 的固定网址，手机任意网络都能打开。部署步骤和限制见 [DEPLOY.md](DEPLOY.md)。

- 项目里的 `render.yaml` 是一键 Blueprint：自动创建 Web Service + 免费 Postgres 并接好 `DATABASE_URL`
- `.github/workflows/keepalive.yml` 每 10 分钟 ping 一次，减少免费实例休眠
- 10 人同时在线：`node scripts/loadtest.js` 压测过 10 账号并发 × 20 次提交全部成功；每个同学注册自己的账号即可

## 已实现的功能

| 功能 | 说明 |
|---|---|
| 手机 / 电脑双端 | 响应式布局；部署到公网后任意网络访问；同一账号进度同步 |
| 多人同时在线 | 多账号并发，10 人同时刷题压测通过（200 次提交 0 失败） |
| 账号 | 用户名 + 密码注册/登录，scrypt 加密，HttpOnly Cookie 会话，进度按账号保存 |
| 摸底测验 | 新号先做最多 12 道高频必考题（每章 2 道），不占今日额度，测完自动排复习 |
| 高频优先 | 出题先挑“高频必考”（`freq=1`）档，这一档都接触了才落到常考/进阶档 |
| 保底专练 | 只刷高频必考题，先把最常考的题型练稳 |
| 每日计划 | 先清到期复习，再学新题；每日新题/复习有上限，可自己改 |
| 间隔重复 | 答对：盒 1 → 2 → 3 → 4，间隔 1 → 3 → 7 天，盒 4 后间隔翻倍（7 → 14 → 28…）；答错 10 分钟后重现 |
| 自信度校准 | 每题勾选“确定 / 不太确定 / 蒙的”；把握程度影响下次间隔；“确定却做错”会直接降回盒 0 并重点回炉 |
| 交错练习 | 知识点按掌握度排序后轮着出题，连续两题不落在同一章（有别的章可选时） |
| 错题本 | 最近一次答错的题自动进来；回炉做对就移出；可一键“重做错题” |
| 掌握度 | 每题掌握盒 0–4，叠加“逾期遗忘衰减”，按知识点求平均得到 0–100 的掌握度 |
| 统计 | 近 14 天刷题柱状图、各章掌握度、自信度正确率 |
| 设置 | 考试日期、每日新题上限、每日复习上限 |

## 测试与脚本

- `node scripts/smoke.js`：80 项端到端检查（内存数据库，不动正式数据）
- `node scripts/loadtest.js`：10 个账号并发刷题
- `node scripts/ui-check.js`：无头 Edge 截图检查手机 390×844 和电脑 1280×900 布局（需本机装有 Edge）
- `node scripts/public.js`：临时公网隧道，仅作演示（不稳定）
- `sudo bash deploy/install.sh`：部署到自己的 Linux 服务器（见 [DEPLOY.md](DEPLOY.md)）

常用环境变量：

- `PORT`：端口，默认 3210
- `DATABASE_URL`：PostgreSQL 连接串；设置后使用它，否则用本地 PGlite
- `GAOSHU_PGDATA`：本地 PGlite 数据目录（默认 `data/pgdata`；设为 `:memory:` 用内存库，测试用）

## 项目结构

```
gaoshu-tutor/
├─ server.js              HTTP 入口、账号会话、API 路由
├─ render.yaml            Render Blueprint：Web Service + 免费 Postgres
├─ src/
│  ├─ db.js               PostgreSQL / PGlite 连接、建表、种子同步
│  ├─ learning.js         选题、判题、间隔安排、掌握度、统计
│  └─ seed-data.js        题库（TOPICS + QUESTIONS + 高频标签）
├─ public/                单页前端（index.html / app.js / style.css）
├─ scripts/               冒烟测试、并发测试、界面自检、临时隧道
├─ deploy/                systemd 服务模板 + Linux 一键部署脚本
├─ .github/workflows/     每 10 分钟保活 Render 服务
└─ data/                  本地运行时数据（PGlite 目录；已 gitignore）
```

## 加题 / 改题

编辑 `src/seed-data.js` 里的 `QUESTIONS` 数组，重启即可（按 `id` upsert，不会清掉已有账号进度）：

- 选择题：`kind: 'choice'`，`options: [...]`，`answer` 为正确选项下标（从 0 开始）
- 填空题：`kind: 'fill'`，`accept: ['可接受写法', ...]`，`answer` 为展示的标准答案
- 高频标签：把题目 `id` 加进文件末尾的 `HIGH_FREQ` 集合

## 微信小程序

小程序需要：注册小程序 AppID（本人实名/微信）、HTTPS 请求域名（境内还要备案）、微信开发者工具上传并提交审核，个人主体对 web-view 套网页也有限制。它并不比公网网页省事；建议先把公网网页发到微信里直接打开（可添加到主屏幕），确认要原生小程序时再复用同一套题库和算法另写页面。
