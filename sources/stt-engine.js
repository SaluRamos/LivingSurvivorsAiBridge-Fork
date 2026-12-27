/**
 * Living Survivors AI - sources/stt-engine.js
 * Motor dedicado de Speech-to-Text (STT): transcreve WAV 16kHz mono da fala do jogador
 * em texto puro para ser enviado ao provedor LLM ativo (ex.: LM Studio, Ollama, Gemini, Groq, OpenAI).
 */

const { extractGeminiResponseText, stripThinkBlocks } = require("./providers/llm/utils");

const GEMINI_STT_MODELS = [
  "gemini-2.5-flash",
  "gemini-flash-lite-latest",
  "gemini-flash-latest",
  "gemini-2.0-flash"
];

function parseApiKeys(rawKeyStr) {
  if (!rawKeyStr || typeof rawKeyStr !== "string") return [];
  return rawKeyStr
    .split(/[\s,;]+/)
    .map((k) => k.trim())
    .filter((k) => k.length > 10 && !k.includes("..."));
}

function cleanTranscript(raw) {
  let text = stripThinkBlocks(String(raw || ""))
    .replace(/^```[a-z]*\s*/i, "")
    .replace(/```\s*$/i, "")
    .replace(/^["'\u201C\u201D]+|["'\u201C\u201D]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();

  if (/^(sil[eê]ncio|silence|\[sil[eê]ncio\]|\[ru[ií]do\]|\[inaud[ií]vel\]|\[sem fala\]|null|none|-+|\.+)$/i.test(text)) {
    return "";
  }
  return text;
}

async function transcribeWithGroq(apiKey, wavBuffer) {
  const form = new FormData();
  form.append("file", new Blob([wavBuffer], { type: "audio/wav" }), "speech.wav");
  form.append("model", "whisper-large-v3-turbo");
  form.append("language", "pt");
  form.append("response_format", "json");

  const res = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}` },
    body: form,
    signal: AbortSignal.timeout(15000)
  });
  if (!res.ok) {
    throw new Error(`Groq STT (${res.status}): ${(await res.text()).slice(0, 140)}`);
  }
  const data = await res.json();
  return cleanTranscript(data?.text || "");
}

async function transcribeWithOpenAI(apiKey, wavBuffer) {
  const form = new FormData();
  form.append("file", new Blob([wavBuffer], { type: "audio/wav" }), "speech.wav");
  form.append("model", "whisper-1");
  form.append("language", "pt");
  form.append("response_format", "json");

  const res = await fetch("https://api.openai.com/v1/audio/transcriptions", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}` },
    body: form,
    signal: AbortSignal.timeout(18000)
  });
  if (!res.ok) {
    throw new Error(`OpenAI STT (${res.status}): ${(await res.text()).slice(0, 140)}`);
  }
  const data = await res.json();
  return cleanTranscript(data?.text || "");
}

async function transcribeWithGemini(rawGeminiKey, wavBuffer) {
  const keys = parseApiKeys(rawGeminiKey);
  if (keys.length === 0) {
    throw new Error("Chave Gemini ausente para transcrição STT.");
  }

  const base64Audio = wavBuffer.toString("base64");
  let lastErr = null;

  for (const apiKey of keys) {
    for (const model of GEMINI_STT_MODELS) {
      try {
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
        const res = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [
              {
                role: "user",
                parts: [
                  {
                    text: "Transcreva fielmente a fala humana presente neste áudio (em Português, Inglês ou Espanhol). Retorne APENAS o texto exato falado, sem aspas, sem comentários e sem explicações. Se houver apenas ruído, respiração ou silêncio sem palavras claras, retorne exatamente uma string vazia."
                  },
                  {
                    inlineData: {
                      mimeType: "audio/wav",
                      data: base64Audio
                    }
                  }
                ]
              }
            ],
            generationConfig: {
              temperature: 0.0,
              maxOutputTokens: 220
            }
          }),
          signal: AbortSignal.timeout(15000)
        });

        if (!res.ok) {
          const errTxt = (await res.text()).slice(0, 140);
          lastErr = new Error(`Gemini STT ${model} (${res.status}): ${errTxt}`);
          if (res.status === 404 || res.status === 429 || res.status === 503 || res.status === 400) {
            continue;
          }
          throw lastErr;
        }

        const json = await res.json();
        const rawText = extractGeminiResponseText(json);
        return cleanTranscript(rawText);
      } catch (err) {
        lastErr = err;
      }
    }
  }

  throw lastErr || new Error("Falha ao transcrever áudio via Gemini STT.");
}

async function transcribeWavBuffer(config, wavBuffer) {
  if (!wavBuffer || wavBuffer.length <= 1600) {
    return { ok: true, transcript: "", provider: "none" };
  }

  const groqKeys = parseApiKeys(config?.groqKey);
  if (groqKeys.length > 0) {
    const transcript = await transcribeWithGroq(groqKeys[0], wavBuffer);
    return { ok: true, transcript, provider: "groq-whisper" };
  }

  const openaiKeys = parseApiKeys(config?.openaiKey);
  if (openaiKeys.length > 0) {
    const transcript = await transcribeWithOpenAI(openaiKeys[0], wavBuffer);
    return { ok: true, transcript, provider: "openai-whisper" };
  }

  const geminiKeys = parseApiKeys(config?.geminiKey);
  if (geminiKeys.length > 0) {
    const transcript = await transcribeWithGemini(config.geminiKey, wavBuffer);
    return { ok: true, transcript, provider: "gemini-stt" };
  }

  throw new Error(
    "Nenhuma chave de transcrição de voz (STT) configurada. Preencha uma chave Gemini, Groq ou OpenAI na aba Principal para transcrever o microfone."
  );
}

module.exports = {
  transcribeWavBuffer,
  cleanTranscript
};
