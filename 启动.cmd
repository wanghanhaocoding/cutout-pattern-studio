@echo off
rem ============================================================
rem  Cutout & Pattern Studio - unified launcher (just double-click)
rem
rem  ASCII-only ON PURPOSE: cmd.exe reads a .bat/.cmd byte-wise
rem  and re-reads after each command, so changing the codepage
rem  (chcp 65001) would corrupt any non-ASCII bytes further down.
rem  All user-facing text is printed by scripts\launch.mjs (UTF-8).
rem
rem  Extra flags are forwarded as-is, e.g.:
rem      启动.cmd --check
rem      启动.cmd --dry-run
rem      启动.cmd --no-open
rem ============================================================
chcp 65001 >nul
setlocal
cd /d "%~dp0"

set "NODE_BIN="
if exist "runtime\node.exe" (
  set "NODE_BIN=%CD%\runtime\node.exe"
) else (
  where node >nul 2>nul
  if not errorlevel 1 set "NODE_BIN=node"
)

if not defined NODE_BIN (
  echo.
  echo [ERROR] "node" was not found in PATH and no bundled runtime\node.exe exists.
  echo         Please install Node.js ^(v22 or newer^) from https://nodejs.org/ first,
  echo         or download the Windows portable zip from GitHub Releases.
  echo.
  pause
  exit /b 1
)

if not exist "node_modules" (
  if exist "runtime\node.exe" (
    echo.
    echo [ERROR] Portable package is incomplete: "node_modules" folder is missing.
    echo         Please re-extract the full zip archive and retry.
    echo.
    pause
    exit /b 1
  )
  echo.
  echo [INFO] First-time launch detected: installing dependencies ^(npm install^)...
  echo.
  call npm install
  if errorlevel 1 (
    echo.
    echo [ERROR] npm install failed. Please check your network and retry.
    echo.
    pause
    exit /b 1
  )
)

"%NODE_BIN%" "scripts\launch.mjs" %*
set "RC=%ERRORLEVEL%"

if "%RC%"=="0" (
  rem success: give the user a moment to read the result, then close.
  rem Abs paths + ping (not timeout): a Git Bash / MSYS PATH could shadow them,
  rem and timeout.exe refuses to run when stdin is not a console.
  "%SystemRoot%\System32\ping.exe" -n 2 -w 1000 127.0.0.1 >nul 2>nul
  exit /b 0
)

echo.
echo Launcher exited with code %RC%. Window kept open so you can read the error.
pause
exit /b %RC%
