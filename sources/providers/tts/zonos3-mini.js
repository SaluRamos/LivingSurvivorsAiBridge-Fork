async function synthesize({ url, text, language, voice, referenceAudio, gender, speed, signal }) {
  const timeout = AbortSignal.timeout(60000);
  const response = await fetch(`${url.replace(/\/+$/, "")}/tts`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      text,
      lang: language,
      voice,
      audio_prompt_path: referenceAudio,
      gender: gender || "",
      ...(Number.isFinite(Number(speed)) ? { speed: Number(speed) } : {})
    }),
    signal: signal ? AbortSignal.any([timeout, signal]) : timeout
  });
  if (!response.ok) {
    const error = await response.text();
    throw new Error(`HTTP ${response.status}: ${error.slice(0, 400)}`);
  }
  const pcm = Buffer.from(await response.arrayBuffer());
  if (!pcm.length || pcm.length % 2) throw new Error("O motor retornou PCM vazio ou desalinhado.");
  return { pcm, voice: response.headers?.get("X-TTS-Voice") || voice };
}

module.exports = { synthesize };
