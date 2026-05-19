# Outlook 邮箱网页管理系统

这是一个本地邮箱资产管理页面。前端已发布到 GitHub Pages，本机 Node 服务负责读取和保存本地账号文件，并通过 Microsoft Graph 读取 Outlook 邮件。

访问地址：

```text
https://hae8939.github.io/mail-web-system/
```

## 当前结构

- `public/`：GitHub Pages 发布的前端页面。
- `server.js`：本机邮件服务，负责账号文件读写、refresh token 体检、邮件读取和重新授权。
- `data/accounts.json`：本机明文账号库，自动创建，包含邮箱密码和 refresh token。
- `data/backups/`：本机完整备份归档，包含敏感信息，不上传 GitHub。
- `docs/reauthorization.md`：重新授权说明。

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

## 换电脑使用

1. 在新电脑安装 Node.js。
2. 克隆仓库：

```powershell
git clone https://github.com/HAE8939/mail-web-system.git
cd mail-web-system
```

3. 把原电脑的 `data/accounts.json` 复制到新电脑同一路径。
4. 双击 `启动本机服务.bat`，或按上面的命令手动启动。
5. 打开 GitHub Pages 地址使用。

## 导入格式

在“导入”页面粘贴文本时，每行一条账号，默认分隔符是 `----`：

```text
Email----Password----Refresh Token
```

示例：

```text
user@outlook.com----邮箱密码----refresh_token
```

旧四段格式仍可导入，但 Client ID 不会在前端页面公开显示。也可以导入本页面导出的完整 Markdown 备份，用来恢复标签、状态和备注。

## 邮件读取规则

- Outlook Client ID 由本机服务启动时通过 `OUTLOOK_CLIENT_ID` 提供，不在公开前端页面中明文展示。
- 个人 Outlook/Hotmail 账号不支持后台用邮箱密码直登微软；密码只用于确认记录完整。
- 如果 refresh token 失效，需要重新走微软交互授权。
- 默认读取最新 5 封邮件，服务端最多允许 10 封。
- 本机服务只监听 `127.0.0.1`，账号数据和邮件读取都留在本机。

## 敏感文件

`data/accounts.json` 和完整 Markdown 备份都包含明文密码、clientId、refresh token、标签、状态和备注。请像保管密码本一样保存它们，不要提交到 Git、同步到网盘或共享给他人。
