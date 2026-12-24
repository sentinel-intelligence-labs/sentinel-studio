@echo off
setlocal
cd /d "%~dp0"
if not exist "runtime\node.exe" (
  echo Extract the entire ZIP file first, then run this launcher again.
  pause
  exit /b 1
)
set STUDIO_RESTARTABLE=1
:start
rem An update may bring a new Node.js runtime, which can only replace the old one while Studio is stopped.
if exist "runtime\node.new.exe" move /y "runtime\node.new.exe" "runtime\node.exe" >nul
"runtime\node.exe" "backend\launcher.cjs"
if %errorlevel%==75 goto start
rem In the background nobody can press a key, so only a window waits after an error.
if errorlevel 1 if not "%STUDIO_BACKGROUND%"=="1" pause
