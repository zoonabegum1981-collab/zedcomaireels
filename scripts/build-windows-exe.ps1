$ErrorActionPreference = "Stop"

Write-Host "========================================================" -ForegroundColor Cyan
Write-Host "  ZEDCOM VideoAgent AI - Windows EXE Installer Builder  " -ForegroundColor Cyan
Write-Host "========================================================" -ForegroundColor Cyan

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
  Write-Host "[ERROR] Node.js is required. Install Node.js 20+ from https://nodejs.org/" -ForegroundColor Red
  exit 1
}

Write-Host "[1/4] Installing dependencies..." -ForegroundColor Yellow
npm install

if (-not (Test-Path "node_modules/electron-builder")) {
  Write-Host "[2/4] Installing Electron & electron-builder..." -ForegroundColor Yellow
  npm install -D electron electron-builder
}

Write-Host "[3/4] Building frontend & desktop backend bundle..." -ForegroundColor Yellow
npm run build
npm run build:server

Write-Host "[4/4] Compiling Windows NSIS Setup (.exe) & Portable (.exe)..." -ForegroundColor Yellow
npx electron-builder --win nsis portable

Write-Host "`n[SUCCESS] Output ready in .\release\" -ForegroundColor Green
Start-Process explorer.exe ".\release"
