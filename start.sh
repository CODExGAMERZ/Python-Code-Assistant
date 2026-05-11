#!/usr/bin/env bash
set -e

echo ""
echo "  ╔════════════════════════════════════════════╗"
echo "  ║      🐍  Python Code Assistant            ║"
echo "  ║         Powered by Ollama                 ║"
echo "  ╚════════════════════════════════════════════╝"
echo ""

# Check Python 3
if ! command -v python3 &>/dev/null; then
    if ! command -v python &>/dev/null; then
        echo "  [ERROR] Python 3 not found."
        echo "  Install via: brew install python3 (macOS) or apt install python3 (Ubuntu)"
        exit 1
    fi
    PYTHON=python
else
    PYTHON=python3
fi

echo "  [OK] $($PYTHON --version)"

# Install dependencies
echo ""
echo "  Installing/updating dependencies..."
$PYTHON -m pip install flask flask-cors requests flake8 --quiet --upgrade

# Check Ollama
if command -v ollama &>/dev/null; then
    echo "  [OK] Ollama found: $(ollama --version 2>/dev/null | head -1)"
else
    echo ""
    echo "  [WARN] Ollama not found."
    echo "  Download from: https://ollama.com"
    echo "  After installing, run:"
    echo "    ollama pull qwen2.5-coder:1.5b"
    echo "    ollama serve"
    echo ""
fi

echo ""
echo "  ─────────────────────────────────────────────"
echo "  Make sure Ollama is running:  ollama serve"
echo "  Pull a model if needed:"
echo "    ollama pull qwen2.5-coder:1.5b"
echo "  ─────────────────────────────────────────────"
echo ""
echo "  Starting Flask server..."
echo "  Open: http://localhost:5050"
echo ""

cd "$(dirname "$0")"
$PYTHON server.py
