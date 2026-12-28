@echo off
setlocal enabledelayedexpansion
title ZEDCOM VideoAgent AI - Windows EXE Setup Builder

echo ========================================================
echo   ZEDCOM VideoAgent AI - Windows EXE Installer Builder
echo ========================================================
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js is not installed on this PC.
  echo Please install Node.js 20 LTS or newer from https://nodejs.org/
  echo Then double-click this file again.
  pause
  exit /b 1
)

echo [1/4] Installing project dependencies...
call npm install
if errorlevel 1 (
  echo [ERROR] npm install failed.
  pause
  exit /b 1
)

echo [2/4] Ensuring Electron installer tools are installed...
if not exist "node_modules\electron-builder" (
  call npm install -D electron electron-builder
  if errorlevel 1 (
    echo [ERROR] Failed to install electron-builder.
    pause
    exit /b 1
  )
)

echo [3/4] Building web studio and desktop backend server...
call npm run build
if errorlevel 1 (
  echo [ERROR] Frontend build failed.
  pause
  exit /b 1
)
call npm run build:server
if errorlevel 1 (
  echo [ERROR] Server bundle build failed.
  pause
  exit /b 1
)

echo [4/4] Packaging Windows .exe installer (NSIS Setup + Portable)...
call npx electron-builder --win nsis portable
if errorlevel 1 (
  echo [ERROR] Windows EXE packaging failed.
  pause
  exit /b 1
)

echo.
echo [SUCCESS] Your Windows EXE installer is ready inside the "release" folder!
start "" "release"
pause
