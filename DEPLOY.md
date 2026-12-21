# 部署到公网：让 10+ 个同学随时打开同一个网址

## 先说结论

- 这个系统本身**已经支持多账号、多人同时在线**：每个同学注册自己的账号，进度各自保存；同一账号手机、电脑登录进度同步。
- 免费“内网穿透”隧道（localhost.run / trycloudflare 等）域名会轮换、带宽被限、还可能直接 429，**不适合把链接发给 10 个同学**。
- 稳定做法：把项目放到一台**公网 Linux 服务器**上。2 核 2G 足够 10～50 人同时刷题；不需要 Redis / MySQL。
- 需要一个你自己注册的云服务器账号（实名认证），我这边没法替你注册或付款。

## 需要准备

1. 一台 Linux 云服务器（2 核 2G 足够），Ubuntu 22.04 / 24.04 最省事：
   腾讯云轻量、阿里云轻量、华为云、学生机等都可以（学生优惠通常几十元/年）。
2. 在云控制台的“安全组 / 防火墙”里加一条**入站规则**：TCP `3210` 端口放行。
3. 可选：一个域名（想用 `https://` 再弄；直接用 `http://服务器IP:3210` 手机浏览器也能打开）。

## 方式一：一键脚本（推荐）

1. 在电脑上把整个 `gaoshu-tutor` 文件夹打包成 zip。
2. 用云服务器网页控制台的“文件上传”，或宝塔 / WinSCP，把文件夹传到服务器，比如 `/root/gaoshu-tutor`。
3. 用云服务器网页终端登录，执行：

```bash
cd /root/gaoshu-tutor
sudo bash deploy/install.sh
```

脚本会：检查/安装 Node.js 22（`node:sqlite` 需要 Node ≥ 22.5）、写 systemd 服务并设置开机自启、放行本机 ufw 防火墙、启动服务并打印访问地址。

4. 手机 / 电脑浏览器打开终端打印的：

```
http://服务器IP:3210
```

常用命令：

```bash
systemctl status gaoshu     # 看状态
journalctl -u gaoshu -f      # 看日志
systemctl restart gaoshu     # 重启
```

数据存在 `gaoshu-tutor/data/gaoshu.db`（含 `-wal`、`-shm`），偶尔拷贝一份就是备份。更新代码后重启服务即可；题库种子会自动同步，账号进度保留。

## 方式二：Docker

服务器装了 Docker 的话：

```bash
docker build -t gaoshu-tutor .
docker run -d --name gaoshu -p 3210:3210 -v gaoshu-data:/app/data --restart unless-stopped gaoshu-tutor
```

## 方式三：GitHub 仓库 + Azure for Students（免费额度，推荐学生用）

Azure for Students 官方页面写明：**免费、无需信用卡，送 $100 额度，12 个月内可用**（以官网当前页面为准）。开一台最小 Linux 虚拟机，就能 24 小时跑本项目，固定公网 IP，10 个同学同时刷题没问题。

### 1. 把代码推到 GitHub

本项目已经 `git init` 并提交好了。打开 <https://github.com/new> 新建一个空仓库（比如 `gaoshu-tutor`，**不要**勾选 README），然后在本机 PowerShell 执行：

```powershell
cd "C:\Users\123\OneDrive\文档\deepseek-harness\default-workspace\gaoshu-tutor"
git remote add origin https://github.com/你的GitHub用户名/gaoshu-tutor.git
git push -u origin main
```

第一次 push 会弹出 GitHub 登录（浏览器授权即可）。如果提示 `remote origin already exists`，把第一行换成 `git remote set-url origin ...`。

### 2. 激活 Azure for Students

1. 打开 <https://azure.microsoft.com/zh-cn/free/students/>，用微软账号登录（没有就注册一个）。
2. 按页面要求做学生身份验证（学校邮箱，或上传学生证 / 学信网学籍在线验证报告）。
3. 收到 $100 额度后进 Azure 门户。可以不信用卡；不要点升级成按量付费。

### 3. 创建一台最小 Linux 虚拟机

在 Azure 门户里「创建资源 → 虚拟机」：

- 映像：Ubuntu 22.04 LTS 或 24.04 LTS
- 规格：**B1s**（1 核 1G）或 **B1ms**（1 核 2G），别选大规格/GPU
- 区域：东亚（香港）或日本东部
- 身份验证：SSH 公钥（让 Azure 生成新密钥对，下载私钥保存好）
- 创建后进「网络 → 网络安全组 → 入站安全规则」，添加一条允许 TCP **3210** 的入站规则
- 在虚拟机概览页记下**公网 IP**

### 4. 登录虚拟机部署

用 PowerShell：

```powershell
ssh -i 你下载的私钥.pem 用户名@公网IP
```

进去后：

```bash
sudo apt update && sudo apt install -y git
git clone https://github.com/你的GitHub用户名/gaoshu-tutor.git
cd gaoshu-tutor
sudo bash deploy/install.sh
```

脚本会检查/安装 Node 22、写好 systemd 开机自启、启动服务并打印访问地址：

```
http://公网IP:3210
```

手机、电脑浏览器打开这个地址，发给同学就行；每个人注册自己的账号。以后更新代码：在仓库 `git push` 后，服务器上 `git pull && sudo systemctl restart gaoshu`。

费用控制：B1s 大约每月几美元，$100 额度约够一年；不用时在 Azure 门户停止/删除虚拟机。一定要选最小规格，并留意额度。

## 方式四：其他免费平台（备选）

- Render 免费 Web Service：**闲置 15 分钟会自动休眠，下次打开冷启动约 1 分钟；免费实例不能挂持久磁盘，本地 SQLite 会在重启/重新部署/休眠时丢失**（官方文档明确说明），免费 Postgres 30 天到期。所以当前 SQLite 版**不适合**直接放 Render 当正式服务；要用得先改造成外部持久数据库。
- 可以问问学校实验室 / 社团有没有能放小服务的服务器。
- 如果真的等不及：我可以把数据库改成可在免费平台上外接托管数据库的版本，但工作量更大、体验也更差；优先推荐 Azure 虚拟机或便宜的学生云服务器。

## 多人同时用

- 每个同学注册自己的账号，互不影响；同一个账号多端登录，进度同步。
- 已用 10 个账号并发 × 每人 20 次提交（200 次）压测：成功 200、失败 0，总耗时约 2.7 秒。
- SQLite 已开 WAL 和 busy_timeout，10～50 人规模单进程足够。

## HTTPS（可选）

想要 `https://你的域名`：

- 国内服务器 + 域名需要备案；海外服务器不用备案但国内访问可能慢。
- 装好域名解析后，用 Caddy 反代本机 3210 端口即可（自动申请证书）：

```
你的域名 {
    reverse_proxy 127.0.0.1:3210
}
```

## 关于微信小程序

小程序需要：注册 AppID（本人实名）、HTTPS 请求域名、微信开发者工具上传、提交审核；个人主体对 web-view 套网页也有限制。它并没有比网页更省事，而且后端最后还是这台服务器。建议先用公网网址，微信里直接打开就行；真要做原生小程序，可以复用同一套题库和算法，另写 `pages/` 页面。
