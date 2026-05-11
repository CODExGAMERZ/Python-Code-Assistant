/**
 * editor.js — Code editor: line numbers, tab handling, Python auto-indent,
 *             auto-close brackets/quotes, sample code per mode
 * Python Code Assistant
 */

const Editor = (() => {

  let _textarea = null;
  let _lineNumbersEl = null;
  let _currentMode = "complete";

  // Sample code/prompts for each mode
  const SAMPLES = {
    complete: `def binary_search(arr: list, target: int) -> int:
    """Search for target in sorted arr. Return index or -1."""
    left, right = 0, len(arr) - 1
    while left <= right:
`,

    generate: `Write a Python class for a stack with push, pop, peek, is_empty methods and a size property. Include type hints and docstrings.`,

    explain: `from functools import wraps
import time

def retry(max_attempts: int = 3, delay: float = 1.0):
    def decorator(func):
        @wraps(func)
        def wrapper(*args, **kwargs):
            for attempt in range(max_attempts):
                try:
                    return func(*args, **kwargs)
                except Exception as e:
                    if attempt == max_attempts - 1:
                        raise
                    time.sleep(delay)
        return wrapper
    return decorator

@retry(max_attempts=3, delay=0.5)
def fetch_data(url: str) -> dict:
    import urllib.request
    with urllib.request.urlopen(url) as response:
        import json
        return json.loads(response.read())`,

    fix: `def calculate_average(numbers=[]):
    total = 0
    for n in numbers:
        total =+ n
    return total / len(numbers)

def find_duplicates(lst):
    seen = {}
    duplicates = []
    for item in lst:
        if item in seen:
            duplicates.append(item)
        seen[item] = True
    return set(duplicates)

result = calculate_average([1, 2, 3, 4, 5])
print("Average:", result)`,

    optimize: `def find_common_elements(list1, list2):
    common = []
    for item in list1:
        for other in list2:
            if item == other and item not in common:
                common.append(item)
    return common

def count_words(text):
    words = text.lower().split()
    counts = {}
    for word in words:
        count = 0
        for w in words:
            if w == word:
                count += 1
        counts[word] = count
    return counts`,
  };

  const AUTO_CLOSE = {
    "(": ")",
    "[": "]",
    "{": "}",
    '"': '"',
    "'": "'",
  };

  // Lines ending in these patterns trigger Python auto-indent
  const INDENT_TRIGGERS = /:\s*$/;

  function init(textareaEl, lineNumbersEl) {
    _textarea = textareaEl;
    _lineNumbersEl = lineNumbersEl;

    _textarea.addEventListener("input", _onInput);
    _textarea.addEventListener("keydown", _onKeydown);
    _textarea.addEventListener("scroll", _syncScroll);

    updateLineNumbers();
  }

  function _onInput() {
    updateLineNumbers();
  }

  function _syncScroll() {
    if (_lineNumbersEl) {
      _lineNumbersEl.scrollTop = _textarea.scrollTop;
    }
  }

  function _onKeydown(e) {
    const key = e.key;
    const start = _textarea.selectionStart;
    const end = _textarea.selectionEnd;
    const val = _textarea.value;

    // Tab → 4 spaces
    if (key === "Tab") {
      e.preventDefault();
      if (e.shiftKey) {
        // Un-indent selected lines
        _unindentLines(start, end);
      } else if (start !== end) {
        // Indent selected lines
        _indentLines(start, end);
      } else {
        // Insert 4 spaces
        _insertAt(start, "    ");
      }
      return;
    }

    // Enter → Python auto-indent
    if (key === "Enter") {
      e.preventDefault();
      const lineStart = val.lastIndexOf("\n", start - 1) + 1;
      const currentLine = val.slice(lineStart, start);

      // Get current indentation
      const indentMatch = currentLine.match(/^(\s*)/);
      let indent = indentMatch ? indentMatch[1] : "";

      // If current line ends with :, add extra indent level
      if (INDENT_TRIGGERS.test(currentLine)) {
        indent += "    ";
      }

      // Handle open bracket at end → indent and add closing on next-next line
      const trimmed = currentLine.trim();
      const lastChar = trimmed.slice(-1);
      const closingBrackets = { "(": ")", "[": "]", "{": "}" };
      const closing = closingBrackets[lastChar];

      if (closing && start === end) {
        const baseIndent = indentMatch ? indentMatch[1] : "";
        const newText = "\n" + indent + "\n" + baseIndent + closing;
        _textarea.value = val.slice(0, start) + newText + val.slice(end);
        const newPos = start + 1 + indent.length;
        _textarea.setSelectionRange(newPos, newPos);
      } else {
        _insertAt(start, "\n" + indent);
      }

      updateLineNumbers();
      return;
    }

    // Auto-close brackets and quotes
    if (AUTO_CLOSE[key]) {
      const close = AUTO_CLOSE[key];
      // For quotes: if next char is same quote, just advance cursor
      if ((key === '"' || key === "'") && val[start] === key) {
        e.preventDefault();
        _textarea.setSelectionRange(start + 1, start + 1);
        return;
      }
      // Wrap selection or insert pair
      if (start !== end) {
        e.preventDefault();
        const selected = val.slice(start, end);
        const newText = key + selected + close;
        _textarea.value = val.slice(0, start) + newText + val.slice(end);
        _textarea.setSelectionRange(start + 1, end + 1);
        updateLineNumbers();
        return;
      }
      // Insert pair and position cursor inside
      if (key !== '"' && key !== "'") {
        e.preventDefault();
        _insertAt(start, key + close);
        _textarea.setSelectionRange(start + 1, start + 1);
        updateLineNumbers();
        return;
      }
    }

    // Backspace: delete matching pair
    if (key === "Backspace" && start === end && start > 0) {
      const charBefore = val[start - 1];
      const charAfter = val[start];
      const pairs = { "(": ")", "[": "]", "{": "}", '"': '"', "'": "'" };
      if (pairs[charBefore] === charAfter) {
        e.preventDefault();
        _textarea.value = val.slice(0, start - 1) + val.slice(start + 1);
        _textarea.setSelectionRange(start - 1, start - 1);
        updateLineNumbers();
        return;
      }
    }
  }

  function _insertAt(pos, text) {
    const val = _textarea.value;
    _textarea.value = val.slice(0, pos) + text + val.slice(_textarea.selectionEnd);
    const newPos = pos + text.length;
    _textarea.setSelectionRange(newPos, newPos);
    updateLineNumbers();
    _textarea.dispatchEvent(new Event("input"));
  }

  function _indentLines(start, end) {
    const val = _textarea.value;
    const lineStart = val.lastIndexOf("\n", start - 1) + 1;
    const lineEnd = val.indexOf("\n", end);
    const section = val.slice(lineStart, lineEnd === -1 ? val.length : lineEnd);
    const indented = section.replace(/^/gm, "    ");
    _textarea.value = val.slice(0, lineStart) + indented + val.slice(lineEnd === -1 ? val.length : lineEnd);
    _textarea.setSelectionRange(lineStart, lineStart + indented.length);
    updateLineNumbers();
  }

  function _unindentLines(start, end) {
    const val = _textarea.value;
    const lineStart = val.lastIndexOf("\n", start - 1) + 1;
    const lineEnd = val.indexOf("\n", end);
    const section = val.slice(lineStart, lineEnd === -1 ? val.length : lineEnd);
    const unindented = section.replace(/^    /gm, "");
    _textarea.value = val.slice(0, lineStart) + unindented + val.slice(lineEnd === -1 ? val.length : lineEnd);
    _textarea.setSelectionRange(lineStart, lineStart + unindented.length);
    updateLineNumbers();
  }

  function updateLineNumbers() {
    if (!_lineNumbersEl || !_textarea) return;
    const lines = _textarea.value.split("\n");
    const nums = lines.map((_, i) =>
      `<div class="line-num">${i + 1}</div>`
    ).join("");
    _lineNumbersEl.innerHTML = nums;
    _lineNumbersEl.scrollTop = _textarea.scrollTop;
  }

  function getValue() {
    return _textarea ? _textarea.value : "";
  }

  function setValue(text) {
    if (_textarea) {
      _textarea.value = text;
      updateLineNumbers();
      _textarea.dispatchEvent(new Event("input"));
    }
  }

  function loadSample(mode) {
    const sample = SAMPLES[mode] || "";
    setValue(sample);
  }

  function focus() {
    if (_textarea) _textarea.focus();
  }

  function clear() {
    setValue("");
  }

  function getLineCount() {
    if (!_textarea) return 0;
    return _textarea.value.split("\n").length;
  }

  function setMode(mode) {
    _currentMode = mode;
  }

  return {
    init,
    getValue,
    setValue,
    loadSample,
    focus,
    clear,
    updateLineNumbers,
    getLineCount,
    setMode,
    SAMPLES,
  };
})();
