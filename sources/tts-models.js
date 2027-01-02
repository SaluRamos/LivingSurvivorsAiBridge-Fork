/**
 * Living Survivors AI - tts-models.js
 * Registro unificado de motores TTS do servidor.
 * Todo motor TTS estende BaseTtsProvider e declara idiomas (TtsLanguageEnum) e vozes suportadas.
 */

const { KokoroTtsProvider } = require("./providers/tts/kokoro");
const { ChatterboxTurboTtsProvider } = require("./providers/tts/chatterbox-turbo");
const { ChatterboxMultilingualTtsProvider } = require("./providers/tts/chatterbox-multilingual");
const { NeuTtsMiniTtsProvider } = require("./providers/tts/neutts-mini");
const { Zonos3MiniTtsProvider } = require("./providers/tts/zonos3-mini");
const { SapiTtsProvider } = require("./providers/tts/sapi");
const {
  TtsLanguageEnum,
  normalizeTtsLanguage,
  getTtsLanguageInfo,
  getAllTtsLanguages,
  isLanguageSupportedByModel
} = require("./domain/tts-languages");

const providers = [
  new KokoroTtsProvider(),
  new ChatterboxTurboTtsProvider(),
  new ChatterboxMultilingualTtsProvider(),
  new NeuTtsMiniTtsProvider(),
  new Zonos3MiniTtsProvider(),
  new SapiTtsProvider()
];

const TTS_MODELS = Object.fromEntries(providers.map((provider) => [provider.id, provider]));

function getTtsModelInfo(providerId) {
  const key = String(providerId || "kokoro").toLowerCase();
  if (key === "auto") return TTS_MODELS.kokoro;
  return TTS_MODELS[key] || TTS_MODELS.kokoro;
}

function getAllTtsModels() {
  return Object.values(TTS_MODELS);
}

function getTtsModelsCatalog() {
  return getAllTtsModels().map((model) => model.toCatalogEntry());
}

function getTtsPromptHint(providerId) {
  const info = getTtsModelInfo(providerId);
  return info.llmTagInstructions || "";
}

module.exports = {
  TTS_MODELS,
  TtsLanguageEnum,
  normalizeTtsLanguage,
  getTtsLanguageInfo,
  getAllTtsLanguages,
  isLanguageSupportedByModel,
  getTtsModelInfo,
  getAllTtsModels,
  getTtsModelsCatalog,
  getTtsPromptHint
};
