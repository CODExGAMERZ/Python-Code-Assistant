/**
 * output.js — Single-pass Python syntax highlighter + markdown renderer
 * NO placeholder/marker system — pure state machine character-by-character approach
 * Python Code Assistant
 */

const Output = (() => {

  // Python keywords
  const KEYWORDS = new Set([
    "False", "None", "True", "and", "as", "assert", "async", "await",
    "break", "class", "continue", "def", "del", "elif", "else", "except",
    "finally", "for", "from", "global", "if", "import", "in", "is",
    "lambda", "nonlocal", "not", "or", "pass", "raise", "return",
    "try", "while", "with", "yield",
  ]);

  // Python builtins
  const BUILTINS = new Set([
    "print", "len", "range", "type", "isinstance", "issubclass",
    "list", "dict", "set", "tuple", "str", "int", "float", "bool",
    "bytes", "bytearray", "memoryview", "complex",
    "open", "enumerate", "zip", "map", "filter", "sorted", "reversed",
    "sum", "min", "max", "abs", "round", "pow", "divmod",
    "input", "format", "repr", "id", "hash", "dir", "vars",
    "getattr", "setattr", "hasattr", "delattr",
    "callable", "iter", "next", "object", "super",
    "staticmethod", "classmethod", "property",
    "Exception", "ValueError", "TypeError", "KeyError", "IndexError",
    "AttributeError", "RuntimeError", "StopIteration", "OSError",
    "FileNotFoundError", "PermissionError", "NotImplementedError",
    "IOError", "ImportError", "NameError", "ZeroDivisionError",
    "any", "all", "exec", "eval", "compile", "__import__",
  ]);

  function escapeHtml(s) {
    return s
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
  }

  /**
   * Single-pass Python syntax highlighter.
   * Walks character by character tracking state.
   */
  function highlightPython(code) {
    let out = "";
    let i = 0;
    const n = code.length;

    function peek(offset = 1) { return i + offset < n ? code[i + offset] : ""; }
    function cur() { return code[i]; }

    while (i < n) {
      const ch = cur();

      // ── Comments ────────────────────────────────────────────────────────────
      if (ch === "#") {
        let comment = "";
        while (i < n && code[i] !== "\n") {
          comment += code[i++];
        }
        out += `<span class="py-comment">${escapeHtml(comment)}</span>`;
        continue;
      }

      // ── Decorators ──────────────────────────────────────────────────────────
      if (ch === "@") {
        let decorator = "@";
        i++;
        while (i < n && /[\w.]/.test(code[i])) {
          decorator += code[i++];
        }
        out += `<span class="py-decorator">${escapeHtml(decorator)}</span>`;
        continue;
      }

      // ── Strings ─────────────────────────────────────────────────────────────
      // f-strings, triple quotes, regular strings
      if ((ch === "f" || ch === "b" || ch === "r" || ch === "u") &&
          (peek() === '"' || peek() === "'")) {
        // Check for prefix
        const prefix = ch;
        const isF = ch === "f" || ch === "F";
        i++;
        // Fall through to string handling below with prefix
        const qt = code[i];
        let str = prefix;
        str += _readString(qt, isF);
        const cls = isF ? "py-fstring" : "py-string";
        out += `<span class="${cls}">${escapeHtml(str)}</span>`;
        continue;
      }

      if (ch === '"' || ch === "'") {
        const str = _readString(ch, false);
        out += `<span class="py-string">${escapeHtml(str)}</span>`;
        continue;
      }

      // ── Numbers ─────────────────────────────────────────────────────────────
      if (/[0-9]/.test(ch) || (ch === "." && /[0-9]/.test(peek()))) {
        let num = "";
        // Hex, octal, binary
        if (ch === "0" && (peek() === "x" || peek() === "X")) {
          num += code[i++] + code[i++];
          while (i < n && /[0-9a-fA-F_]/.test(code[i])) num += code[i++];
        } else if (ch === "0" && (peek() === "o" || peek() === "O")) {
          num += code[i++] + code[i++];
          while (i < n && /[0-7_]/.test(code[i])) num += code[i++];
        } else if (ch === "0" && (peek() === "b" || peek() === "B")) {
          num += code[i++] + code[i++];
          while (i < n && /[01_]/.test(code[i])) num += code[i++];
        } else {
          while (i < n && /[0-9._]/.test(code[i])) num += code[i++];
          if (i < n && (code[i] === "e" || code[i] === "E")) {
            num += code[i++];
            if (i < n && (code[i] === "+" || code[i] === "-")) num += code[i++];
            while (i < n && /[0-9]/.test(code[i])) num += code[i++];
          }
          if (i < n && (code[i] === "j" || code[i] === "J")) num += code[i++];
        }
        out += `<span class="py-number">${escapeHtml(num)}</span>`;
        continue;
      }

      // ── Identifiers (keywords, builtins, names) ──────────────────────────────
      if (/[a-zA-Z_]/.test(ch)) {
        let word = "";
        while (i < n && /[\w]/.test(code[i])) word += code[i++];

        if (KEYWORDS.has(word)) {
          out += `<span class="py-keyword">${escapeHtml(word)}</span>`;
        } else if (BUILTINS.has(word)) {
          out += `<span class="py-builtin">${escapeHtml(word)}</span>`;
        } else {
          // Check if followed by ( → function call
          let j = i;
          while (j < n && code[j] === " ") j++;
          if (code[j] === "(") {
            out += `<span class="py-func">${escapeHtml(word)}</span>`;
          } else {
            out += escapeHtml(word);
          }
        }
        continue;
      }

      // ── Operators ────────────────────────────────────────────────────────────
      if (/[+\-*/%=<>!&|^~]/.test(ch)) {
        let op = ch;
        i++;
        // Multi-char operators
        if (i < n && /[=+\-*/<>&|]/.test(code[i])) {
          const two = op + code[i];
          if (["==", "!=", "<=", ">=", "**", "//", "->", ":=", "+=", "-=",
               "*=", "/=", "//=", "**=", "%=", "&=", "|=", "^=", "<<", ">>"].includes(two)) {
            op = two;
            i++;
          }
        }
        out += `<span class="py-op">${escapeHtml(op)}</span>`;
        continue;
      }

      // ── Punctuation ──────────────────────────────────────────────────────────
      if (/[()[\]{},.:;]/.test(ch)) {
        out += `<span class="py-punct">${escapeHtml(ch)}</span>`;
        i++;
        continue;
      }

      // ── Everything else (whitespace, newlines) ───────────────────────────────
      out += escapeHtml(ch);
      i++;
    }

    return out;

    // Helper: read a string literal starting at current quote char
    function _readString(qt, isFString) {
      let str = qt;
      i++;
      // Triple-quoted?
      const triple = code[i] === qt && code[i + 1] === qt;
      if (triple) {
        str += qt + qt;
        i += 2;
        while (i < n) {
          if (code[i] === qt && code[i + 1] === qt && code[i + 2] === qt) {
            str += qt + qt + qt;
            i += 3;
            break;
          }
          if (code[i] === "\\" && i + 1 < n) {
            str += code[i] + code[i + 1];
            i += 2;
          } else {
            str += code[i++];
          }
        }
      } else {
        while (i < n && code[i] !== "\n") {
          if (code[i] === qt) { str += qt; i++; break; }
          if (code[i] === "\\" && i + 1 < n) {
            str += code[i] + code[i + 1];
            i += 2;
          } else {
            str += code[i++];
          }
        }
      }
      return str;
    }
  }

  // ─── Markdown → HTML renderer ─────────────────────────────────────────────

  function renderMarkdown(text) {
    if (!text) return "";

    const lines = text.split("\n");
    let html = "";
    let inCode = false;
    let codeLang = "";
    let codeLines = [];
    let inBulletList = false;

    function flushBulletList() {
      if (inBulletList) {
        html += `</ul>`;
        inBulletList = false;
      }
    }

    for (let idx = 0; idx < lines.length; idx++) {
      const line = lines[idx];

      // ── Code fence toggle ────────────────────────────────────────────────────
      const fenceMatch = line.match(/^```(python|py|python3|bash|sh|json|text|)?/i);
      if (fenceMatch && !inCode) {
        flushBulletList();
        inCode = true;
        codeLang = fenceMatch[1] || "";
        codeLines = [];
        continue;
      }
      if (inCode && line.trimStart().startsWith("```")) {
        const codeText = codeLines.join("\n");
        const isPython = /^(python|py|python3)$/i.test(codeLang) || codeLang === "";
        const highlighted = isPython ? highlightPython(codeText) : escapeHtml(codeText);
        const langLabel = codeLang || "python";
        html += `<div class="code-block">` +
          `<div class="code-block-header">` +
          `<span class="code-lang">${langLabel}</span>` +
          `<button class="copy-btn" onclick="Output.copyCode(this)">Copy</button>` +
          `</div>` +
          `<pre class="highlighted-code"><code>${highlighted}</code></pre>` +
          `</div>`;
        inCode = false;
        codeLines = [];
        continue;
      }
      if (inCode) {
        codeLines.push(line);
        continue;
      }

      // ── Headings ─────────────────────────────────────────────────────────────
      const headMatch = line.match(/^(#{1,4})\s+(.+)/);
      if (headMatch) {
        flushBulletList();
        const level = headMatch[1].length;
        const content = inlineFormat(headMatch[2]);
        html += `<h${level} class="md-h${level}">${content}</h${level}>`;
        continue;
      }

      // ── Horizontal rule ───────────────────────────────────────────────────────
      if (/^(-{3,}|\*{3,}|_{3,})$/.test(line.trim())) {
        flushBulletList();
        html += `<hr class="md-hr">`;
        continue;
      }

      // ── Bullet lists ──────────────────────────────────────────────────────────
      const bulletMatch = line.match(/^(\s*)[-*+]\s+(.+)/);
      if (bulletMatch) {
        if (!inBulletList) {
          html += `<ul class="md-list">`;
          inBulletList = true;
        }
        html += `<li>${inlineFormat(bulletMatch[2])}</li>`;
        continue;
      }

      // ── Numbered lists ────────────────────────────────────────────────────────
      const numMatch = line.match(/^\d+\.\s+(.+)/);
      if (numMatch) {
        flushBulletList();
        html += `<div class="md-numitem">${inlineFormat(numMatch[1])}</div>`;
        continue;
      }

      flushBulletList();

      // ── Empty line ────────────────────────────────────────────────────────────
      if (line.trim() === "") {
        html += `<br>`;
        continue;
      }

      // ── Regular paragraph ─────────────────────────────────────────────────────
      html += `<p class="md-p">${inlineFormat(line)}</p>`;
    }

    flushBulletList();

    // Close any unclosed code fence
    if (inCode && codeLines.length > 0) {
      const highlighted = highlightPython(codeLines.join("\n"));
      html += `<div class="code-block"><pre class="highlighted-code"><code>${highlighted}</code></pre></div>`;
    }

    return html;
  }

  // ─── Inline formatting ───────────────────────────────────────────────────────

  function inlineFormat(text) {
    // Inline code `...`
    text = text.replace(/`([^`]+)`/g, (_, code) =>
      `<code class="inline-code">${escapeHtml(code)}</code>`
    );
    // Bold **text**
    text = text.replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
    // Italic *text* or _text_
    text = text.replace(/\*(.+?)\*/g, "<em>$1</em>");
    text = text.replace(/_(.+?)_/g, "<em>$1</em>");
    // Links [text](url)
    text = text.replace(/\[([^\]]+)\]\(([^)]+)\)/g,
      `<a href="$2" target="_blank" rel="noopener" class="md-link">$1</a>`
    );
    return text;
  }

  // ─── Copy code button handler ─────────────────────────────────────────────

  function copyCode(btn) {
    const pre = btn.closest(".code-block").querySelector("code");
    const text = pre ? pre.textContent : "";
    navigator.clipboard.writeText(text).then(() => {
      const orig = btn.textContent;
      btn.textContent = "Copied!";
      btn.classList.add("copied");
      setTimeout(() => {
        btn.textContent = orig;
        btn.classList.remove("copied");
      }, 1800);
    });
  }

  // ─── Extract first code block from AI output ─────────────────────────────

  function extractCodeBlock(text) {
    const match = text.match(/```(?:python|py)?\n([\s\S]*?)```/);
    return match ? match[1].trim() : null;
  }

  // ─── Render to element ────────────────────────────────────────────────────

  function render(el, text) {
    el.innerHTML = renderMarkdown(text);
    // Scroll to bottom
    el.scrollTop = el.scrollHeight;
  }

  function append(el, text) {
    // For streaming: try to update last code block or append
    el.innerHTML = renderMarkdown(text);
    el.scrollTop = el.scrollHeight;
  }

  return {
    highlightPython,
    renderMarkdown,
    render,
    append,
    copyCode,
    extractCodeBlock,
    escapeHtml,
  };
})();
