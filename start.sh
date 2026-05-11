#!/usr/bin/env bash
set -e

# Resolve to the script's own directory so it works from anywhere
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

echo ""
echo "  =============================================="
echo "   Python Code Assistant  |  Powered by Ollama"
echo "  =============================================="
echo ""

# ── Find Python ────────────────────────────────────────────────────────────────
if command -v python3 &>/dev/null; then
    PYTHON=python3
elif command -v python &>/dev/null; then
    PYTHON=python
else
    echo "  [ERROR] Python not found."
    echo "  Install: brew install python3  (macOS)"
    echo "           sudo apt install python3  (Ubuntu/Debian)"
    exit 1
fi
echo "  [OK] $($PYTHON --version)"

# ── Install / update dependencies ─────────────────────────────────────────────
echo ""
echo "  [..] Installing dependencies..."
$PYTHON -m pip install flask flask-cors requests flake8 --quiet --upgrade
echo "  [OK] Dependencies ready."

# ── Check Ollama ───────────────────────────────────────────────────────────────
echo ""
if command -v ollama &>/dev/null; then
    echo "  [OK] Ollama found: $(ollama --version 2>/dev/null | head -1)"
else
    echo "  [WARN] Ollama not found."
    echo "         Install: https://ollama.com"
    echo "         Then run in a terminal:"
    echo "           ollama pull qwen2.5-coder:1.5b"
    echo "           ollama serve"
fi

# ── Launch Flask server in background ─────────────────────────────────────────
echo ""
echo "  [..] Starting Flask server on http://localhost:5050 ..."

# Launch in background, capture PID so we can show it
$PYTHON server.py &
SERVER_PID=$!

# ── Poll until ready (max 15s) ─────────────────────────────────────────────────
echo "  [..] Waiting for server to be ready..."
READY=0
for i in $(seq 1 15); do
    sleep 1
    if curl -s -o /dev/null -w "%{http_code}" http://localhost:5050/api/health 2>/dev/null | grep -q "200"; then
        READY=1
        echo "  [OK] Server is up!"
        break
    fi
done

if [ $READY -eq 0 ]; then
    echo "  [..] Server taking longer than expected — opening browser anyway..."
fi

# ── Open browser ───────────────────────────────────────────────────────────────
URL="http://localhost:5050"
echo "  [..] Opening $URL ..."

if command -v open &>/dev/null; then
    open "$URL"                          # macOS
elif command -v xdg-open &>/dev/null; then
    xdg-open "$URL" 2>/dev/null &        # Linux (X11/Wayland)
elif command -v wslview &>/dev/null; then
    wslview "$URL"                       # WSL
else
    echo "  [..] Could not auto-open browser. Go to: $URL"
fi

echo ""
echo "  =============================================="
echo "   App running at: $URL"
echo "   Server PID: $SERVER_PID"
echo "   Press Ctrl+C to stop the server."
echo "  =============================================="
echo ""

# Keep script alive so Ctrl+C kills the server cleanly
trap "echo ''; echo '  Stopping server (PID $SERVER_PID)...'; kill $SERVER_PID 2>/dev/null; exit 0" INT TERM
wait $SERVER_PID
