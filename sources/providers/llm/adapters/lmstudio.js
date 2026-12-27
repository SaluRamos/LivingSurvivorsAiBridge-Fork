const { stripThinkBlocks, resolveLMStudioModel } = require("../utils");

module.exports = {
  id: "lmstudio",
  label: "LM Studio (Local — OpenAI Compatible)",
  requiresKey: false,
  configKeyField: null,
  supportsJsonMode: false,
  supportsVision: false,
  supportsGpu: true,

  async complete({ config, systemPrompt, userPrompt, temperature = 0.85, maxTokens = 750 }) {
    const rawBase = String(config.lmstudioUrl || "http://127.0.0.1:1234").trim();
    const baseUrl = rawBase.replace(/\/+$/, "").replace(/\/v1$/i, "");
    const model = await resolveLMStudioModel(baseUrl, config.lmstudioModel);
    const res = await fetch(`${baseUrl}/v1/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt }
        ],
        temperature,
        max_tokens: maxTokens,
        stream: false
      }),
      signal: AbortSignal.timeout(30000)
    });
    if (!res.ok) throw new Error(`LM Studio (${res.status}): ${(await res.text()).slice(0, 140)}`);
    const json = await res.json();
    return stripThinkBlocks(json.choices?.[0]?.message?.content || "");
  }
};
