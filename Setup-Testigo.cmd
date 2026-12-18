@echo off
setlocal
cd /d "%~dp0"
node -e "if(Number(process.versions.node.split('.')[0])<24)process.exit(1)" >nul 2>&1
if errorlevel 1 (
  echo Install Node.js 24 or newer from https://nodejs.org/ then try again.
  exit /b 1
)
call npm ci
if errorlevel 1 exit /b 1
call npm run build
if errorlevel 1 exit /b 1
if /i "%~1"=="--no-browser" goto done
call npm run setup:browsers
if errorlevel 1 exit /b 1
:done
echo Setup complete. Run Start-Testigo.cmd to open the local server.
exit /b 0
