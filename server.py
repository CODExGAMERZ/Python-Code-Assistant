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

# Always resolve paths relative to THIS script file, not the shell cwd
BASE_DIR = os.path.dirname(os.path.abspath(__file__))

# static_folder=None — we serve everything via explicit routes below
app = Flask(__name__, static_folder=None)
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
    """Return list of installed Ollama models."""
    try:
        r = requests.get(f"{OLLAMA_BASE}/api/tags", timeout=6)
        data = r.json()
        models = []
        for m in data.get("models", []):
            name = m.get("name") or m.get("model") or ""
            if name:
                models.append({
                    "name": name,
                    "size": m.get("size", 0),
                    "modified_at": m.get("modified_at", ""),
                    "details": m.get("details", {}),
                })
        return jsonify({"models": models}), 200
    except requests.exceptions.ConnectionError:
        return jsonify({"error": "Cannot connect to Ollama. Run: ollama serve", "models": []}), 503
    except Exception as e:
        return jsonify({"error": str(e), "models": []}), 503


@app.route("/api/ollama/chat", methods=["POST"])
def ollama_chat():
    """Streaming proxy to Ollama /api/chat — browser never hits Ollama directly."""
    body = request.get_json(force=True)

    def generate():
        try:
            with requests.post(
                f"{OLLAMA_BASE}/api/chat",
                json=body,
                stream=True,
                timeout=180,
            ) as r:
                for raw_line in r.iter_lines():
                    if raw_line:
                        yield raw_line + b"\n"
        except requests.exceptions.ConnectionError:
            yield json.dumps({"error": "Ollama not reachable. Is 'ollama serve' running?"}).encode() + b"\n"
        except Exception as e:
            yield json.dumps({"error": str(e)}).encode() + b"\n"

    return Response(
        stream_with_context(generate()),
        mimetype="application/x-ndjson",
        headers={"X-Accel-Buffering": "no"},   # disable nginx buffering if behind proxy
    )


@app.route("/api/ollama/generate", methods=["POST"])
def ollama_generate():
    """Non-streaming proxy to Ollama /api/generate (used for quality checks)."""
    body = request.get_json(force=True)
    try:
        r = requests.post(f"{OLLAMA_BASE}/api/generate", json=body, timeout=180)
        return Response(r.content, status=r.status_code, mimetype="application/json")
    except requests.exceptions.ConnectionError:
        return jsonify({"error": "Ollama not reachable.", "response": ""}), 503
    except Exception as e:
        return jsonify({"error": str(e), "response": ""}), 503


# ─── Run Python code ───────────────────────────────────────────────────────────

@app.route("/api/run", methods=["POST"])
def run_code():
    data = request.get_json(force=True)
    code = data.get("code", "")
    stdin_data = data.get("stdin", "")

    if not code.strip():
        return jsonify({"ok": False, "stdout": "", "stderr": "No code provided.", "returncode": 1, "elapsed": 0})

    tmp_path = None
    try:
        with tempfile.NamedTemporaryFile(
            mode="w", suffix=".py", prefix="py_run_",
            delete=False, encoding="utf-8", dir=tempfile.gettempdir()
        ) as f:
            f.write(code)
            tmp_path = f.name

        t_start = time.time()
        proc = subprocess.run(
            [sys.executable, tmp_path],
            input=stdin_data or "",
            capture_output=True,
            text=True,
            timeout=10,
        )
        elapsed = round(time.time() - t_start, 3)

        return jsonify({
            "ok": proc.returncode == 0,
            "stdout": proc.stdout,
            "stderr": proc.stderr,
            "returncode": proc.returncode,
            "elapsed": elapsed,
        })
    except subprocess.TimeoutExpired:
        return jsonify({
            "ok": False, "stdout": "",
            "stderr": "⏱ Execution timed out (10s limit).",
            "returncode": -1, "elapsed": 10,
        })
    except Exception as e:
        return jsonify({"ok": False, "stdout": "", "stderr": str(e), "returncode": -1, "elapsed": 0})
    finally:
        if tmp_path and os.path.exists(tmp_path):
            try:
                os.unlink(tmp_path)
            except OSError:
                pass


# ─── Lint Python code ──────────────────────────────────────────────────────────

@app.route("/api/lint", methods=["POST"])
def lint_code():
    data = request.get_json(force=True)
    source = data.get("code", "")

    if not source.strip():
        return jsonify({"ok": True, "issues": [], "tool": "none"})

    tmp_path = None
    try:
        with tempfile.NamedTemporaryFile(
            mode="w", suffix=".py", prefix="py_lint_",
            delete=False, encoding="utf-8", dir=tempfile.gettempdir()
        ) as f:
            f.write(source)
            tmp_path = f.name

        issues = []

        # ── Try flake8 first ────────────────────────────────────────────────────
        try:
            result = subprocess.run(
                [
                    sys.executable, "-m", "flake8",
                    "--max-line-length=100",
                    "--format=%(row)d||%(col)d||%(code)s||%(text)s",
                    tmp_path,
                ],
                capture_output=True, text=True, timeout=10,
            )
            for line in result.stdout.strip().splitlines():
                parts = line.split("||")
                if len(parts) >= 4:
                    code_id = parts[2].strip()
                    severity = "error" if code_id.startswith(("E", "F")) else "warning"
                    issues.append({
                        "line": int(parts[0]),
                        "col": int(parts[1]),
                        "severity": severity,
                        "message": parts[3].strip(),
                    })
            return jsonify({"ok": True, "issues": issues, "tool": "flake8"})

        except (FileNotFoundError, subprocess.CalledProcessError):
            pass  # flake8 not available — fall back

        # ── Fallback: py_compile (syntax only) ─────────────────────────────────
        result = subprocess.run(
            [sys.executable, "-m", "py_compile", tmp_path],
            capture_output=True, text=True, timeout=10,
        )
        if result.returncode != 0:
            stderr = result.stderr.strip()
            line_num = 1
            m = re.search(r"line (\d+)", stderr)
            if m:
                line_num = int(m.group(1))
            msg = stderr.split("\n")[-1].strip() if stderr else "Syntax error"
            issues.append({"line": line_num, "col": 1, "severity": "error", "message": msg})

        return jsonify({"ok": True, "issues": issues, "tool": "py_compile"})

    except Exception as e:
        return jsonify({"ok": False, "issues": [], "error": str(e), "tool": "error"})
    finally:
        if tmp_path and os.path.exists(tmp_path):
            try:
                os.unlink(tmp_path)
            except OSError:
                pass


# ─── Health check ──────────────────────────────────────────────────────────────

@app.route("/api/health", methods=["GET"])
def health():
    flake8_ok = False
    try:
        r = subprocess.run(
            [sys.executable, "-m", "flake8", "--version"],
            capture_output=True, timeout=4,
        )
        flake8_ok = r.returncode == 0
    except Exception:
        pass

    ollama_ok = False
    ollama_models = 0
    try:
        r = requests.get(f"{OLLAMA_BASE}/api/tags", timeout=4)
        if r.status_code == 200:
            ollama_ok = True
            ollama_models = len(r.json().get("models", []))
    except Exception:
        pass

    return jsonify({
        "ok": True,
        "python_version": platform.python_version(),
        "platform": platform.system(),
        "flake8": flake8_ok,
        "ollama": ollama_ok,
        "ollama_models": ollama_models,
        "version": VERSION,
    })


# ─── Entry point ──────────────────────────────────────────────────────────────

if __name__ == "__main__":
    port = int(os.environ.get("PORT", 5050))
    print(f"\n  🐍 Python Code Assistant v{VERSION}")
    print(f"  {'─' * 44}")
    print(f"  Open   →  http://localhost:{port}")
    print(f"  Ollama →  {OLLAMA_BASE}")
    print(f"  Files  →  {BASE_DIR}")
    print(f"  Press Ctrl+C to stop\n")
    app.run(host="0.0.0.0", port=port, debug=False, threaded=True)
