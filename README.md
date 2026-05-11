# 🐍 Python Code Assistant

A fully local AI-powered Python programming assistant that runs in the browser.
No cloud. No API keys. Everything on `localhost`.

## Features

| Feature | Details |
|---|---|
| **5 AI Modes** | Complete, Generate, Explain, Fix, Optimize |
| **Python Runner** | Execute code in-browser via Flask backend (10s timeout) |
| **Live Linting** | flake8 integration with gutter markers |
| **Quality Retry** | Auto-retry with failure reason injection (configurable) |
| **Loop Detection** | Stops infinite token repetition mid-stream |
| **Syntax Highlighting** | Single-pass Python highlighter (no placeholders) |
| **Session History** | localStorage-persisted, up to 50 sessions |
| **Model Switcher** | Auto-populates from Ollama, supports custom model IDs |
| **Export** | Download generated code as `.py` file |
| **Stdin Support** | Pass stdin to Python programs |

## Architecture

```
Browser (localhost:5050) → Flask proxy → Ollama (localhost:11434)
```

The browser **never** contacts Ollama directly. No `OLLAMA_ORIGINS` env var needed.

## Requirements

- **Python** 3.8+
- **Ollama** — https://ollama.com
- **pip packages**: `flask flask-cors requests`
- **Optional**: `flake8` (for linting; falls back to `py_compile`)

## Quick Start

### Windows
```cmd
start.bat
```

### Linux / macOS
```bash
chmod +x start.sh
./start.sh
```

### Manual
```bash
# 1. Install packages
pip install flask flask-cors requests flake8

# 2. Pull a model
ollama pull qwen2.5-coder:1.5b

# 3. Start Ollama (separate terminal)
ollama serve

# 4. Start the app
python server.py

# 5. Open browser
open http://localhost:5050
```

## Recommended Models

| Model | Size | Speed | Quality |
|---|---|---|---|
| `qwen2.5-coder:1.5b` | ~1GB | ⚡ Fast | Good |
| `qwen2.5-coder:7b` | ~4GB | Medium | Great |
| `codellama:7b` | ~4GB | Medium | Great |
| `deepseek-coder:6.7b` | ~4GB | Medium | Great |
| `qwen2.5-coder:14b` | ~8GB | Slow | Excellent |

## AI Modes

- **Complete** — Finish partial Python code following PEP 8
- **Generate** — Describe in English, get fully-implemented Python code
- **Explain** — Understand what code does, patterns, edge cases
- **Fix** — Find and fix all bugs with line-by-line explanations
- **Optimize** — Improve performance (Big-O, list comprehensions, etc.)

## Keyboard Shortcuts

| Shortcut | Action |
|---|---|
| `Ctrl+Enter` | Generate / Stop |
| `Tab` | Indent 4 spaces |
| `Shift+Tab` | Un-indent |

## File Structure

```
python-assistant/
├── index.html          # Frontend UI
├── server.py           # Flask backend
├── start.bat           # Windows launcher
├── start.sh            # Linux/macOS launcher
├── css/
│   └── style.css       # Dark terminal theme
└── js/
    ├── config.js       # Settings & model management
    ├── api.js          # Ollama proxy + quality-retry loop
    ├── app.js          # Main controller & UI
    ├── compiler.js     # Python runner
    ├── linter.js       # Live linting
    ├── editor.js       # Code editor
    ├── output.js       # Syntax highlighter & markdown
    └── history.js      # Session history
```

## License

MIT — see [LICENSE](LICENSE)
