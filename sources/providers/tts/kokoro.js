const { BaseTtsProvider, ttsSignal } = require("./base-tts");
const { TtsLanguageEnum } = require("../../domain/tts-languages");
const { decodePcmEvents } = require("../../tts-stream");

const KOKORO_VOICES = [
  "pf_dora", "pm_alex", "pm_santa",
  "af_alloy", "af_aoede", "af_bella", "af_heart", "af_jessica", "af_kore", "af_nicole",
  "af_nova", "af_river", "af_sarah", "af_sky", "am_adam", "am_echo", "am_eric",
  "am_fenrir", "am_liam", "am_michael", "am_onyx", "am_puck", "am_santa",
  "bf_alice", "bf_emma", "bf_isabella", "bf_lily", "bm_daniel", "bm_fable", "bm_george", "bm_lewis",
  "ef_dora", "em_alex", "em_santa",
  "ff_siwis",
  "hf_alpha", "hf_beta", "hm_omega", "hm_psi",
  "if_sara", "im_nicola",
  "jf_alpha", "jf_gongitsune", "jf_nezumi", "jf_tebukuro", "jm_kumo",
  "zf_xiaobei", "zf_xiaoni", "zf_xiaoxiao", "zf_xiaoyi", "zm_yunjian", "zm_yunxi", "zm_yunxia", "zm_yunyang"
];

const DEFAULT_KOKORO_BY_LANG = {
  "pt-br": { female: "pf_dora", male: "pm_alex" },
  "en-us": { female: "af_heart", male: "am_michael" },
  "en-gb": { female: "bf_emma", male: "bm_george" },
  es: { female: "ef_dora", male: "em_alex" },
  fr: { female: "ff_siwis", male: "ff_siwis" },
  it: { female: "if_sara", male: "im_nicola" },
  ja: { female: "jf_alpha", male: "jm_kumo" },
  zh: { female: "zf_xiaobei", male: "zm_yunjian" },
  hi: { female: "hf_alpha", male: "hm_omega" }
};

class KokoroTtsProvider extends BaseTtsProvider {
  constructor() {
    super({
      id: "kokoro",
      shortLabel: "Kokoro-82M",
      label: "Kokoro-82M - Local",
      description: "Sintese local rapida em 24kHz com 54 vozes prontas (pt-br, en-us, es, etc.).",
      defaultUrl: "http://127.0.0.1:8880",
      configUrlKey: "kokoroUrl",
      supportsGpu: true,
      autoSetup: true,
      configGpuKey: "kokoroGpu",
      streaming: "native",
      errorReason: "kokoro_error",
      languages: [
        TtsLanguageEnum.PT_BR.code,
        TtsLanguageEnum.EN_US.code,
        TtsLanguageEnum.EN_GB.code,
        TtsLanguageEnum.ES.code,
        TtsLanguageEnum.FR.code,
        TtsLanguageEnum.IT.code,
        TtsLanguageEnum.JA.code,
        TtsLanguageEnum.ZH.code,
        TtsLanguageEnum.HI.code
      ],
      voices: KOKORO_VOICES,
      tags: [
        { tag: "[stop]", description: "Pausa curta de silencio (0.6s)" },
        { tag: "[pausa]", description: "Pausa media de silencio (0.6s)" },
        { tag: "[pausa 1.2s]", description: "Pausa customizada (ex: 0.3s a 3.0s)" },
        { tag: "...", description: "Reticencias para respiracao/hesitacao natural" }
      ],
      llmTagInstructions:
        "Motor de voz ativo: Kokoro-82M.\n" +
        "Tags de pausa suportadas na fala (use com moderacao para dar naturalidade):\n" +
        "- [stop] -> insere 0.6s de silencio\n" +
        "- [pausa] -> insere 0.6s de silencio\n" +
        "- [pausa Xs] -> insere X segundos de silencio (ex: [pausa 1.0s])\n" +
        "NAO use tags de emocao como [laugh] ou [sigh] neste motor, pois seriam lidas em voz alta."
    });
  }

  getDefaultVoice({ language = "pt-br", gender = "" } = {}) {
    const pair = DEFAULT_KOKORO_BY_LANG[language] || DEFAULT_KOKORO_BY_LANG["pt-br"];
    return String(gender || "").toLowerCase().startsWith("m") ? pair.male : pair.female;
  }

  preprocessText(replyText, spokenText) {
    return String(replyText || "")
      .replace(/\[(?!(?:stop|pausa|pause)(?:\s+[\d.]+s?)?\])[^\]]{1,38}\]/gi, " ")
      .replace(/\s+/g, " ")
      .trim() || spokenText;
  }

  formatSourceLabel({ profile, voice, device }) {
    const label = profile?.label || "NPC_CUSTOM";
    return `${label} (Kokoro:${voice})${device ? ` [${device}]` : ""}`;
  }

  async requestTts({ url, text, language, voice, speed, expectedDevice, signal, stream = false }) {
    const baseUrl = String(url || this.defaultUrl).replace(/\/+$/, "");
    const parsedSpeed = Number(speed);
    const normalizedSpeed = Number.isFinite(parsedSpeed) && parsedSpeed >= 0.5 && parsedSpeed <= 2.0 ? parsedSpeed : 1.0;

    const res = await fetch(`${baseUrl}/tts`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        text,
        voice,
        lang: language,
        speed: normalizedSpeed,
        ...(stream ? { stream: true } : {})
      }),
      signal: ttsSignal(signal, stream ? 60000 : 12000)
    });

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Erro Kokoro (${res.status}): ${errText.slice(0, 120)}`);
    }
    const device = res.headers?.get("X-TTS-Device");
    if (expectedDevice?.startsWith("cuda:") && device !== expectedDevice) {
      await res.body?.cancel();
      throw new Error(`Dispositivo Kokoro ativo: ${device || "desconhecido"}. Esperado: ${expectedDevice}. Reinicie o Bridge.`);
    }
    if (stream) return { chunks: decodePcmEvents(res), voice, device };

    const pcm = Buffer.from(await res.arrayBuffer());
    if (pcm.length < 64) {
      throw new Error("Kokoro retornou audio vazio");
    }
    return { pcm, voice, device };
  }

  async synthesize(params) {
    return this.requestTts({ ...params, stream: false });
  }

  async stream(params) {
    return this.requestTts({ ...params, stream: true });
  }
}

module.exports = {
  KokoroTtsProvider,
  KOKORO_VOICES
};
