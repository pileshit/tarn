@echo off
setlocal
REM Tarn (Norn Lab) — Zero-Dependency Pure-Stdlib Windows Launcher
REM Requires only stock Python 3.10+ (zero pip / pyserial installs).

set "SCRIPT_DIR=%~dp0"
set "REPO_DIR=%SCRIPT_DIR%"
if not exist "%REPO_DIR%studio\server.py" if exist "%SCRIPT_DIR%..\studio\server.py" (
  for %%I in ("%SCRIPT_DIR%..") do set "REPO_DIR=%%~fI\"
)
if not exist "%REPO_DIR%studio\server.py" (
  echo [Tarn] Cannot locate studio\server.py next to this script.
  pause
  exit /b 1
)

if "%TARN_PORT%"=="" (
  if not "%CHAMELEON_STUDIO_PORT%"=="" (
    set "TARN_PORT=%CHAMELEON_STUDIO_PORT%"
  ) else (
    set "TARN_PORT=8765"
  )
)
echo Starting Tarn (Norn Lab) on http://127.0.0.1:%TARN_PORT% ...

where py >nul 2>&1
if %ERRORLEVEL% EQU 0 (
  py -3 "%REPO_DIR%packaging\launcher.py" --host 127.0.0.1 --port "%TARN_PORT%" %*
  exit /b %ERRORLEVEL%
)

python "%REPO_DIR%packaging\launcher.py" --host 127.0.0.1 --port "%TARN_PORT%" %*
exit /b %ERRORLEVEL%
