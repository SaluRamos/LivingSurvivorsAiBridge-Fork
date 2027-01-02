const { stripThinkBlocks } = require("../utils");

const DEFAULT_OPENAI_MODELS = Object.freeze([
  { id: "gpt-4o-mini", label: "GPT-4o mini" },
  { id: "gpt-4o", label: "GPT-4o" },
  { id: "gpt-4.1-mini", label: "GPT-4.1 mini" },
  { id: "gpt-4.1", label: "GPT-4.1" },
  { id: "gpt-5-mini", label: "GPT-5 mini" },
  { id: "gpt-5", label: "GPT-5" },
  { id: "o4-mini", label: "o4-mini" }
]);

const PREFERRED_OPENAI_ORDER = new Map(DEFAULT_OPENAI_MODELS.map((m, idx) => [m.id, idx]));

function isOpenAiChatModel(modelObj) {
  const id = String(modelObj?.id || "").trim();
  if (!id) return false;
  if (!/^(gpt-|o1|o3|o4|chatgpt-)/i.test(id)) return false;
  return !/(whisper|tts|audio|realtime|transcribe|search|image|embedding|moderation|instruct|dall-e|sora)/i.test(id);
}

module.exports = {
  id: "openai",
  label: "OpenAI (Nuvem — GPT-4o Mini)",
  requiresKey: true,
  configKeyField: "openaiKey",
  supportsJsonMode: true,
  supportsVision: true,
  supportsGpu: false,
  defaultModel: "gpt-4o-mini",
  defaultModels: DEFAULT_OPENAI_MODELS,

  async listModels({ apiKey = "" } = {}) {
    const key = String(apiKey || "").trim();
    if (!key) {
      return { source: "fallback", models: DEFAULT_OPENAI_MODELS.map((m) => ({ ...m })) };
    }
    try {
      const res = await fetch("https://api.openai.com/v1/models", {
        method: "GET",
        headers: { Authorization: `Bearer ${key}` },
        signal: AbortSignal.timeout(10000)
      });
      if (!res.ok) {
        throw new Error(`OpenAI Models (${res.status}): ${(await res.text()).slice(0, 120)}`);
      }
      const json = await res.json();
      const raw = Array.isArray(json?.data) ? json.data : [];
      const seen = new Set();
      const liveModels = [];
      for (const item of raw) {
        if (!isOpenAiChatModel(item)) continue;
        const id = String(item.id).trim();
        if (seen.has(id)) continue;
        seen.add(id);
        liveModels.push({ id, label: id });
      }
      if (liveModels.length === 0) {
        return { source: "fallback", models: DEFAULT_OPENAI_MODELS.map((m) => ({ ...m })) };
      }
      liveModels.sort((a, b) => {
        const idxA = PREFERRED_OPENAI_ORDER.has(a.id) ? PREFERRED_OPENAI_ORDER.get(a.id) : 9999;
        const idxB = PREFERRED_OPENAI_ORDER.has(b.id) ? PREFERRED_OPENAI_ORDER.get(b.id) : 9999;
        if (idxA !== idxB) return idxA - idxB;
        return a.id.localeCompare(b.id);
      });
      return { source: "live", models: liveModels };
    } catch (err) {
      return {
        source: "fallback",
        warning: err.message,
        models: DEFAULT_OPENAI_MODELS.map((m) => ({ ...m }))
      };
    }
  },

  async complete({ config, systemPrompt, userPrompt, temperature = 0.85, maxTokens = 750, timeoutMs = 20000, expectJson = false }) {
    if (!config.openaiKey) throw new Error("Chave OpenAI não configurada.");
    const body = {
      model: config.openaiModel || "gpt-4o-mini",
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt }
      ],
      temperature,
      max_tokens: maxTokens
    };
    if (expectJson) body.response_format = { type: "json_object" };

    const res = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.openaiKey}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs)
    });
    if (!res.ok) throw new Error(`OpenAI (${res.status}): ${(await res.text()).slice(0, 140)}`);
    const json = await res.json();
    return stripThinkBlocks(json.choices?.[0]?.message?.content || "");
  }
};
