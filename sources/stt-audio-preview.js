const { isolateVoiceFromWav, normalizeIsolationMode, parseWavPcm16 } = require("./voice-isolation");

function processSttAudioPreview(wavBuffer, modeInput) {
  if (!Buffer.isBuffer(wavBuffer) || wavBuffer.length < 44) {
    throw new Error("O áudio enviado não contém um WAV válido.");
  }

  const parsed = parseWavPcm16(wavBuffer);
  if (!parsed || parsed.samples.length < 16) {
    throw new Error("O áudio precisa estar em WAV PCM de 16 bits e conter som suficiente.");
  }

  const mode = normalizeIsolationMode(modeInput);
  if (mode === "off") {
    return { wavBuffer, mode, applied: false, noiseReductionDb: 0 };
  }

  const result = isolateVoiceFromWav(wavBuffer, { mode });
  if (!result.isWav) {
    throw new Error("Não foi possível processar o áudio WAV para reprodução.");
  }
  return {
    wavBuffer: result.wavBuffer,
    mode,
    applied: result.applied,
    noiseReductionDb: result.noiseReductionDb || 0
  };
}

module.exports = { processSttAudioPreview };
