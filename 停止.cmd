@echo off
rem ============================================================
rem  Cutout & Pattern Studio - stopper (just double-click)
rem
rem  Stops the backend (8787) and frontend (5173) started by
rem  启动.cmd / npm run start:app, and closes their service windows.
rem
rem  Safety rule: it only kills processes whose identity matches
rem  (api-server.mjs for the backend, vite for the frontend) or
rem  whose command line carries the launcher signature
rem  ("chcp 65001>nul && "). Anything else is SKIPPED and reported,
rem  so processes you started yourself in another terminal survive.
rem
rem  ASCII-only ON PURPOSE (see the header of 启动.cmd for why:
rem  cmd.exe re-reads .bat/.cmd byte-wise and chcp breaks non-ASCII).
rem
rem  Extra flags are forwarded as-is, e.g.:
rem      停止.cmd --dry-run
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
  echo.
  pause
  exit /b 1
)

"%NODE_BIN%" "scripts\stop.mjs" %*
set "RC=%ERRORLEVEL%"

echo.
echo ------------------------------------------------------------
echo Done. Press any key to close this window.
pause >nul
exit /b %RC%
