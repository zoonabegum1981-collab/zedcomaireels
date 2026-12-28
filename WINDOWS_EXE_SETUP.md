# ZEDCOM VideoAgent AI — Windows `.exe` Setup Guide

This package contains everything needed to compile a native Windows installer (`ZEDCOM VideoAgent AI Setup.exe`) and a standalone portable `.exe`.

## Option 1 — Build `.exe` in 1 Click on Windows (Fastest)
1. Extract this ZIP archive to a folder (e.g. `C:\ZEDCOM-VideoAgent`).
2. Make sure **Node.js 20 LTS or newer** is installed from https://nodejs.org/.
3. Double-click **`scripts\build-windows-exe.bat`** (or run `.\scripts\build-windows-exe.ps1` in PowerShell).
4. When finished, the `release\` folder opens automatically containing:
   - **`ZEDCOM VideoAgent AI-Setup-1.0.0-x64.exe`** (Full installer with Start Menu & Desktop shortcuts)
   - **`ZEDCOM VideoAgent AI-Portable-1.0.0-x64.exe`** (No-install single executable)

## Option 2 — Build Automatically on GitHub Actions (No Local Install Needed)
1. Upload/push this extracted folder to a GitHub repository.
2. Open the **Actions** tab → select **Build Windows EXE Setup** → click **Run workflow**.
3. Download **`ZEDCOM-VideoAgent-AI-Windows-EXE`** containing the compiled `.exe` installer.

## Optional API Keys (Local Only)
To enable AI story/voice generation and YouTube uploads inside your desktop app, copy `.env.example` to `.env` in either:
- `%APPDATA%\ZEDCOM VideoAgent AI\.env` (recommended — survives upgrades), or
- Next to the installed `.exe` file.

Never commit your real `.env` file to GitHub.
