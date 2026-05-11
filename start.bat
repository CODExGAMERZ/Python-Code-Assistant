@echo off
title Python Code Assistant
color 0A

echo.
echo  ╔════════════════════════════════════════════╗
echo  ║      🐍  Python Code Assistant            ║
echo  ║         Powered by Ollama                 ║
echo  ╚════════════════════════════════════════════╝
echo.

:: Check Python
python --version >nul 2>&1
if %errorlevel% neq 0 (
    echo  [ERROR] Python not found. Please install Python 3.8+
    echo  https://www.python.org/downloads/
    pause
    exit /b 1
)

echo  [OK] Python found
for /f "tokens=*" %%i in ('python --version') do echo       %%i

:: Install Python packages
echo.
echo  Installing/updating dependencies...
pip install flask flask-cors requests flake8 --quiet --upgrade

:: Check Ollama
ollama --version >nul 2>&1
if %errorlevel% neq 0 (
    echo.
    echo  [WARN] Ollama not found in PATH.
    echo  Download from: https://ollama.com
    echo  After installing, run: ollama pull qwen2.5-coder:1.5b
    echo  Then run: ollama serve
    echo.
) else (
    echo  [OK] Ollama found
)

echo.
echo  ─────────────────────────────────────────────
echo  Make sure Ollama is running (ollama serve)
echo  and you have pulled a model, e.g.:
echo    ollama pull qwen2.5-coder:1.5b
echo  ─────────────────────────────────────────────
echo.

:: Launch
echo  Starting Flask server...
echo  Open: http://localhost:5050
echo.
python server.py

pause
