const { stripThinkBlocks } = require("../utils");

const DEFAULT_GROQ_MODELS = Object.freeze([
  { id: "llama-3.3-70b-versatile", label: "Llama 3.3 70B Versatile" },
  { id: "llama-3.1-8b-instant", label: "Llama 3.1 8B Instant" },
  { id: "openai/gpt-oss-120b", label: "OpenAI GPT-OSS 120B" },
  { id: "openai/gpt-oss-20b", label: "OpenAI GPT-OSS 20B" },
  { id: "meta-llama/llama-4-scout-17b-16e-instruct", label: "Llama 4 Scout 17B" },
  { id: "qwen/qwen3-32b", label: "Qwen 3 32B" }
]);

function isGroqChatModel(modelObj) {
  const id = String(modelObj?.id || "").trim();
  if (!id) return false;
  if (modelObj?.active === false) return false;
  return !/(whisper|tts|orpheus|guard|safeguard)/i.test(id);
}

module.exports = {
  id: "groq",
  label: "Groq Cloud (Llama 3.3 70B)",
  requiresKey: true,
  configKeyField: "groqKey",
  supportsJsonMode: true,
  supportsVision: false,
  supportsGpu: false,
  defaultModel: "llama-3.3-70b-versatile",
  defaultModels: DEFAULT_GROQ_MODELS,

  async listModels({ apiKey = "" } = {}) {
    const key = String(apiKey || "").trim();
    if (!key) {
      return { source: "fallback", models: DEFAULT_GROQ_MODELS.map((m) => ({ ...m })) };
    }
    try {
      const res = await fetch("https://api.groq.com/openai/v1/models", {
        method: "GET",
        headers: { Authorization: `Bearer ${key}` },
        signal: AbortSignal.timeout(10000)
      });
      if (!res.ok) {
        throw new Error(`Groq Models (${res.status}): ${(await res.text()).slice(0, 120)}`);
      }
      const json = await res.json();
      const raw = Array.isArray(json?.data) ? json.data : [];
      const seen = new Set();
      const liveModels = [];
      for (const item of raw) {
        if (!isGroqChatModel(item)) continue;
        const id = String(item.id).trim();
        if (seen.has(id)) continue;
        seen.add(id);
        liveModels.push({ id, label: id });
      }
      if (liveModels.length === 0) {
        return { source: "fallback", models: DEFAULT_GROQ_MODELS.map((m) => ({ ...m })) };
      }
      liveModels.sort((a, b) => {
        if (a.id === "llama-3.3-70b-versatile") return -1;
        if (b.id === "llama-3.3-70b-versatile") return 1;
        return a.id.localeCompare(b.id);
      });
      return { source: "live", models: liveModels };
    } catch (err) {
      return {
        source: "fallback",
        warning: err.message,
        models: DEFAULT_GROQ_MODELS.map((m) => ({ ...m }))
      };
    }
  },

  async complete({ config, systemPrompt, userPrompt, temperature = 0.85, maxTokens = 750, timeoutMs = 20000, expectJson = false }) {
    if (!config.groqKey) throw new Error("Chave Groq não configurada.");
    const body = {
      model: config.groqModel || "llama-3.3-70b-versatile",
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt }
      ],
      temperature,
      max_tokens: maxTokens
    };
    if (expectJson) body.response_format = { type: "json_object" };

    const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.groqKey}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs)
    });
    if (!res.ok) throw new Error(`Groq (${res.status}): ${(await res.text()).slice(0, 140)}`);
    const json = await res.json();
    return stripThinkBlocks(json.choices?.[0]?.message?.content || "");
  }
};
