@echo off
title Raat Basera Connect - demo
cd /d "%~dp0frontend"
where node >nul 2>nul || (echo Node.js is not installed. Install the LTS version from https://nodejs.org and run this file again. & pause & exit /b 1)
if not exist node_modules (echo Installing packages, this takes about a minute... & call npm install)
set VITE_DEMO=1
start "" cmd /c "timeout /t 8 >nul & start http://localhost:5173"
echo Starting the demo website. Keep this window open. Press Ctrl+C to stop.
call npm run dev
pause
