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

  const voice = await speak(
    config,
    text,
    { npcSocial: true, characterName: String(speaker.nickname || speaker.fullname || "Sobrevivente") },
    log,
    { mood: String(command.mood || "NEUTRAL") },
    speaker
  );
  if (!voice?.ok) throw new Error(voice?.error || `Não foi possível sintetizar a fala de ${speaker.fullname || "NPC"}.`);
  if (voice.playbackStarted && typeof voice.playbackStarted.then === "function") {
    await voice.playbackStarted;
  }

  const durationMs = Math.max(500, Math.ceil((Number(voice.durationSec) || 1) * 1000));
  const settings = normalizeNpcSocialConfig(config.npcSocial || {});
  const baseStatus = { id, conversationId, turnIndex, durationMs };
  publishStatus({ ...baseStatus, status: "started", ts: Date.now() });
  await wait(durationMs + Math.round(settings.pauseBetweenTurnsSeconds * 1000));
  publishStatus({ ...baseStatus, status: "finished", ts: Date.now() });
  log("SOCIAL", `[NPC-NPC] Áudio concluído para ${speaker.fullname || speaker.id}.`);
  return { ok: true, ...baseStatus };
}

module.exports = { findSpeaker, playNpcSocialVoiceCommand };
