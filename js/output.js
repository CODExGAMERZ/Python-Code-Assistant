/**
 * compiler.js — Run Python code via /api/run
 * Python Code Assistant
 */

const Runner = (() => {

  let _running = false;
  let _onResult = null;

  async function run(code, stdin = "") {
    if (_running) return;
    if (!code || !code.trim()) {
      return { ok: false, stdout: "", stderr: "No code to run.", returncode: 1 };
    }

    _running = true;
    try {
      const resp = await fetch("/api/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, stdin }),
      });

      if (!resp.ok) {
        throw new Error(`Server error: HTTP ${resp.status}`);
      }

      const data = await resp.json();
      return data;
    } catch (e) {
      return {
        ok: false,
        stdout: "",
        stderr: e.message || "Failed to contact run server.",
        returncode: -1,
      };
    } finally {
      _running = false;
    }
  }

  function formatResult(result) {
    const parts = [];

    if (result.elapsed !== undefined) {
      parts.push(`<div class="run-meta">⏱ Runtime: ${result.elapsed}s · Exit code: ${result.returncode}</div>`);
    }

    if (result.stdout && result.stdout.trim()) {
      parts.push(
        `<div class="run-section">` +
        `<div class="run-label stdout-label">STDOUT</div>` +
        `<pre class="run-output stdout-output">${escapeHtml(result.stdout)}</pre>` +
        `</div>`
      );
    }

    if (result.stderr && result.stderr.trim()) {
      parts.push(
        `<div class="run-section">` +
        `<div class="run-label stderr-label">STDERR</div>` +
        `<pre class="run-output stderr-output">${escapeHtml(result.stderr)}</pre>` +
        `</div>`
      );
    }

    if (!result.stdout?.trim() && !result.stderr?.trim()) {
      parts.push(
        `<div class="run-section">` +
        `<div class="run-label">OUTPUT</div>` +
        `<pre class="run-output muted-output">(no output)</pre>` +
        `</div>`
      );
    }

    const statusClass = result.ok ? "run-ok" : "run-fail";
    const statusText = result.ok ? "✓ Execution successful" : "✗ Execution failed";
    parts.push(`<div class="run-status ${statusClass}">${statusText}</div>`);

    return parts.join("\n");
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function isRunning() {
    return _running;
  }

  return { run, formatResult, isRunning };
})();
