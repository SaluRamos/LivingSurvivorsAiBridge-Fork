/**
 * Living Survivors AI - tts-models.js
 * Registro unificado de motores TTS do servidor.
 * Regra de arquitetura: TODO modelo TTS integrado ao servidor deve definir:
 *   - id, label, description
 *   - supportsGpu (e endpoint de dispositivos)
 *   - autoSetup (download/instalacao automatica se ausente)
 *   - tags: lista de tags inline suportadas + descricao
 *   - llmTagInstructions: texto curto injetado nos prompts da LLM para orientar o uso de tags
 */

const TTS_MODELS = {
  kokoro: {
    id: "kokoro",
    label: "Kokoro-82M (Local — Leve, 54 vozes)",
    description: "Sintese local rapida em 24kHz com 54 vozes prontas (pt-br, en-us, es, etc.).",
    defaultUrl: "http://127.0.0.1:8880",
    supportsGpu: true,
    autoSetup: true,
    configGpuKey: "kokoroGpu",
    languages: ["pt-br", "en-us", "en-gb", "es", "fr", "it", "ja", "zh", "hi"],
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
  },
  "chatterbox-turbo": {
    id: "chatterbox-turbo",
    label: "Chatterbox Turbo (Local — GPU, Tags de Emoção)",
    description: "Resemble AI Chatterbox-Turbo (350M) otimizado para baixa latencia em GPU CUDA com tags paralinguisticas nativas.",
    defaultUrl: "http://127.0.0.1:8881",
    supportsGpu: true,
    autoSetup: true,
    configGpuKey: "chatterboxGpu",
    languages: ["en-us", "en-gb"],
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
  },
  "qwen3-tts": {
    id: "qwen3-tts",
    label: "Qwen3-TTS 0.6B (Local — GPU, Multilíngue PT-BR)",
    description: "Qwen3-TTS-12Hz-0.6B-Base rodando em GPU CUDA com suporte nativo a Portugues e clonagem zero-shot usando os 54 presets .wav.",
    defaultUrl: "http://127.0.0.1:8882",
    supportsGpu: true,
    autoSetup: true,
    configGpuKey: "qwen3Gpu",
    languages: ["pt-br", "en-us", "es", "fr", "de", "it", "ja", "ko", "ru", "zh"],
    tags: [
      { tag: "...", description: "Hesitacao / respiracao natural" },
      { tag: "!", description: "Enfase / urgencia" }
    ],
    llmTagInstructions:
      "Motor de voz ativo: Qwen3-TTS 0.6B (Portugues nativo).\n" +
      "Use pontuacao natural (..., !, ?) para expressao; NAO use tags entre colchetes como [laugh] ou [sigh]."
  },
  "neutts-mini": {
    id: "neutts-mini",
    label: "NeuTTS Mini 1 (Local — CPU Leve, Multilíngue PT-BR)",
    description: "Neuphonic NeuTTS Mini 1 (~80 MB) rodando localmente em CPU, 9 idiomas oficiais (en, fr, de, es, pt, it, ko, zh, ja — ja usa dicionario de 107 MB baixado automaticamente) e seed sempre aleatoria. O codigo de idioma NAO muda o sotaque (pt, pt-BR e pt-PT geram audio identico): o sotaque vem da voz (beatriz/rafael foram gravadas em pt_br).",
    defaultUrl: "http://127.0.0.1:8883",
    supportsGpu: false,
    autoSetup: true,
    configGpuKey: null,
    languages: ["pt", "en-us", "en-gb", "es", "fr", "de", "it", "ja", "ko", "zh"],
    tags: [
      { tag: "...", description: "Hesitacao / respiracao natural" },
      { tag: "!", description: "Enfase / urgencia" }
    ],
    llmTagInstructions:
      "Motor de voz ativo: NeuTTS Mini 1 (Portugues nativo).\n" +
      "Use pontuacao natural (..., !, ?) para expressao; NAO use tags entre colchetes como [laugh] ou [sigh]."
  },
  gemini: {
    id: "gemini",
    label: "Google Gemini TTS (Nuvem)",
    description: "Sintese na nuvem via API do Google Gemini (sujeita a limite de RPM do plano gratuito).",
    defaultUrl: "",
    supportsGpu: false,
    autoSetup: false,
    configGpuKey: null,
    languages: ["pt-br", "en-us", "en-gb", "es", "fr", "de", "it", "ja", "ko", "ru", "zh"],
    voices: ["Aoede", "Charon", "Enceladus", "Fenrir", "Leda", "Puck"],
    tags: [
      { tag: "...", description: "Hesitacao natural" },
      { tag: "!", description: "Enfase / urgencia" }
    ],
    llmTagInstructions:
      "Motor de voz ativo: Google Gemini TTS.\n" +
      "Use pontuacao natural (..., !, ?) para expressao; NAO use tags entre colchetes."
  },
  sapi: {
    id: "sapi",
    label: "Windows SAPI (Offline Básico)",
    description: "Voz nativa offline do Windows usada como contingencia.",
    defaultUrl: "",
    supportsGpu: false,
    autoSetup: false,
    configGpuKey: null,
    languages: ["pt-br", "en-us"],
    voices: ["system-default"],
    tags: [],
    llmTagInstructions:
      "Motor de voz ativo: Windows SAPI basico. NAO use tags entre colchetes."
  }
};

function getTtsModelInfo(providerId) {
  const key = String(providerId || "kokoro").toLowerCase();
  return TTS_MODELS[key] || TTS_MODELS.kokoro;
}

function getAllTtsModels() {
  return Object.values(TTS_MODELS);
}

function getTtsPromptHint(providerId) {
  const info = getTtsModelInfo(providerId);
  return info.llmTagInstructions || "";
}

module.exports = {
  TTS_MODELS,
  getTtsModelInfo,
  getAllTtsModels,
  getTtsPromptHint
};
