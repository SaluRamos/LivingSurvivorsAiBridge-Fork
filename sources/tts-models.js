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

const chatterboxMultilingual = require("./providers/tts/chatterbox-multilingual");
const zonos3Mini = require("./providers/tts/zonos3-mini");

const TTS_MODELS = {
  kokoro: {
    id: "kokoro",
    streaming: "native",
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
    streaming: "segmented",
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
  "chatterbox-multilingual": {
    id: "chatterbox-multilingual",
    shortLabel: "Chatterbox Multilingual 500M",
    label: "Chatterbox Multilingual 500M (Local — V3, PT-BR)",
    description: "Chatterbox Multilingual V3 local com clonagem de voz e 23 idiomas, incluindo português.",
    defaultUrl: "http://127.0.0.1:8884",
    configUrlKey: "chatterboxMultilingualUrl",
    supportsGpu: true,
    autoSetup: true,
    configGpuKey: "chatterboxMultilingualGpu",
    streaming: "segmented",
    languages: ["pt-br", "ar", "da", "de", "el", "en-us", "es", "fi", "fr", "he", "hi", "it", "ja", "ko", "ms", "nl", "no", "pl", "ru", "sv", "sw", "tr", "zh"],
    voices: ["default"],
    tags: [],
    llmTagInstructions: "Motor ativo: Chatterbox Multilingual V3. Use pontuação natural e escreva a fala no idioma solicitado. Não emita tags de emoção ou pausa entre colchetes.",
    synthesize: chatterboxMultilingual.synthesize
  },
  "neutts-mini": {
    id: "neutts-mini",
    streaming: "native",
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
  "zonos3-mini": {
    id: "zonos3-mini",
    shortLabel: "ZONOS3-Mini",
    label: "Zyphra ZONOS3-Mini (Local — 100M ativos, 43 idiomas)",
    description: "Zyphra/ZONOS3-Mini (MoE 800M total / 100M ativos, codec ZAC-1 44.1 kHz) com clonagem zero-shot, 27 vozes nativas (Leonor/Thiago PT) e suporte a 43 idiomas.",
    defaultUrl: "http://127.0.0.1:8885",
    configUrlKey: "zonos3MiniUrl",
    supportsGpu: true,
    autoSetup: true,
    configGpuKey: "zonos3MiniGpu",
    streaming: "segmented",
    languages: [
      "pt-br", "en-us", "en-gb", "es", "fr", "de", "it", "ja", "ko", "zh",
      "nl", "pl", "ru", "sv", "tr", "uk", "cs", "da", "fi", "el", "hu", "no",
      "ro", "sk", "bg", "ar", "he", "vi", "id", "th", "tl", "ms", "ka", "hi",
      "bn", "ta", "te", "mr", "gu", "kn", "ml", "pa", "or", "ur"
    ],
    voices: [
      "Leonor", "Thiago",
      "Savannah", "Wyatt", "Cillian", "Imogen", "Jett", "Morgana", "Rupert", "Sakura", "Thaddeus", "Willow",
      "Rodrigo", "Ximena", "Gaspard", "Liesel", "Wolfgang", "Ginevra", "Lorenzo",
      "Minjun", "Seoyeon", "Haoran", "Meilin", "Ananya", "Arjun", "Chaitanya", "Sravya"
    ],
    tags: [
      { tag: "...", description: "Hesitacao / respiracao natural" },
      { tag: "!", description: "Enfase / urgencia" }
    ],
    llmTagInstructions:
      "Motor de voz ativo: Zyphra ZONOS3-Mini (43 idiomas, Portugues nativo).\n" +
      "Use pontuacao natural (..., !, ?) para expressao; NAO use tags entre colchetes como [laugh] ou [sigh].",
    synthesize: zonos3Mini.synthesize
  },
  sapi: {
    id: "sapi",
    streaming: "segmented",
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
