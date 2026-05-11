/**
 * history.js — Session history management in localStorage
 * Python Code Assistant
 */

const History = (() => {

  const STORAGE_KEY = "pyassist_history_v1";
  const MAX_ITEMS = 50;

  let _items = [];
  let _onUpdate = null;

  function load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      _items = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(_items)) _items = [];
    } catch (e) {
      _items = [];
    }
  }

  function save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(_items));
    } catch (e) {
      console.warn("History save failed:", e);
    }
  }

  function add({ mode, input, output, model }) {
    const item = {
      id: Date.now() + Math.random().toString(36).slice(2),
      timestamp: Date.now(),
      mode,
      input: (input || "").slice(0, 2000),
      output: (output || "").slice(0, 8000),
      model: model || "",
    };
    _items.unshift(item);
    if (_items.length > MAX_ITEMS) _items = _items.slice(0, MAX_ITEMS);
    save();
    if (_onUpdate) _onUpdate(_items);
    return item;
  }

  function remove(id) {
    _items = _items.filter(i => i.id !== id);
    save();
    if (_onUpdate) _onUpdate(_items);
  }

  function clear() {
    _items = [];
    save();
    if (_onUpdate) _onUpdate(_items);
  }

  function getAll() {
    return [..._items];
  }

  function getById(id) {
    return _items.find(i => i.id === id) || null;
  }

  function onUpdate(fn) {
    _onUpdate = fn;
  }

  function getStats() {
    const total = _items.length;
    const byMode = {};
    _items.forEach(i => {
      byMode[i.mode] = (byMode[i.mode] || 0) + 1;
    });
    return { total, byMode };
  }

  function formatTime(ts) {
    const d = new Date(ts);
    const now = new Date();
    const diff = (now - d) / 1000;
    if (diff < 60) return "just now";
    if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
    if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
    return d.toLocaleDateString();
  }

  function renderItem(item) {
    const preview = item.input.slice(0, 80).replace(/\n/g, " ").trim();
    const time = formatTime(item.timestamp);
    const modeColors = {
      complete: "var(--blue)",
      generate: "var(--green)",
      explain: "var(--cyan)",
      fix: "var(--red)",
      optimize: "var(--yellow)",
    };
    const color = modeColors[item.mode] || "var(--text-dim)";

    return `
      <div class="history-item" data-id="${item.id}">
        <div class="history-item-header">
          <span class="history-mode" style="color:${color}">${item.mode.toUpperCase()}</span>
          <span class="history-time">${time}</span>
          <button class="history-delete" onclick="History.remove('${item.id}'); App.renderHistory()" title="Delete">×</button>
        </div>
        <div class="history-preview">${escHtml(preview || "(empty)")}</div>
        <div class="history-model">${escHtml(item.model)}</div>
      </div>
    `;
  }

  function escHtml(s) {
    return String(s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
  }

  function renderAll(containerEl) {
    if (!containerEl) return;
    if (_items.length === 0) {
      containerEl.innerHTML = `<div class="history-empty">No sessions yet.<br>Your history will appear here.</div>`;
      return;
    }
    containerEl.innerHTML = _items.map(renderItem).join("");
  }

  // Init
  load();

  return {
    add,
    remove,
    clear,
    getAll,
    getById,
    onUpdate,
    getStats,
    renderAll,
    renderItem,
    formatTime,
  };
})();
