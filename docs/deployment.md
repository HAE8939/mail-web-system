# 发布说明

## 上传 GitHub 前

请确认不要提交这些本机敏感文件：

- `data/accounts.json`
- `data/backups/`
- `outlook_full_backup_*.md`
- `.env`

这些路径已经写入 `.gitignore`。如果 Git 状态里看到它们是 `!!`，说明已被忽略，是正常的。

## GitHub 建议提交文件

- `.github/workflows/pages.yml`
- `.gitignore`
- `.env.example`
- `README.md`
- `server.js`
- `public/`
- `docs/`
- `data/.gitkeep`

## GitHub Pages

这是静态页面项目，不需要构建步骤。

- 发布来源：GitHub Actions
- 发布目录：`public`

仓库里已经包含工作流文件：

```yaml
.github/workflows/pages.yml
```

## 本机服务

GitHub Pages 只托管前端界面。账号文件、refresh token、邮件读取仍然留在本机服务：

```powershell
$env:MAIL_PROXY="http://127.0.0.1:7890"
$env:MAIL_SERVICE_PASSWORD="换成你的服务密码"
$env:MAIL_ALLOWED_ORIGINS="https://你的用户名.github.io"
node server.js
```

浏览器访问 GitHub Pages 页面时，会连接 `http://127.0.0.1:8787` 读写本机账号文件。
