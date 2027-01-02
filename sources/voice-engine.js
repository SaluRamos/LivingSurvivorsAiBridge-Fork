/**
 * Living Survivors AI - voice-engine.js
 * Motor de Sintese de Voz e Processador DSP de Walkie-Talkie em Alto Volume (AGC + Limiter).
 */

const fs = require("fs");
const path = require("path");
const os = require("os");
const { audioIO } = require("./audio-io");
const { getTtsModelInfo } = require("./tts-models");
const { decodePcmEvents, splitTtsSentences } = require("./tts-stream");

const SAMPLE_RATE = 24000;
const CHILD_PITCH_FACTOR = 1.24;

// Perfis vocais FIXOS e EXCLUSIVOS para cada sobrevivente do mod:
const SURVIVOR_VOICE_PROFILES = {
  survivor_clementine_01: {
    kokoroVoice: "pf_dora",
    kokoroPitch: 1.18,
    pitchFactor: 1.24,
    isChild: true,
    highPassHz: 280,
    label: "CLARICE_INFANTIL_12A",
    sapiRate: 1
  },
  survivor_elena_01: {
    kokoroVoice: "pf_dora",
    kokoroPitch: 1.18,
    pitchFactor: 1.24,
    isChild: true,
    highPassHz: 280,
    label: "CLARICE_INFANTIL_12A",
    sapiRate: 1
  },
  survivor_kenny_01: {
    kokoroVoice: "pm_santa",
    kokoroPitch: 0.96,
    pitchFactor: 0.98,
    highPassHz: 110,
    label: "FRANK_HOMEM_50A",
    sapiRate: -1
  },
  survivor_maggie_01: {
    kokoroVoice: "pf_dora",
    kokoroPitch: 1.00,
    pitchFactor: 1.00,
    highPassHz: 170,
    label: "HANNAH_MULHER_25A",
    sapiRate: 0
  },
  survivor_glenn_01: {
    kokoroVoice: "pm_alex",
    kokoroPitch: 1.00,
    pitchFactor: 1.00,
    highPassHz: 120,
    label: "DANIEL_HOMEM_30A",
    sapiRate: 1
  },
  survivor_rick_01: {
    kokoroVoice: "pm_alex",
    kokoroPitch: 0.94,
    pitchFactor: 1.00,
    highPassHz: 110,
    label: "MARCUS_FORTE_45A",
    sapiRate: -1
  },
  survivor_governor_01: {
    kokoroVoice: "pm_santa",
    kokoroPitch: 0.88,
    pitchFactor: 0.88,
    highPassHz: 95,
    label: "COMANDANTE_VILAO",
    sapiRate: -2
  }
};

function isMaleVoiceId(voiceId) {
  const v = String(voiceId || "").toLowerCase();
  // Convencao Kokoro/Chatterbox: 2a letra 'm' = masculino (am_, bm_, pm_, em_, hm_, im_, jm_, zm_)
  return /^[a-z]m_/.test(v);
}

function getSurvivorVoiceProfile(survivor = null, questContext = null, aiMeta = null) {
  const id = String(survivor?.id || questContext?.survivorId || "").trim();
  if (SURVIVOR_VOICE_PROFILES[id]) {
    return SURVIVOR_VOICE_PROFILES[id];
  }
  const lowerName = String(survivor?.fullname || "").toLowerCase();
  if (lowerName.includes("comandante") || lowerName.includes("governador")) return SURVIVOR_VOICE_PROFILES.survivor_governor_01;
  if (lowerName.includes("frank") || lowerName.includes("kenny")) return SURVIVOR_VOICE_PROFILES.survivor_kenny_01;
  if (lowerName.includes("marcus") || lowerName.includes("vance") || lowerName.includes("rick")) return SURVIVOR_VOICE_PROFILES.survivor_rick_01;
  if (lowerName.includes("daniel") || lowerName.includes("glenn")) return SURVIVOR_VOICE_PROFILES.survivor_glenn_01;
  if (lowerName.includes("hannah") || lowerName.includes("maggie")) return SURVIVOR_VOICE_PROFILES.survivor_maggie_01;
  const customVoice = String(aiMeta?.kokoroVoice || aiMeta?.voice || survivor?.kokoroVoice || "").trim();
  if (customVoice) {
    const gender = String(survivor?.gender || "").toLowerCase();
    const isMale = gender ? !gender.startsWith("f") : isMaleVoiceId(customVoice);
    const age = Number(survivor?.age || 30);
    const pitch = Number(aiMeta?.pitchFactor ?? survivor?.pitchFactor) || (age <= 13 ? 1.18 : 1.0);
    const safeLabel = survivor?.fullname
      ? String(survivor.fullname).toUpperCase().replace(/\s+/g, "_")
      : customVoice.toUpperCase();
    return {
      kokoroVoice: customVoice,
      kokoroPitch: pitch,
      pitchFactor: pitch,
      isChild: age > 0 && age <= 13,
      highPassHz: isMale ? 110 : 170,
      label: safeLabel,
      sapiRate: 0
    };
  }
  if (id.startsWith("alife_") || id.startsWith("gen_")) {
    const gender = String(survivor?.gender || "").toLowerCase();
    const age = Number(survivor?.age || 30);
    if (gender.startsWith("f")) return SURVIVOR_VOICE_PROFILES.survivor_maggie_01;
    if (age >= 42) return SURVIVOR_VOICE_PROFILES.survivor_kenny_01;
    return SURVIVOR_VOICE_PROFILES.survivor_glenn_01;
  }
  return {
    kokoroVoice: "pf_dora",
    kokoroPitch: 1.0,
    pitchFactor: 1.0,
    isChild: false,
    highPassHz: 150,
    label: "NPC_CUSTOM",
    sapiRate: 0
  };
}

// Fila FIFO de reproducao de voz: garante que nenhum NPC seja cortado no meio de uma fala
// (ex.: Clementine lendo a carta dos pais) quando outra mensagem chegar logo em seguida!
const voicePlaybackQueue = [];
let voiceQueueRunning = false;
let voiceQueueExpectedEndAt = 0;
let voiceWavSeq = 0;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function drainVoicePlaybackQueue() {
  if (voiceQueueRunning) return;
  voiceQueueRunning = true;
  try {
    while (voicePlaybackQueue.length > 0) {
      const item = voicePlaybackQueue.shift();
      if (item?.playStream) {
        try {
          const result = await item.playStream();
          item.resolveFinish?.(result || { ok: true });
        } catch (error) {
          item.onLog?.("ERRO", `Falha na reprodução TTS em streaming: ${error.message}`);
          item.resolveFinish?.({ ok: false, error: error.message });
        } finally {
          item.resolveStart(null);
        }
        continue;
      }
      if (!item || !item.wavPath || !fs.existsSync(item.wavPath)) {
        if (item && typeof item.resolveStart === "function") {
          item.resolveStart(Date.now());
        }
        continue;
      }

      if (item.onLog && item.wasQueued) {
        item.onLog("VOZ", `Reproduzindo proxima fala da fila: ${item.label} (${item.durationSec}s)...`);
      }

      try {
        await audioIO.playWav(item.wavPath);
      } catch (e) {
        if (item.onLog) {
          item.onLog("VOZ", `Aviso ao tocar audio da fila: ${e.message}`);
        }
      } finally {
        if (typeof item.resolveStart === "function") {
          item.resolveStart(Date.now());
        }
      }

      // Aguarda a duracao completa da fala + margem de respiro (0.45s) antes de iniciar a proxima mensagem!
      const waitMs = Math.max(800, Math.ceil(((Number(item.durationSec) || 2.0) + 0.45) * 1000));
      await sleep(waitMs);

      // Remove arquivo temporario ja reproduzido para nao acumular lixo no disco
      try {
        if (fs.existsSync(item.wavPath)) fs.unlinkSync(item.wavPath);
      } catch (e) {}
    }
  } finally {
    voiceQueueRunning = false;
  }
}

function enqueueVoicePlayback(wavPath, durationSec, label, onLog) {
  const now = Date.now();
  const wasQueued = voiceQueueRunning || voicePlaybackQueue.length > 0;
  const playbackDelayMs = Math.max(0, voiceQueueExpectedEndAt - now);
  const itemDurationMs = Math.max(800, Math.ceil(((Number(durationSec) || 2.0) + 0.45) * 1000));
  voiceQueueExpectedEndAt = now + playbackDelayMs + itemDurationMs;
  if (wasQueued && onLog) {
    onLog("VOZ", `Fala em andamento! Enfileirando '${label}' (${durationSec}s) para tocar assim que a atual terminar.`);
  }
  let resolveStart = null;
  const playbackStarted = new Promise((resolve) => {
    resolveStart = resolve;
  });
  voicePlaybackQueue.push({ wavPath, durationSec, label, onLog, wasQueued, resolveStart });
  drainVoicePlaybackQueue();
  return { queued: wasQueued, playbackDelayMs, playbackStarted };
}

function isEnglishText(text) {
  if (!text || typeof text !== "string") return false;
  const englishWords = /\b(the|is|are|you|i|my|we|they|at|in|on|to|for|with|and|but|not|have|walkers|treehouse|scared|dad|mom|please|over|radio|okay|here|where|what|how|going|need|car|help)\b/i;
  const portugueseWords = /\b(você|voce|não|nao|está|esta|estou|com|que|para|pra|meu|minha|aqui|monstros|andantes|pai|mãe|mae|por favor|câmbio|cambio|onde|como|quando|preciso|ajuda)\b/i;

  const enMatches = (text.match(new RegExp(englishWords, "gi")) || []).length;
  const ptMatches = (text.match(new RegExp(portugueseWords, "gi")) || []).length;
  return enMatches > ptMatches;
}

// Limpa marcadores visuais (*KZZZT*, *soluco*, *sniffle*) e formata termos conforme o idioma falado
function cleanTextForSpeech(rawReply, questContext = null) {
  if (!rawReply || typeof rawReply !== "string") return "";
  const selLang = String(questContext?.selectedLanguage || "").toUpperCase();
  const isEs = selLang === "ES";
  const isEn = selLang === "EN" || (!selLang && isEnglishText(rawReply));

  let s = rawReply
    .replace(/\*[^*]{1,34}\*/g, " ")
    .replace(/\[[^\]]{1,38}\]/g, " ");

  if (isEn) {
    s = s
      .replace(/\b102[.,]2\s*MHz\b/gi, "one oh two point two megahertz")
      .replace(/\b102[.,]1\s*MHz\b/gi, "one oh two point one megahertz")
      .replace(/\b94[.,]8\s*MHz\b/gi, "ninety four point eight megahertz")
      .replace(/\b98[.,]6\s*MHz\b/gi, "ninety eight point six megahertz")
      .replace(/\b107[.,]4\s*MHz\b/gi, "one oh seven point four megahertz")
      .replace(/\b27th\b|\b27º\b/gi, "twenty seventh")
      .replace(/\bVHS\b/gi, "V H S");
  } else if (isEs) {
    s = s
      .replace(/\b88[.,]4\s*MHz\b/gi, "ochenta y ocho punto cuatro megahercios")
      .replace(/\b102[.,]2\s*MHz\b/gi, "ciento dos punto dos megahercios")
      .replace(/\b102[.,]1\s*MHz\b/gi, "ciento dos punto uno megahercios")
      .replace(/\b94[.,]8\s*MHz\b/gi, "noventa y cuatro punto ocho megahercios")
      .replace(/\b98[.,]6\s*MHz\b/gi, "noventa y ocho punto seis megahercios")
      .replace(/\b107[.,]4\s*MHz\b/gi, "ciento siete punto cuatro megahercios");
  } else {
    s = s
      .replace(/\b88[.,]4\s*MHz\b/gi, "oitenta e oito ponto quatro megahertz")
      .replace(/\bVHS\b/gi, "Vê Agá Ésse")
      .replace(/\b102[.,]2\s*MHz\b/gi, "cento e dois ponto dois megahertz")
      .replace(/\b102[.,]1\s*MHz\b/gi, "cento e dois ponto um megahertz")
      .replace(/\b94[.,]8\s*MHz\b/gi, "noventa e quatro ponto oito megahertz")
      .replace(/\b98[.,]6\s*MHz\b/gi, "noventa e oito ponto seis megahertz")
      .replace(/\b107[.,]4\s*MHz\b/gi, "cento e sete ponto quatro megahertz")
      .replace(/27º/g, "vigésimo sétimo");
  }

  s = s
    .replace(/\.{3,}(\s*\.{3,})+/g, "...")
    .replace(/\s+/g, " ")
    .trim();

  return s || (isEn ? "Over." : (isEs ? "Cambio." : "Câmbio."));
}

// Extrai o PCM cru 16-bit Mono @ 24000Hz tanto de respostas "audio/L16" quanto de respostas "audio/wav" (RIFF)
function extractRawPcm24k(audioBuf) {
  if (!audioBuf || audioBuf.length < 48) return audioBuf;
  if (audioBuf.toString("ascii", 0, 4) === "RIFF" && audioBuf.toString("ascii", 8, 12) === "WAVE") {
    let offset = 12;
    while (offset + 8 <= audioBuf.length) {
      const chunkId = audioBuf.toString("ascii", offset, offset + 4);
      const chunkSize = audioBuf.readUInt32LE(offset + 4);
      if (chunkId === "data") {
        const start = offset + 8;
        const end = Math.min(audioBuf.length, start + chunkSize);
        return audioBuf.subarray(start, end);
      }
      offset += 8 + chunkSize + (chunkSize % 2);
    }
    return audioBuf.subarray(44);
  }
  return audioBuf;
}

// ---------------------------------------------------------------------------
// PROCESSADOR DSP DE TIMBRE FIXO POR PERSONAGEM + WALKIE-TALKIE + MAXIMIZADOR
// ---------------------------------------------------------------------------

function pcmBufferToFloat32(pcmBuf) {
  const sampleCount = Math.floor(pcmBuf.length / 2);
  const out = new Float32Array(sampleCount);
  for (let i = 0; i < sampleCount; i++) {
    const s = pcmBuf.readInt16LE(i * 2);
    out[i] = s / 32768.0;
  }
  return out;
}

// Interpolacao Hermite Cubica de 4 pontos para ajuste de formantes/pitch sem artefatos
function applyChildVoiceFormantLift(samples, factor = CHILD_PITCH_FACTOR) {
  if (!samples || samples.length < 8 || Math.abs(factor - 1.0) < 0.005) {
    return samples;
  }
  const outLen = Math.max(4, Math.floor(samples.length / factor));
  const out = new Float32Array(outLen);
  const maxIdx = samples.length - 1;

  for (let i = 0; i < outLen; i++) {
    const pos = i * factor;
    const idx = Math.floor(pos);
    const frac = pos - idx;

    const xm1 = samples[Math.max(0, idx - 1)];
    const x0 = samples[Math.min(maxIdx, idx)];
    const x1 = samples[Math.min(maxIdx, idx + 1)];
    const x2 = samples[Math.min(maxIdx, idx + 2)];

    const c0 = x0;
    const c1 = 0.5 * (x1 - xm1);
    const c2 = xm1 - 2.5 * x0 + 2.0 * x1 - 0.5 * x2;
    const c3 = 0.5 * (x2 - xm1) + 1.5 * (x0 - x1);

    out[i] = ((c3 * frac + c2) * frac + c1) * frac + c0;
  }
  return out;
}

// Mede a frequencia fundamental mediana (F0 em Hz) da fala para travar o genero/idade da voz
function estimateMedianF0Hz(samples) {
  if (!samples || samples.length < 2048) return 0;
  const frameLen = 2048;
  const f0s = [];
  for (let start = 0; start + frameLen < samples.length; start += 1024) {
    let rms = 0;
    for (let i = 0; i < frameLen; i++) {
      rms += samples[start + i] * samples[start + i];
    }
    rms = Math.sqrt(rms / frameLen);
    if (rms < 0.035) continue;

    let bestLag = 0;
    let bestCorr = -1;
    // Busca entre 75 Hz (lag 320) e 300 Hz (lag 80) @ 24000Hz
    for (let lag = 80; lag <= 320; lag += 2) {
      let corr = 0;
      for (let i = 0; i < frameLen - lag; i += 2) {
        corr += samples[start + i] * samples[start + i + lag];
      }
      if (corr > bestCorr) {
        bestCorr = corr;
        bestLag = lag;
      }
    }
    if (bestLag > 0) {
      f0s.push(SAMPLE_RATE / bestLag);
    }
  }
  if (f0s.length === 0) return 0;
  f0s.sort((a, b) => a - b);
  return f0s[Math.floor(f0s.length / 2)];
}

// Trava o pitch fundamental (F0) de Kenny (~102Hz), Rick (~112Hz), Glenn (~132Hz) e Maggie (~196Hz)
// impedindo qualquer oscilacao entre voz masculina e feminina! (Nao altera a Clementine!)
function lockCharacterFundamentalPitch(samples, profile) {
  if (!profile || profile.isChild || !profile.targetF0Center) {
    return samples;
  }
  const currentF0 = estimateMedianF0Hz(samples);
  if (currentF0 <= 0) {
    return samples;
  }
  if (currentF0 >= profile.targetF0Min && currentF0 <= profile.targetF0Max) {
    return samples;
  }
  let correctionRatio = profile.targetF0Center / currentF0;
  correctionRatio = Math.max(0.62, Math.min(1.38, correctionRatio));
  if (Math.abs(correctionRatio - 1.0) < 0.02) {
    return samples;
  }
  return applyChildVoiceFormantLift(samples, correctionRatio);
}

// Reforca os graves/medios-graves de peito (100Hz - 260Hz) para vozes masculinas fortes (Kenny 50a / Rick 45a)
function applyChestWarmthBoost(samples, chestWarmth = 1.0) {
  if (!samples || chestWarmth <= 1.02) return samples;
  const len = samples.length;
  const out = new Float32Array(len);
  const dt = 1.0 / SAMPLE_RATE;
  const rcLp = 1.0 / (2.0 * Math.PI * 240);
  const alphaLp = dt / (rcLp + dt);
  const boostAmount = chestWarmth - 1.0;

  let low = samples[0] || 0;
  for (let i = 0; i < len; i++) {
    low = low + alphaLp * (samples[i] - low);
    out[i] = Math.max(-0.99, Math.min(0.99, samples[i] + low * boostAmount));
  }
  return out;
}

function generateTone(freqHz, durationSec, amplitude = 0.52) {
  const len = Math.max(1, Math.floor(SAMPLE_RATE * durationSec));
  const out = new Float32Array(len);
  const fadeSamples = Math.min(Math.floor(len * 0.2), Math.floor(SAMPLE_RATE * 0.006));

  for (let i = 0; i < len; i++) {
    let env = 1.0;
    if (i < fadeSamples) {
      env = 0.5 * (1 - Math.cos((Math.PI * i) / fadeSamples));
    } else if (i > len - fadeSamples) {
      env = 0.5 * (1 - Math.cos((Math.PI * (len - i)) / fadeSamples));
    }
    out[i] = Math.sin((2 * Math.PI * freqHz * i) / SAMPLE_RATE) * amplitude * env;
  }
  return out;
}

function generateRadioSquelch(durationSec, amplitude = 0.14, fadeOut = false) {
  const len = Math.max(1, Math.floor(SAMPLE_RATE * durationSec));
  const raw = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    let env = 1.0;
    if (fadeOut) {
      env = Math.pow(1.0 - i / len, 1.35);
    } else if (i < 120) {
      env = i / 120;
    }
    const crackle = Math.random() < 0.004 ? (Math.random() * 2 - 1) * 2.2 : 0;
    raw[i] = ((Math.random() * 2 - 1) + crackle) * amplitude * env;
  }
  return applyBandpassRadioFilter(raw, 480, 3550);
}

// Filtro passa-banda cascata (280Hz - 3850Hz) ajustado para preservar com calor a frequencia fundamental (260-320Hz) da voz de crianca no Walkie-Talkie
function applyBandpassRadioFilter(samples, highPassHz = 280, lowPassHz = 3850) {
  const len = samples.length;
  const hp1 = new Float32Array(len);
  const hp2 = new Float32Array(len);
  const lp1 = new Float32Array(len);
  const out = new Float32Array(len);

  const dt = 1.0 / SAMPLE_RATE;
  const rcHp = 1.0 / (2.0 * Math.PI * highPassHz);
  const alphaHp = rcHp / (rcHp + dt);

  const rcLp = 1.0 / (2.0 * Math.PI * lowPassHz);
  const alphaLp = dt / (rcLp + dt);

  hp1[0] = samples[0];
  for (let i = 1; i < len; i++) {
    hp1[i] = alphaHp * (hp1[i - 1] + samples[i] - samples[i - 1]);
  }
  hp2[0] = hp1[0];
  for (let i = 1; i < len; i++) {
    hp2[i] = alphaHp * (hp2[i - 1] + hp1[i] - hp1[i - 1]);
  }

  lp1[0] = hp2[0];
  for (let i = 1; i < len; i++) {
    lp1[i] = lp1[i - 1] + alphaLp * (hp2[i] - lp1[i - 1]);
  }
  out[0] = lp1[0];
  for (let i = 1; i < len; i++) {
    out[i] = out[i - 1] + alphaLp * (lp1[i] - out[i - 1]);
  }

  return out;
}

function normalizePeak(samples, targetPeak = 0.96) {
  let max = 0.001;
  for (let i = 0; i < samples.length; i++) {
    const a = Math.abs(samples[i]);
    if (a > max) max = a;
  }
  const gain = targetPeak / max;
  const out = new Float32Array(samples.length);
  for (let i = 0; i < samples.length; i++) {
    out[i] = Math.max(-1, Math.min(1, samples[i] * gain));
  }
  return out;
}

function applyVocalLoudnessMaximizer(samples, makeupBoost = 2.65, ceiling = 0.985) {
  const pre = normalizePeak(samples, 0.96);
  const out = new Float32Array(pre.length);

  const attackCoef = Math.exp(-1.0 / (SAMPLE_RATE * 0.0025));
  const releaseCoef = Math.exp(-1.0 / (SAMPLE_RATE * 0.085));
  const threshold = 0.16;
  const ratio = 3.8;
  const noiseFloor = 0.012;

  let env = 0.0;
  const limDrive = 1.65;
  const limNorm = Math.tanh(limDrive);

  for (let i = 0; i < pre.length; i++) {
    const x = pre[i];
    const absX = Math.abs(x);
    if (absX > env) {
      env = attackCoef * env + (1.0 - attackCoef) * absX;
    } else {
      env = releaseCoef * env + (1.0 - releaseCoef) * absX;
    }

    let gain = makeupBoost;
    if (env < noiseFloor) {
      gain = 1.15 + (makeupBoost - 1.15) * (env / noiseFloor);
    } else if (env > threshold) {
      const compressedEnv = threshold + (env - threshold) / ratio;
      gain = (compressedEnv / env) * makeupBoost;
    }

    const boosted = x * gain;
    out[i] = (Math.tanh(boosted * limDrive) / limNorm) * ceiling;
  }

  return normalizePeak(out, ceiling);
}

function concatFloat32(arrays) {
  let total = 0;
  for (const a of arrays) total += a.length;
  const out = new Float32Array(total);
  let offset = 0;
  for (const a of arrays) {
    out.set(a, offset);
    offset += a.length;
  }
  return out;
}

function float32ToWavBuffer(samples) {
  const dataBytes = samples.length * 2;
  const buf = Buffer.alloc(44 + dataBytes);

  buf.write("RIFF", 0);
  buf.writeUInt32LE(36 + dataBytes, 4);
  buf.write("WAVEfmt ", 8);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(SAMPLE_RATE, 24);
  buf.writeUInt32LE(SAMPLE_RATE * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36);
  buf.writeUInt32LE(dataBytes, 40);

  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    const intVal = clamped < 0 ? Math.round(clamped * 32768) : Math.round(clamped * 32767);
    buf.writeInt16LE(intVal, 44 + i * 2);
  }
  return buf;
}

// Renderiza o WAV final com Timbre Personalizado do Sobrevivente + Alto Volume (Bip + Walkie-Talkie ou Limpo Presencial)
function renderElenaVoiceWav(rawPcm24kBuffer, questContext, volumeBoost = 1.5, applyChildShift = true, survivor = null) {
  const mode = questContext?.communicationMode || "RADIO";
  const battery = typeof questContext?.radioBatteryPercent === "number" ? questContext.radioBatteryPercent : 75;
  const urg = questContext?.urgencyLevel || "MODERADA";
  const volMult = Math.max(0.4, Math.min(2.5, Number(volumeBoost) || 1.5));
  const profile = getSurvivorVoiceProfile(survivor, questContext);
  const targetPitch = typeof applyChildShift === "number" ? applyChildShift : (applyChildShift ? (profile.pitchFactor || CHILD_PITCH_FACTOR) : 1.0);

  let rawFloat = pcmBufferToFloat32(extractRawPcm24k(rawPcm24kBuffer));
  if (Math.abs(targetPitch - 1.0) >= 0.005) {
    rawFloat = applyChildVoiceFormantLift(rawFloat, targetPitch);
  }

  // Modo Presencial (Casa em Irvington / Companheiros): voz limpa em alto volume
  if (mode !== "RADIO") {
    let cleanLoud = applyVocalLoudnessMaximizer(rawFloat, 2.35 * volMult, 0.985);
    const fade = Math.min(300, Math.floor(cleanLoud.length * 0.05));
    for (let i = 0; i < fade; i++) {
      cleanLoud[i] *= i / fade;
      cleanLoud[cleanLoud.length - 1 - i] *= i / fade;
    }
    return float32ToWavBuffer(cleanLoud);
  }

  // Modo RADIO (Walkie-Talkie): preserva os graves de peito das vozes masculinas (highPassHz = 95Hz) e o timbre infantil da Clem (280Hz)
  const hpHz = profile.highPassHz || 280;
  let filteredVoice = applyBandpassRadioFilter(rawFloat, hpHz, 3950);
  filteredVoice = applyVocalLoudnessMaximizer(filteredVoice, 2.85 * volMult, 0.985);

  let staticLevel = 0.030;
  let dropoutChance = 0.0;
  if (urg === "CRITICA" || battery <= 25) {
    staticLevel = 0.065;
    dropoutChance = 0.00030;
  } else if (urg === "ALTA" || battery <= 55) {
    staticLevel = 0.045;
    dropoutChance = 0.00010;
  }

  const bgStatic = generateRadioSquelch(filteredVoice.length / SAMPLE_RATE, staticLevel, false);
  const driveNorm = Math.tanh(2.35);
  let dropoutRemaining = 0;

  for (let i = 0; i < filteredVoice.length; i++) {
    let v = (Math.tanh(filteredVoice[i] * 2.35) / driveNorm) * 0.96;

    if (dropoutRemaining > 0) {
      v *= 0.18;
      dropoutRemaining--;
    } else if (dropoutChance > 0 && Math.random() < dropoutChance) {
      dropoutRemaining = Math.floor(SAMPLE_RATE * (0.015 + Math.random() * 0.024));
    }

    filteredVoice[i] = Math.max(-0.99, Math.min(0.99, v + bgStatic[i]));
  }

  const beepScale = Math.min(1.3, Math.max(0.7, volMult));
  const preClick = generateRadioSquelch(0.038, Math.min(0.32, 0.16 * beepScale), false);
  const pttBeep1 = generateTone(1180, 0.048, Math.min(0.85, 0.50 * beepScale));
  const pttBeep2 = generateTone(1760, 0.058, Math.min(0.88, 0.55 * beepScale));
  const prePause = generateRadioSquelch(0.068, staticLevel * 1.25, false);

  const postPause = generateRadioSquelch(0.045, staticLevel, false);
  const rogerBeep = generateTone(1540, 0.092, Math.min(0.85, 0.48 * beepScale));
  const squelchTail = generateRadioSquelch(0.170, Math.min(0.35, 0.18 * beepScale), true);

  const fullRadioStream = concatFloat32([
    preClick,
    pttBeep1,
    pttBeep2,
    prePause,
    filteredVoice,
    postPause,
    rogerBeep,
    squelchTail
  ]);

  return float32ToWavBuffer(fullRadioStream);
}

function resolveKokoroLang(questContext) {
  const sel = String(questContext?.selectedLanguage || "").toUpperCase();
  if (sel === "EN") return "en-us";
  if (sel === "ES") return "es";
  return "pt-br";
}

async function callKokoroTts(kokoroUrl, spokenText, questContext, survivor, aiMeta = {}, expectedDevice, options = {}) {
  const baseUrl = String(kokoroUrl || "http://127.0.0.1:8880").replace(/\/+$/, "");
  const profile = getSurvivorVoiceProfile(survivor, questContext, aiMeta);
  const voice = aiMeta?.kokoroVoice || profile.kokoroVoice || "pf_dora";
  const lang = aiMeta?.kokoroLang || resolveKokoroLang(questContext);
  const parsedSpeed = Number(aiMeta?.kokoroSpeed);
  const speed = Number.isFinite(parsedSpeed) && parsedSpeed >= 0.5 && parsedSpeed <= 2.0 ? parsedSpeed : 1.0;

  const res = await fetch(`${baseUrl}/tts`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      text: spokenText,
      voice: voice,
      lang: lang,
      speed,
      ...(options.stream ? { stream: true } : {})
    }),
    signal: ttsSignal(options, options.stream ? 60000 : 12000)
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Erro Kokoro (${res.status}): ${errText.slice(0, 120)}`);
  }
  const device = res.headers?.get("X-TTS-Device");
  if (expectedDevice?.startsWith("cuda:") && device !== expectedDevice) {
    await res.body?.cancel();
    throw new Error(`Dispositivo Kokoro ativo: ${device || "desconhecido"}. Esperado: ${expectedDevice}. Reinicie o Bridge.`);
  }
  if (options.stream) return { chunks: decodePcmEvents(res), voice, device };

  const ab = await res.arrayBuffer();
  const pcm = Buffer.from(ab);
  if (pcm.length < 64) {
    throw new Error("Kokoro retornou audio vazio");
  }
  return { pcm, voice, device };
}

function ttsSignal(options, timeoutMs) {
  const timeout = AbortSignal.timeout(timeoutMs);
  return options.signal ? AbortSignal.any([timeout, options.signal]) : timeout;
}

async function callChatterboxTurboTts(chatterboxUrl, spokenText, aiMeta = {}, survivor = null, options = {}) {
  const baseUrl = String(chatterboxUrl || "http://127.0.0.1:8881").replace(/\/+$/, "");
  const voice = String(aiMeta?.kokoroVoice || aiMeta?.voice || survivor?.kokoroVoice || "pf_dora").trim();
  const res = await fetch(`${baseUrl}/tts`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      text: spokenText,
      voice,
      audio_prompt_path: aiMeta?.audioPromptPath || ""
    }),
    signal: ttsSignal(options, 25000)
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Erro Chatterbox Turbo (${res.status}): ${errText.slice(0, 120)}`);
  }
  const ab = await res.arrayBuffer();
  const pcm = Buffer.from(ab);
  if (pcm.length < 64) {
    throw new Error("Chatterbox Turbo retornou audio vazio");
  }
  return { pcm, voice };
}

async function callNeuTtsMini(neuttsMiniUrl, spokenText, questContext, aiMeta = {}, survivor = null, options = {}) {
  const baseUrl = String(neuttsMiniUrl || "http://127.0.0.1:8883").replace(/\/+$/, "");
  const voice = String(aiMeta?.kokoroVoice || aiMeta?.voice || survivor?.kokoroVoice || "beatriz").trim();
  const lang = String(aiMeta?.kokoroLang || resolveKokoroLang(questContext) || "pt-br").trim();
  const res = await fetch(`${baseUrl}/tts`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      text: spokenText,
      voice,
      lang,
      gender: survivor?.gender || "",
      ...(options.stream ? { stream: true } : {})
    }),
    signal: ttsSignal(options, options.stream ? 60000 : 30000)
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Erro NeuTTS Mini 1 (${res.status}): ${errText.slice(0, 180)}`);
  }
  const resolvedVoice = res.headers?.get("x-neutts-voice") || voice;
  if (options.stream) return { chunks: decodePcmEvents(res), voice: resolvedVoice };
  const ab = await res.arrayBuffer();
  const pcm = Buffer.from(ab);
  if (pcm.length < 64) {
    throw new Error("NeuTTS Mini 1 retornou audio vazio");
  }
  return { pcm, voice: resolvedVoice };
}

function kokoroSpeech(replyText, spokenText) {
  return String(replyText || "")
    .replace(/\[(?!(?:stop|pausa|pause)(?:\s+[\d.]+s?)?\])[^\]]{1,38}\]/gi, " ")
    .replace(/\s+/g, " ").trim() || spokenText;
}

function getVoiceStreamingMode(config, questContext) {
  const id = String(config?.ttsProvider || "kokoro").toLowerCase();
  if ((questContext?.communicationMode || "RADIO") === "RADIO") return "buffered";
  const model = getTtsModelInfo(id);
  return model?.id === id ? model.streaming || "buffered" : "buffered";
}

async function* streamElenaReply(config, text, context, onLog, aiMeta = {}, survivor = null, signal) {
  const started = performance.now();
  const mode = getVoiceStreamingMode(config, context);
  let firstAudioMs;
  let samples = 0;
  let ttsSource;

  async function* generate() {
    if (mode === "native") {
      const profile = getSurvivorVoiceProfile(survivor, context, aiMeta);
      const provider = String(config.ttsProvider || "kokoro").toLowerCase();
      const isKokoro = provider === "kokoro";
      const spoken = cleanTextForSpeech(text, context);
      if (!spoken) throw new Error("Texto vazio.");
      const streamOptions = { stream: true, signal };
      const native = isKokoro
        ? await callKokoroTts(config.kokoroUrl, kokoroSpeech(text, spoken), context, survivor, aiMeta, config.kokoroGpu, streamOptions)
        : await callNeuTtsMini(config.neuttsMiniUrl, spoken, context, aiMeta, survivor, streamOptions);
      ttsSource = isKokoro
        ? `${profile.label} (Kokoro:${native.voice})${native.device ? ` [${native.device}]` : ""}`
        : `${profile.label} (NeuTTSMini:${native.voice})`;
      const requestedPitch = Number(aiMeta.pitchFactor);
      const pitch = requestedPitch >= 0.5 && requestedPitch <= 1.6
        ? requestedPitch : (isKokoro ? profile.kokoroPitch || profile.pitchFactor : 1);
      for await (const pcm of native.chunks) {
        yield extractRawPcm24k(renderElenaVoiceWav(pcm, context, config.voiceVolume, pitch, survivor));
      }
      return;
    }

    const parts = mode === "segmented" ? splitTtsSentences(text, aiMeta.kokoroLang) : [text];
    for (const part of parts) {
      signal?.throwIfAborted();
      const result = await speakElenaReply(config, part, context, onLog, aiMeta, survivor, { browserPlayback: true, signal });
      if (!result.ok) throw new Error(result.error || `Falha TTS (${result.reason}).`);
      ttsSource = result.ttsSource;
      yield extractRawPcm24k(Buffer.from(result.audioBase64, "base64"));
    }
  }

  for await (const pcm of generate()) {
    signal?.throwIfAborted();
    if (!pcm?.length) continue;
    if (firstAudioMs === undefined) firstAudioMs = Math.round(performance.now() - started);
    samples += pcm.length / 2;
    yield { type: "audio", pcm, ttsSource, firstAudioMs, mode };
  }
  if (!samples) throw new Error("O motor não gerou áudio.");
  yield { type: "done", ttsSource, firstAudioMs, mode, durationSec: samples / SAMPLE_RATE,
    generationMs: Math.round(performance.now() - started) };
}

// Pipeline completo: Sintetiza a voz exclusiva do sobrevivente + Filtro Walkie-Talkie + Toca no Windows
async function speakElenaReply(config, replyText, questContext, onLog, aiMeta = {}, survivor = null, options = {}) {
  const generationStartedAt = performance.now();
  const spokenText = cleanTextForSpeech(replyText, questContext);
  if (!spokenText) return { ok: false, reason: "empty_text" };
  const streaming = options.streaming && !options.browserPlayback ? getVoiceStreamingMode(config, questContext) : "buffered";
  if (streaming !== "buffered") {
    let resolveStart;
    let resolveFinish;
    const playbackStarted = new Promise((resolve) => {
      resolveStart = resolve;
    });
    const playbackFinished = new Promise((resolve) => {
      resolveFinish = resolve;
    });
    const playStream = async () => {
      let doneEvent = null;
      await audioIO.playPcmStream(
        async function* (signal) {
          for await (const event of streamElenaReply(config, replyText, questContext, onLog, aiMeta, survivor, signal)) {
            if (event.type === "done") {
              doneEvent = event;
              onLog?.("VOZ", `${event.ttsSource} [${event.mode}] geração=${event.generationMs}ms áudio=${event.durationSec.toFixed(1)}s`);
            }
            yield event;
          }
        },
        event => {
          resolveStart(Date.now());
          onLog?.("VOZ", `${event.ttsSource} [${event.mode}] TTFA=${event.firstAudioMs}ms`);
        }
      );
      return {
        ok: true,
        ttsSource: doneEvent?.ttsSource || (config.ttsProvider || "kokoro"),
        mode: doneEvent?.mode || streaming,
        durationSec: doneEvent?.durationSec || 0,
        generationMs: doneEvent?.generationMs || 0
      };
    };
    voicePlaybackQueue.push({ playStream, resolveStart, resolveFinish, onLog });
    void drainVoicePlaybackQueue();
    return { ok: true, ttsSource: config.ttsProvider || "kokoro", streaming, playbackStarted, playbackFinished };
  }

  const profile = getSurvivorVoiceProfile(survivor, questContext, aiMeta);
  const ttsMode = String(config?.ttsProvider || "kokoro").toLowerCase();
  let rawPcm = null;
  let ttsSource = profile.label || "OFFLINE_SAPI_PTBR";
  let pitchOverride = profile.pitchFactor;

  const selectedModel = getTtsModelInfo(ttsMode);
  if (typeof selectedModel.synthesize === "function") {
    try {
      const voice = aiMeta.kokoroVoice || aiMeta.voice || survivor?.kokoroVoice || "default";
      const result = await selectedModel.synthesize({
        url: String(config[selectedModel.configUrlKey] || selectedModel.defaultUrl),
        text: spokenText,
        language: aiMeta.kokoroLang || resolveKokoroLang(questContext),
        voice,
        referenceAudio: aiMeta.audioPromptPath || "",
        gender: survivor?.gender || "",
        speed: aiMeta.kokoroSpeed,
        signal: options.signal
      });
      rawPcm = result.pcm;
      ttsSource = `${selectedModel.shortLabel}:${result.voice}`;
      const pitch = Number(aiMeta.pitchFactor);
      pitchOverride = pitch >= 0.5 && pitch <= 1.6 ? pitch : 1.0;
    } catch (cause) {
      const error = `${selectedModel.shortLabel} indisponível/falhou: ${cause.message}`;
      onLog?.("ERRO", error);
      return { ok: false, reason: `${selectedModel.id}_error`, error };
    }
  }

  if (ttsMode === "neutts-mini") {
    try {
      const nmRes = await callNeuTtsMini(config.neuttsMiniUrl, spokenText, questContext, aiMeta, survivor);
      rawPcm = nmRes.pcm;
      ttsSource = `${profile.label} (NeuTTSMini:${nmRes.voice})`;
      const customPitch = Number(aiMeta?.pitchFactor);
      pitchOverride = Number.isFinite(customPitch) && customPitch >= 0.5 && customPitch <= 1.6 ? customPitch : 1.0;
    } catch (nmErr) {
      const errMsg = `NeuTTS Mini 1 indisponível/falhou: ${nmErr.message}`;
      if (onLog) onLog("ERRO", errMsg);
      // Modo estrito: quando NeuTTS Mini 1 esta selecionado, NAO cai silenciosamente para Kokoro/SAPI!
      return { ok: false, reason: "neutts_mini_error", error: errMsg };
    }
  }

  if (ttsMode === "chatterbox-turbo") {
    try {
      const cbRes = await callChatterboxTurboTts(config.chatterboxUrl, replyText, aiMeta, survivor, options);
      rawPcm = cbRes.pcm;
      ttsSource = `${profile.label} (ChatterboxTurbo:${cbRes.voice})`;
      const customPitch = Number(aiMeta?.pitchFactor);
      pitchOverride = Number.isFinite(customPitch) && customPitch >= 0.5 && customPitch <= 1.6 ? customPitch : 1.0;
    } catch (cbErr) {
      const errMsg = `Chatterbox Turbo indisponível/falhou: ${cbErr.message}`;
      if (onLog) {
        onLog("ERRO", errMsg);
      }
      // Modo estrito: quando Chatterbox Turbo esta selecionado, NAO cai silenciosamente para Kokoro/SAPI!
      return { ok: false, reason: "chatterbox_error", error: errMsg };
    }
  }

  if (!rawPcm && (ttsMode === "kokoro" || ttsMode === "auto")) {
    try {
      const kokoroText = kokoroSpeech(replyText, spokenText);
      const kRes = await callKokoroTts(config.kokoroUrl, kokoroText, questContext, survivor, aiMeta, config.kokoroGpu);
      rawPcm = kRes.pcm;
      ttsSource = `${profile.label} (Kokoro:${kRes.voice})${kRes.device ? ` [${kRes.device}]` : ""}`;
      const customPitch = Number(aiMeta?.pitchFactor);
      pitchOverride = Number.isFinite(customPitch) && customPitch >= 0.5 && customPitch <= 1.6
        ? customPitch
        : (profile.kokoroPitch || profile.pitchFactor);
    } catch (kErr) {
      if (ttsMode === "kokoro") {
        const error = `Kokoro-82M indisponível/falhou: ${kErr.message}`;
        if (onLog) onLog("ERRO", error);
        return { ok: false, reason: "kokoro_error", error };
      }
      if (onLog) {
        onLog("VOZ", `Aviso Kokoro-82M: ${kErr.message.slice(0, 120)}`);
      }
    }
  }

  if (!rawPcm) {
    ttsSource = "OFFLINE_SAPI_PTBR";
    rawPcm = await audioIO.synthesizeSapiFallbackPcm(spokenText, profile.sapiRate ?? 1);
  }

  const volumeBoost = config?.voiceVolume ?? 1.5;
  const finalWavBuf = renderElenaVoiceWav(rawPcm, questContext, volumeBoost, pitchOverride, survivor);
  const durationSec = Math.round(((finalWavBuf.length - 44) / (SAMPLE_RATE * 2)) * 10) / 10;
  const generationMs = Math.round(performance.now() - generationStartedAt);
  if (options.browserPlayback) {
    return {
      ok: true, ttsSource, durationSec, generationMs,
      audioBase64: finalWavBuf.toString("base64")
    };
  }
  const outDir = path.join(os.tmpdir(), "living_survivors_ai_audio");
  if (!fs.existsSync(outDir)) {
    fs.mkdirSync(outDir, { recursive: true });
  }
  voiceWavSeq = (voiceWavSeq + 1) % 100000;
  const outWavPath = path.join(outDir, `npc_voice_${Date.now()}_${voiceWavSeq}.wav`);
  fs.writeFileSync(outWavPath, finalWavBuf);

  const playback = enqueueVoicePlayback(outWavPath, durationSec, ttsSource, onLog);

  return {
    ok: true,
    ttsSource,
    durationSec,
    generationMs,
    queued: playback.queued,
    playbackDelayMs: playback.playbackDelayMs,
    playbackStarted: playback.playbackStarted,
    wavPath: outWavPath
  };
}

module.exports = {
  speakElenaReply,
  streamElenaReply,
  getVoiceStreamingMode,
  speakClementineReply: speakElenaReply,
  renderElenaVoiceWav,
  renderClementineVoiceWav: renderElenaVoiceWav,
  cleanTextForSpeech,
  extractRawPcm24k
};
