/**
 * Living Survivors AI - sources/tts-voices-store.js
 * Gerencia presets de voz .wav (clonagem zero-shot) salvos permanentemente no Bridge.
 */

const fs = require("fs");
const path = require("path");

const CUSTOM_VOICES_DIR = path.join(__dirname, "../resources/voices");
const DEFAULT_VOICES_DIRS = [
  path.join(__dirname, "../chatterbox-tts/voices"),
  CUSTOM_VOICES_DIR
];
const MAX_CUSTOM_VOICE_WAV_BYTES = 15 * 1024 * 1024;
const MIN_CUSTOM_VOICE_WAV_BYTES = 44 + 1600;

class VoiceStoreError extends Error {
  constructor(message, statusCode = 400) {
    super(message);
    this.name = "VoiceStoreError";
    this.statusCode = statusCode;
  }
}

function listLocalWavPresetIds({ includeKokoro = true, dirs = DEFAULT_VOICES_DIRS } = {}) {
  const seen = new Set();
  const out = [];
  for (const dir of dirs) {
    if (!dir || !fs.existsSync(dir)) continue;
    try {
      for (const name of fs.readdirSync(dir).sort()) {
        if (!name.toLowerCase().endsWith(".wav")) continue;
        const id = path.basename(name, path.extname(name));
        if (!includeKokoro && id.toLowerCase().endsWith("-kokoro")) continue;
        if (!seen.has(id)) {
          seen.add(id);
          out.push(id);
        }
      }
    } catch {}
  }
  return out;
}

function normalizeCustomVoiceName(rawName) {
  const collapsed = String(rawName || "").trim().replace(/\s+/g, "_");
  if (!collapsed) {
    throw new VoiceStoreError("Informe um nome para a voz.", 400);
  }
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]{1,47}$/.test(collapsed)) {
    throw new VoiceStoreError(
      "Nome inválido. Use de 2 a 48 caracteres (letras sem acento, números, '-' ou '_').",
      400
    );
  }
  const lower = collapsed.toLowerCase();
  if (lower === "default" || lower.endsWith("-kokoro")) {
    throw new VoiceStoreError("Esse nome de voz é reservado pelo sistema. Escolha outro.", 400);
  }
  return collapsed;
}

function isDuplicateVoiceName(name, { dirs = DEFAULT_VOICES_DIRS, builtinVoices = [] } = {}) {
  const target = String(name || "").trim().toLowerCase();
  if (!target) return false;

  for (const builtin of builtinVoices) {
    if (String(builtin || "").trim().toLowerCase() === target) {
      return true;
    }
  }

  for (const existing of listLocalWavPresetIds({ includeKokoro: true, dirs })) {
    const lower = existing.toLowerCase();
    const baseWithoutSuffix = lower.endsWith("-kokoro") ? lower.slice(0, -"-kokoro".length) : lower;
    if (lower === target || baseWithoutSuffix === target) {
      return true;
    }
  }
  return false;
}

function assertValidWavBuffer(wavBuffer) {
  if (!Buffer.isBuffer(wavBuffer) || wavBuffer.length < MIN_CUSTOM_VOICE_WAV_BYTES) {
    throw new VoiceStoreError("O áudio enviado é curto ou inválido. Envie uma amostra válida.", 400);
  }
  if (wavBuffer.length > MAX_CUSTOM_VOICE_WAV_BYTES) {
    throw new VoiceStoreError("O áudio WAV excede o limite de 15 MB.", 400);
  }
  if (wavBuffer.toString("ascii", 0, 4) !== "RIFF" || wavBuffer.toString("ascii", 8, 12) !== "WAVE") {
    throw new VoiceStoreError("Formato de áudio inválido. Converta ou envie um arquivo WAV válido.", 400);
  }
}

function saveCustomZeroShotVoice({
  name,
  wavBuffer,
  targetDir = CUSTOM_VOICES_DIR,
  dirs = DEFAULT_VOICES_DIRS,
  builtinVoices = []
}) {
  const normalizedName = normalizeCustomVoiceName(name);
  const allDirs = Array.from(new Set([...(dirs || []), targetDir]));
  if (isDuplicateVoiceName(normalizedName, { dirs: allDirs, builtinVoices })) {
    throw new VoiceStoreError(`Já existe uma voz chamada "${normalizedName}". Escolha outro nome.`, 409);
  }
  assertValidWavBuffer(wavBuffer);

  fs.mkdirSync(targetDir, { recursive: true });
  const fileName = `${normalizedName}.wav`;
  const targetPath = path.join(targetDir, fileName);
  try {
    fs.writeFileSync(targetPath, wavBuffer, { flag: "wx" });
  } catch (err) {
    if (err && err.code === "EEXIST") {
      throw new VoiceStoreError(`Já existe uma voz chamada "${normalizedName}". Escolha outro nome.`, 409);
    }
    throw err;
  }

  return {
    ok: true,
    id: normalizedName,
    file: fileName,
    path: targetPath,
    sizeBytes: wavBuffer.length
  };
}

module.exports = {
  CUSTOM_VOICES_DIR,
  DEFAULT_VOICES_DIRS,
  MAX_CUSTOM_VOICE_WAV_BYTES,
  VoiceStoreError,
  listLocalWavPresetIds,
  normalizeCustomVoiceName,
  isDuplicateVoiceName,
  assertValidWavBuffer,
  saveCustomZeroShotVoice
};
