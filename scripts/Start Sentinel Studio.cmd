@echo off
setlocal
cd /d "%~dp0"
if not exist "runtime\node.exe" (
  echo Extract the entire ZIP file first, then run this launcher again.
  pause
  exit /b 1
)
set STUDIO_RESTARTABLE=1
if exist "runtime\node.new.exe" move /y "runtime\node.new.exe" "runtime\node.exe" >nul
rem Studio runs without this window, which closes once Studio is open. If Studio does not start, it runs here instead, so
rem the error can be read.
if "%STUDIO_BACKGROUND%"=="1" goto start
if "%STUDIO_NO_OPEN%"=="1" goto start
"runtime\node.exe" "backend\start-hidden.cjs" open
if not errorlevel 1 exit /b 0
:start
rem An update may bring a new Node.js runtime, which can only replace the old one while Studio is stopped.
if exist "runtime\node.new.exe" move /y "runtime\node.new.exe" "runtime\node.exe" >nul
"runtime\node.exe" "backend\launcher.cjs"
if %errorlevel%==75 goto start
rem In the background nobody can press a key, so only a window waits after an error.
if errorlevel 1 if not "%STUDIO_BACKGROUND%"=="1" pause
