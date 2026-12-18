@echo off
setlocal
cd /d "%~dp0"
if not exist "node_modules\playwright\package.json" goto setup
if not exist "dist\index.html" goto setup
echo Open http://127.0.0.1:4317 when the server is ready.
echo To stop Testigo, press Ctrl+C in this window.
call npm start
exit /b %errorlevel%
:setup
echo Setup is incomplete. Run Setup-Testigo.cmd first.
exit /b 1
