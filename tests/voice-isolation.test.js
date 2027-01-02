const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { PassThrough } = require("node:stream");

const {
  normalizeIsolationMode,
  parseWavPcm16,
  encodeWavPcm16,
  isolateVoiceFromWav
} = require("../sources/voice-isolation");
const { enhanceCapturedMicWav } = require("../sources/audio-io");
const { transcribeWavBuffer } = require("../sources/stt-engine");
const { processSttAudioPreview } = require("../sources/stt-audio-preview");
const handleSystemRoutes = require("../sources/routes/system");
const { sanitizeConfigUpdates } = handleSystemRoutes;
const sttLive = require("../resources/public/stt-live");

function segmentRms(samples, startSec, endSec, sampleRate = 16000) {
  const s0 = Math.max(0, Math.floor(startSec * sampleRate));
  const s1 = Math.min(samples.length, Math.floor(endSec * sampleRate));
  let sum = 0;
  for (let i = s0; i < s1; i++) {
    sum += samples[i] * samples[i];
  }
  return Math.sqrt(sum / Math.max(1, s1 - s0));
}

function createNoisySpeechWav({
  sampleRate = 16000,
  durationSec = 2.0,
  speechStartSec = 0.5,
  speechEndSec = 1.4,
  speechAmp = 0.16,
  humAmp = 0.05,
  hissAmp = 0.025
} = {}) {
  const total = Math.floor(sampleRate * durationSec);
  const samples = new Float32Array(total);
  // Gerador pseudoaleatório determinístico para ruído reprodutível
  let seed = 123456789;
  const nextRand = () => {
    seed = (1664525 * seed + 1013904223) >>> 0;
    return (seed / 0xffffffff) * 2 - 1;
  };

  for (let i = 0; i < total; i++) {
    const t = i / sampleRate;
    const hum = humAmp * Math.sin(2 * Math.PI * 60 * t);
    const hiss = hissAmp * nextRand();
    let voice = 0;
    if (t >= speechStartSec && t <= speechEndSec) {
      voice =
        speechAmp * 0.55 * Math.sin(2 * Math.PI * 210 * t) +
        speechAmp * 0.30 * Math.sin(2 * Math.PI * 630 * t) +
        speechAmp * 0.15 * Math.sin(2 * Math.PI * 1350 * t);
    }
    samples[i] = Math.max(-1, Math.min(1, hum + hiss + voice));
  }
  return encodeWavPcm16(samples, sampleRate);
}

test("normalizeIsolationMode maps modes and booleans cleanly", () => {
  assert.equal(normalizeIsolationMode(undefined), "standard");
  assert.equal(normalizeIsolationMode(true), "standard");
  assert.equal(normalizeIsolationMode("standard"), "standard");
  assert.equal(normalizeIsolationMode("aggressive"), "standard");
  assert.equal(normalizeIsolationMode("forte"), "standard");
  assert.equal(normalizeIsolationMode("off"), "off");
  assert.equal(normalizeIsolationMode(false), "off");
});

test("isolateVoiceFromWav suppresses 60Hz hum and ambient hiss while preserving speech", () => {
  const noisyWav = createNoisySpeechWav();
  const rawParsed = parseWavPcm16(noisyWav);
  const rawNoiseRms = segmentRms(rawParsed.samples, 0.05, 0.35);
  const rawSpeechRms = segmentRms(rawParsed.samples, 0.6, 1.2);

  const resStandard = isolateVoiceFromWav(noisyWav, { mode: "standard" });
  assert.equal(resStandard.applied, true);
  assert.equal(resStandard.isWav, true);
  assert.equal(resStandard.hasSpeech, true);
  assert.ok(resStandard.noiseReductionDb >= 8, `Expected >=8dB noise reduction, got ${resStandard.noiseReductionDb}`);

  const cleanParsed = parseWavPcm16(resStandard.wavBuffer);
  const cleanNoiseRms = segmentRms(cleanParsed.samples, 0.05, 0.30);
  const cleanSpeechRms = segmentRms(cleanParsed.samples, 0.6, 1.2);

  const rawSnr = rawSpeechRms / Math.max(1e-6, rawNoiseRms);
  const cleanSnr = cleanSpeechRms / Math.max(1e-6, cleanNoiseRms);
  assert.ok(cleanSnr > rawSnr * 3, `Expected SNR to improve >=3x (raw=${rawSnr.toFixed(2)}, clean=${cleanSnr.toFixed(2)})`);

  const legacyMode = isolateVoiceFromWav(noisyWav, { mode: "aggressive" });
  assert.equal(legacyMode.mode, "standard");
  assert.deepEqual(legacyMode.wavBuffer, resStandard.wavBuffer);
});

test("isolateVoiceFromWav suppresses pure sub-bass rumble without amplifying it", () => {
  const rumbleOnlyWav = createNoisySpeechWav({
    speechAmp: 0,
    humAmp: 0.035,
    hissAmp: 0.004
  });
  const res = isolateVoiceFromWav(rumbleOnlyWav, { mode: "standard" });
  assert.equal(res.applied, true);
  assert.equal(res.hasSpeech, false);
  assert.ok(res.boostedPeak < res.rawPeak * 0.4, `Expected rumble peak to drop sharply (${res.rawPeak} -> ${res.boostedPeak})`);
});

test("STT audio preview preserves raw audio and processes one noise-suppression mode", () => {
  const noisyWav = createNoisySpeechWav();
  const raw = processSttAudioPreview(noisyWav, "off");
  const suppressed = processSttAudioPreview(noisyWav, "standard");
  const legacyHeavy = processSttAudioPreview(noisyWav, "aggressive");

  assert.equal(raw.mode, "off");
  assert.equal(raw.applied, false);
  assert.strictEqual(raw.wavBuffer, noisyWav);
  assert.equal(suppressed.mode, "standard");
  assert.equal(legacyHeavy.mode, "standard");
  assert.equal(parseWavPcm16(suppressed.wavBuffer).sampleRate, 16000);
  assert.ok(suppressed.applied);
  assert.deepEqual(legacyHeavy.wavBuffer, suppressed.wavBuffer);
  assert.throws(() => processSttAudioPreview(Buffer.from("not a wav"), "standard"), /WAV válido/);
});

test("POST /api/stt-audio-preview serves the raw WAV for the no-suppression mode", async () => {
  const wavBuffer = createNoisySpeechWav();
  const req = new PassThrough();
  req.method = "POST";
  let responseStatus = 0;
  let responseHeaders = {};
  let responseBody = null;
  const responseDone = new Promise((resolve) => {
    const res = {
      writeHead(status, headers) {
        responseStatus = status;
        responseHeaders = headers;
      },
      end(body) {
        responseBody = body;
        resolve();
      }
    };
    handleSystemRoutes(req, res, new URL("http://localhost/api/stt-audio-preview?mode=off"));
  });

  req.end(wavBuffer);
  await responseDone;
  assert.equal(responseStatus, 200);
  assert.equal(responseHeaders["Content-Type"], "audio/wav");
  assert.deepEqual(responseBody, wavBuffer);
});

test("enhanceCapturedMicWav and transcribeWavBuffer integrate voice isolation without breaking non-WAV tests", async () => {
  const noisyWav = createNoisySpeechWav();
  const micResult = enhanceCapturedMicWav(noisyWav, { voiceIsolation: "standard" });
  assert.equal(micResult.applied, true);
  assert.equal(micResult.hasSpeech, true);

  // Áudio apenas com zumbido ambiente é filtrado antes de chamar o provedor STT
  const rumbleOnlyWav = createNoisySpeechWav({ speechAmp: 0, humAmp: 0.02, hissAmp: 0.002 });
  const originalFetch = global.fetch;
  let fetchCalls = 0;
  global.fetch = async () => {
    fetchCalls += 1;
    return { ok: true, async json() { return { text: "não deveria chamar" }; } };
  };
  try {
    const gated = await transcribeWavBuffer(
      { sttProvider: "local", sttVoiceIsolation: "standard" },
      rumbleOnlyWav
    );
    assert.equal(gated.transcript, "");
    assert.equal(gated.provider, "voice-isolation-gate");
    assert.equal(fetchCalls, 0);

    // Áudio com fala real é isolado e enviado ao provedor STT
    const withSpeech = await transcribeWavBuffer(
      { sttProvider: "local", sttVoiceIsolation: "standard" },
      noisyWav
    );
    assert.equal(withSpeech.provider, "local-whisper");
    assert.equal(withSpeech.voiceIsolation.applied, true);
    assert.equal(fetchCalls, 1);
  } finally {
    global.fetch = originalFetch;
  }
});

test("stt-live speech-band filter rejects 50Hz ambient rumble relative to 1kHz speech", () => {
  const filter50 = sttLive.createSpeechBandFilter(16000);
  const rumble = new Float32Array(1600);
  for (let i = 0; i < rumble.length; i++) {
    rumble[i] = 0.2 * Math.sin((2 * Math.PI * 50 * i) / 16000);
  }
  const rumbleBandRms = filter50.computeBandRms(rumble);

  const filterVoice = sttLive.createSpeechBandFilter(16000);
  const voice = new Float32Array(1600);
  for (let i = 0; i < voice.length; i++) {
    voice[i] = 0.2 * Math.sin((2 * Math.PI * 1000 * i) / 16000);
  }
  const voiceBandRms = filterVoice.computeBandRms(voice);

  assert.ok(voiceBandRms > rumbleBandRms * 5, `Expected 1kHz speech RMS (${voiceBandRms.toFixed(4)}) >> 50Hz rumble RMS (${rumbleBandRms.toFixed(4)})`);
});

test("sanitizeConfigUpdates validates sttVoiceIsolation and UI exposes isolation controls", () => {
  assert.equal(sanitizeConfigUpdates({ sttVoiceIsolation: "aggressive" }, {}).updates.sttVoiceIsolation, "standard");
  assert.equal(sanitizeConfigUpdates({ sttVoiceIsolation: "off" }, {}).updates.sttVoiceIsolation, "off");
  assert.equal(sanitizeConfigUpdates({ sttVoiceIsolation: "invalid" }, {}).updates.sttVoiceIsolation, "standard");

  const html = fs.readFileSync(path.join(__dirname, "..", "resources", "public", "index.html"), "utf8");
  assert.match(html, /<main id="tabSettings"[\s\S]*?class="settings-grid"[\s\S]*?id="sttVoiceIsolation"[\s\S]*?<\/main>/);
  assert.doesNotMatch(html, /tabBtnMicrophone|tabMicrophone/);
  const tabSttStart = html.indexOf('<section id="tabStt"');
  const tabSttHtml = html.slice(tabSttStart, html.indexOf("</section>", tabSttStart));
  assert.match(html, /id="tabBtnNoiseTest"[^>]*>Test Supressao<\/button>/);
  assert.match(html, /<section id="tabNoiseTest"[\s\S]*?id="btnSttAudioPreviewRecord"[\s\S]*?id="btnSttPreviewOff"[\s\S]*?id="btnSttPreviewSuppressed"[\s\S]*?<\/section>/);
  assert.doesNotMatch(tabSttHtml, /btnSttAudioPreviewRecord|btnSttPreviewOff|btnSttPreviewSuppressed/);
  assert.match(html, /id="sttVoiceIsolation"/);
  assert.match(html, /id="sttIsolationQuickSelect"/);
  assert.match(html, /id="btnSttPreviewOff"/);
  assert.match(html, /id="btnSttPreviewSuppressed"/);
  assert.doesNotMatch(html, /id="btnSttPreviewHeavy"/);
});
