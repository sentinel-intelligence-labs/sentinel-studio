@echo off
setlocal
cd /d "%~dp0"
if not exist "runtime\node.exe" (
  echo Extract the entire ZIP file first, then run this launcher again.
  pause
  exit /b 1
)
"runtime\node.exe" "backend\launcher.cjs"
if errorlevel 1 pause

