# 重新授权

## 重新获取 refresh token

1. 启动本机服务并打开页面。
2. 在“邮件读取”里选择需要修复的账号，确认接口模式为“安全 POST JSON”。
3. 输入服务密码，点击“重新授权”。
4. 页面会显示微软设备码和授权链接，打开链接并登录当前邮箱账号。
5. 授权完成后回到页面，点击“检查授权结果”。
6. 成功后页面会把新的 refresh token 写回当前账号，并自动保存到 `data/accounts.json`。

如果微软登录的账号和当前选中的邮箱不一致，页面不会覆盖 refresh token。

## 固定 Client ID

系统固定使用 Outlook Client ID：

```text
9e5f94bc-e8a4-4e73-b8be-63364c29d753
```

导入、体检、读取邮件和重新授权都会使用这个 Client ID。账号文件里保留 `clientId` 字段只是为了兼容备份格式。

这个流程需要逐个邮箱登录授权；不能用邮箱密码批量静默生成个人 Outlook 账号的 refresh token。
