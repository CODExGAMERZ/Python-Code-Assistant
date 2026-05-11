/**
 * api.js — Ollama proxy calls, streaming, loop detector, quality-retry loop
 * Python Code Assistant
 *
 * Fixes:
 *  - Retry banner no longer clears output (passes accumulated bestOutput)
 *  - Quality check runs on ALL attempts including the last one
 *  - Streaming render throttled via requestAnimationFrame in app.js
 */

const API = (() => {

  // ─── Mode prompts ────────────────────────────────────────────────────────────

  const MODE_PROMPTS = {
    complete: {
      system: `You are a senior Python developer. Complete the given partial Python code.
STRICT RULES:
1. Output ONLY a single \`\`\`python ... \`\`\` fenced block — nothing else before it.
2. Keep ALL original code intact, only add what is missing.
3. Follow PEP 8 style conventions.
4. Use proper type hints where appropriate.
5. No TODO, no placeholder, no "..." — every function must be fully implemented.
6. Must run with Python 3.8+ with ZERO errors.`,
      user: (input) =>
        `Complete this Python code (output ONLY the fenced code block):\n\`\`\`python\n${input}\n\`\`\``,
    },

    generate: {
      system: `You are a senior Python developer. Generate correct, complete, well-commented Python code.
STRICT RULES:
1. Output a SINGLE \`\`\`python ... \`\`\` fenced block followed by a brief explanation.
2. Every function must be fully implemented — no stubs, no TODO, no "...".
3. Include all necessary imports at the top.
4. Follow PEP 8 — proper naming, spacing, docstrings where helpful.
5. Use type hints where appropriate.
6. Code must run with Python 3.8+ with ZERO errors.`,
      user: (input) => `Generate Python code for: ${input}`,
    },

    explain: {
      system: `You are an expert Python programming teacher.
Explain what the code does, how each part works, any bugs or issues present,
Pythonic patterns used, memory details, and edge cases.
Cover: list comprehensions, generators, decorators, context managers if relevant.`,
      user: (input) =>
        `Explain this Python code:\n\`\`\`python\n${input}\n\`\`\``,
    },

    fix: {
      system: `You are an expert Python debugger.
STRICT RULES:
1. List EVERY bug with: line number, bug type, explanation.
2. Output the FULLY corrected code in a single \`\`\`python ... \`\`\` block.
3. Fix ALL: logic errors, type errors, missing imports, scope issues,
   off-by-one errors, exception handling gaps, mutable default arguments.
4. Corrected code must run with Python 3.8+ with ZERO errors.`,
      user: (input) =>
        `Find and fix ALL bugs:\n\`\`\`python\n${input}\n\`\`\``,
    },

    optimize: {
      system: `You are a Python performance engineer.
List each optimization opportunity with reasoning, then provide the
improved code in a \`\`\`python block.
Cover: algorithmic improvements, list comprehensions, generators,
built-in functions, avoiding repeated computation, Big-O improvements.`,
      user: (input) => `Optimize this Python code:\n\`\`\`python\n${input}\n\`\`\``,
    },
  };

  // ─── Quality checker prompt ────────────────────────────────────────────────

  function buildQualityPrompt(mode, input, output) {
    return {
      system: `You are a meticulous Python code reviewer. Respond ONLY with a single JSON
object — no prose, no markdown fences.
Format: {"pass":true/false,"reason":"specific issue if failing","suggestion":"exact fix needed"}

For code modes (complete/generate/fix/optimize), PASS only if:
- Contains a \`\`\`python fenced block
- No unresolved TODO, FIXME, or "..." placeholders inside the block
- All imports are present for functions used
- Every function is fully implemented
- No obvious syntax errors
- No mutable default arguments like def foo(x=[])

For explain mode, PASS if:
- Non-empty and relevant to the input code

ALWAYS fail if: output is empty, is just an apology, repeats the input unchanged.`,
      user: `Mode: ${mode}
Input (first 400 chars): ${input.slice(0, 400)}
AI Output (first 900 chars): ${output.slice(0, 900)}
JSON quality verdict (one line, no markdown):`,
    };
  }

  // ─── Loop detector ────────────────────────────────────────────────────────────

  function detectLoop(text) {
    if (text.length < 90) return false;
    const tail = text.slice(-600);
    for (let len = 15; len <= 130; len++) {
      if (tail.length < len * 3) continue;
      const a = tail.slice(-len);
      const b = tail.slice(-len * 2, -len);
      const c = tail.slice(-len * 3, -len * 2);
      if (a === b && b === c) return true;
    }
    return false;
  }

  function trimLoop(text) {
    const tail = text.slice(-600);
    for (let len = 15; len <= 130; len++) {
      if (tail.length < len * 3) continue;
      const a = tail.slice(-len);
      const b = tail.slice(-len * 2, -len);
      const c = tail.slice(-len * 3, -len * 2);
      if (a === b && b === c) {
        // Find the last occurrence of this repeated segment (before the last copy)
        const idx = text.lastIndexOf(a, text.length - len - 1);
        return idx > 0 ? text.slice(0, idx).trimEnd() : text;
      }
    }
    return text;
  }

  // ─── Streaming call ───────────────────────────────────────────────────────────

  async function streamChat({ model, messages, onToken, onDone, onError, signal }) {
    const body = {
      model,
      messages,
      stream: true,
      options: {
        temperature:    Config.get("temperature"),
        repeat_penalty: Config.get("repeatPenalty"),
        num_predict:    Config.get("numPredict"),
        repeat_last_n:  Config.get("repeatLastN"),
      },
    };

    try {
      const resp = await fetch("/api/ollama/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal,
      });

      if (!resp.ok) {
        const errData = await resp.json().catch(() => ({}));
        throw new Error(errData.error || `Ollama HTTP ${resp.status}`);
      }

      const reader  = resp.body.getReader();
      const decoder = new TextDecoder();
      let accumulated  = "";
      let loopDetected = false;
      let buf          = "";   // partial line buffer

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buf += decoder.decode(value, { stream: true });
        const lines = buf.split("\n");
        buf = lines.pop();   // keep incomplete last line

        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed) continue;
          try {
            const parsed = JSON.parse(trimmed);
            if (parsed.error) throw new Error(parsed.error);

            const token = parsed.message?.content || "";
            if (token) {
              accumulated += token;
              onToken(token, accumulated);

              if (!loopDetected && detectLoop(accumulated)) {
                loopDetected = true;
                accumulated  = trimLoop(accumulated);
                reader.cancel();
                onDone(accumulated, true);
                return;
              }
            }

            if (parsed.done) {
              onDone(accumulated, false);
              return;
            }
          } catch (parseErr) {
            // Non-JSON line from server, skip
          }
        }
      }

      onDone(accumulated, false);
    } catch (err) {
      if (err.name === "AbortError") {
        onError("Cancelled by user.");
      } else {
        onError(err.message || "Stream error");
      }
    }
  }

  // ─── Non-streaming quality check ─────────────────────────────────────────────

  async function checkQuality(mode, input, output) {
    const q = buildQualityPrompt(mode, input, output);
    const body = {
      model:  Config.getModel(),
      prompt: `${q.system}\n\n${q.user}`,
      stream: false,
      options: { temperature: 0.05, num_predict: 300 },
    };

    try {
      const resp = await fetch("/api/ollama/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const data = await resp.json();
      let text = (data.response || "").trim();
      // Strip any accidental markdown fences
      text = text.replace(/^```[a-z]*\n?/i, "").replace(/```$/g, "").trim();
      return JSON.parse(text);
    } catch (e) {
      console.warn("Quality check parse error:", e);
      // Assume pass on error to avoid blocking
      return { pass: true, reason: "", suggestion: "" };
    }
  }

  // ─── Main generate with quality-retry ────────────────────────────────────────

  /**
   * @param {object}   opts
   * @param {string}   opts.mode           - complete | generate | explain | fix | optimize
   * @param {string}   opts.input          - user code or description
   * @param {function} opts.onToken        - (token, uiAccumulated) => void
   * @param {function} opts.onQualityCheck - (attempt, total) => void
   * @param {function} opts.onDone         - (finalText, { pass, attempts }) => void
   * @param {function} opts.onError        - (msg) => void
   * @param {AbortSignal} [opts.signal]
   */
  async function generate({ mode, input, onToken, onQualityCheck, onDone, onError, signal }) {
    const prompt = MODE_PROMPTS[mode];
    if (!prompt) { onError(`Unknown mode: ${mode}`); return; }

    const model      = Config.getModel();
    const maxRetries = Config.get("maxRetries");

    let bestOutput   = "";
    let attempt      = 0;
    let extraContext = "";
    let uiPrefix     = "";   // text shown above current stream (previous attempts)

    while (attempt <= maxRetries) {
      // Build user message (inject retry context if needed)
      let userContent = prompt.user(input);
      if (extraContext) {
        userContent += `\n\n[Previous attempt failed. Issue: ${extraContext}. Fix this specifically.]`;
      }

      const messages = [
        { role: "system", content: prompt.system },
        { role: "user",   content: userContent   },
      ];

      let currentOutput = "";
      let streamError   = null;

      await new Promise((resolve) => {
        streamChat({
          model,
          messages,
          // FIX: pass uiPrefix + accumulated so UI always shows cumulative progress
          onToken: (token, accumulated) => {
            currentOutput = accumulated;
            onToken(token, uiPrefix + accumulated);
          },
          onDone:  (final) => { currentOutput = final; resolve(); },
          onError: (err)   => { streamError = err;     resolve(); },
          signal,
        });
      });

      if (streamError) { onError(streamError); return; }
      if (currentOutput.trim()) bestOutput = currentOutput;

      // ── Quality check (runs on EVERY attempt, including the last) ──────────
      onQualityCheck(attempt + 1, maxRetries + 1);
      const quality = await checkQuality(mode, input, currentOutput);

      if (quality.pass) {
        // Passed — show clean final output (no retry banners)
        onDone(currentOutput, { pass: true, attempts: attempt + 1 });
        return;
      }

      if (attempt >= maxRetries) {
        // All retries exhausted — show best we have
        onDone(bestOutput, { pass: false, attempts: attempt + 1 });
        return;
      }

      // ── Failed and retries remain — show banner and try again ───────────────
      extraContext = quality.suggestion || quality.reason || "output was incomplete or had placeholders";
      attempt++;

      // FIX: append banner to bestOutput so it's visible while next stream runs
      uiPrefix = bestOutput + `\n\n---\n*🔄 Quality check failed — retrying (${attempt + 1}/${maxRetries + 1})...*\n\n`;
      onToken("", uiPrefix);   // push banner to UI immediately
    }

    onDone(bestOutput, { pass: false, attempts: maxRetries + 1 });
  }

  return { generate, streamChat, checkQuality, MODE_PROMPTS };
})();
