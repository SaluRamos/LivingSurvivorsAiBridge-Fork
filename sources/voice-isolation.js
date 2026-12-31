/**
 * Living Survivors AI - sources/voice-isolation.js
 * Isolamento de voz por DSP (sem dependências nativas) para reduzir erros de transcrição
 * causados por som ambiente (ventoinha, ruído de fundo, zumbido 50/60Hz, chiado, cliques):
 *   1. Remoção de DC + Filtro Passa-Alta Butterworth 4ª ordem (95–115 Hz) + Passa-Baixa (7.2 kHz)
 *   2. Supressão espectral Wiener Decision-Directed (Ephraim-Malah) em STFT com ponderação na banda vocal
 *   3. Gate suave de atividade vocal com hangover pré/pós-fala (evita cortes de consoantes e cliques)
 *   4. Normalização segura pós-isolamento (amplifica apenas fala real, nunca ruído ambiente)
 */

const ISOLATION_PRESETS = {
  off: {
    mode: "off",
    highPassHz: 0,
    lowPassHz: 0,
    overSub: 0,
    spectralFloor: 1.0,
    ddAlpha: 0.9,
    gateFloor: 1.0,
    noiseFrameRatio: 0.18
  },
  standard: {
    mode: "standard",
    highPassHz: 95,
    lowPassHz: 7200,
    overSub: 1.2,
    spectralFloor: 0.08,
    ddAlpha: 0.9,
    gateFloor: 0.12,
    noiseFrameRatio: 0.18
  },
  aggressive: {
    mode: "aggressive",
    highPassHz: 115,
    lowPassHz: 6800,
    overSub: 1.8,
    spectralFloor: 0.04,
    ddAlpha: 0.92,
    gateFloor: 0.05,
    noiseFrameRatio: 0.22
  }
};

const fftPlanCache = new Map();

function normalizeIsolationMode(value) {
  if (value === false) return "off";
  if (value === true) return "standard";
  const norm = String(value || "standard").trim().toLowerCase();
  if (norm === "off" || norm === "none" || norm === "disabled" || norm === "desativado") return "off";
  if (norm === "aggressive" || norm === "high" || norm === "strong" || norm === "forte") return "aggressive";
  return "standard";
}

function getFftPlan(n) {
  if (fftPlanCache.has(n)) return fftPlanCache.get(n);
  const bits = Math.round(Math.log2(n));
  if ((1 << bits) !== n) {
    throw new Error(`Tamanho FFT inválido (deve ser potência de 2): ${n}`);
  }
  const bitRev = new Uint32Array(n);
  for (let i = 0; i < n; i++) {
    let x = i;
    let r = 0;
    for (let b = 0; b < bits; b++) {
      r = (r << 1) | (x & 1);
      x >>= 1;
    }
    bitRev[i] = r;
  }
  const cosTable = new Float64Array(n >> 1);
  const sinTable = new Float64Array(n >> 1);
  for (let i = 0; i < (n >> 1); i++) {
    const angle = (-2.0 * Math.PI * i) / n;
    cosTable[i] = Math.cos(angle);
    sinTable[i] = Math.sin(angle);
  }
  const hann = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    hann[i] = 0.5 * (1.0 - Math.cos((2.0 * Math.PI * i) / n));
  }
  const plan = { n, bitRev, cosTable, sinTable, hann };
  fftPlanCache.set(n, plan);
  return plan;
}

function fftInPlace(re, im, plan, inverse = false) {
  const { n, bitRev, cosTable, sinTable } = plan;
  for (let i = 0; i < n; i++) {
    const j = bitRev[i];
    if (i < j) {
      const tr = re[i]; re[i] = re[j]; re[j] = tr;
      const ti = im[i]; im[i] = im[j]; im[j] = ti;
    }
  }

  for (let size = 2; size <= n; size <<= 1) {
    const half = size >> 1;
    const step = n / size;
    for (let i = 0; i < n; i += size) {
      for (let j = 0; j < half; j++) {
        const k = j * step;
        const wr = cosTable[k];
        const wi = inverse ? -sinTable[k] : sinTable[k];
        const idx1 = i + j;
        const idx2 = idx1 + half;
        const tr = wr * re[idx2] - wi * im[idx2];
        const ti = wr * im[idx2] + wi * re[idx2];
        re[idx2] = re[idx1] - tr;
        im[idx2] = im[idx1] - ti;
        re[idx1] += tr;
        im[idx1] += ti;
      }
    }
  }

  if (inverse) {
    const invN = 1.0 / n;
    for (let i = 0; i < n; i++) {
      re[i] *= invN;
      im[i] *= invN;
    }
  }
}

function createBiquadCoeffs(type, sampleRate, cutoffHz, q) {
  const safeFc = Math.max(10, Math.min(cutoffHz, sampleRate * 0.48));
  const w0 = (2.0 * Math.PI * safeFc) / sampleRate;
  const cosW0 = Math.cos(w0);
  const sinW0 = Math.sin(w0);
  const alpha = sinW0 / (2.0 * q);
  const a0 = 1.0 + alpha;

  let b0, b1, b2;
  if (type === "highpass") {
    b0 = (1.0 + cosW0) * 0.5;
    b1 = -(1.0 + cosW0);
    b2 = (1.0 + cosW0) * 0.5;
  } else {
    b0 = (1.0 - cosW0) * 0.5;
    b1 = 1.0 - cosW0;
    b2 = (1.0 - cosW0) * 0.5;
  }

  return {
    b0: b0 / a0,
    b1: b1 / a0,
    b2: b2 / a0,
    a1: (-2.0 * cosW0) / a0,
    a2: (1.0 - alpha) / a0
  };
}

function applyBiquadInPlace(samples, coeffs) {
  const { b0, b1, b2, a1, a2 } = coeffs;
  let z1 = 0.0;
  let z2 = 0.0;
  for (let i = 0; i < samples.length; i++) {
    const x = samples[i];
    const y = b0 * x + z1;
    z1 = b1 * x - a1 * y + z2;
    z2 = b2 * x - a2 * y;
    samples[i] = y;
  }
}

function removeDcAndBandLimit(samples, sampleRate, highPassHz, lowPassHz) {
  const out = Float32Array.from(samples);
  const len = out.length;
  if (len === 0) return out;

  // Bloqueador DC de 1ª ordem + remoção de média
  let mean = 0.0;
  for (let i = 0; i < len; i++) mean += out[i];
  mean /= len;
  let prevX = 0.0;
  let prevY = 0.0;
  for (let i = 0; i < len; i++) {
    const x = out[i] - mean;
    const y = x - prevX + 0.995 * prevY;
    prevX = x;
    prevY = y;
    out[i] = y;
  }

  // Butterworth passa-alta 4ª ordem (duas seções biquad em cascata)
  if (highPassHz > 0 && highPassHz < sampleRate * 0.45) {
    applyBiquadInPlace(out, createBiquadCoeffs("highpass", sampleRate, highPassHz, 0.5411961));
    applyBiquadInPlace(out, createBiquadCoeffs("highpass", sampleRate, highPassHz, 1.306563));
  }

  // Butterworth passa-baixa 2ª ordem
  if (lowPassHz > 0 && lowPassHz < sampleRate * 0.48) {
    applyBiquadInPlace(out, createBiquadCoeffs("lowpass", sampleRate, lowPassHz, 0.70710678));
  }

  return out;
}

function parseWavPcm16(wavBuffer) {
  if (!Buffer.isBuffer(wavBuffer) || wavBuffer.length < 44) return null;
  if (wavBuffer.toString("ascii", 0, 4) !== "RIFF" || wavBuffer.toString("ascii", 8, 12) !== "WAVE") {
    return null;
  }

  let audioFormat = 0;
  let channels = 0;
  let sampleRate = 0;
  let bitsPerSample = 0;
  let dataStart = -1;
  let dataSize = 0;

  let offset = 12;
  while (offset + 8 <= wavBuffer.length) {
    const chunkId = wavBuffer.toString("ascii", offset, offset + 4);
    const chunkSize = wavBuffer.readUInt32LE(offset + 4);
    const bodyStart = offset + 8;
    const bodyEnd = Math.min(wavBuffer.length, bodyStart + chunkSize);

    if (chunkId === "fmt " && bodyEnd - bodyStart >= 16) {
      audioFormat = wavBuffer.readUInt16LE(bodyStart);
      channels = wavBuffer.readUInt16LE(bodyStart + 2);
      sampleRate = wavBuffer.readUInt32LE(bodyStart + 4);
      bitsPerSample = wavBuffer.readUInt16LE(bodyStart + 14);
    } else if (chunkId === "data") {
      dataStart = bodyStart;
      dataSize = bodyEnd - bodyStart;
      break;
    }

    offset = bodyStart + chunkSize + (chunkSize % 2);
  }

  if (
    audioFormat !== 1 ||
    channels < 1 ||
    channels > 8 ||
    sampleRate < 8000 ||
    bitsPerSample !== 16 ||
    dataStart < 0 ||
    dataSize < 2
  ) {
    return null;
  }

  const frameBytes = channels * 2;
  const frameCount = Math.floor(dataSize / frameBytes);
  const samples = new Float32Array(frameCount);

  if (channels === 1) {
    for (let i = 0; i < frameCount; i++) {
      samples[i] = wavBuffer.readInt16LE(dataStart + i * 2) / 32768.0;
    }
  } else {
    for (let i = 0; i < frameCount; i++) {
      let sum = 0.0;
      const base = dataStart + i * frameBytes;
      for (let c = 0; c < channels; c++) {
        sum += wavBuffer.readInt16LE(base + c * 2) / 32768.0;
      }
      samples[i] = sum / channels;
    }
  }

  return { sampleRate, channels, samples };
}

function encodeWavPcm16(monoSamples, sampleRate = 16000) {
  const count = monoSamples ? monoSamples.length : 0;
  const dataBytes = count * 2;
  const buf = Buffer.alloc(44 + dataBytes);

  buf.write("RIFF", 0, "ascii");
  buf.writeUInt32LE(36 + dataBytes, 4);
  buf.write("WAVE", 8, "ascii");
  buf.write("fmt ", 12, "ascii");
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36, "ascii");
  buf.writeUInt32LE(dataBytes, 40);

  for (let i = 0; i < count; i++) {
    const clamped = Math.max(-1, Math.min(1, monoSamples[i]));
    const intVal = clamped < 0 ? Math.round(clamped * 32768) : Math.round(clamped * 32767);
    buf.writeInt16LE(Math.max(-32768, Math.min(32767, intVal)), 44 + i * 2);
  }
  return buf;
}

function applySpectralVoiceIsolation(samples, sampleRate, preset) {
  const len = samples.length;
  const fftSize = sampleRate >= 32000 ? 1024 : 512;
  const hopSize = fftSize >> 1;
  if (len < fftSize) {
    return Float32Array.from(samples);
  }

  const plan = getFftPlan(fftSize);
  const { hann } = plan;
  const half = fftSize >> 1;
  const bins = half + 1;

  const minRawLen = len + fftSize;
  const numFrames = Math.max(2, Math.ceil((minRawLen - fftSize) / hopSize) + 1);
  const paddedLen = (numFrames - 1) * hopSize + fftSize;
  const padded = new Float32Array(paddedLen);
  padded.set(samples, hopSize);

  const reFrames = new Array(numFrames);
  const imFrames = new Array(numFrames);
  const psdFrames = new Array(numFrames);
  const voiceEnergy = new Float64Array(numFrames);

  const binHz = sampleRate / fftSize;
  const voiceBinStart = Math.max(1, Math.floor(180 / binHz));
  const voiceBinEnd = Math.min(half - 1, Math.ceil(3600 / binHz));
  const lowBandEnd = Math.max(1, Math.floor(130 / binHz));
  const highBandStart = Math.min(half, Math.ceil(4200 / binHz));

  for (let t = 0; t < numFrames; t++) {
    const start = t * hopSize;
    const re = new Float64Array(fftSize);
    const im = new Float64Array(fftSize);
    for (let i = 0; i < fftSize; i++) {
      re[i] = padded[start + i] * hann[i];
    }
    fftInPlace(re, im, plan, false);

    const psd = new Float64Array(bins);
    let vSum = 0.0;
    for (let k = 0; k < bins; k++) {
      const p = re[k] * re[k] + im[k] * im[k];
      psd[k] = p;
      if (k >= voiceBinStart && k <= voiceBinEnd) {
        vSum += p;
      }
    }
    reFrames[t] = re;
    imFrames[t] = im;
    psdFrames[t] = psd;
    voiceEnergy[t] = vSum;
  }

  // Estima a densidade espectral de ruído a partir dos quadros mais silenciosos
  const sortedIdx = Array.from({ length: numFrames }, (_, i) => i).sort(
    (a, b) => voiceEnergy[a] - voiceEnergy[b]
  );
  const quietCount = Math.max(2, Math.min(numFrames, Math.ceil(numFrames * preset.noiseFrameRatio)));
  const quietMedianEnergy = voiceEnergy[sortedIdx[Math.floor(quietCount / 2)]] || 0;
  const p75Energy = voiceEnergy[sortedIdx[Math.min(numFrames - 1, Math.floor(numFrames * 0.75))]] || 0;

  let noiseScale = 1.0;
  if (p75Energy > 0 && quietMedianEnergy / p75Energy > 0.30) {
    // Clipe com fala quase contínua sem pausas: reduz agressividade para não corroer a voz
    noiseScale = Math.max(0.18, (0.30 / (quietMedianEnergy / p75Energy)) * 0.55);
  }

  const rawNoisePsd = new Float64Array(bins);
  for (let i = 0; i < quietCount; i++) {
    const psd = psdFrames[sortedIdx[i]];
    for (let k = 0; k < bins; k++) {
      rawNoisePsd[k] += psd[k];
    }
  }
  for (let k = 0; k < bins; k++) {
    rawNoisePsd[k] = (rawNoisePsd[k] / quietCount) * noiseScale;
  }

  // Suaviza o perfil espectral de ruído entre bins vizinhos
  const noisePsd = new Float64Array(bins);
  for (let k = 0; k < bins; k++) {
    const left = rawNoisePsd[Math.max(0, k - 1)];
    const mid = rawNoisePsd[k];
    const right = rawNoisePsd[Math.min(bins - 1, k + 1)];
    noisePsd[k] = Math.max(1e-12, 0.2 * left + 0.6 * mid + 0.2 * right);
  }

  const outPadded = new Float64Array(paddedLen);
  const normPadded = new Float64Array(paddedLen);
  const prevCleanPsd = new Float64Array(bins);
  const gainsRaw = new Float64Array(bins);
  const gainsSmooth = new Float64Array(bins);

  for (let t = 0; t < numFrames; t++) {
    const re = reFrames[t];
    const im = imFrames[t];
    const psd = psdFrames[t];

    for (let k = 0; k < bins; k++) {
      let alphaK = preset.overSub;
      if (k < lowBandEnd) alphaK *= 1.45;
      else if (k > highBandStart) alphaK *= 1.25;

      const nPsd = noisePsd[k];
      const gamma = psd[k] / nPsd;
      const prevRatio = prevCleanPsd[k] / nPsd;
      const postExcess = gamma > 1.0 ? gamma - 1.0 : 0.0;
      const xi = preset.ddAlpha * prevRatio + (1.0 - preset.ddAlpha) * postExcess;
      const g = xi / (xi + alphaK);
      gainsRaw[k] = Math.max(preset.spectralFloor, Math.min(1.0, g));
    }

    // Suavização espectral do ganho para evitar "musical noise"
    for (let k = 0; k < bins; k++) {
      const gL = gainsRaw[Math.max(0, k - 1)];
      const gM = gainsRaw[k];
      const gR = gainsRaw[Math.min(bins - 1, k + 1)];
      gainsSmooth[k] = 0.15 * gL + 0.70 * gM + 0.15 * gR;
    }

    re[0] *= gainsSmooth[0];
    im[0] *= gainsSmooth[0];
    prevCleanPsd[0] = gainsSmooth[0] * gainsSmooth[0] * psd[0];

    re[half] *= gainsSmooth[half];
    im[half] *= gainsSmooth[half];
    prevCleanPsd[half] = gainsSmooth[half] * gainsSmooth[half] * psd[half];

    for (let k = 1; k < half; k++) {
      const g = gainsSmooth[k];
      re[k] *= g;
      im[k] *= g;
      const sym = fftSize - k;
      re[sym] *= g;
      im[sym] *= g;
      prevCleanPsd[k] = g * g * psd[k];
    }

    fftInPlace(re, im, plan, true);
    const start = t * hopSize;
    for (let i = 0; i < fftSize; i++) {
      const w = hann[i];
      outPadded[start + i] += re[i] * w;
      normPadded[start + i] += w * w;
    }
  }

  const out = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const idx = i + hopSize;
    const denom = normPadded[idx] > 1e-6 ? normPadded[idx] : 1.0;
    out[i] = outPadded[idx] / denom;
  }
  return out;
}

function applySoftVoiceActivityGate(samples, sampleRate, preset) {
  const len = samples.length;
  if (len === 0) {
    return { samples, hasSpeech: false, activeFrames: 0, totalFrames: 0 };
  }

  // Avalia energia na banda principal de voz (200 Hz - 3500 Hz) para decisão do gate
  const voiceBand = Float32Array.from(samples);
  if (sampleRate >= 8000) {
    applyBiquadInPlace(voiceBand, createBiquadCoeffs("highpass", sampleRate, 200, 0.70710678));
    applyBiquadInPlace(voiceBand, createBiquadCoeffs("lowpass", sampleRate, Math.min(3500, sampleRate * 0.45), 0.70710678));
  }

  const frameLen = Math.max(80, Math.round(sampleRate * 0.02));
  const numFrames = Math.max(1, Math.ceil(len / frameLen));
  const frameRms = new Float64Array(numFrames);

  let maxVoiceRms = 0;
  for (let f = 0; f < numFrames; f++) {
    const s0 = f * frameLen;
    const s1 = Math.min(len, s0 + frameLen);
    let sumSq = 0;
    for (let i = s0; i < s1; i++) {
      const v = voiceBand[i];
      sumSq += v * v;
    }
    const rms = Math.sqrt(sumSq / Math.max(1, s1 - s0));
    frameRms[f] = rms;
    if (rms > maxVoiceRms) maxVoiceRms = rms;
  }

  const sortedRms = Array.from(frameRms).sort((a, b) => a - b);
  const noiseFloorRms = sortedRms[Math.min(sortedRms.length - 1, Math.floor(sortedRms.length * 0.20))] || 0;
  const gateThreshold = Math.max(0.0022, noiseFloorRms * 2.25);

  const rawActive = new Uint8Array(numFrames);
  let activeCount = 0;
  for (let f = 0; f < numFrames; f++) {
    if (frameRms[f] >= gateThreshold) {
      rawActive[f] = 1;
      activeCount++;
    }
  }

  const preHang = Math.round(0.18 / 0.02);
  const postHang = Math.round(0.28 / 0.02);
  const expanded = new Uint8Array(numFrames);
  for (let f = 0; f < numFrames; f++) {
    if (!rawActive[f]) continue;
    const start = Math.max(0, f - preHang);
    const end = Math.min(numFrames - 1, f + postHang);
    for (let j = start; j <= end; j++) expanded[j] = 1;
  }

  const out = new Float32Array(len);
  const attackCoef = Math.exp(-1.0 / (sampleRate * 0.012));
  const releaseCoef = Math.exp(-1.0 / (sampleRate * 0.055));
  let env = expanded[0] ? 1.0 : preset.gateFloor;

  for (let i = 0; i < len; i++) {
    const f = Math.min(numFrames - 1, Math.floor(i / frameLen));
    const target = expanded[f] ? 1.0 : preset.gateFloor;
    if (target > env) {
      env = attackCoef * env + (1.0 - attackCoef) * target;
    } else {
      env = releaseCoef * env + (1.0 - releaseCoef) * target;
    }
    out[i] = samples[i] * env;
  }

  const hasSpeech = activeCount > 0 || maxVoiceRms >= 0.012;
  return { samples: out, hasSpeech, activeFrames: activeCount, totalFrames: numFrames };
}

function computePeakInt16(samples) {
  let maxAbs = 0;
  for (let i = 0; i < samples.length; i++) {
    const a = Math.abs(samples[i]);
    if (a > maxAbs) maxAbs = a;
  }
  return Math.min(32767, Math.round(maxAbs * 32767));
}

function computeRms(samples) {
  if (!samples || samples.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < samples.length; i++) {
    sum += samples[i] * samples[i];
  }
  return Math.sqrt(sum / samples.length);
}

/**
 * Isola a voz humana em um buffer WAV PCM 16-bit.
 * Se `wavBuffer` não for um WAV PCM válido ou o modo estiver `"off"`, retorna sem erro.
 */
function isolateVoiceFromWav(wavBuffer, options = {}) {
  const mode = normalizeIsolationMode(options.mode ?? options.voiceIsolation ?? "standard");
  const parsed = parseWavPcm16(wavBuffer);
  if (!parsed || parsed.samples.length < 16) {
    return {
      wavBuffer,
      applied: false,
      isWav: false,
      mode,
      hasSpeech: true,
      rawPeak: 0,
      boostedPeak: 0,
      appliedGain: 1.0,
      noiseReductionDb: 0
    };
  }

  const { sampleRate, samples } = parsed;
  const rawPeak = computePeakInt16(samples);
  const rawRms = computeRms(samples);

  if (mode === "off") {
    let working = samples;
    let appliedGain = 1.0;
    if (rawPeak > 25 && rawPeak < 3500) {
      appliedGain = Math.min(4.5, 16000 / rawPeak);
      working = new Float32Array(samples.length);
      for (let i = 0; i < samples.length; i++) {
        working[i] = Math.max(-1, Math.min(1, samples[i] * appliedGain));
      }
    }
    const boostedPeak = computePeakInt16(working);
    return {
      wavBuffer: appliedGain !== 1.0 ? encodeWavPcm16(working, sampleRate) : wavBuffer,
      applied: false,
      isWav: true,
      mode: "off",
      hasSpeech: boostedPeak >= 30,
      rawPeak,
      boostedPeak,
      appliedGain: Math.round(appliedGain * 10) / 10,
      noiseReductionDb: 0
    };
  }

  const preset = ISOLATION_PRESETS[mode] || ISOLATION_PRESETS.standard;
  const bandLimited = removeDcAndBandLimit(samples, sampleRate, preset.highPassHz, preset.lowPassHz);
  const spectralCleaned = applySpectralVoiceIsolation(bandLimited, sampleRate, preset);
  const gated = applySoftVoiceActivityGate(spectralCleaned, sampleRate, preset);

  let finalSamples = gated.samples;
  const isolatedPeak = computePeakInt16(finalSamples);

  // Mede redução de piso de ruído nos trechos mais silenciosos (antes vs depois)
  const segLen = Math.max(160, Math.round(sampleRate * 0.04));
  const segCount = Math.max(1, Math.floor(samples.length / segLen));
  const rawSegRms = [];
  const outSegRms = [];
  for (let s = 0; s < segCount; s++) {
    const start = s * segLen;
    rawSegRms.push(computeRms(samples.subarray(start, start + segLen)));
    outSegRms.push(computeRms(finalSamples.subarray(start, start + segLen)));
  }
  rawSegRms.sort((a, b) => a - b);
  outSegRms.sort((a, b) => a - b);
  const qIdx = Math.min(segCount - 1, Math.floor(segCount * 0.15));
  const rawFloor = rawSegRms[qIdx] || rawRms;
  const outFloor = outSegRms[qIdx] || 0;
  const noiseReductionDb = (rawFloor > 1e-6 && outFloor > 1e-7)
    ? Math.max(0, Math.round(20 * Math.log10(rawFloor / outFloor) * 10) / 10)
    : 0;

  let appliedGain = 1.0;
  if (gated.hasSpeech && isolatedPeak >= 80 && isolatedPeak < 12000) {
    appliedGain = Math.min(3.5, 16500 / isolatedPeak);
    const scaled = new Float32Array(finalSamples.length);
    for (let i = 0; i < finalSamples.length; i++) {
      scaled[i] = Math.max(-1, Math.min(1, finalSamples[i] * appliedGain));
    }
    finalSamples = scaled;
  }

  const boostedPeak = computePeakInt16(finalSamples);
  const outWav = encodeWavPcm16(finalSamples, sampleRate);

  return {
    wavBuffer: outWav,
    applied: true,
    isWav: true,
    mode,
    hasSpeech: gated.hasSpeech && boostedPeak >= 45,
    activeFrames: gated.activeFrames,
    totalFrames: gated.totalFrames,
    rawPeak,
    isolatedPeak,
    boostedPeak,
    appliedGain: Math.round(appliedGain * 10) / 10,
    noiseReductionDb
  };
}

module.exports = {
  ISOLATION_PRESETS,
  normalizeIsolationMode,
  parseWavPcm16,
  encodeWavPcm16,
  removeDcAndBandLimit,
  applySpectralVoiceIsolation,
  applySoftVoiceActivityGate,
  isolateVoiceFromWav
};
