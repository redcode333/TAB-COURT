// Streams OpenUI Lang from any OpenAI-compatible chat completions endpoint:
// OpenUI Gateway, OpenAI, Gemini (OpenAI-compatible), Anthropic (OpenAI SDK compatibility), Groq,
// OpenRouter, or a local Ollama.

export const PRESETS = {
  openai: { label: "OpenAI", baseUrl: "https://api.openai.com/v1", model: "gpt-4.1-mini" },
  gemini: { label: "Google Gemini", baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai", model: "gemini-2.5-flash" },
  anthropic: { label: "Anthropic Claude", baseUrl: "https://api.anthropic.com/v1", model: "claude-haiku-4-5" },
  groq: { label: "Groq", baseUrl: "https://api.groq.com/openai/v1", model: "llama-3.3-70b-versatile" },
  openrouter: { label: "OpenRouter", baseUrl: "https://openrouter.ai/api/v1", model: "openai/gpt-4.1-mini" },
  ollama: { label: "Ollama (local)", baseUrl: "http://localhost:11434/v1", model: "qwen2.5:3b" },
  custom: { label: "Custom / OpenUI Gateway", baseUrl: "", model: "" },
};

export async function* streamChat({ baseUrl, apiKey, model, system, user, signal }) {
  let res;
  try {
    res = await fetch(`${baseUrl.replace(/\/$/, "")}/chat/completions`, {
    method: "POST",
    signal,
    headers: {
      "Content-Type": "application/json",
      ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
    },
    body: JSON.stringify({
      model,
      stream: true,
      temperature: 0.8,
      ...(/localhost:11434|127\.0\.0\.1:11434/.test(baseUrl) ? { max_tokens: 1800 } : {}),
      messages: [{ role: "system", content: system }, { role: "user", content: user }],
    }),
  });
  } catch (e) {
    if (e.name === "AbortError") throw e;
    throw new Error(/localhost|127\.0\.0\.1/.test(baseUrl) ? "Can't reach Ollama. Is it running? (open the Ollama app)" : `Can't reach ${baseUrl}: ${e.message}`);
  }
  if (!res.ok || !res.body) {
    const text = await res.text().catch(() => "");
    if (res.status === 403 && /localhost|127\.0\.0\.1/.test(baseUrl)) {
      throw new Error('Ollama blocked the extension. Set OLLAMA_ORIGINS="chrome-extension://*" and restart Ollama (see README).');
    }
    if (res.status === 404 && /localhost|127\.0\.0\.1/.test(baseUrl)) {
      throw new Error(`Ollama doesn't have the model "${model}". Run: ollama pull ${model}`);
    }
    throw new Error(`The AI court is closed (${res.status}): ${text.slice(0, 200)}`);
  }
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (!line.startsWith("data:")) continue;
      const data = line.slice(5).trim();
      if (data === "[DONE]") return;
      try {
        const delta = JSON.parse(data).choices?.[0]?.delta?.content;
        if (delta) yield delta;
      } catch { /* keep-alive or partial */ }
    }
  }
}

// Replays text as a stream, chunked like real model output.
export async function* replay(text, { signal, speed = 1 } = {}) {
  let i = 0;
  while (i < text.length) {
    if (signal?.aborted) return;
    const n = 3 + Math.floor(Math.random() * 9);
    yield text.slice(i, i + n);
    i += n;
    await new Promise((r) => setTimeout(r, (14 + Math.random() * 22) / speed));
  }
}
