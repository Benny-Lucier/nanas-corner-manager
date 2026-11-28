@echo off
title Nana's Corner Manager
cd /d "%~dp0"

rem Already running? Just open the dashboard.
curl -s -o nul http://127.0.0.1:3000/ && (
  start "" http://localhost:3000
  exit /b
)

where node >nul 2>nul || (
  echo Node.js is not installed. Download the LTS version from https://nodejs.org, then try again.
  pause
  exit /b 1
)

echo Starting Nana's Corner Manager...
echo Keep this window open while you use the dashboard. Close it to stop.
echo.
node server.js
pause
