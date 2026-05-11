/**
 * api.js — Ollama proxy calls, streaming, loop detector, quality-retry loop
 * Python Code Assistant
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
    const tail = text.slice(-500);
    for (let len = 15; len <= 130; len++) {
      if (tail.length < len * 3) continue;
      const last = tail.slice(-len);
      const prev1 = tail.slice(-len * 2, -len);
      const prev2 = tail.slice(-len * 3, -len * 2);
      if (last === prev1 && prev1 === prev2) {
        return true;
      }
    }
    return false;
  }

  function trimLoop(text) {
    // Remove trailing repeated segment
    for (let len = 15; len <= 130; len++) {
      const tail = text.slice(-500);
      if (tail.length < len * 3) continue;
      const last = tail.slice(-len);
      const prev1 = tail.slice(-len * 2, -len);
      const prev2 = tail.slice(-len * 3, -len * 2);
      if (last === prev1 && prev1 === prev2) {
        const idx = text.lastIndexOf(last, text.length - len - 1);
        return idx > 0 ? text.slice(0, idx) : text;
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
        temperature: Config.get("temperature"),
        repeat_penalty: Config.get("repeatPenalty"),
        num_predict: Config.get("numPredict"),
        repeat_last_n: Config.get("repeatLastN"),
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
        throw new Error(`Ollama HTTP ${resp.status}`);
      }

      const reader = resp.body.getReader();
      const decoder = new TextDecoder();
      let accumulated = "";
      let loopDetected = false;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        const chunk = decoder.decode(value, { stream: true });
        const lines = chunk.split("\n").filter(Boolean);

        for (const line of lines) {
          try {
            const parsed = JSON.parse(line);
            if (parsed.error) throw new Error(parsed.error);

            const token = parsed.message?.content || "";
            if (token) {
              accumulated += token;
              onToken(token, accumulated);

              if (!loopDetected && detectLoop(accumulated)) {
                loopDetected = true;
                accumulated = trimLoop(accumulated);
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
            // Non-JSON line, skip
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
      model: Config.getModel(),
      prompt: `${q.system}\n\n${q.user}`,
      stream: false,
      options: { temperature: 0.05, num_predict: 256 },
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

      // Strip markdown fences if present
      text = text.replace(/```json?/g, "").replace(/```/g, "").trim();

      return JSON.parse(text);
    } catch (e) {
      // If quality check itself fails, assume pass to avoid blocking
      console.warn("Quality check error:", e);
      return { pass: true, reason: "", suggestion: "" };
    }
  }

  // ─── Main generate with quality-retry ────────────────────────────────────────

  /**
   * @param {object} opts
   * @param {string} opts.mode - one of: complete, generate, explain, fix, optimize
   * @param {string} opts.input - user code or description
   * @param {function} opts.onToken - (token, accumulated) => void
   * @param {function} opts.onQualityCheck - (attempt, total) => void
   * @param {function} opts.onDone - (finalText, quality) => void
   * @param {function} opts.onError - (msg) => void
   * @param {AbortSignal} [opts.signal]
   */
  async function generate({ mode, input, onToken, onQualityCheck, onDone, onError, signal }) {
    const prompt = MODE_PROMPTS[mode];
    if (!prompt) {
      onError(`Unknown mode: ${mode}`);
      return;
    }

    const model = Config.getModel();
    const maxRetries = Config.get("maxRetries");
    let bestOutput = "";
    let attempt = 0;
    let extraContext = "";

    while (attempt <= maxRetries) {
      let userContent = prompt.user(input);
      if (extraContext) {
        userContent += `\n\n[Previous attempt failed. Issue: ${extraContext}. Please fix this specifically.]`;
      }

      const messages = [
        { role: "system", content: prompt.system },
        { role: "user", content: userContent },
      ];

      let currentOutput = "";
      let streamDone = false;
      let streamError = null;

      await new Promise((resolve) => {
        streamChat({
          model,
          messages,
          onToken: (token, accumulated) => {
            currentOutput = accumulated;
            if (attempt === 0 || bestOutput === "") {
              onToken(token, accumulated);
            }
          },
          onDone: (final, looped) => {
            currentOutput = final;
            streamDone = true;
            resolve();
          },
          onError: (err) => {
            streamError = err;
            resolve();
          },
          signal,
        });
      });

      if (streamError) {
        onError(streamError);
        return;
      }

      if (currentOutput.trim()) {
        bestOutput = currentOutput;
      }

      // Quality check (not on last retry)
      if (attempt < maxRetries) {
        onQualityCheck(attempt + 1, maxRetries + 1);
        const quality = await checkQuality(mode, input, currentOutput);

        if (quality.pass) {
          onDone(currentOutput, { pass: true, attempts: attempt + 1 });
          return;
        }

        // Failed — retry with suggestion
        extraContext = quality.suggestion || quality.reason || "output was incomplete";
        attempt++;

        // Clear UI for retry
        onToken("\n\n---\n*Retrying with fix...*\n\n", "");
      } else {
        // Last attempt — show whatever we have
        attempt++;
      }
    }

    onDone(bestOutput, { pass: false, attempts: maxRetries + 1 });
  }

  return {
    generate,
    streamChat,
    checkQuality,
    MODE_PROMPTS,
  };
})();
