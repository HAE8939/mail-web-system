$ErrorActionPreference = "Stop"

$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

Write-Host ""
Write-Host "Outlook 邮箱本机服务启动器" -ForegroundColor Cyan
Write-Host "前端页面：https://hae8939.github.io/mail-web-system/"
Write-Host "本机服务：http://127.0.0.1:8787"
Write-Host ""

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
  Write-Host "未检测到 Node.js。请先安装 Node.js，然后重新运行本启动器。" -ForegroundColor Red
  exit 1
}

$env:MAIL_ALLOWED_ORIGINS = "https://hae8939.github.io"
$env:MAIL_SERVICE_PORT = "8787"

$clientId = Read-Host "请输入 Microsoft 应用 Client ID"
$clientId = $clientId.Trim()
if (-not $clientId) {
  Write-Host "Client ID 不能为空，已取消启动。" -ForegroundColor Red
  exit 1
}
$env:OUTLOOK_CLIENT_ID = $clientId
Write-Host "已设置 Client ID。本窗口内生效，不会写入公开前端页面。" -ForegroundColor Green
Write-Host ""

$useProxy = Read-Host "后端访问微软接口是否需要走代理？输入 y 使用代理，直接回车则不使用"
if ($useProxy.Trim().ToLowerInvariant() -eq "y") {
  $port = Read-Host "请输入本机代理端口"
  $port = $port.Trim()
  if (-not ($port -match "^\d{2,5}$")) {
    Write-Host "代理端口格式不正确，已取消启动。" -ForegroundColor Red
    exit 1
  }
  $env:MAIL_PROXY = "http://127.0.0.1:$port"
  Write-Host "已启用后端代理：$env:MAIL_PROXY" -ForegroundColor Green
} else {
  Remove-Item Env:MAIL_PROXY -ErrorAction SilentlyContinue
  Write-Host "未启用后端代理。" -ForegroundColor Yellow
}

Write-Host ""
Write-Host "服务启动后请保持此窗口打开。关闭窗口即停止本机服务。" -ForegroundColor Yellow
Write-Host ""

node server.js
