/**
 * Living Survivors AI - sources/providers/tts/base-tts.js
 * Classe base genérica para todos os motores TTS integrados ao Bridge.
 */

const { isLanguageSupportedByModel, normalizeTtsLanguage, getTtsLanguageInfo } = require("../../domain/tts-languages");

function ttsSignal(signal, timeoutMs) {
  const timeout = AbortSignal.timeout(timeoutMs);
  return signal ? AbortSignal.any([timeout, signal]) : timeout;
}

class BaseTtsProvider {
  constructor(spec = {}) {
    if (!spec.id || typeof spec.id !== "string") {
      throw new Error("BaseTtsProvider requer um id válido.");
    }
    this.id = spec.id;
    this.shortLabel = spec.shortLabel || spec.label || spec.id;
    this.label = spec.label || this.shortLabel;
    this.description = String(spec.description || "");
    this.defaultUrl = String(spec.defaultUrl || "");
    this.configUrlKey = spec.configUrlKey || null;
    this.supportsGpu = Boolean(spec.supportsGpu);
    this.autoSetup = Boolean(spec.autoSetup);
    this.configGpuKey = spec.configGpuKey || null;
    this.supportsZeroShotCloning = Boolean(spec.supportsZeroShotCloning);
    this.streaming = spec.streaming || "buffered";
    this.errorReason = spec.errorReason || `${this.id}_error`;
    this.languages = Object.freeze(
      Array.isArray(spec.languages) && spec.languages.length > 0
        ? [...new Set(spec.languages.map((lang) => normalizeTtsLanguage(lang)))]
        : ["pt-br"]
    );
    this.voices = Object.freeze(
      Array.isArray(spec.voices) && spec.voices.length > 0
        ? [...spec.voices]
        : ["default"]
    );
    this.tags = Object.freeze(Array.isArray(spec.tags) ? [...spec.tags] : []);
    this.llmTagInstructions = String(spec.llmTagInstructions || "");
  }

  supportsLanguage(languageCode) {
    return isLanguageSupportedByModel(this, languageCode);
  }

  getSupportedLanguages() {
    return this.languages.map((code) => getTtsLanguageInfo(code));
  }

  getSupportedVoices() {
    return [...this.voices];
  }

  resolveUrl(config = {}) {
    if (this.configUrlKey && config[this.configUrlKey]) {
      return String(config[this.configUrlKey]).replace(/\/+$/, "");
    }
    return String(this.defaultUrl || "").replace(/\/+$/, "");
  }

  resolveVoice({ voice = "", language = "pt-br", gender = "" } = {}) {
    const requested = String(voice || "").trim();
    if (requested) {
      const exact = this.voices.find((entry) => entry === requested);
      if (exact) return exact;
      const ci = this.voices.find((entry) => entry.toLowerCase() === requested.toLowerCase());
      if (ci) return ci;
    }
    return this.getDefaultVoice({ language, gender });
  }

  getDefaultVoice({ gender = "" } = {}) {
    const isMale = String(gender || "").toLowerCase().startsWith("m");
    if (isMale && this.voices.length > 1) {
      return this.voices[1];
    }
    return this.voices[0] || "default";
  }

  preprocessText(_replyText, spokenText) {
    return spokenText;
  }

  formatSourceLabel({ voice }) {
    return `${this.shortLabel}:${voice}`;
  }

  async synthesize() {
    throw new Error(`${this.shortLabel} não implementou synthesize().`);
  }

  async stream() {
    throw new Error(`${this.shortLabel} não suporta streaming nativo.`);
  }

  toCatalogEntry() {
    return {
      id: this.id,
      shortLabel: this.shortLabel,
      label: this.label,
      description: this.description,
      defaultUrl: this.defaultUrl,
      configUrlKey: this.configUrlKey,
      supportsGpu: this.supportsGpu,
      autoSetup: this.autoSetup,
      configGpuKey: this.configGpuKey,
      supportsZeroShotCloning: this.supportsZeroShotCloning,
      streaming: this.streaming,
      languages: [...this.languages],
      voices: this.getSupportedVoices(),
      tags: [...this.tags],
      llmTagInstructions: this.llmTagInstructions
    };
  }
}

module.exports = {
  BaseTtsProvider,
  ttsSignal
};
