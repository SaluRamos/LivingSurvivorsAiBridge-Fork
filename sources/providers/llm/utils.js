/**
 * Utilitários compartilhados entre os adaptadores LLM.
 */

const GEMINI_TEXT_MODELS = [
  "gemini-3.5-flash-lite",
  "gemini-flash-lite-latest",
  "gemini-3.5-flash",
  "gemini-flash-latest"
];

function stripThinkBlocks(text) {
  return String(text || "")
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .replace(/<\/?think>/gi, "")
    .trim();
}

function extractGeminiResponseText(json) {
  const parts = json?.candidates?.[0]?.content?.parts || [];
  return parts
    .filter(p => !p.thought && typeof p.text === "string")
    .map(p => p.text)
    .join("")
    .trim();
}

async function resolveLMStudioModel(baseUrl, configuredModel) {
  const clean = String(configuredModel || "").trim();
  if (clean && clean.toLowerCase() !== "auto") return clean;
  try {
    const res = await fetch(`${baseUrl}/v1/models`, { signal: AbortSignal.timeout(4000) });
    if (res.ok) {
      const data = await res.json();
      const firstId = data?.data?.[0]?.id;
      if (firstId) return firstId;
    }
  } catch (e) {}
  return "local-model";
}

module.exports = {
  GEMINI_TEXT_MODELS,
  stripThinkBlocks,
  extractGeminiResponseText,
  resolveLMStudioModel
};
