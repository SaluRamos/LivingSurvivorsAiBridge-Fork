/**
 * Living Survivors AI - sources/providers/llm/registry.js
 * Padrão Strategy + Registry para provedores LLM.
 * Para adicionar um novo provedor LLM:
 *   1. Crie sources/providers/llm/adapters/<id>.js exportando { id, label, requiresKey, supportsJsonMode, supportsVision, supportsGpu, complete() }.
 *   2. Registre-o em ADAPTERS abaixo.
 */

const gemini = require("./adapters/gemini");
const groq = require("./adapters/groq");
const ollama = require("./adapters/ollama");
const lmstudio = require("./adapters/lmstudio");
const openai = require("./adapters/openai");
const { resolveLlmParams } = require("./utils");

const LLM_PROVIDERS = {
  [gemini.id]: gemini,
  [groq.id]: groq,
  [ollama.id]: ollama,
  [lmstudio.id]: lmstudio,
  [openai.id]: openai
};

function getLlmProvider(providerId) {
  const key = String(providerId || "lmstudio").trim().toLowerCase();
  return LLM_PROVIDERS[key] || null;
}

function getAllLlmProviders() {
  return Object.values(LLM_PROVIDERS).map((p) => ({
    id: p.id,
    label: p.label,
    requiresKey: Boolean(p.requiresKey),
    configKeyField: p.configKeyField || null,
    supportsJsonMode: Boolean(p.supportsJsonMode),
    supportsVision: Boolean(p.supportsVision),
    supportsGpu: Boolean(p.supportsGpu)
  }));
}

async function callLlmComplete(config, opts) {
  const providerId = String(config?.provider || "lmstudio").trim().toLowerCase();
  const adapter = getLlmProvider(providerId);
  if (!adapter) {
    throw new Error(`Provedor LLM desconhecido: ${providerId}`);
  }
  const { maxTokens, temperature, timeoutMs } = resolveLlmParams(config, {
    maxTokens: opts.maxTokens ?? 750,
    temperature: opts.temperature ?? 0.85,
    timeoutMs: opts.timeoutMs ?? 60000
  });
  return adapter.complete({
    config,
    systemPrompt: opts.systemPrompt || "",
    userPrompt: opts.userPrompt || "",
    temperature,
    maxTokens,
    timeoutMs,
    expectJson: Boolean(opts.expectJson),
    thinking: opts.thinking === true
  });
}

function resolveScopedApiKey(config, adapter, scope = "conversation", overrideKey = "") {
  const explicit = String(overrideKey || "").trim();
  if (explicit && !explicit.includes("...")) {
    return explicit.split(/[\s,;]+/)[0] || "";
  }
  const keyField = adapter?.configKeyField;
  if (!keyField) return "";
  if (scope === "character") {
    const charKeyField = `character${keyField.charAt(0).toUpperCase()}${keyField.slice(1)}`;
    const charKey = String(config?.[charKeyField] || "").trim();
    if (charKey) return charKey.split(/[\s,;]+/)[0] || "";
  }
  const sharedKey = String(config?.[keyField] || "").trim();
  return sharedKey.split(/[\s,;]+/)[0] || "";
}

async function listLlmProviderModels(config, { provider, scope = "conversation", apiKey = "" } = {}) {
  const providerId = String(provider || config?.provider || "").trim().toLowerCase();
  const adapter = getLlmProvider(providerId);
  if (!adapter) {
    throw new Error(`Provedor LLM desconhecido: ${providerId}`);
  }
  if (typeof adapter.listModels !== "function") {
    const fallback = Array.isArray(adapter.defaultModels) ? adapter.defaultModels.map((m) => ({ ...m })) : [];
    return {
      ok: true,
      provider: adapter.id,
      scope,
      defaultModel: adapter.defaultModel || (fallback[0]?.id || ""),
      source: "fallback",
      models: fallback
    };
  }
  const resolvedKey = resolveScopedApiKey(config, adapter, scope, apiKey);
  const result = await adapter.listModels({ apiKey: resolvedKey });
  return {
    ok: true,
    provider: adapter.id,
    scope,
    defaultModel: adapter.defaultModel || (result?.models?.[0]?.id || ""),
    source: result?.source || "fallback",
    ...(result?.warning ? { warning: result.warning } : {}),
    models: Array.isArray(result?.models) ? result.models : []
  };
}

module.exports = {
  LLM_PROVIDERS,
  getLlmProvider,
  getAllLlmProviders,
  callLlmComplete,
  listLlmProviderModels
};
