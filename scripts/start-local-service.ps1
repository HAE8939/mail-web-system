$ErrorActionPreference = "Stop"

$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

Write-Host ""
Write-Host "Outlook Mail Local Service Launcher" -ForegroundColor Cyan
Write-Host "Frontend: https://hae8939.github.io/mail-web-system/"
Write-Host "Local service: http://127.0.0.1:8787"
Write-Host ""

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
  Write-Host "Node.js was not found. Please install Node.js first, then run this launcher again." -ForegroundColor Red
  exit 1
}

$env:MAIL_ALLOWED_ORIGINS = "https://hae8939.github.io"
$env:MAIL_SERVICE_PORT = "8787"

$clientId = Read-Host "Enter Microsoft app Client ID"
$clientId = $clientId.Trim()
if (-not $clientId) {
  Write-Host "Client ID is required. Startup canceled." -ForegroundColor Red
  exit 1
}
$env:OUTLOOK_CLIENT_ID = $clientId
Write-Host "Client ID is set for this window only. It is not written into the public frontend." -ForegroundColor Green
Write-Host ""

$useProxy = Read-Host "Should backend access Microsoft through a proxy? Type y for proxy, or press Enter for no proxy"
if ($useProxy.Trim().ToLowerInvariant() -eq "y") {
  $port = Read-Host "Enter local proxy port"
  $port = $port.Trim()
  if (-not ($port -match "^\d{2,5}$")) {
    Write-Host "Invalid proxy port. Startup canceled." -ForegroundColor Red
    exit 1
  }
  $env:MAIL_PROXY = "http://127.0.0.1:$port"
  Write-Host "Backend proxy enabled: $env:MAIL_PROXY" -ForegroundColor Green
} else {
  Remove-Item Env:MAIL_PROXY -ErrorAction SilentlyContinue
  Write-Host "Backend proxy disabled." -ForegroundColor Yellow
}

Write-Host ""
Write-Host "Keep this window open while using the mail system. Closing it stops the local service." -ForegroundColor Yellow
Write-Host ""

node server.js
