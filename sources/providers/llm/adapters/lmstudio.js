const { stripThinkBlocks, resolveLMStudioModel } = require("../utils");

module.exports = {
  id: "lmstudio",
  label: "LM Studio (Local — OpenAI Compatible)",
  requiresKey: false,
  configKeyField: null,
  supportsJsonMode: false,
  supportsVision: false,
  supportsGpu: true,

  async complete({ config, systemPrompt, userPrompt, temperature = 0.85, maxTokens = 1800, timeoutMs = 60000, thinking = false }) {
    const rawBase = String(config.lmstudioUrl || "http://127.0.0.1:1234").trim();
    const baseUrl = rawBase.replace(/\/+$/, "").replace(/\/v1$/i, "");
    const model = await resolveLMStudioModel(baseUrl, config.lmstudioModel);
    let res;
    try {
      const body = {
        model,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt }
        ],
        temperature,
        max_tokens: maxTokens,
        stream: false
      };
      if (/qwen/i.test(model)) body.chat_template_kwargs = { enable_thinking: Boolean(thinking) };
      res = await fetch(`${baseUrl}/v1/chat/completions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs)
      });
    } catch (err) {
      if (err?.message === "fetch failed") {
        let serverReachable = false;
        let probeStatus = "";
        try {
          const probe = await fetch(`${baseUrl}/v1/models`, { signal: AbortSignal.timeout(2500) });
          serverReachable = true;
          if (!probe.ok) probeStatus = ` O endpoint respondeu HTTP ${probe.status}.`;
        } catch (probeErr) {
          probeStatus = ` A verificação de /v1/models também falhou: ${probeErr?.message || "erro de conexão"}.`;
        }

        if (!serverReachable) {
          throw new Error(`Falha confirmada de conexão com o LM Studio em ${baseUrl}. Abra o LM Studio, carregue um modelo e inicie o servidor local; confira também a URL em Configurações > LLM.${probeStatus}`, { cause: err });
        }
        throw new Error(`O LM Studio está acessível em ${baseUrl}, mas a chamada de chat falhou. Confira o modelo carregado e a compatibilidade do endpoint /v1/chat/completions.${probeStatus}`, { cause: err });
      }
      throw err;
    }
    if (!res.ok) throw new Error(`LM Studio (${res.status}): ${(await res.text()).slice(0, 140)}`);
    const json = await res.json();
    const choice = json.choices?.[0];
    const cleaned = stripThinkBlocks(choice?.message?.content || "");
    if (!cleaned && choice?.finish_reason === "length") {
      throw new Error("LM Studio atingiu o limite de tokens antes de concluir a resposta.");
    }
    return cleaned;
  }
};
