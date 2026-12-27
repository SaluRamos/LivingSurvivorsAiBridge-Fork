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
  return adapter.complete({
    config,
    systemPrompt: opts.systemPrompt || "",
    userPrompt: opts.userPrompt || "",
    temperature: opts.temperature ?? 0.85,
    maxTokens: opts.maxTokens ?? 750,
    expectJson: Boolean(opts.expectJson)
  });
}

module.exports = {
  LLM_PROVIDERS,
  getLlmProvider,
  getAllLlmProviders,
  callLlmComplete
};
