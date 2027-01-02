const { BaseTtsProvider } = require("./base-tts");
const { TtsLanguageEnum } = require("../../domain/tts-languages");
const { audioIO } = require("../../audio-io");

class SapiTtsProvider extends BaseTtsProvider {
  constructor() {
    super({
      id: "sapi",
      shortLabel: "Windows SAPI",
      label: "Windows SAPI - Local",
      description: "Voz nativa offline do Windows usada como contingencia.",
      defaultUrl: "",
      configUrlKey: null,
      supportsGpu: false,
      autoSetup: false,
      configGpuKey: null,
      streaming: "segmented",
      errorReason: "sapi_error",
      languages: [
        TtsLanguageEnum.PT_BR.code,
        TtsLanguageEnum.EN_US.code
      ],
      voices: ["system-default"],
      tags: [],
      llmTagInstructions:
        "Motor de voz ativo: Windows SAPI basico. NAO use tags entre colchetes."
    });
  }

  formatSourceLabel() {
    return "OFFLINE_SAPI_PTBR";
  }

  async synthesize({ text, rate = 1 }) {
    const pcm = await audioIO.synthesizeSapiFallbackPcm(text, rate);
    return { pcm, voice: "system-default" };
  }
}

module.exports = {
  SapiTtsProvider
};
