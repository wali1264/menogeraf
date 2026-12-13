@echo off
chcp 65001 >nul
cd /d "%~dp0"
title Gharjistan University Central Library System

echo ============================================================
echo   Gharjistan University - Central Library Management System
echo   Starting local server...
echo ============================================================
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js is not installed on this computer.
  echo Please install Node.js 22 LTS from: https://nodejs.org/
  echo After installation, double-click this file again.
  echo.
  pause
  exit /b 1
)

if not exist "node_modules" (
  echo [1/2] First-time setup: installing required packages...
  call npm install
  if errorlevel 1 (
    echo.
    echo [ERROR] Package installation failed. Check internet connection and try again.
    pause
    exit /b 1
  )
)

echo [2/2] Launching server on http://localhost:3000 ...
echo Keep this window open while using the software. Close it to stop the server.
echo.

start "" cmd /c "timeout /t 3 /nobreak >nul && start http://localhost:3000"
call npm run dev
if errorlevel 1 (
  echo.
  echo [ERROR] Server exited unexpectedly. Make sure Node.js 22.12+ LTS is installed.
  pause
)
