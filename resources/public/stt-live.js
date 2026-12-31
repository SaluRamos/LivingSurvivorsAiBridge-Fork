/**
 * Living Survivors AI - resources/public/stt-live.js
 * Utilitários puros para captura contínua de áudio PCM, reamostragem para 16 kHz,
 * codificação WAV e composição do texto de transcrição em tempo real.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.SttLiveUtils = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  function createStreamResampler(sourceSampleRate, targetSampleRate = 16000) {
    const srcRate = Number(sourceSampleRate);
    const dstRate = Number(targetSampleRate);
    if (!Number.isFinite(srcRate) || srcRate <= 0) {
      throw new Error("Taxa de amostragem de origem inválida.");
    }
    if (!Number.isFinite(dstRate) || dstRate <= 0) {
      throw new Error("Taxa de amostragem de destino inválida.");
    }

    const ratio = srcRate / dstRate;
    let offset = 0;
    let prevSample = 0;
    let hasPrev = false;

    return {
      push(input) {
        if (!input || input.length === 0) return new Float32Array(0);
        if (Math.abs(srcRate - dstRate) < 1e-6) {
          prevSample = input[input.length - 1];
          hasPrev = true;
          return Float32Array.from(input);
        }

        if (!hasPrev) {
          prevSample = input[0];
          hasPrev = true;
        }

        const estLen = Math.max(0, Math.ceil((input.length - offset) / ratio));
        const out = new Array(estLen);
        let writeIdx = 0;
        let pos = offset;

        while (pos < input.length) {
          const idx = Math.floor(pos);
          if (idx + 1 >= input.length) break;
          const frac = pos - idx;
          const s0 = idx < 0 ? prevSample : input[idx];
          const s1 = input[idx + 1];
          out[writeIdx++] = s0 + (s1 - s0) * frac;
          pos += ratio;
        }

        offset = pos - input.length;
        prevSample = input[input.length - 1];
        return Float32Array.from(out.slice(0, writeIdx));
      },

      reset() {
        offset = 0;
        prevSample = 0;
        hasPrev = false;
      }
    };
  }

  function mergeFloat32Chunks(chunks) {
    if (!Array.isArray(chunks) || chunks.length === 0) return new Float32Array(0);
    let total = 0;
    for (const chunk of chunks) {
      if (chunk && chunk.length) total += chunk.length;
    }
    const merged = new Float32Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      if (!chunk || !chunk.length) continue;
      merged.set(chunk, offset);
      offset += chunk.length;
    }
    return merged;
  }

  function computeRms(samples) {
    if (!samples || samples.length === 0) return 0;
    let sum = 0;
    for (let i = 0; i < samples.length; i++) {
      const s = samples[i];
      sum += s * s;
    }
    return Math.sqrt(sum / samples.length);
  }

  function createBiquad(type, sampleRate, cutoffHz, q) {
    const safeFc = Math.max(10, Math.min(cutoffHz, sampleRate * 0.48));
    const w0 = (2.0 * Math.PI * safeFc) / sampleRate;
    const cosW0 = Math.cos(w0);
    const sinW0 = Math.sin(w0);
    const alpha = sinW0 / (2.0 * (q || 0.70710678));
    const a0 = 1.0 + alpha;
    const b0 = (type === "highpass" ? (1.0 + cosW0) : (1.0 - cosW0)) * 0.5 / a0;
    const b1 = (type === "highpass" ? -(1.0 + cosW0) : (1.0 - cosW0)) / a0;
    const b2 = b0;
    const a1 = (-2.0 * cosW0) / a0;
    const a2 = (1.0 - alpha) / a0;
    let z1 = 0;
    let z2 = 0;
    return {
      processSample(x) {
        const y = b0 * x + z1;
        z1 = b1 * x - a1 * y + z2;
        z2 = b2 * x - a2 * y;
        return y;
      },
      reset() {
        z1 = 0;
        z2 = 0;
      }
    };
  }

  function createSpeechBandFilter(sampleRate = 16000) {
    const hp = createBiquad("highpass", sampleRate, 200, 0.70710678);
    const lp = createBiquad("lowpass", sampleRate, Math.min(3500, sampleRate * 0.45), 0.70710678);
    return {
      computeBandRms(samples) {
        if (!samples || samples.length === 0) return 0;
        let sum = 0;
        for (let i = 0; i < samples.length; i++) {
          const v = lp.processSample(hp.processSample(samples[i]));
          sum += v * v;
        }
        return Math.sqrt(sum / samples.length);
      },
      reset() {
        hp.reset();
        lp.reset();
      }
    };
  }

  function trimTrailingSilenceSamples(
    samples,
    silenceMs,
    sampleRate = 16000,
    keepTailMs = 250,
    minKeepSamples = 4800
  ) {
    if (!samples || samples.length === 0) return new Float32Array(0);
    const excessMs = Math.max(0, Number(silenceMs || 0) - Number(keepTailMs || 0));
    if (excessMs <= 0) return samples;
    const trimCount = Math.floor((excessMs / 1000) * sampleRate);
    if (trimCount <= 0) return samples;
    const minLen = Math.min(samples.length, Math.max(0, minKeepSamples));
    const targetLen = Math.max(minLen, samples.length - trimCount);
    return samples.subarray(0, targetLen);
  }

  function encodePcmWavBytes(monoSamples, sampleRate = 16000) {
    const length = monoSamples ? monoSamples.length : 0;
    const wav = new ArrayBuffer(44 + length * 2);
    const view = new DataView(wav);
    const writeAscii = (offset, value) => {
      for (let i = 0; i < value.length; i++) {
        view.setUint8(offset + i, value.charCodeAt(i));
      }
    };

    writeAscii(0, "RIFF");
    view.setUint32(4, 36 + length * 2, true);
    writeAscii(8, "WAVE");
    writeAscii(12, "fmt ");
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    writeAscii(36, "data");
    view.setUint32(40, length * 2, true);

    for (let i = 0; i < length; i++) {
      const clamped = Math.max(-1, Math.min(1, monoSamples[i]));
      view.setInt16(44 + i * 2, clamped < 0 ? clamped * 32768 : clamped * 32767, true);
    }

    return new Uint8Array(wav);
  }

  function bytesToBase64(bytes) {
    if (typeof btoa === "function") {
      const parts = [];
      const chunkSize = 0x8000;
      for (let i = 0; i < bytes.length; i += chunkSize) {
        parts.push(String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize)));
      }
      return btoa(parts.join(""));
    }
    if (typeof Buffer !== "undefined") {
      return Buffer.from(bytes).toString("base64");
    }
    throw new Error("Base64 encoding is unavailable in this environment.");
  }

  function encodePcmWavBase64(monoSamples, sampleRate = 16000) {
    return bytesToBase64(encodePcmWavBytes(monoSamples, sampleRate));
  }

  function normalizeSegmentText(text) {
    return String(text || "").replace(/\s+/g, " ").trim();
  }

  function appendCommittedTranscript(committedText, segment) {
    const base = normalizeSegmentText(committedText);
    const next = normalizeSegmentText(segment);
    if (!next) return base;
    if (!base) return next;
    return `${base} ${next}`;
  }

  function formatLiveTranscript(committedText, livePartialText) {
    const base = normalizeSegmentText(committedText);
    const partial = normalizeSegmentText(livePartialText);
    if (!base) return partial;
    if (!partial) return base;
    return `${base} ${partial}`;
  }

  return {
    createStreamResampler,
    mergeFloat32Chunks,
    computeRms,
    createSpeechBandFilter,
    trimTrailingSilenceSamples,
    encodePcmWavBytes,
    encodePcmWavBase64,
    appendCommittedTranscript,
    formatLiveTranscript
  };
});
