const { normalizeNpcSocialConfig } = require("./npc-social");

function findSpeaker(characters, speakerId) {
  const id = String(speakerId || "");
  return (Array.isArray(characters) ? characters : []).find((character) => character
    && (String(character.id || "") === id || String(character.uuid || "") === id)) || null;
}

async function playNpcSocialVoiceCommand({
  command,
  config = {},
  characters = [],
  speak,
  publishStatus = () => {},
  wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  log = () => {}
} = {}) {
  const id = String(command?.id || "");
  const conversationId = String(command?.conversationId || "");
  const turnIndex = Math.max(0, Math.floor(Number(command?.turnIndex) || 0));
  if (!id || !conversationId || command?.command !== "SPEAK") {
    throw new Error("Comando de voz NPC-NPC inválido.");
  }
  const text = String(command.text || "").trim().slice(0, 500);
  const speaker = findSpeaker(characters, command.speakerId);
  if (!text || !speaker) throw new Error("Fala ou NPC emissor não encontrado para o áudio NPC-NPC.");
  if (typeof speak !== "function") throw new Error("Motor TTS indisponível para a fala NPC-NPC.");

  const { normalizeTtsLanguage } = require("./tts-languages");
  const effectiveLang = normalizeTtsLanguage(config?.ttsLanguage || speaker.lang || "pt-br");
  const questContext = {
    npcSocial: true,
    communicationMode: "FACE_TO_FACE",
    selectedLanguage: effectiveLang.startsWith("en") ? "EN" : (effectiveLang.startsWith("es") ? "ES" : "PT"),
    characterName: String(speaker.nickname || speaker.fullname || "Sobrevivente")
  };
  const aiMeta = {
    mood: String(command.mood || "NEUTRAL"),
    voice: speaker.voice || speaker.kokoroVoice,
    language: effectiveLang,
    pitchFactor: speaker.pitchFactor,
    speed: speaker.speed || 1.0
  };

  const voice = await speak(
    config,
    text,
    questContext,
    log,
    aiMeta,
    speaker,
    { streaming: true }
  );
  if (!voice?.ok) throw new Error(voice?.error || `Não foi possível sintetizar a fala de ${speaker.fullname || "NPC"}.`);

  const hasFinishedPromise = Boolean(voice.playbackFinished && typeof voice.playbackFinished.then === "function");
  const startedAt = (voice.playbackStarted && typeof voice.playbackStarted.then === "function")
    ? await voice.playbackStarted
    : Date.now();
  if (startedAt === null && hasFinishedPromise) {
    const failed = await voice.playbackFinished;
    throw new Error(failed?.error || `Não foi possível sintetizar a fala de ${speaker.fullname || "NPC"}.`);
  }

  const settings = normalizeNpcSocialConfig(config.npcSocial || {});
  const baseStatus = { id, conversationId, turnIndex };
  const initialDurationMs = Number(voice.durationSec) > 0
    ? Math.max(500, Math.ceil(Number(voice.durationSec) * 1000))
    : undefined;
  publishStatus({
    ...baseStatus,
    ...(initialDurationMs !== undefined ? { durationMs: initialDurationMs } : {}),
    status: "started",
    ts: Date.now()
  });

  let durationMs;
  if (hasFinishedPromise) {
    const finished = await voice.playbackFinished;
    if (finished && finished.ok === false) {
      throw new Error(finished.error || `Falha na reprodução TTS de ${speaker.fullname || "NPC"}.`);
    }
    durationMs = Math.max(500, Math.ceil((Number(finished?.durationSec ?? voice.durationSec) || 1) * 1000));
    await wait(Math.round(settings.pauseBetweenTurnsSeconds * 1000));
  } else {
    durationMs = Math.max(500, Math.ceil((Number(voice.durationSec) || 1) * 1000));
    await wait(durationMs + Math.round(settings.pauseBetweenTurnsSeconds * 1000));
  }

  publishStatus({ ...baseStatus, durationMs, status: "finished", ts: Date.now() });
  log("SOCIAL", `[NPC-NPC] Áudio concluído para ${speaker.fullname || speaker.id}.`);
  return { ok: true, ...baseStatus, durationMs };
}

module.exports = { findSpeaker, playNpcSocialVoiceCommand };
