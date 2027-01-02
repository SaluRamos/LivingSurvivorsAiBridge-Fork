const CHARACTER_FIELD_MAP = Object.freeze({
  geminiKey: "characterGeminiKey",
  geminiModel: "characterGeminiModel",
  groqKey: "characterGroqKey",
  groqModel: "characterGroqModel",
  openaiKey: "characterOpenaiKey",
  openaiModel: "characterOpenaiModel",
  ollamaUrl: "characterOllamaUrl",
  ollamaModel: "characterOllamaModel",
  lmstudioUrl: "characterLmstudioUrl",
  lmstudioModel: "characterLmstudioModel",
  llmMaxTokens: "characterLlmMaxTokens",
  llmTemperature: "characterLlmTemperature",
  llmTimeoutSec: "characterLlmTimeoutSec"
});

const SHARED_FIELD_DEFAULTS = Object.freeze({
  geminiKey: "",
  geminiModel: "gemini-2.5-flash-lite",
  groqKey: "",
  groqModel: "llama-3.3-70b-versatile",
  openaiKey: "",
  openaiModel: "gpt-4o-mini",
  ollamaUrl: "http://127.0.0.1:11434",
  ollamaModel: "llama3:latest",
  lmstudioUrl: "http://127.0.0.1:1234",
  lmstudioModel: "auto",
  llmMaxTokens: 1800,
  llmTemperature: 0.8,
  llmTimeoutSec: 60
});

function initializeCharacterLlmConfig(updates, currentConfig = {}) {
  if (currentConfig.characterLlmConfigInitialized || !updates.characterProvider || updates.characterProvider === "same") {
    return updates;
  }

  const initialized = { ...updates };
  for (const [sharedField, characterField] of Object.entries(CHARACTER_FIELD_MAP)) {
    if (initialized[characterField] === undefined) {
      initialized[characterField] = currentConfig[sharedField] ?? SHARED_FIELD_DEFAULTS[sharedField];
    }
  }
  initialized.characterLlmConfigInitialized = true;
  return initialized;
}

function resolveCharacterLlmConfig(config = {}, provider = "") {
  const selectedProvider = provider && provider !== "same" ? provider : config.provider;
  const resolved = { ...config, provider: selectedProvider };
  if (config.characterProvider === "same" || !config.characterLlmConfigInitialized) return resolved;

  for (const [sharedField, characterField] of Object.entries(CHARACTER_FIELD_MAP)) {
    if (config[characterField] !== undefined) resolved[sharedField] = config[characterField];
  }
  return resolved;
}

module.exports = {
  CHARACTER_FIELD_MAP,
  initializeCharacterLlmConfig,
  resolveCharacterLlmConfig
};
