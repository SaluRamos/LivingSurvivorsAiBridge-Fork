const { stripThinkBlocks } = require("../utils");

module.exports = {
  id: "openai",
  label: "OpenAI (Nuvem — GPT-4o Mini)",
  requiresKey: true,
  configKeyField: "openaiKey",
  supportsJsonMode: true,
  supportsVision: true,
  supportsGpu: false,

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
