@echo off
cd /d "%~dp0" || exit /b 1
where node >nul 2>nul || (echo Install Node.js first, then reopen this launcher. & pause & exit /b 1)
node local-server.mjs --open
if errorlevel 1 pause
