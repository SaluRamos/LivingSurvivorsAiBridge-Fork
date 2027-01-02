const { BaseTtsProvider, ttsSignal } = require("./base-tts");
const { TtsLanguageEnum } = require("../../domain/tts-languages");
const { listLocalWavPresetIds } = require("../../tts-voices-store");

const ZONOS3_MINI_VOICES = [
  "Leonor", "Thiago",
  "Savannah", "Wyatt", "Cillian", "Imogen", "Jett", "Morgana", "Rupert", "Sakura", "Thaddeus", "Willow",
  "Rodrigo", "Ximena", "Gaspard", "Liesel", "Wolfgang", "Ginevra", "Lorenzo",
  "Minjun", "Seoyeon", "Haoran", "Meilin", "Ananya", "Arjun", "Chaitanya", "Sravya"
];

const DEFAULT_ZONOS_BY_LANG = {
  pt: { female: "Leonor", male: "Thiago" },
  en: { female: "Savannah", male: "Wyatt" },
  es: { female: "Ximena", male: "Rodrigo" },
  fr: { female: "Gaspard", male: "Gaspard" },
  de: { female: "Liesel", male: "Wolfgang" },
  it: { female: "Ginevra", male: "Lorenzo" },
  ko: { female: "Seoyeon", male: "Minjun" },
  zh: { female: "Meilin", male: "Haoran" },
  hi: { female: "Ananya", male: "Arjun" },
  te: { female: "Sravya", male: "Chaitanya" }
};

async function synthesize({ url, text, language, voice, referenceAudio, gender, speed, signal }) {
  const response = await fetch(`${url.replace(/\/+$/, "")}/tts`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      text,
      lang: language,
      voice,
      audio_prompt_path: referenceAudio,
      gender: gender || "",
      ...(Number.isFinite(Number(speed)) ? { speed: Number(speed) } : {})
    }),
    signal: ttsSignal(signal, 60000)
  });
  if (!response.ok) {
    const error = await response.text();
    throw new Error(`HTTP ${response.status}: ${error.slice(0, 400)}`);
  }
  const pcm = Buffer.from(await response.arrayBuffer());
  if (!pcm.length || pcm.length % 2) throw new Error("O motor retornou PCM vazio ou desalinhado.");
  return { pcm, voice: response.headers?.get("X-TTS-Voice") || voice };
}

class Zonos3MiniTtsProvider extends BaseTtsProvider {
  constructor() {
    super({
      id: "zonos3-mini",
      shortLabel: "ZONOS3-Mini",
      label: "Zyphra ZONOS3-Mini - Local",
      description: "Zyphra/ZONOS3-Mini (MoE 800M total / 100M ativos, codec ZAC-1 44.1 kHz) com clonagem zero-shot, 27 vozes nativas (Leonor/Thiago PT) e suporte a 43 idiomas.",
      defaultUrl: "http://127.0.0.1:8885",
      configUrlKey: "zonos3MiniUrl",
      supportsGpu: true,
      autoSetup: true,
      configGpuKey: "zonos3MiniGpu",
      supportsZeroShotCloning: true,
      streaming: "segmented",
      errorReason: "zonos3-mini_error",
      languages: [
        TtsLanguageEnum.PT_BR.code, TtsLanguageEnum.EN_US.code, TtsLanguageEnum.EN_GB.code,
        TtsLanguageEnum.ES.code, TtsLanguageEnum.FR.code, TtsLanguageEnum.DE.code,
        TtsLanguageEnum.IT.code, TtsLanguageEnum.JA.code, TtsLanguageEnum.KO.code,
        TtsLanguageEnum.ZH.code, TtsLanguageEnum.NL.code, TtsLanguageEnum.PL.code,
        TtsLanguageEnum.RU.code, TtsLanguageEnum.SV.code, TtsLanguageEnum.TR.code,
        TtsLanguageEnum.UK.code, TtsLanguageEnum.CS.code, TtsLanguageEnum.DA.code,
        TtsLanguageEnum.FI.code, TtsLanguageEnum.EL.code, TtsLanguageEnum.HU.code,
        TtsLanguageEnum.NO.code, TtsLanguageEnum.RO.code, TtsLanguageEnum.SK.code,
        TtsLanguageEnum.BG.code, TtsLanguageEnum.AR.code, TtsLanguageEnum.HE.code,
        TtsLanguageEnum.VI.code, TtsLanguageEnum.ID.code, TtsLanguageEnum.TH.code,
        TtsLanguageEnum.TL.code, TtsLanguageEnum.MS.code, TtsLanguageEnum.KA.code,
        TtsLanguageEnum.HI.code, TtsLanguageEnum.BN.code, TtsLanguageEnum.TA.code,
        TtsLanguageEnum.TE.code, TtsLanguageEnum.MR.code, TtsLanguageEnum.GU.code,
        TtsLanguageEnum.KN.code, TtsLanguageEnum.ML.code, TtsLanguageEnum.PA.code,
        TtsLanguageEnum.OR.code, TtsLanguageEnum.UR.code
      ],
      voices: ZONOS3_MINI_VOICES,
      tags: [
        { tag: "...", description: "Hesitacao / respiracao natural" },
        { tag: "!", description: "Enfase / urgencia" }
      ],
      llmTagInstructions:
        "Motor de voz ativo: Zyphra ZONOS3-Mini (43 idiomas, Portugues nativo).\n" +
        "Use pontuacao natural (..., !, ?) para expressao; NAO use tags entre colchetes como [laugh] ou [sigh]."
    });
  }

  getSupportedVoices() {
    const custom = listLocalWavPresetIds({ includeKokoro: false });
    const seen = new Set(this.voices.map((v) => v.toLowerCase()));
    const merged = [...this.voices];
    for (const id of custom) {
      if (!seen.has(id.toLowerCase())) {
        seen.add(id.toLowerCase());
        merged.push(id);
      }
    }
    return merged;
  }

  getDefaultVoice({ language = "pt-br", gender = "" } = {}) {
    const baseLang = String(language || "pt-br").toLowerCase().split("-")[0];
    const pair = DEFAULT_ZONOS_BY_LANG[baseLang] || DEFAULT_ZONOS_BY_LANG.pt;
    return String(gender || "").toLowerCase().startsWith("m") ? pair.male : pair.female;
  }

  resolveVoice({ voice = "", language = "pt-br", gender = "" } = {}) {
    const requested = String(voice || "").trim();
    if (requested) {
      const nativeMatch = this.voices.find((entry) => entry.toLowerCase() === requested.toLowerCase());
      if (nativeMatch) return nativeMatch;
      const custom = listLocalWavPresetIds({ includeKokoro: false });
      const customMatch = custom.find((entry) => entry.toLowerCase() === requested.toLowerCase());
      if (customMatch) return customMatch;
      if (requested.toLowerCase().endsWith("-kokoro") || requested.toLowerCase().endsWith(".wav")) {
        return requested;
      }
    }
    return this.getDefaultVoice({ language, gender });
  }

  async synthesize(params) {
    return synthesize(params);
  }
}

module.exports = {
  Zonos3MiniTtsProvider,
  ZONOS3_MINI_VOICES,
  synthesize
};
