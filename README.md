# Outlook 邮箱网页管理系统

这是一个本地邮箱资产管理页面，支持导入 Outlook 邮箱资料、自动保存到本机文件、筛选备注、备份，以及通过本机服务读取邮件。

## 文件说明

- `public/index.html`：页面入口，适合上传到静态托管。
- `public/styles.css`：界面样式。
- `public/app.js`：导入、筛选、备注、体检、邮件读取、备份等前端逻辑。
- `server.js`：本机邮件读取服务，负责验证 refresh token 并调用 Microsoft Graph。
- `.env.example`：本机服务环境变量示例，不包含真实密码。
- `data/accounts.json`：本机明文账号库，自动创建，包含邮箱密码和 refresh token。
- `data/backups/`：本机完整备份归档，包含敏感信息，不应上传。
- `docs/`：操作说明文档。

## 推荐启动方式

先设置服务密码，再启动本机服务：

```powershell
$env:MAIL_SERVICE_PASSWORD="换成你自己的服务密码"
node server.js
```

可以参考 `.env.example` 里的变量名，但不要把真实 `.env` 或服务密码提交到 GitHub。

如果页面发布到 GitHub Pages，可以把你的 Pages 域名加入本机服务允许名单：

```powershell
$env:MAIL_ALLOWED_ORIGINS="https://你的用户名.github.io"
```

如果你的网络需要代理才能访问微软，可以同时设置：

```powershell
$env:MAIL_PROXY="http://127.0.0.1:7890"
$env:MAIL_SERVICE_PASSWORD="换成你自己的服务密码"
$env:MAIL_ALLOWED_ORIGINS="https://你的用户名.github.io"
node server.js
```

然后在浏览器打开：

```text
http://127.0.0.1:8787/
```

页面里的接口地址默认是：

```text
http://127.0.0.1:8787/api/mail-all
```

## 邮件读取规则

- 读取前可先点击“体检账号”，服务会用 `clientId + refreshToken` 验证令牌和 Microsoft Graph 邮件权限。
- 系统固定 Outlook Client ID：`9e5f94bc-e8a4-4e73-b8be-63364c29d753`。
- 个人 Outlook/Hotmail 账号不支持后台用邮箱密码直登微软；密码只用于确认记录完整。
- 如果 refresh token 失效，需要重新走微软交互授权，获取新的 refresh token 后再导入。
- 默认读取最新 5 封邮件，服务端最多允许 10 封，即使前端传更大数量也会截断。
- 服务只监听 `127.0.0.1`，并且不会把邮箱密码、refresh token、access token 写入日志。
- 重新授权的详细步骤见 `docs/reauthorization.md`。

## 导入格式

在“导入”页面粘贴文本时，每行一条账号，默认分隔符是 `----`：

```text
Email----Password----Client ID----Refresh Token
```

示例：

```text
user@outlook.com----邮箱密码----9e5f94bc-e8a4-4e73-b8be-63364c29d753----refresh_token
```

也可以导入本页面导出的完整 Markdown 备份，用来恢复标签、状态和备注。

## 接口

- `GET /health`：查看本机服务是否可用。
- `GET /api/accounts`：读取本机账号文件。
- `PUT /api/accounts`：保存本机账号文件。
- `POST /api/check-account`：体检账号和 refresh token。
- `POST /api/mail-all`：读取邮件，默认 `limit: 5`，最大 `limit: 10`。
- `POST /api/auth/device/start`：发起微软设备码授权。
- `POST /api/auth/device/poll`：授权完成后换取新的 refresh token。

## 备份提醒

`data/accounts.json` 和完整 Markdown 备份都包含明文密码、clientId、refresh token、标签、状态和备注。请像保管密码本一样保存它们，不要提交到 Git、同步到网盘或共享给他人。

## GitHub Pages 发布

准备上传 GitHub 时，只提交源码和静态页面，不要提交 `data/accounts.json`、`data/backups/`、`.env` 或任何完整备份文件。它们已经写入 `.gitignore`。

仓库已包含 GitHub Actions 工作流：`.github/workflows/pages.yml`。推送到 `main` 分支后，它会把 `public/` 目录发布到 GitHub Pages。

发布前在 GitHub 仓库设置里打开 Pages，并把 Source 设为 GitHub Actions。

这个静态页面仍会连接你本机的 `http://127.0.0.1:8787` 服务来读取和保存账号文件。也就是说，GitHub Pages 只托管界面，账号数据和邮件读取仍留在你自己的电脑上。

更完整的发布清单见 `docs/deployment.md`。
