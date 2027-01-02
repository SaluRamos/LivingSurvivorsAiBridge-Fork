const { BaseTtsProvider, ttsSignal } = require("./base-tts");
const { TtsLanguageEnum } = require("../../domain/tts-languages");
const { listLocalWavPresetIds: scanLocalWavPresets } = require("../../tts-voices-store");

function listLocalWavPresetIds() {
  const out = scanLocalWavPresets({ includeKokoro: true });
  return out.length > 0 ? out : ["default"];
}

class ChatterboxTurboTtsProvider extends BaseTtsProvider {
  constructor() {
    super({
      id: "chatterbox-turbo",
      shortLabel: "Chatterbox Turbo",
      label: "Chatterbox Turbo - Local",
      description: "Resemble AI Chatterbox-Turbo (350M) otimizado para baixa latencia em GPU CUDA com tags paralinguisticas nativas.",
      defaultUrl: "http://127.0.0.1:8881",
      configUrlKey: "chatterboxUrl",
      supportsGpu: true,
      autoSetup: true,
      configGpuKey: "chatterboxGpu",
      supportsZeroShotCloning: true,
      streaming: "segmented",
      errorReason: "chatterbox_error",
      languages: [
        TtsLanguageEnum.EN_US.code,
        TtsLanguageEnum.EN_GB.code
      ],
      voices: listLocalWavPresetIds(),
      tags: [
        { tag: "[laugh]", description: "Risada completa" },
        { tag: "[chuckle]", description: "Risada leve / risinho" },
        { tag: "[sigh]", description: "Suspiro" },
        { tag: "[gasp]", description: "Ofego / susto" },
        { tag: "[cough]", description: "Tosse" },
        { tag: "[pause]", description: "Pausa dramatica" }
      ],
      llmTagInstructions:
        "Motor de voz ativo: Chatterbox Turbo.\n" +
        "Voce PODE usar tags paralinguisticas inline na fala para deixar a atuacao mais humana (use com moderacao, 0 a 2 por fala):\n" +
        "- [laugh] -> risada completa\n" +
        "- [chuckle] -> risada leve / ironia\n" +
        "- [sigh] -> suspiro de cansaco ou alivio\n" +
        "- [gasp] -> susto ou surpresa\n" +
        "- [cough] -> tosse\n" +
        "- [pause] -> pausa curta"
    });
  }

  getSupportedVoices() {
    return listLocalWavPresetIds();
  }

  resolveVoice({ voice = "" } = {}) {
    const requested = String(voice || "").trim();
    if (requested) return requested;
    return this.getSupportedVoices()[0] || "pf_dora";
  }

  preprocessText(replyText, spokenText) {
    return String(replyText || "").trim() || spokenText;
  }

  formatSourceLabel({ profile, voice }) {
    const label = profile?.label || "NPC_CUSTOM";
    return `${label} (ChatterboxTurbo:${voice})`;
  }

  async synthesize({ url, text, voice, referenceAudio = "", signal }) {
    const baseUrl = String(url || this.defaultUrl).replace(/\/+$/, "");
    const resolvedVoice = String(voice || "").trim() || "pf_dora";
    const res = await fetch(`${baseUrl}/tts`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        text,
        voice: resolvedVoice,
        audio_prompt_path: referenceAudio
      }),
      signal: ttsSignal(signal, 25000)
    });
    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Erro Chatterbox Turbo (${res.status}): ${errText.slice(0, 120)}`);
    }
    const pcm = Buffer.from(await res.arrayBuffer());
    if (pcm.length < 64) {
      throw new Error("Chatterbox Turbo retornou audio vazio");
    }
    return { pcm, voice: resolvedVoice };
  }
}

module.exports = {
  ChatterboxTurboTtsProvider
};
