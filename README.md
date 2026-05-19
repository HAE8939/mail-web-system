# Outlook 邮箱网页管理系统

一个面向 Outlook / Hotmail 邮箱资产管理的本机化网页工具。它把公开前端和私密后端拆开：界面可以部署在 GitHub Pages，真正的账号库、Refresh Token、邮件读取和重新授权流程都留在使用者自己的电脑上完成。

项目适合需要批量管理 Outlook 邮箱、检查 refresh token 可用性、快速读取收件箱/垃圾箱邮件、维护账号备注和标签的场景。相比依赖第三方邮件接口，它把控制权收回到本机服务，减少外部接口不可控、令牌暴露和批量请求浪费的问题。

在线前端：

```text
https://hae8939.github.io/mail-web-system/
```

## 特点

- **本机账号库**：账号数据保存到 `data/accounts.json`，由本机 Node 服务读写，不依赖浏览器缓存作为长期存储。
- **前后端隔离**：GitHub Pages 只托管静态页面；邮箱密码、Refresh Token、Client ID 和邮件内容不会提交到 GitHub。
- **Outlook 令牌体检**：读取邮件前可先验证 refresh token 是否可换取 access token，并确认 Microsoft Graph 邮件权限。
- **邮件读取节流**：默认读取最新 5 封，服务端最多允许 10 封，减少不必要的资源消耗。
- **重新授权流程**：支持微软 device code 授权，refresh token 失效后可重新生成并写回本地账号库。
- **批量管理能力**：支持导入、搜索、筛选、标签、状态、备注、删除、备份导出等常用账号管理操作。
- **敏感信息收敛**：Client ID 由本机服务启动时提供，公开前端只显示隐藏占位，不在页面源码中写死具体值。

## 工作方式

```text
GitHub Pages 前端
        |
        | 浏览器访问 127.0.0.1
        v
本机 Node 服务
        |
        | 读取 / 保存
        v
data/accounts.json
        |
        | 调用 Microsoft Graph
        v
Outlook 邮件
```

也就是说，网页地址可以固定公开，但真正的数据和邮件读取只发生在本机。

## 本机启动

Windows 下推荐双击：

```text
启动本机服务.bat
```

启动器会提示输入 Microsoft 应用 Client ID，并询问后端访问微软接口是否需要走代理。代理端口因 VPN 工具不同而不同，请按你本机 VPN 的实际端口填写。

也可以手动启动：

```powershell
$env:OUTLOOK_CLIENT_ID="你的微软应用 Client ID"
$env:MAIL_ALLOWED_ORIGINS="https://hae8939.github.io"
node server.js
```

如果这台电脑需要代理才能访问微软：

```powershell
$env:MAIL_PROXY="http://127.0.0.1:你的代理端口"
$env:OUTLOOK_CLIENT_ID="你的微软应用 Client ID"
$env:MAIL_ALLOWED_ORIGINS="https://hae8939.github.io"
node server.js
```

服务默认监听：

```text
http://127.0.0.1:8787
```

## 导入格式

在“导入”页面粘贴文本时，每行一条账号，默认分隔符是 `----`：

```text
Email----Password----Client ID----Refresh Token
```

示例：

```text
user@outlook.com----邮箱密码----你的 Microsoft 应用 Client ID----refresh_token
```

Client ID 不应写成固定公开值。启动本机服务时也需要提供同一个 Client ID，才能体检令牌、读取邮件或重新授权。

也可以导入本页面导出的完整 Markdown 备份，用来恢复标签、状态和备注。

## 项目结构

- `public/`：GitHub Pages 发布的静态前端。
- `server.js`：本机邮件服务，负责账号文件读写、refresh token 体检、邮件读取和重新授权。
- `scripts/start-local-service.ps1`：Windows 本机服务启动脚本。
- `启动本机服务.bat`：双击启动入口。
- `data/.gitkeep`：保留本机数据目录。
- `docs/reauthorization.md`：重新授权说明。

## 邮件读取规则

- Outlook Client ID 由本机服务启动时通过 `OUTLOOK_CLIENT_ID` 提供，不在公开前端页面中明文展示。
- 个人 Outlook/Hotmail 账号不支持后台用邮箱密码直登微软；密码只用于确认记录完整。
- 如果 refresh token 失效，需要重新走微软交互授权。
- 默认读取最新 5 封邮件，服务端最多允许 10 封。
- 本机服务只监听 `127.0.0.1`，账号数据和邮件读取都留在本机。

## 安全提醒

`data/accounts.json` 和完整 Markdown 备份都包含明文密码、Client ID、refresh token、标签、状态和备注。请像保管密码本一样保存它们，不要提交到 Git、同步到网盘或共享给他人。
