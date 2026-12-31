/**
 * Utilitários compartilhados entre os adaptadores LLM.
 */

const GEMINI_TEXT_MODELS = [
  "gemini-2.5-flash-lite",
  "gemini-2.5-flash",
  "gemini-3.5-flash-lite",
  "gemini-3.1-flash-lite",
  "gemini-flash-lite-latest",
  "gemini-3.5-flash",
  "gemini-3.6-flash",
  "gemini-flash-latest"
];

function stripThinkBlocks(text) {
  return String(text || "")
    .replace(/<(think|thought)>[\s\S]*?<\/\1>/gi, "")
    .replace(/^[\s\S]*?<\/(?:think|thought)>/i, "")
    .replace(/<(think|thought)>[\s\S]*$/gi, "")
    .replace(/<\/?(think|thought)>/gi, "")
    .trim();
}

function stripMarkdownCodeFences(text) {
  return String(text || "")
    .replace(/^\s*```(?:json|JSON)?\s*/i, "")
    .replace(/```(?:json|JSON)?\s*/gi, "")
    .replace(/```\s*$/g, "")
    .trim();
}

function tryJsonParseClean(text) {
  if (!text) return null;
  try {
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
  } catch (e) {
    return null;
  }
}

function sanitizeJsonText(text) {
  return String(text || "")
    .replace(/,\s*([}\]])/g, "$1")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]+/g, " ");
}

function repairTruncatedJson(candidate) {
  const start = candidate.indexOf("{");
  if (start === -1) return null;
  const slice = candidate.slice(start);

  const stack = [];
  let inString = false;
  let escaped = false;
  let lastTopCommaIdx = -1;

  for (let i = 0; i < slice.length; i++) {
    const ch = slice[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
    } else if (ch === "{") {
      stack.push("}");
    } else if (ch === "[") {
      stack.push("]");
    } else if (ch === "}" || ch === "]") {
      if (stack.length > 0 && stack[stack.length - 1] === ch) {
        stack.pop();
        if (stack.length === 0) {
          const full = tryJsonParseClean(sanitizeJsonText(slice.slice(0, i + 1)));
          if (full) return full;
        }
      }
    } else if (ch === "," && stack.length === 1) {
      lastTopCommaIdx = i;
    }
  }

  // Tentativa 1: se truncou no meio de um campo apos uma virgula completa, corta ate a ultima virgula valida.
  if (lastTopCommaIdx !== -1) {
    const prefix = slice.slice(0, lastTopCommaIdx);
    const parsedPrefix = tryJsonParseClean(sanitizeJsonText(`${prefix}}`));
    if (parsedPrefix) return parsedPrefix;
  }

  // Tentativa 2: fecha string aberta e pilha de chaves/colchetes (ex: {"reply": "texto cortado).
  let repaired = slice;
  if (inString) {
    if (repaired.endsWith("\\")) repaired = repaired.slice(0, -1);
    repaired += '"';
  }
  repaired = repaired.replace(/,\s*$/, "");
  for (let i = stack.length - 1; i >= 0; i--) {
    repaired += stack[i];
  }
  return tryJsonParseClean(sanitizeJsonText(repaired));
}

function extractJsonObject(rawText) {
  const withoutThink = stripThinkBlocks(rawText);
  const clean = stripMarkdownCodeFences(withoutThink);
  if (!clean) return null;

  const direct = tryJsonParseClean(clean) || tryJsonParseClean(sanitizeJsonText(clean));
  if (direct) return direct;

  const firstBrace = clean.indexOf("{");
  const lastBrace = clean.lastIndexOf("}");
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    const bounded = clean.slice(firstBrace, lastBrace + 1);
    const parsedBounded = tryJsonParseClean(bounded) || tryJsonParseClean(sanitizeJsonText(bounded));
    if (parsedBounded) return parsedBounded;
  }

  return repairTruncatedJson(clean);
}

function extractJsonStringField(rawText, fieldNames = ["reply", "fala", "message"]) {
  const clean = stripMarkdownCodeFences(stripThinkBlocks(rawText));
  for (const field of fieldNames) {
    const completeRe = new RegExp(`"${field}"\\s*:\\s*"([^"\\\\]*(?:\\\\.[^"\\\\]*)*)"`, "i");
    const m = clean.match(completeRe);
    if (m && m[1]) {
      return m[1].replace(/\\"/g, '"').replace(/\\n/g, "\n").trim();
    }
    const partialRe = new RegExp(`"${field}"\\s*:\\s*"([\\s\\S]+)$`, "i");
    const pm = clean.match(partialRe);
    if (pm && pm[1]) {
      return pm[1]
        .replace(/",[\s\S]*$/, "")
        .replace(/\\"/g, '"')
        .replace(/\\n/g, "\n")
        .replace(/["\\\s]+$/, "")
        .trim();
    }
  }
  return "";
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

function resolveLlmParams(config, defaults = {}) {
  const rawMax = Number(config?.llmMaxTokens);
  const maxTokens = Number.isFinite(rawMax) && rawMax >= 128
    ? Math.min(32768, Math.round(rawMax))
    : (defaults.maxTokens ?? 1800);

  const rawTemp = Number(config?.llmTemperature);
  const temperature = Number.isFinite(rawTemp) && rawTemp >= 0 && rawTemp <= 2
    ? Math.round(rawTemp * 100) / 100
    : (defaults.temperature ?? 0.8);

  const rawTimeoutSec = Number(config?.llmTimeoutSec);
  const timeoutMs = Number.isFinite(rawTimeoutSec) && rawTimeoutSec >= 5
    ? Math.min(600, Math.round(rawTimeoutSec)) * 1000
    : (defaults.timeoutMs ?? 60000);

  return { maxTokens, temperature, timeoutMs };
}

module.exports = {
  GEMINI_TEXT_MODELS,
  stripThinkBlocks,
  stripMarkdownCodeFences,
  extractJsonObject,
  extractJsonStringField,
  extractGeminiResponseText,
  resolveLMStudioModel,
  resolveLlmParams
};
