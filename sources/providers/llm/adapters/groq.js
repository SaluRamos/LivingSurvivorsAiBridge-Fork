const { stripThinkBlocks } = require("../utils");

module.exports = {
  id: "groq",
  label: "Groq Cloud (Llama 3.3 70B)",
  requiresKey: true,
  configKeyField: "groqKey",
  supportsJsonMode: true,
  supportsVision: false,
  supportsGpu: false,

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
