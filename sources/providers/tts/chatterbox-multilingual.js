const { BaseTtsProvider, ttsSignal } = require("./base-tts");
const { TtsLanguageEnum } = require("../../domain/tts-languages");
const { listLocalWavPresetIds } = require("../../tts-voices-store");

function listMultilingualVoices() {
  const custom = listLocalWavPresetIds({ includeKokoro: true }).filter((id) => id !== "default");
  return ["default", ...custom];
}

async function synthesize({ url, text, language, voice, referenceAudio, signal }) {
  const response = await fetch(`${url.replace(/\/+$/, "")}/tts`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text, lang: language, voice, audio_prompt_path: referenceAudio }),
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

class ChatterboxMultilingualTtsProvider extends BaseTtsProvider {
  constructor() {
    super({
      id: "chatterbox-multilingual",
      shortLabel: "Chatterbox Multilingual 500M",
      label: "Chatterbox Multilingual 500M - Local",
      description: "Chatterbox Multilingual V3 local com clonagem de voz e 23 idiomas, incluindo português.",
      defaultUrl: "http://127.0.0.1:8884",
      configUrlKey: "chatterboxMultilingualUrl",
      supportsGpu: true,
      autoSetup: true,
      configGpuKey: "chatterboxMultilingualGpu",
      supportsZeroShotCloning: true,
      streaming: "segmented",
      errorReason: "chatterbox-multilingual_error",
      languages: [
        TtsLanguageEnum.PT_BR.code,
        TtsLanguageEnum.AR.code,
        TtsLanguageEnum.DA.code,
        TtsLanguageEnum.DE.code,
        TtsLanguageEnum.EL.code,
        TtsLanguageEnum.EN_US.code,
        TtsLanguageEnum.ES.code,
        TtsLanguageEnum.FI.code,
        TtsLanguageEnum.FR.code,
        TtsLanguageEnum.HE.code,
        TtsLanguageEnum.HI.code,
        TtsLanguageEnum.IT.code,
        TtsLanguageEnum.JA.code,
        TtsLanguageEnum.KO.code,
        TtsLanguageEnum.MS.code,
        TtsLanguageEnum.NL.code,
        TtsLanguageEnum.NO.code,
        TtsLanguageEnum.PL.code,
        TtsLanguageEnum.RU.code,
        TtsLanguageEnum.SV.code,
        TtsLanguageEnum.SW.code,
        TtsLanguageEnum.TR.code,
        TtsLanguageEnum.ZH.code
      ],
      voices: listMultilingualVoices(),
      tags: [],
      llmTagInstructions: "Motor ativo: Chatterbox Multilingual V3. Use pontuação natural e escreva a fala no idioma solicitado. Não emita tags de emoção ou pausa entre colchetes."
    });
  }

  getSupportedVoices() {
    return listMultilingualVoices();
  }

  resolveVoice({ voice = "" } = {}) {
    const requested = String(voice || "").trim();
    return requested || "default";
  }

  async synthesize(params) {
    return synthesize(params);
  }
}

module.exports = {
  ChatterboxMultilingualTtsProvider,
  synthesize
};
