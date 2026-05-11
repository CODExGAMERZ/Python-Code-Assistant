"""
Python Code Assistant — Flask Backend
Serves frontend, proxies Ollama, runs Python code, lints code.
"""

import os
import sys
import re
import json
import time
import tempfile
import subprocess
import platform
import requests
from flask import Flask, request, Response, jsonify, send_from_directory, stream_with_context
from flask_cors import CORS

# Always resolve paths relative to this script, not the CWD
BASE_DIR = os.path.dirname(os.path.abspath(__file__))

app = Flask(__name__, static_folder=BASE_DIR)
CORS(app)

OLLAMA_BASE = os.environ.get("OLLAMA_HOST", "http://localhost:11434").rstrip("/")
VERSION = "1.0.0"

# ─── Static file serving ──────────────────────────────────────────────────────

@app.route("/")
def index():
    return send_from_directory(BASE_DIR, "index.html")

@app.route("/css/<path:filename>")
def css(filename):
    return send_from_directory(os.path.join(BASE_DIR, "css"), filename)

@app.route("/js/<path:filename>")
def js(filename):
    return send_from_directory(os.path.join(BASE_DIR, "js"), filename)

# ─── Ollama proxy routes ───────────────────────────────────────────────────────

@app.route("/api/ollama/tags", methods=["GET"])
def ollama_tags():
    try:
        r = requests.get(f"{OLLAMA_BASE}/api/tags", timeout=6)
        data = r.json()
        # Normalise: ensure every model entry has a `name` field
        models = data.get("models", [])
        cleaned = []
        for m in models:
            name = m.get("name") or m.get("model") or ""
            if name:
                cleaned.append({
                    "name": name,
                    "size": m.get("size", 0),
                    "modified_at": m.get("modified_at", ""),
                    "details": m.get("details", {}),
                })
        return jsonify({"models": cleaned}), 200
    except requests.exceptions.ConnectionError:
        return jsonify({"error": "Cannot connect to Ollama. Is it running?", "models": []}), 503
    except Exception as e:
        return jsonify({"error": str(e), "models": []}), 503

@app.route("/api/ollama/chat", methods=["POST"])
def ollama_chat():
    """Streaming proxy to Ollama /api/chat"""
    body = request.get_json(force=True)
    def generate():
        try:
            with requests.post(
                f"{OLLAMA_BASE}/api/chat",
                json=body,
                stream=True,
                timeout=180
            ) as r:
                for line in r.iter_lines():
                    if line:
                        yield line + b"\n"
        except requests.exceptions.ConnectionError as e:
            yield json.dumps({"error": "Ollama not reachable. Run: ollama serve"}).encode() + b"\n"
        except Exception as e:
            yield json.dumps({"error": str(e)}).encode() + b"\n"
    return Response(stream_with_context(generate()), mimetype="application/x-ndjson")

@app.route("/api/ollama/generate", methods=["POST"])
def ollama_generate():
    """Non-streaming proxy to Ollama /api/generate"""
    body = request.get_json(force=True)
    try:
        r = requests.post(f"{OLLAMA_BASE}/api/generate", json=body, timeout=120)
        return Response(r.content, status=r.status_code, mimetype="application/json")
    except Exception as e:
        return jsonify({"error": str(e)}), 503

# ─── Run Python code ───────────────────────────────────────────────────────────

@app.route("/api/run", methods=["POST"])
def run_code():
    data = request.get_json(force=True)
    code = data.get("code", "")
    stdin_input = data.get("stdin", "")

    if not code.strip():
        return jsonify({"ok": False, "stdout": "", "stderr": "No code provided.", "returncode": 1})

    tmp_path = None
    try:
        # Write code to a temp file
        with tempfile.NamedTemporaryFile(
            mode="w", suffix=".py", prefix="py_run_",
            delete=False, encoding="utf-8"
        ) as f:
            f.write(code)
            tmp_path = f.name

        t_start = time.time()
        proc = subprocess.run(
            [sys.executable, tmp_path],
            input=stdin_input,
            capture_output=True,
            text=True,
            timeout=10
        )
        elapsed = round(time.time() - t_start, 3)

        return jsonify({
            "ok": proc.returncode == 0,
            "stdout": proc.stdout,
            "stderr": proc.stderr,
            "returncode": proc.returncode,
            "elapsed": elapsed
        })
    except subprocess.TimeoutExpired:
        return jsonify({
            "ok": False,
            "stdout": "",
            "stderr": "Execution timed out (10s limit).",
            "returncode": -1,
            "elapsed": 10
        })
    except Exception as e:
        return jsonify({"ok": False, "stdout": "", "stderr": str(e), "returncode": -1})
    finally:
        if tmp_path and os.path.exists(tmp_path):
            os.unlink(tmp_path)

# ─── Lint Python code ──────────────────────────────────────────────────────────

@app.route("/api/lint", methods=["POST"])
def lint_code():
    data = request.get_json(force=True)
    code = data.get("code", "")

    if not code.strip():
        return jsonify({"ok": True, "issues": []})

    tmp_path = None
    try:
        with tempfile.NamedTemporaryFile(
            mode="w", suffix=".py", prefix="py_lint_",
            delete=False, encoding="utf-8"
        ) as f:
            f.write(code)
            tmp_path = f.name

        # Try flake8 first
        issues = []
        try:
            result = subprocess.run(
                ["flake8", "--max-line-length=100",
                 "--format=%(row)d||%(col)d||%(code)s||%(text)s", tmp_path],
                capture_output=True, text=True, timeout=10
            )
            raw = result.stdout.strip()
            if raw:
                for line in raw.splitlines():
                    parts = line.split("||")
                    if len(parts) >= 4:
                        code_str = parts[2].strip()
                        severity = "error" if code_str.startswith("E") else "warning"
                        issues.append({
                            "line": int(parts[0]),
                            "col": int(parts[1]),
                            "severity": severity,
                            "message": parts[3].strip()
                        })
            return jsonify({"ok": True, "issues": issues, "tool": "flake8"})
        except FileNotFoundError:
            pass  # flake8 not installed, fall back to py_compile

        # Fallback: py_compile
        try:
            result = subprocess.run(
                [sys.executable, "-m", "py_compile", tmp_path],
                capture_output=True, text=True, timeout=10
            )
            if result.returncode != 0:
                # Parse syntax error from stderr
                stderr = result.stderr.strip()
                line_num = 1
                msg = stderr
                m = re.search(r'line (\d+)', stderr)
                if m:
                    line_num = int(m.group(1))
                issues.append({
                    "line": line_num,
                    "col": 1,
                    "severity": "error",
                    "message": stderr.split("\n")[-1].strip() if stderr else "Syntax error"
                })
            return jsonify({"ok": True, "issues": issues, "tool": "py_compile"})
        except Exception as e2:
            return jsonify({"ok": False, "issues": [], "error": str(e2)})

    except Exception as e:
        return jsonify({"ok": False, "issues": [], "error": str(e)})
    finally:
        if tmp_path and os.path.exists(tmp_path):
            os.unlink(tmp_path)

# ─── Health check ──────────────────────────────────────────────────────────────

@app.route("/api/health", methods=["GET"])
def health():
    # Check flake8
    flake8_ok = False
    try:
        subprocess.run(["flake8", "--version"], capture_output=True, timeout=3)
        flake8_ok = True
    except Exception:
        pass

    # Check pylint
    pylint_ok = False
    try:
        subprocess.run(["pylint", "--version"], capture_output=True, timeout=3)
        pylint_ok = True
    except Exception:
        pass

    # Check Ollama
    ollama_ok = False
    try:
        r = requests.get(f"{OLLAMA_BASE}/api/tags", timeout=3)
        ollama_ok = r.status_code == 200
    except Exception:
        pass

    return jsonify({
        "ok": True,
        "python_version": platform.python_version(),
        "flake8": flake8_ok,
        "pylint": pylint_ok,
        "ollama": ollama_ok,
        "version": VERSION,
        "platform": platform.system()
    })

# ─── Entry point ──────────────────────────────────────────────────────────────

if __name__ == "__main__":
    port = int(os.environ.get("PORT", 5050))
    print(f"\n  🐍 Python Code Assistant v{VERSION}")
    print(f"  ─────────────────────────────────────────")
    print(f"  Open → http://localhost:{port}")
    print(f"  Ollama → {OLLAMA_BASE}")
    print(f"  Press Ctrl+C to stop\n")
    app.run(host="0.0.0.0", port=port, debug=False, threaded=True)
