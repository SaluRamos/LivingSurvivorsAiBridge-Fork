const { once } = require("node:events");

async function* readStreamLines(body) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let pending = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      pending += decoder.decode(value, { stream: true });
      let end;
      while ((end = pending.indexOf("\n")) >= 0) {
        const line = pending.slice(0, end);
        pending = pending.slice(end + 1);
        yield line.endsWith("\r") ? line.slice(0, -1) : line;
      }
    }
    if (pending.trim()) throw new Error("Fluxo TTS terminou com um evento incompleto.");
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

async function* decodePcmEvents(response) {
  if (!response.headers.get("content-type")?.includes("application/x-ndjson")) {
    await response.body?.cancel();
    throw new Error("O servidor TTS não oferece o fluxo solicitado. Reinicie o Bridge.");
  }
  for await (const line of readStreamLines(response.body)) {
    if (!line.trim()) continue;
    const event = JSON.parse(line);
    if (event.type === "error") throw new Error(event.error);
    if (event.type === "done") return;
    if (event.type !== "audio" || typeof event.pcm !== "string") throw new Error("Evento PCM inválido.");
    const pcm = Buffer.from(event.pcm, "base64");
    if (!pcm.length || pcm.length % 2) throw new Error("Bloco PCM inválido.");
    yield pcm;
  }
  throw new Error("Fluxo PCM interrompido antes do fim.");
}

function splitTtsSentences(text, language = "pt-BR") {
  let segmenter;
  try { segmenter = new Intl.Segmenter(language, { granularity: "sentence" }); }
  catch { segmenter = new Intl.Segmenter("pt-BR", { granularity: "sentence" }); }
  const parts = [];
  for (const item of segmenter.segment(text)) {
    let sentence = item.segment.trim();
    let limit = parts.length ? 180 : 120;
    while (sentence.length > limit) {
      const prefix = sentence.slice(0, limit + 1);
      const clauses = [...prefix.matchAll(/[,;:—]\s+/g)];
      const clause = clauses.at(-1);
      const wordEnd = prefix.lastIndexOf(" ");
      const end = clause && clause.index >= 30 ? clause.index + 1 : wordEnd;
      if (end <= 0) break;
      parts.push(sentence.slice(0, end).trim());
      sentence = sentence.slice(end).trim();
      limit = 180;
    }
    if (sentence) parts.push(sentence);
  }
  return parts;
}

async function writeTtsEvent(response, event, signal) {
  signal?.throwIfAborted();
  if (response.destroyed) throw new Error("Cliente TTS desconectado.");
  if (!response.write(JSON.stringify(event) + "\n")) {
    await once(response, "drain", { signal });
  }
}

module.exports = { decodePcmEvents, splitTtsSentences, writeTtsEvent };
