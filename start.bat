@echo off
title Python Code Assistant
color 0A
setlocal enabledelayedexpansion

echo.
echo  ==============================================
echo   Python Code Assistant  ^|  Powered by Ollama
echo  ==============================================
echo.

:: ── Resolve directory of THIS script ──────────────────────────────────────────
:: So it works no matter where you double-click it from.
set "SCRIPT_DIR=%~dp0"
cd /d "%SCRIPT_DIR%"

:: ── Check Python ───────────────────────────────────────────────────────────────
python --version >nul 2>&1
if %errorlevel% neq 0 (
    echo  [ERROR] Python not found.
    echo  Install from: https://www.python.org/downloads/
    echo  Make sure to tick "Add Python to PATH" during install.
    echo.
    pause
    exit /b 1
)

for /f "tokens=*" %%i in ('python --version 2^>^&1') do set PYVER=%%i
echo  [OK] %PYVER%

:: ── Install / update Python packages ──────────────────────────────────────────
echo.
echo  [..] Installing dependencies (flask, flask-cors, requests, flake8)...
python -m pip install flask flask-cors requests flake8 --quiet --upgrade
if %errorlevel% neq 0 (
    echo  [WARN] pip install had warnings - continuing anyway.
)
echo  [OK] Dependencies ready.

:: ── Check Ollama ───────────────────────────────────────────────────────────────
echo.
ollama --version >nul 2>&1
if %errorlevel% neq 0 (
    echo  [WARN] Ollama not found in PATH.
    echo         Download: https://ollama.com
    echo         After install, open a terminal and run:
    echo           ollama pull qwen2.5-coder:1.5b
    echo           ollama serve
) else (
    for /f "tokens=*" %%i in ('ollama --version 2^>^&1') do echo  [OK] Ollama %%i
)

:: ── Launch server in a NEW window (so this window stays free) ──────────────────
echo.
echo  [..] Starting Flask server on http://localhost:5050 ...
start "Python Code Assistant - Server" cmd /k "cd /d "%SCRIPT_DIR%" && python server.py"

:: ── Wait for Flask to be ready (poll /api/health) ─────────────────────────────
echo  [..] Waiting for server to be ready...
set READY=0
for /l %%i in (1,1,20) do (
    if !READY! == 0 (
        timeout /t 1 /nobreak >nul
        curl -s -o nul -w "%%{http_code}" http://localhost:5050/api/health 2>nul | findstr "200" >nul
        if !errorlevel! == 0 (
            set READY=1
            echo  [OK] Server is up^^!
        )
    )
)

:: Fallback: if curl isn't available just wait 3 seconds
if !READY! == 0 (
    echo  [..] curl not found - waiting 3s then opening browser anyway...
    timeout /t 3 /nobreak >nul
)

:: ── Open browser ──────────────────────────────────────────────────────────────
echo  [..] Opening http://localhost:5050 in your browser...
start "" "http://localhost:5050"

echo.
echo  ============================================
echo   App running at: http://localhost:5050
echo   Server window: "Python Code Assistant - Server"
echo   Close that window to stop the server.
echo  ============================================
echo.
pause
endlocal
