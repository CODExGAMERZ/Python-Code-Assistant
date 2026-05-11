/**
 * config.js — Settings, model management, localStorage persistence
 * Python Code Assistant
 */

const Config = (() => {
  const DEFAULTS = {
    model: "qwen2.5-coder:1.5b",
    temperature: 0.3,
    maxRetries: 2,
    repeatPenalty: 1.18,
    numPredict: 2048,
    repeatLastN: 128,
    fontSize: 14,
    autoLint: true,
  };

  const STORAGE_KEY = "pyassist_config_v1";
  let _cfg = { ...DEFAULTS };
  let _installedModels = [];   // raw name strings from Ollama

  // Pretty labels for well-known models — anything unlisted uses its raw name
  const MODEL_LABELS = {
    "qwen2.5-coder:1.5b":    "Qwen 2.5 Coder 1.5B ⚡",
    "qwen2.5-coder:3b":      "Qwen 2.5 Coder 3B",
    "qwen2.5-coder:7b":      "Qwen 2.5 Coder 7B",
    "qwen2.5-coder:14b":     "Qwen 2.5 Coder 14B",
    "qwen2.5-coder:32b":     "Qwen 2.5 Coder 32B",
    "qwen2.5:0.5b":          "Qwen 2.5 0.5B",
    "qwen2.5:1.5b":          "Qwen 2.5 1.5B",
    "qwen2.5:3b":            "Qwen 2.5 3B",
    "qwen2.5:7b":            "Qwen 2.5 7B",
    "qwen2.5:14b":           "Qwen 2.5 14B",
    "codellama:7b":           "Code Llama 7B",
    "codellama:13b":          "Code Llama 13B",
    "codellama:34b":          "Code Llama 34B",
    "deepseek-coder:1.3b":   "DeepSeek Coder 1.3B",
    "deepseek-coder:6.7b":   "DeepSeek Coder 6.7B",
    "deepseek-coder-v2":     "DeepSeek Coder V2",
    "deepseek-r1:1.5b":      "DeepSeek R1 1.5B",
    "deepseek-r1:7b":        "DeepSeek R1 7B",
    "deepseek-r1:8b":        "DeepSeek R1 8B",
    "deepseek-r1:14b":       "DeepSeek R1 14B",
    "deepseek-r1:32b":       "DeepSeek R1 32B",
    "starcoder2:3b":          "StarCoder2 3B",
    "starcoder2:7b":          "StarCoder2 7B",
    "starcoder2:15b":         "StarCoder2 15B",
    "llama3.1:8b":            "Llama 3.1 8B",
    "llama3.1:70b":           "Llama 3.1 70B",
    "llama3.2:1b":            "Llama 3.2 1B",
    "llama3.2:3b":            "Llama 3.2 3B",
    "llama3.3:70b":           "Llama 3.3 70B",
    "mistral:7b":             "Mistral 7B",
    "mistral-nemo":           "Mistral NeMo",
    "phi4:14b":               "Phi-4 14B",
    "phi3.5:3.8b":            "Phi-3.5 3.8B",
    "phi3:3.8b":              "Phi-3 3.8B",
    "gemma2:2b":              "Gemma 2 2B",
    "gemma2:9b":              "Gemma 2 9B",
    "gemma2:27b":             "Gemma 2 27B",
    "gemma3:1b":              "Gemma 3 1B",
    "gemma3:4b":              "Gemma 3 4B",
    "gemma3:12b":             "Gemma 3 12B",
    "codegemma:2b":           "CodeGemma 2B",
    "codegemma:7b":           "CodeGemma 7B",
    "wizardcoder:33b":        "WizardCoder 33B",
    "dolphin-mistral:7b":     "Dolphin Mistral 7B",
    "neural-chat:7b":         "Neural Chat 7B",
    "tinyllama:1.1b":         "TinyLlama 1.1B",
    "orca-mini:3b":           "Orca Mini 3B",
  };

  // ─── Persistence ────────────────────────────────────────────────────────────

  function load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) _cfg = { ...DEFAULTS, ...JSON.parse(raw) };
    } catch (e) {
      _cfg = { ...DEFAULTS };
    }
  }

  function save() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(_cfg)); } catch (e) {}
  }

  function get(key) {
    return _cfg[key] !== undefined ? _cfg[key] : DEFAULTS[key];
  }

  function set(key, value) {
    _cfg[key] = value;
    save();
  }

  // ─── Model management ────────────────────────────────────────────────────────

  function getModel() {
    return _cfg.model || DEFAULTS.model;
  }

  function setModel(model) {
    _cfg.model = model;
    save();
  }

  function getFriendlyLabel(modelId) {
    if (!modelId) return "—";
    return MODEL_LABELS[modelId] || modelId;
  }

  /**
   * Fetch all installed models from Ollama via Flask proxy.
   * Returns array of name strings, e.g. ["llama3.2:3b", "qwen2.5-coder:7b"]
   */
  async function fetchInstalled() {
    try {
      const resp = await fetch("/api/ollama/tags", { cache: "no-store" });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const data = await resp.json();
      const models = (data.models || [])
        .map(m => (typeof m === "string" ? m : (m.name || m.model || "")))
        .filter(Boolean)
        .sort();
      _installedModels = models;
      return models;
    } catch (e) {
      console.warn("fetchInstalled failed:", e.message);
      _installedModels = [];
      return [];
    }
  }

  function getInstalledModels() {
    return _installedModels;
  }

  /**
   * Populate a <select> element with installed models.
   * Preserves the currently saved model as the selected option.
   */
  function populateModelDropdown(selectEl) {
    if (!selectEl) return;
    const current = getModel();
    const models = [..._installedModels];

    // Always include currently saved model even if not listed
    if (current && !models.includes(current)) {
      models.unshift(current);
    }

    selectEl.innerHTML = "";

    if (models.length === 0) {
      const opt = document.createElement("option");
      opt.value = "";
      opt.textContent = "No models — is Ollama running?";
      opt.disabled = true;
      selectEl.appendChild(opt);
      return;
    }

    models.forEach(id => {
      const opt = document.createElement("option");
      opt.value = id;
      opt.textContent = getFriendlyLabel(id);
      if (id === current) opt.selected = true;
      selectEl.appendChild(opt);
    });

    // If saved model missing from list, default to first
    if (!models.includes(current) && models.length > 0) {
      setModel(models[0]);
      selectEl.value = models[0];
    }
  }

  // Init
  load();

  return {
    get, set,
    getModel, setModel,
    getFriendlyLabel,
    fetchInstalled,
    getInstalledModels,
    populateModelDropdown,
    DEFAULTS,
  };
})();
