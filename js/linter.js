/**
 * linter.js — Live Python linting via /api/lint
 * Python Code Assistant
 */

const Linter = (() => {

  let _debounceTimer = null;
  let _currentIssues = [];
  let _onIssues = null;
  let _enabled = true;

  // Modes where auto-lint makes sense (input is code, not English)
  const LINT_MODES = new Set(["complete", "fix", "optimize", "explain"]);

  function _looksLikePython(text) {
    if (!text || text.trim().length < 5) return false;
    const patterns = [
      /\bdef\s+\w+\s*\(/,
      /\bclass\s+\w+/,
      /\bimport\s+\w+/,
      /\bfrom\s+\w+\s+import/,
      /\bprint\s*\(/,
      /if\s+__name__\s*==\s*['"]__main__['"]/,
      /:\s*$/m,
      /^\s*(for|while|if|elif|else|try|except|finally|with)\b/m,
      /\breturn\b/,
      /\blambda\b/,
    ];
    let matches = 0;
    for (const p of patterns) {
      if (p.test(text)) matches++;
      if (matches >= 2) return true;
    }
    return false;
  }

  async function lint(code) {
    if (!code || !code.trim()) {
      _currentIssues = [];
      if (_onIssues) _onIssues([]);
      return [];
    }

    try {
      const resp = await fetch("/api/lint", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code }),
      });

      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const data = await resp.json();
      _currentIssues = data.issues || [];

      if (_onIssues) _onIssues(_currentIssues);
      return _currentIssues;
    } catch (e) {
      console.warn("Lint error:", e);
      return [];
    }
  }

  function debounceLint(code, mode, delay = 700) {
    if (!_enabled) return;
    if (!LINT_MODES.has(mode)) return;
    if (!_looksLikePython(code)) {
      clearIssues();
      return;
    }

    clearTimeout(_debounceTimer);
    _debounceTimer = setTimeout(() => lint(code), delay);
  }

  function clearIssues() {
    _currentIssues = [];
    if (_onIssues) _onIssues([]);
  }

  function onIssues(fn) {
    _onIssues = fn;
  }

  function getIssues() {
    return _currentIssues;
  }

  function setEnabled(val) {
    _enabled = val;
    if (!val) clearIssues();
  }

  /**
   * Render lint gutter overlay into editor container.
   * Marks lines with colored dots in the gutter.
   */
  function renderGutter(issues, gutterEl, lineCount) {
    if (!gutterEl) return;
    // Clear existing markers
    gutterEl.querySelectorAll(".lint-marker").forEach(el => el.remove());

    issues.forEach(issue => {
      const lineNum = issue.line;
      if (lineNum < 1 || lineNum > lineCount) return;

      const marker = document.createElement("div");
      marker.className = `lint-marker lint-${issue.severity}`;
      marker.style.top = `${(lineNum - 1) * 22}px`; // 22px line height
      marker.title = `L${lineNum}: ${issue.message}`;
      marker.textContent = issue.severity === "error" ? "●" : "◉";
      gutterEl.appendChild(marker);
    });
  }

  /**
   * Build a summary HTML string for the status bar.
   */
  function summaryHtml(issues) {
    if (!issues.length) return `<span class="lint-ok">✓ No issues</span>`;
    const errors = issues.filter(i => i.severity === "error").length;
    const warnings = issues.filter(i => i.severity === "warning").length;
    const parts = [];
    if (errors) parts.push(`<span class="lint-error-count">${errors} error${errors > 1 ? "s" : ""}</span>`);
    if (warnings) parts.push(`<span class="lint-warn-count">${warnings} warning${warnings > 1 ? "s" : ""}</span>`);
    return parts.join(" · ");
  }

  return {
    lint,
    debounceLint,
    clearIssues,
    onIssues,
    getIssues,
    setEnabled,
    renderGutter,
    summaryHtml,
    looksLikePython: _looksLikePython,
  };
})();
