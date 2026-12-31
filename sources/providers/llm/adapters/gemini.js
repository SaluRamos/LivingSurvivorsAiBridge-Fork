const { GEMINI_TEXT_MODELS, stripThinkBlocks, extractGeminiResponseText } = require("../utils");

module.exports = {
  id: "gemini",
  label: "Google Gemini (Nuvem)",
  requiresKey: true,
  configKeyField: "geminiKey",
  supportsJsonMode: true,
  supportsVision: true,
  supportsGpu: false,

  async complete({ config, systemPrompt, userPrompt, temperature = 0.85, maxTokens = 750, timeoutMs = 20000, expectJson = false, thinking = false }) {
    if (!config.geminiKey) throw new Error("Chave Gemini não configurada.");
    let lastErr = null;
    const preferredModel = GEMINI_TEXT_MODELS.includes(config.geminiModel)
      ? config.geminiModel
      : "gemini-2.5-flash-lite";
    const modelsToTry = [preferredModel, ...GEMINI_TEXT_MODELS.filter(model => model !== preferredModel)];
    for (const model of modelsToTry) {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${config.geminiKey}`;
      const genCfg = { temperature, maxOutputTokens: maxTokens };
      if (expectJson) genCfg.responseMimeType = "application/json";
      if (/2\.5/.test(model)) {
        genCfg.thinkingConfig = { thinkingBudget: thinking ? 1024 : 0 };
      } else if (/3\./.test(model) || /flash-(?:lite-)?latest/.test(model)) {
        genCfg.thinkingConfig = { thinkingLevel: thinking ? "HIGH" : "MINIMAL" };
      }
      try {
        const res = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: systemPrompt }] },
            contents: [{ role: "user", parts: [{ text: userPrompt }] }],
            generationConfig: genCfg
          }),
          signal: AbortSignal.timeout(timeoutMs)
        });
        if (!res.ok) {
          const errTxt = (await res.text()).slice(0, 180);
          lastErr = new Error(`Gemini ${model} (${res.status}): ${errTxt}`);
          if (res.status === 404 || res.status === 429 || res.status === 503) continue;
          throw lastErr;
        }
        const json = await res.json();
        const text = stripThinkBlocks(extractGeminiResponseText(json) || "");
        if (text) return text;
      } catch (e) {
        lastErr = e;
      }
    }
    throw lastErr || new Error("Nenhum modelo Gemini respondeu.");
  }
};
