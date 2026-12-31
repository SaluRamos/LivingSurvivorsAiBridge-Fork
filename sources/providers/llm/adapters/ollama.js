const { stripThinkBlocks } = require("../utils");

module.exports = {
  id: "ollama",
  label: "Ollama (Local)",
  requiresKey: false,
  configKeyField: null,
  supportsJsonMode: true,
  supportsVision: false,
  supportsGpu: true,

  async complete({ config, systemPrompt, userPrompt, temperature = 0.85, maxTokens = 1800, timeoutMs = 60000, expectJson = false, thinking = false }) {
    const baseUrl = String(config.ollamaUrl || "http://127.0.0.1:11434").replace(/\/+$/, "");
    const model = config.ollamaModel || "llama3";
    const body = {
      model,
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt }
      ],
      stream: false,
      think: Boolean(thinking),
      options: { temperature, num_predict: maxTokens }
    };
    if (expectJson) body.format = "json";

    const res = await fetch(`${baseUrl}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs)
    });
    if (!res.ok) throw new Error(`Ollama (${res.status}): ${(await res.text()).slice(0, 140)}`);
    const json = await res.json();
    return stripThinkBlocks(json.message?.content || "");
  }
};
