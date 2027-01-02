const { BaseTtsProvider, ttsSignal } = require("./base-tts");
const { TtsLanguageEnum } = require("../../domain/tts-languages");
const { decodePcmEvents } = require("../../tts-stream");

const NEUTTS_MINI_VOICES = [
  "beatriz", "rafael",
  "amelia", "oscar",
  "carmen", "diego", "lucia",
  "camille", "chloe", "louis",
  "felix", "jonas", "lena",
  "giulia", "marco",
  "haruka", "kenji",
  "junho", "minji",
  "hao", "mei", "wei"
];

const DEFAULT_NEUTTS_BY_LANG = {
  pt: { female: "beatriz", male: "rafael" },
  en: { female: "amelia", male: "oscar" },
  es: { female: "lucia", male: "diego" },
  fr: { female: "camille", male: "louis" },
  de: { female: "lena", male: "jonas" },
  it: { female: "giulia", male: "marco" },
  ja: { female: "haruka", male: "kenji" },
  ko: { female: "minji", male: "junho" },
  zh: { female: "mei", male: "wei" }
};

class NeuTtsMiniTtsProvider extends BaseTtsProvider {
  constructor() {
    super({
      id: "neutts-mini",
      shortLabel: "NeuTTS Mini 1",
      label: "NeuTTS Mini 1 - Local",
      description: "Neuphonic NeuTTS Mini 1 (~80 MB) rodando localmente em CPU, 9 idiomas oficiais (en, fr, de, es, pt, it, ko, zh, ja — ja usa dicionario de 107 MB baixado automaticamente) e seed sempre aleatoria. O codigo de idioma NAO muda o sotaque (pt, pt-BR e pt-PT geram audio identico): o sotaque vem da voz (beatriz/rafael foram gravadas em pt_br).",
      defaultUrl: "http://127.0.0.1:8883",
      configUrlKey: "neuttsMiniUrl",
      supportsGpu: false,
      autoSetup: true,
      configGpuKey: null,
      streaming: "native",
      errorReason: "neutts_mini_error",
      languages: [
        TtsLanguageEnum.PT_BR.code,
        TtsLanguageEnum.EN_US.code,
        TtsLanguageEnum.EN_GB.code,
        TtsLanguageEnum.ES.code,
        TtsLanguageEnum.FR.code,
        TtsLanguageEnum.DE.code,
        TtsLanguageEnum.IT.code,
        TtsLanguageEnum.JA.code,
        TtsLanguageEnum.KO.code,
        TtsLanguageEnum.ZH.code
      ],
      voices: NEUTTS_MINI_VOICES,
      tags: [
        { tag: "...", description: "Hesitacao / respiracao natural" },
        { tag: "!", description: "Enfase / urgencia" }
      ],
      llmTagInstructions:
        "Motor de voz ativo: NeuTTS Mini 1 (Portugues nativo).\n" +
        "Use pontuacao natural (..., !, ?) para expressao; NAO use tags entre colchetes como [laugh] ou [sigh]."
    });
  }

  getDefaultVoice({ language = "pt-br", gender = "" } = {}) {
    const baseLang = String(language || "pt-br").toLowerCase().split("-")[0];
    const pair = DEFAULT_NEUTTS_BY_LANG[baseLang] || DEFAULT_NEUTTS_BY_LANG.pt;
    return String(gender || "").toLowerCase().startsWith("m") ? pair.male : pair.female;
  }

  formatSourceLabel({ profile, voice }) {
    const label = profile?.label || "NPC_CUSTOM";
    return `${label} (NeuTTSMini:${voice})`;
  }

  async requestTts({ url, text, language, voice, gender = "", signal, stream = false }) {
    const baseUrl = String(url || this.defaultUrl).replace(/\/+$/, "");
    const resolvedVoice = this.resolveVoice({ voice, language, gender });
    const res = await fetch(`${baseUrl}/tts`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        text,
        voice: resolvedVoice,
        lang: language,
        gender,
        ...(stream ? { stream: true } : {})
      }),
      signal: ttsSignal(signal, stream ? 60000 : 30000)
    });
    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Erro NeuTTS Mini 1 (${res.status}): ${errText.slice(0, 180)}`);
    }
    const serverVoice = res.headers?.get("x-neutts-voice") || resolvedVoice;
    if (stream) return { chunks: decodePcmEvents(res), voice: serverVoice };

    const pcm = Buffer.from(await res.arrayBuffer());
    if (pcm.length < 64) {
      throw new Error("NeuTTS Mini 1 retornou audio vazio");
    }
    return { pcm, voice: serverVoice };
  }

  async synthesize(params) {
    return this.requestTts({ ...params, stream: false });
  }

  async stream(params) {
    return this.requestTts({ ...params, stream: true });
  }
}

module.exports = {
  NeuTtsMiniTtsProvider,
  NEUTTS_MINI_VOICES
};
