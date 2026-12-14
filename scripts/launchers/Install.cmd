@echo off
setlocal
node -e "process.exit(Number(process.versions.node.split('.')[0]) < 24 ? 1 : 0)" 2>nul
if errorlevel 1 (
  echo Install Node.js 24 or newer from https://nodejs.org/en/download, then open this file again.
  pause
  exit /b 1
)
node "%~dp0cli.mjs" install
set "result=%errorlevel%"
echo.
pause
exit /b %result%
