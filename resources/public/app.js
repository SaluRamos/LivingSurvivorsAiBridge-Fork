let currentProvider = "gemini";
    let currentCharacterProvider = "same";
    let currentTtsProvider = "kokoro";
    let ttsModelsCatalog = [];
    let savedSttProvider = "local";
    let savedSttLocalUrl = "http://127.0.0.1:8000/v1/audio/transcriptions";
    let savedSttVoiceIsolation = "standard";
    let configLoaded = false;
    let configRetryTimer = null;

    async function loadTtsModels(selectedId) {
      try {
        const res = await fetch('/api/tts/models');
        const data = await res.json();
        if (!data.ok || !Array.isArray(data.models)) return;
        ttsModelsCatalog = data.models;
        const sel = document.getElementById('ttsProviderSelect');
        if (sel) {
          sel.innerHTML = ttsModelsCatalog.map(m =>
            '<option value="' + m.id + '">' + escHtml(m.label) + '</option>'
          ).join('');
        }
        selectTtsProvider(selectedId || data.active || 'kokoro');
      } catch (e) {}
    }

    function getSelectedTtsShortName(id) {
      const key = String(id || currentTtsProvider || 'kokoro').toLowerCase();
      if (key === 'chatterbox-turbo') return 'Chatterbox Turbo';
      if (key === 'qwen3-tts') return 'Qwen3-TTS 0.6B';
      if (key === 'neutts-mini') return 'NeuTTS Mini 1';
      if (key === 'gemini') return 'Google Gemini TTS';
      if (key === 'sapi') return 'Windows SAPI';
      return 'Kokoro-82M';
    }

    function updateTtsLabelsUi() {
      const shortName = getSelectedTtsShortName(currentTtsProvider);
      const engineEl = document.getElementById('ttsVoiceEngineName');
      if (engineEl) engineEl.textContent = shortName;
      const titleEl = document.getElementById('npcCreatorTtsName');
      if (titleEl) titleEl.textContent = shortName;
    }

    function selectTtsProvider(id) {
      currentTtsProvider = id || 'kokoro';
      const sel = document.getElementById('ttsProviderSelect');
      if (sel) sel.value = currentTtsProvider;
      updateTtsLabelsUi();
      const info = ttsModelsCatalog.find(m => m.id === currentTtsProvider);
      if (typeof loadVoices === 'function') loadVoices(currentTtsProvider);
      const kGrp = document.getElementById('kokoroGpuGroup');
      const cbGrp = document.getElementById('chatterboxGpuGroup');
      const q3Grp = document.getElementById('qwen3GpuGroup');
      const nmGrp = document.getElementById('neuttsMiniTokenGroup');
      if (kGrp) kGrp.style.display = currentTtsProvider === 'kokoro' ? 'block' : 'none';
      if (cbGrp) cbGrp.style.display = currentTtsProvider === 'chatterbox-turbo' ? 'block' : 'none';
      if (q3Grp) q3Grp.style.display = currentTtsProvider === 'qwen3-tts' ? 'block' : 'none';
      if (nmGrp) nmGrp.style.display = currentTtsProvider === 'neutts-mini' ? 'block' : 'none';
      const tagsBox = document.getElementById('ttsTagsBox');
      if (tagsBox) {
        if (info) {
          const tagsHtml = (info.tags && info.tags.length > 0)
            ? info.tags.map(t => '<code style="color:#6ee7b7; background:rgba(16,185,129,0.12); padding:1px 5px; border-radius:4px;">' + escHtml(t.tag) + '</code> ' + escHtml(t.description)).join(' &bull; ')
            : 'Nenhuma tag especial suportada neste motor.';
          tagsBox.innerHTML = '<strong>Tags para a LLM (' + escHtml(info.id) + '):</strong> ' + tagsHtml;
        } else {
          tagsBox.textContent = '';
        }
      }
    }

    async function loadChatterboxDevices(selectedGpu, retryCount = 0) {
      try {
        const res = await fetch('/api/chatterbox/devices');
        const data = await res.json();
        const sel = document.getElementById('chatterboxGpu');
        if (!sel || !data.ok) return;
        sel.innerHTML = '';
        for (const d of (data.devices || [])) {
          const opt = document.createElement('option');
          opt.value = d.id;
          opt.textContent = d.label;
          sel.appendChild(opt);
        }
        sel.value = selectedGpu || data.selectedGpu || data.activeDevice || 'auto';
        if (!data.online && currentTtsProvider === 'chatterbox-turbo' && retryCount < 6) {
          setTimeout(() => loadChatterboxDevices(selectedGpu, retryCount + 1), 3000);
        }
      } catch (e) {}
    }

    async function applyChatterboxGpu() {
      const device = document.getElementById('chatterboxGpu')?.value || 'auto';
      showAlert('Alterando GPU do Chatterbox Turbo para [' + device + ']...', false);
      try {
        const res = await fetch('/api/chatterbox/gpu', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ device })
        });
        const data = await res.json();
        showAlert(data.ok ? data.message : ('Erro: ' + (data.error || 'falha')), !data.ok);
      } catch (e) {
        showAlert('Erro ao alterar GPU do Chatterbox: ' + e.message, true);
      }
    }

    async function loadQwen3Devices(selectedGpu, retryCount = 0) {
      try {
        const res = await fetch('/api/qwen3/devices');
        const data = await res.json();
        const sel = document.getElementById('qwen3Gpu');
        if (!sel || !data.ok) return;
        sel.innerHTML = '';
        for (const d of (data.devices || [])) {
          const opt = document.createElement('option');
          opt.value = d.id;
          opt.textContent = d.label;
          sel.appendChild(opt);
        }
        sel.value = selectedGpu || data.selectedGpu || data.activeDevice || 'auto';
        if (!data.online && currentTtsProvider === 'qwen3-tts' && retryCount < 6) {
          setTimeout(() => loadQwen3Devices(selectedGpu, retryCount + 1), 3000);
        }
      } catch (e) {}
    }

    async function applyQwen3Gpu() {
      const device = document.getElementById('qwen3Gpu')?.value || 'auto';
      showAlert('Alterando GPU do Qwen3-TTS 0.6B para [' + device + ']...', false);
      try {
        const res = await fetch('/api/qwen3/gpu', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ device })
        });
        const data = await res.json();
        showAlert(data.ok ? data.message : ('Erro: ' + (data.error || 'falha')), !data.ok);
      } catch (e) {
        showAlert('Erro ao alterar GPU do Qwen3-TTS: ' + e.message, true);
      }
    }

    function switchTab(tab) {
      const activeTab = ['voices', 'stt', 'animation-viewer'].includes(tab) ? tab : 'main';
      document.getElementById('tabMain').style.display = activeTab === 'main' ? 'grid' : 'none';
      document.getElementById('tabVoices').style.display = activeTab === 'voices' ? 'flex' : 'none';
      document.getElementById('tabStt').style.display = activeTab === 'stt' ? 'flex' : 'none';
      document.getElementById('tabAnimationViewer').style.display = activeTab === 'animation-viewer' ? 'flex' : 'none';
      document.getElementById('tabBtnMain').className = 'btn ' + (activeTab === 'main' ? 'btn-primary' : 'btn-secondary');
      document.getElementById('tabBtnVoices').className = 'btn ' + (activeTab === 'voices' ? 'btn-primary' : 'btn-secondary');
      document.getElementById('tabBtnStt').className = 'btn ' + (activeTab === 'stt' ? 'btn-primary' : 'btn-secondary');
      document.getElementById('tabBtnAnimationViewer').className = 'btn ' + (activeTab === 'animation-viewer' ? 'btn-primary' : 'btn-secondary');
      if (activeTab === 'voices') {
        setTimeout(() => { ensurePzMapLoaded(); resizeAndDrawPzMap(); }, 30);
      } else if (activeTab === 'stt') {
        updateSttActiveMethodLabel();
        updateSttMicUiState();
      } else if (activeTab === 'animation-viewer') {
        window.PzAnimationViewer?.open();
      }
    }

    const STT_WORKLET_PROCESSOR_CODE = [
      'class SttCaptureProcessor extends AudioWorkletProcessor {',
      '  constructor() { super(); this._buf = new Float32Array(2048); this._offset = 0; }',
      '  process(inputs) {',
      '    const ch = inputs && inputs[0] && inputs[0][0];',
      '    if (!ch || ch.length === 0) return true;',
      '    let i = 0;',
      '    while (i < ch.length) {',
      '      const take = Math.min(this._buf.length - this._offset, ch.length - i);',
      '      this._buf.set(ch.subarray(i, i + take), this._offset);',
      '      this._offset += take; i += take;',
      '      if (this._offset >= this._buf.length) {',
      '        const out = this._buf;',
      '        this.port.postMessage(out, [out.buffer]);',
      '        this._buf = new Float32Array(2048);',
      '        this._offset = 0;',
      '      }',
      '    }',
      '    return true;',
      '  }',
      '}',
      "registerProcessor('stt-capture-processor', SttCaptureProcessor);"
    ].join('\n');

    const sttLiveState = {
      enabled: false,
      starting: false,
      stream: null,
      audioContext: null,
      sourceNode: null,
      highPassNode: null,
      lowPassNode: null,
      processorNode: null,
      silentGainNode: null,
      workletBlobUrl: null,
      resampler: null,
      speechBandFilter: null,
      noiseFloor: 0.003,
      onsetStreak: 0,
      isSpeaking: false,
      lastVoiceAt: 0,
      speechSampleCount: 0,
      preRollChunks: [],
      preRollSamples: 0,
      utteranceChunks: [],
      utteranceSampleCount: 0,
      utteranceId: 0,
      lastPartialSentSamples: 0,
      lastPartialSentAt: 0,
      lastCompletedPartialUtteranceId: 0,
      lastCompletedPartialSamples: 0,
      clearEpoch: 0,
      committedText: '',
      livePartialText: '',
      partialUtteranceId: 0,
      inFlight: false,
      queue: Promise.resolve(),
      meterLevel: 0,
      meterRaf: null,
      lastStatusNote: ''
    };

    function getSttMethodDescription(provider, localUrl) {
      const p = String(provider || 'local').toLowerCase();
      if (p === 'gemini') return 'Google Gemini (nuvem)';
      if (p === 'groq') return 'Groq Whisper Large v3 Turbo (nuvem)';
      if (p === 'openai') return 'OpenAI Whisper (nuvem)';
      return 'Local — Whisper (' + (localUrl || 'http://127.0.0.1:8000/v1/audio/transcriptions') + ')';
    }

    function getVoiceIsolationLabel(mode) {
      const m = String(mode || 'standard').toLowerCase();
      if (m === 'off') return 'Desativado';
      if (m === 'aggressive') return 'Forte';
      return 'Padrão';
    }

    function updateSttActiveMethodLabel() {
      const el = document.getElementById('sttActiveMethodLabel');
      if (!el) return;
      el.textContent = 'Método STT ativo: ' + getSttMethodDescription(savedSttProvider, savedSttLocalUrl) +
        ' · Isolamento de voz: ' + getVoiceIsolationLabel(savedSttVoiceIsolation);
    }

    function applyLiveBrowserAudioFilters() {
      const mode = String(savedSttVoiceIsolation || 'standard').toLowerCase();
      if (sttLiveState.highPassNode) {
        sttLiveState.highPassNode.frequency.value = mode === 'off' ? 10 : (mode === 'aggressive' ? 115 : 95);
      }
      if (sttLiveState.lowPassNode) {
        sttLiveState.lowPassNode.frequency.value = mode === 'off' ? 20000 : (mode === 'aggressive' ? 6800 : 7200);
      }
    }

    async function onQuickIsolationChange(mode) {
      const norm = ['off', 'standard', 'aggressive'].includes(String(mode)) ? String(mode) : 'standard';
      savedSttVoiceIsolation = norm;
      const mainSel = document.getElementById('sttVoiceIsolation');
      if (mainSel) mainSel.value = norm;
      const quickSel = document.getElementById('sttIsolationQuickSelect');
      if (quickSel) quickSel.value = norm;
      updateSttActiveMethodLabel();
      applyLiveBrowserAudioFilters();
      try {
        await fetch('/api/config', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sttVoiceIsolation: norm })
        });
      } catch (e) {}
    }

    function setSttBanner(message, isError = false) {
      const banner = document.getElementById('sttTestStatus');
      if (!banner) return;
      if (!message) {
        banner.textContent = '';
        banner.className = 'alert-banner';
        banner.style.display = 'none';
        return;
      }
      banner.textContent = message;
      banner.className = 'alert-banner ' + (isError ? 'alert-error' : 'alert-success');
      banner.style.display = 'block';
    }

    function renderSttTranscriptTextarea() {
      const result = document.getElementById('sttTestResult');
      if (!result) return;
      const text = window.SttLiveUtils
        ? window.SttLiveUtils.formatLiveTranscript(sttLiveState.committedText, sttLiveState.livePartialText)
        : [sttLiveState.committedText, sttLiveState.livePartialText].filter(Boolean).join(' ').trim();
      result.value = text;
      result.scrollTop = result.scrollHeight;
    }

    function updateSttMicUiState() {
      const btn = document.getElementById('btnSttMicToggle');
      const dot = document.getElementById('sttStatusDot');
      const badge = document.getElementById('sttMicStateBadge');
      const meter = document.getElementById('sttMicMeterFill');
      if (btn) {
        btn.disabled = sttLiveState.starting;
        if (sttLiveState.starting) {
          btn.className = 'btn btn-primary';
          btn.innerHTML = '<span>Iniciando microfone...</span>';
        } else if (sttLiveState.enabled) {
          btn.className = 'btn btn-danger-active';
          btn.innerHTML = '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="2"/></svg><span>Parar microfone</span>';
        } else {
          btn.className = 'btn btn-primary';
          btn.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 14a3 3 0 0 0 3-3V5a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3Z"/><path d="M19 11a7 7 0 0 1-14 0M12 18v4m-4 0h8"/></svg><span>Iniciar microfone</span>';
        }
      }
      if (dot) {
        dot.classList.toggle('is-listening', sttLiveState.enabled && !sttLiveState.isSpeaking);
        dot.classList.toggle('is-speaking', sttLiveState.enabled && sttLiveState.isSpeaking);
      }
      if (meter) {
        meter.classList.toggle('is-speaking', sttLiveState.enabled && sttLiveState.isSpeaking);
        if (!sttLiveState.enabled) meter.style.width = '0%';
      }
      if (badge) {
        if (sttLiveState.starting) {
          badge.textContent = 'Solicitando acesso ao microfone...';
        } else if (sttLiveState.enabled) {
          if (sttLiveState.inFlight) {
            badge.textContent = 'Transcrevendo em tempo real...';
          } else if (sttLiveState.isSpeaking) {
            badge.textContent = 'Captando fala...';
          } else {
            badge.textContent = sttLiveState.lastStatusNote || 'Ouvindo microfone... Fale para transcrever em tempo real.';
          }
        } else if (sttLiveState.inFlight) {
          badge.textContent = 'Finalizando transcrição...';
        } else {
          badge.textContent = sttLiveState.lastStatusNote || 'Microfone desligado';
        }
      }
    }

    function startSttMeterLoop() {
      if (sttLiveState.meterRaf) cancelAnimationFrame(sttLiveState.meterRaf);
      const tick = () => {
        if (!sttLiveState.enabled) {
          sttLiveState.meterRaf = null;
          return;
        }
        const meter = document.getElementById('sttMicMeterFill');
        if (meter) {
          const pct = Math.round(Math.max(0, Math.min(100, sttLiveState.meterLevel * 100)));
          meter.style.width = pct + '%';
        }
        sttLiveState.meterLevel *= 0.85;
        sttLiveState.meterRaf = requestAnimationFrame(tick);
      };
      sttLiveState.meterRaf = requestAnimationFrame(tick);
    }

    function pushSttPreRoll(chunk) {
      sttLiveState.preRollChunks.push(chunk);
      sttLiveState.preRollSamples += chunk.length;
      while (sttLiveState.preRollSamples > 6400 && sttLiveState.preRollChunks.length > 1) {
        const removed = sttLiveState.preRollChunks.shift();
        sttLiveState.preRollSamples -= removed.length;
      }
    }

    function enqueueSttJob(job) {
      sttLiveState.queue = sttLiveState.queue.then(async () => {
        if (job.epoch !== sttLiveState.clearEpoch) return;
        if (job.isFinal) {
          const coveredByPartial =
            sttLiveState.lastCompletedPartialUtteranceId === job.utteranceId &&
            (job.samples.length - sttLiveState.lastCompletedPartialSamples) < 2400;
          if (coveredByPartial) {
            if (sttLiveState.partialUtteranceId === job.utteranceId && sttLiveState.livePartialText) {
              sttLiveState.committedText = window.SttLiveUtils.appendCommittedTranscript(
                sttLiveState.committedText,
                sttLiveState.livePartialText
              );
            }
            if (sttLiveState.partialUtteranceId <= job.utteranceId) {
              sttLiveState.livePartialText = '';
            }
            renderSttTranscriptTextarea();
            return;
          }
        }

        if (!job.samples || job.samples.length < 2400) return;

        sttLiveState.inFlight = true;
        updateSttMicUiState();
        const startedAt = performance.now();
        try {
          const audioBase64 = window.SttLiveUtils.encodePcmWavBase64(job.samples, 16000);
          const response = await fetch('/api/transcribe', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ audioBase64 })
          });
          const data = await response.json();
          if (!response.ok || !data.ok) {
            throw new Error(data.error || 'Falha na transcrição.');
          }
          if (job.epoch !== sttLiveState.clearEpoch) return;

          const transcript = String(data.transcript || '').trim();
          const elapsedMs = Math.round(performance.now() - startedAt);
          if (job.isFinal) {
            if (transcript) {
              sttLiveState.committedText = window.SttLiveUtils.appendCommittedTranscript(
                sttLiveState.committedText,
                transcript
              );
              sttLiveState.lastStatusNote = sttLiveState.enabled
                ? 'Ouvindo microfone... (' + (data.provider || 'STT') + ' · ' + elapsedMs + ' ms)'
                : 'Microfone desligado · última fala via ' + (data.provider || 'STT') + ' (' + elapsedMs + ' ms)';
            } else {
              sttLiveState.lastStatusNote = sttLiveState.enabled
                ? 'Nenhuma fala clara detectada; microfone continua ouvindo.'
                : 'Microfone desligado';
            }
            if (sttLiveState.partialUtteranceId <= job.utteranceId) {
              sttLiveState.livePartialText = '';
            }
          } else {
            sttLiveState.partialUtteranceId = job.utteranceId;
            sttLiveState.livePartialText = transcript;
            sttLiveState.lastCompletedPartialUtteranceId = job.utteranceId;
            sttLiveState.lastCompletedPartialSamples = job.samples.length;
          }
          renderSttTranscriptTextarea();
        } catch (err) {
          if (job.epoch !== sttLiveState.clearEpoch) return;
          await stopSttMic({ flushPending: false, isError: true, reason: 'Erro na transcrição: ' + err.message });
        } finally {
          sttLiveState.inFlight = false;
          if (!sttLiveState.enabled && sttLiveState.lastStatusNote === '') {
            sttLiveState.lastStatusNote = 'Microfone desligado';
          }
          updateSttMicUiState();
        }
      });
    }

    function finalizeCurrentSttUtterance(opts = {}) {
      if (!sttLiveState.isSpeaking || sttLiveState.utteranceSampleCount === 0) return;
      const utteranceId = sttLiveState.utteranceId;
      const epoch = sttLiveState.clearEpoch;
      const speechSamples = sttLiveState.speechSampleCount;
      const silenceMs = opts.forceFinal ? 0 : Math.max(0, performance.now() - sttLiveState.lastVoiceAt);
      const rawSamples = window.SttLiveUtils.mergeFloat32Chunks(sttLiveState.utteranceChunks);
      const trimmed = window.SttLiveUtils.trimTrailingSilenceSamples(rawSamples, silenceMs, 16000, 250, 4800);

      sttLiveState.isSpeaking = false;
      sttLiveState.onsetStreak = 0;
      sttLiveState.utteranceChunks = [];
      sttLiveState.utteranceSampleCount = 0;
      sttLiveState.speechSampleCount = 0;
      updateSttMicUiState();

      if (speechSamples < 2400) {
        if (sttLiveState.partialUtteranceId === utteranceId) {
          sttLiveState.livePartialText = '';
          renderSttTranscriptTextarea();
        }
        return;
      }

      enqueueSttJob({ samples: trimmed, isFinal: true, utteranceId, epoch });
    }

    function onSttRawPcmChunk(rawFloat32) {
      if (!sttLiveState.enabled || !sttLiveState.resampler) return;
      const pcm16k = sttLiveState.resampler.push(rawFloat32);
      if (!pcm16k || pcm16k.length === 0) return;

      const rms = (savedSttVoiceIsolation !== 'off' && sttLiveState.speechBandFilter)
        ? sttLiveState.speechBandFilter.computeBandRms(pcm16k)
        : window.SttLiveUtils.computeRms(pcm16k);
      sttLiveState.meterLevel = Math.min(1, Math.max(sttLiveState.meterLevel * 0.6, Math.min(1, rms * 11)));
      const threshold = Math.max(0.007, Math.min(0.035, sttLiveState.noiseFloor * 2.6));
      const now = performance.now();

      if (!sttLiveState.isSpeaking) {
        if (rms > threshold) {
          const strongOnset = rms > threshold * 1.75;
          sttLiveState.onsetStreak += 1;
          if (sttLiveState.onsetStreak >= 2 || strongOnset) {
            sttLiveState.isSpeaking = true;
            sttLiveState.utteranceId += 1;
            sttLiveState.lastVoiceAt = now;
            sttLiveState.utteranceChunks = [...sttLiveState.preRollChunks, pcm16k];
            sttLiveState.utteranceSampleCount = sttLiveState.preRollSamples + pcm16k.length;
            sttLiveState.speechSampleCount = pcm16k.length;
            sttLiveState.preRollChunks = [];
            sttLiveState.preRollSamples = 0;
            sttLiveState.lastPartialSentSamples = 0;
            sttLiveState.lastPartialSentAt = 0;
            sttLiveState.onsetStreak = 0;
            sttLiveState.lastStatusNote = '';
            updateSttMicUiState();
            return;
          }
        } else {
          sttLiveState.onsetStreak = 0;
          if (rms < 0.05) {
            sttLiveState.noiseFloor = Math.max(0.0015, Math.min(0.015, sttLiveState.noiseFloor * 0.95 + rms * 0.05));
          }
        }
        pushSttPreRoll(pcm16k);
        return;
      }

      sttLiveState.utteranceChunks.push(pcm16k);
      sttLiveState.utteranceSampleCount += pcm16k.length;
      if (rms > threshold) {
        sttLiveState.lastVoiceAt = now;
        sttLiveState.speechSampleCount += pcm16k.length;
      }

      const silenceMs = now - sttLiveState.lastVoiceAt;
      const utteranceMs = (sttLiveState.utteranceSampleCount / 16000) * 1000;
      if (silenceMs >= 850 || (utteranceMs >= 8500 && silenceMs >= 240) || utteranceMs >= 14000) {
        finalizeCurrentSttUtterance({ silenceMs });
        return;
      }

      const partialIntervalMs = savedSttProvider === 'gemini' ? 3200 : 950;
      const minSpeechSamples = savedSttProvider === 'gemini' ? 16000 : 8000;
      const newSamples = sttLiveState.utteranceSampleCount - sttLiveState.lastPartialSentSamples;
      if (
        !sttLiveState.inFlight &&
        sttLiveState.speechSampleCount >= minSpeechSamples &&
        newSamples >= 3200 &&
        (now - sttLiveState.lastPartialSentAt >= partialIntervalMs)
      ) {
        const snapshot = window.SttLiveUtils.mergeFloat32Chunks(sttLiveState.utteranceChunks);
        sttLiveState.lastPartialSentSamples = sttLiveState.utteranceSampleCount;
        sttLiveState.lastPartialSentAt = now;
        enqueueSttJob({
          samples: snapshot,
          isFinal: false,
          utteranceId: sttLiveState.utteranceId,
          epoch: sttLiveState.clearEpoch
        });
      }
    }

    async function toggleSttMic() {
      if (sttLiveState.starting) return;
      if (sttLiveState.enabled) {
        await stopSttMic({ flushPending: true });
      } else {
        await startSttMic();
      }
    }

    async function startSttMic() {
      if (!navigator.mediaDevices?.getUserMedia) {
        setSttBanner('Este navegador não oferece captura de áudio compatível. Use Chrome ou Edge em http://localhost:3000.', true);
        return;
      }
      const AudioContextCtor = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextCtor) {
        setSttBanner('Web Audio API não está disponível neste navegador.', true);
        return;
      }
      if (micEnabled) {
        await toggleNpcMic();
      }

      sttLiveState.starting = true;
      sttLiveState.lastStatusNote = '';
      setSttBanner('');
      updateSttMicUiState();

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            channelCount: { ideal: 1 },
            echoCancellation: { ideal: true },
            noiseSuppression: { ideal: true },
            autoGainControl: { ideal: true }
          }
        });
        const audioContext = new AudioContextCtor();
        await audioContext.resume();

        const sourceNode = audioContext.createMediaStreamSource(stream);
        const highPassNode = audioContext.createBiquadFilter();
        highPassNode.type = 'highpass';
        highPassNode.Q.value = 0.7071;
        const lowPassNode = audioContext.createBiquadFilter();
        lowPassNode.type = 'lowpass';
        lowPassNode.Q.value = 0.7071;
        const silentGainNode = audioContext.createGain();
        silentGainNode.gain.value = 0;

        let processorNode = null;
        let workletBlobUrl = null;
        if (typeof window.AudioWorkletNode === 'function' && audioContext.audioWorklet) {
          try {
            const blob = new Blob([STT_WORKLET_PROCESSOR_CODE], { type: 'application/javascript' });
            workletBlobUrl = URL.createObjectURL(blob);
            await audioContext.audioWorklet.addModule(workletBlobUrl);
            processorNode = new AudioWorkletNode(audioContext, 'stt-capture-processor');
            processorNode.port.onmessage = (ev) => {
              if (ev.data) onSttRawPcmChunk(ev.data);
            };
          } catch (workletErr) {
            if (workletBlobUrl) {
              URL.revokeObjectURL(workletBlobUrl);
              workletBlobUrl = null;
            }
            processorNode = null;
          }
        }
        if (!processorNode) {
          processorNode = audioContext.createScriptProcessor(2048, 1, 1);
          processorNode.onaudioprocess = (ev) => {
            const ch = ev.inputBuffer.getChannelData(0);
            if (ch && ch.length) onSttRawPcmChunk(new Float32Array(ch));
          };
        }

        sourceNode.connect(highPassNode);
        highPassNode.connect(lowPassNode);
        lowPassNode.connect(processorNode);
        processorNode.connect(silentGainNode);
        silentGainNode.connect(audioContext.destination);

        sttLiveState.stream = stream;
        sttLiveState.audioContext = audioContext;
        sttLiveState.sourceNode = sourceNode;
        sttLiveState.highPassNode = highPassNode;
        sttLiveState.lowPassNode = lowPassNode;
        sttLiveState.processorNode = processorNode;
        sttLiveState.silentGainNode = silentGainNode;
        sttLiveState.workletBlobUrl = workletBlobUrl;
        sttLiveState.resampler = window.SttLiveUtils.createStreamResampler(audioContext.sampleRate, 16000);
        sttLiveState.speechBandFilter = window.SttLiveUtils.createSpeechBandFilter(16000);
        applyLiveBrowserAudioFilters();
        sttLiveState.noiseFloor = 0.003;
        sttLiveState.onsetStreak = 0;
        sttLiveState.isSpeaking = false;
        sttLiveState.lastVoiceAt = 0;
        sttLiveState.speechSampleCount = 0;
        sttLiveState.preRollChunks = [];
        sttLiveState.preRollSamples = 0;
        sttLiveState.utteranceChunks = [];
        sttLiveState.utteranceSampleCount = 0;
        sttLiveState.lastPartialSentSamples = 0;
        sttLiveState.lastPartialSentAt = 0;
        sttLiveState.meterLevel = 0;
        sttLiveState.enabled = true;
        sttLiveState.starting = false;

        const audioTrack = stream.getAudioTracks()[0];
        if (audioTrack) {
          audioTrack.onended = () => {
            if (sttLiveState.enabled) {
              stopSttMic({ flushPending: false, isError: true, reason: 'O microfone foi desconectado ou perdeu permissão.' });
            }
          };
        }

        updateSttActiveMethodLabel();
        updateSttMicUiState();
        startSttMeterLoop();
      } catch (err) {
        sttLiveState.starting = false;
        await stopSttMic({ flushPending: false, isError: true, reason: 'Não foi possível iniciar o microfone: ' + err.message });
      }
    }

    async function stopSttMic(opts = {}) {
      const { flushPending = true, isError = false, reason = '' } = opts;
      const wasActive = sttLiveState.enabled;
      sttLiveState.enabled = false;
      sttLiveState.starting = false;

      if (wasActive && flushPending && sttLiveState.isSpeaking) {
        finalizeCurrentSttUtterance({ forceFinal: true });
      } else {
        sttLiveState.isSpeaking = false;
        sttLiveState.onsetStreak = 0;
        sttLiveState.utteranceChunks = [];
        sttLiveState.utteranceSampleCount = 0;
        sttLiveState.speechSampleCount = 0;
      }
      sttLiveState.preRollChunks = [];
      sttLiveState.preRollSamples = 0;

      if (sttLiveState.meterRaf) {
        cancelAnimationFrame(sttLiveState.meterRaf);
        sttLiveState.meterRaf = null;
      }
      sttLiveState.meterLevel = 0;

      try { sttLiveState.sourceNode?.disconnect(); } catch (e) {}
      try { sttLiveState.highPassNode?.disconnect(); } catch (e) {}
      try { sttLiveState.lowPassNode?.disconnect(); } catch (e) {}
      try {
        if (sttLiveState.processorNode) {
          if (sttLiveState.processorNode.port) sttLiveState.processorNode.port.onmessage = null;
          sttLiveState.processorNode.onaudioprocess = null;
          sttLiveState.processorNode.disconnect();
        }
      } catch (e) {}
      try { sttLiveState.silentGainNode?.disconnect(); } catch (e) {}
      sttLiveState.sourceNode = null;
      sttLiveState.highPassNode = null;
      sttLiveState.lowPassNode = null;
      sttLiveState.processorNode = null;
      sttLiveState.silentGainNode = null;
      sttLiveState.speechBandFilter = null;

      if (sttLiveState.workletBlobUrl) {
        try { URL.revokeObjectURL(sttLiveState.workletBlobUrl); } catch (e) {}
        sttLiveState.workletBlobUrl = null;
      }
      if (sttLiveState.stream) {
        sttLiveState.stream.getTracks().forEach(t => {
          t.onended = null;
          t.stop();
        });
        sttLiveState.stream = null;
      }
      if (sttLiveState.audioContext && sttLiveState.audioContext.state !== 'closed') {
        try { await sttLiveState.audioContext.close(); } catch (e) {}
      }
      sttLiveState.audioContext = null;
      sttLiveState.resampler = null;

      if (isError && reason) {
        sttLiveState.lastStatusNote = 'Microfone interrompido';
        setSttBanner(reason, true);
      } else {
        sttLiveState.lastStatusNote = reason || 'Microfone desligado';
      }
      updateSttMicUiState();
    }

    function clearSttTranscript() {
      sttLiveState.clearEpoch += 1;
      sttLiveState.committedText = '';
      sttLiveState.livePartialText = '';
      sttLiveState.partialUtteranceId = 0;
      sttLiveState.lastCompletedPartialUtteranceId = 0;
      sttLiveState.lastCompletedPartialSamples = 0;
      sttLiveState.isSpeaking = false;
      sttLiveState.onsetStreak = 0;
      sttLiveState.utteranceChunks = [];
      sttLiveState.utteranceSampleCount = 0;
      sttLiveState.speechSampleCount = 0;
      sttLiveState.preRollChunks = [];
      sttLiveState.preRollSamples = 0;
      sttLiveState.lastPartialSentSamples = 0;
      sttLiveState.lastPartialSentAt = 0;
      sttLiveState.lastStatusNote = sttLiveState.enabled ? 'Transcrição limpa. Ouvindo microfone...' : 'Microfone desligado';
      setSttBanner('');
      renderSttTranscriptTextarea();
      updateSttMicUiState();
    }

    function updateProviderGroupsVisibility() {
      const activeSet = new Set([currentProvider]);
      if (currentCharacterProvider && currentCharacterProvider !== 'same') {
        activeSet.add(currentCharacterProvider);
      }
      document.getElementById('groupGemini').style.display = activeSet.has('gemini') ? 'block' : 'none';
      document.getElementById('groupGroq').style.display = activeSet.has('groq') ? 'block' : 'none';
      document.getElementById('groupOllama').style.display = activeSet.has('ollama') ? 'block' : 'none';
      document.getElementById('groupLmstudio').style.display = activeSet.has('lmstudio') ? 'block' : 'none';
      document.getElementById('groupOpenai').style.display = activeSet.has('openai') ? 'block' : 'none';
    }

    function selectProvider(p) {
      currentProvider = p;
      const sel = document.getElementById('providerSelect');
      if (sel) sel.value = p;
      updateProviderGroupsVisibility();
    }

    function selectCharacterProvider(p) {
      currentCharacterProvider = p || 'same';
      const sel = document.getElementById('characterProviderSelect');
      if (sel) sel.value = currentCharacterProvider;
      updateProviderGroupsVisibility();
    }

    function updateKeyStatusHints(data) {
      const pairs = [
        ['geminiKeyStatus', data?.hasGeminiKey || Boolean(data?.geminiKey), data?.geminiKey, 'Google Gemini'],
        ['groqKeyStatus', data?.hasGroqKey || Boolean(data?.groqKey), data?.groqKey, 'Groq'],
        ['openaiKeyStatus', data?.hasOpenaiKey || Boolean(data?.openaiKey), data?.openaiKey, 'OpenAI']
      ];
      for (const [elId, hasKey, masked, label] of pairs) {
        const el = document.getElementById(elId);
        if (!el) continue;
        if (hasKey && masked) {
          el.textContent = 'Chave ' + label + ' salva no servidor (' + masked + '). Deixe como está para manter ou cole outra para substituir.';
          el.style.color = '#34d399';
        } else {
          el.textContent = 'Nenhuma chave ' + label + ' salva no servidor.';
          el.style.color = '#94a3b8';
        }
      }
    }

    async function loadConfig(attempt = 0) {
      if (configRetryTimer) {
        clearTimeout(configRetryTimer);
        configRetryTimer = null;
      }
      try {
        const res = await fetch('/api/config', { cache: 'no-store' });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const data = await res.json();
        configLoaded = true;
        if (data.characterProvider) selectCharacterProvider(data.characterProvider);
        if (data.provider) selectProvider(data.provider);
        if (data.geminiKey) document.getElementById('geminiKey').value = data.geminiKey;
        if (data.geminiModel && document.getElementById('geminiModel')) document.getElementById('geminiModel').value = data.geminiModel;
        if (document.getElementById('sttProvider')) {
          const sttSelect = document.getElementById('sttProvider');
          savedSttProvider = ['local', 'gemini', 'groq', 'openai'].includes(data.sttProvider) ? data.sttProvider : 'local';
          sttSelect.value = savedSttProvider;
        }
        if (data.sttLocalUrl) {
          savedSttLocalUrl = data.sttLocalUrl;
          if (document.getElementById('sttLocalUrl')) document.getElementById('sttLocalUrl').value = data.sttLocalUrl;
        }
        savedSttVoiceIsolation = ['off', 'standard', 'aggressive'].includes(data.sttVoiceIsolation)
          ? data.sttVoiceIsolation
          : 'standard';
        if (document.getElementById('sttVoiceIsolation')) document.getElementById('sttVoiceIsolation').value = savedSttVoiceIsolation;
        if (document.getElementById('sttIsolationQuickSelect')) document.getElementById('sttIsolationQuickSelect').value = savedSttVoiceIsolation;
        updateSttActiveMethodLabel();
        if (data.groqKey) document.getElementById('groqKey').value = data.groqKey;
        if (data.ollamaUrl) document.getElementById('ollamaUrl').value = data.ollamaUrl;
        if (data.ollamaModel) document.getElementById('ollamaModel').value = data.ollamaModel;
        if (data.lmstudioUrl) document.getElementById('lmstudioUrl').value = data.lmstudioUrl;
        if (data.lmstudioModel) document.getElementById('lmstudioModel').value = data.lmstudioModel;
        if (data.llmMaxTokens !== undefined) document.getElementById('llmMaxTokens').value = data.llmMaxTokens;
        if (data.llmTemperature !== undefined) document.getElementById('llmTemperature').value = Number(data.llmTemperature).toFixed(2);
        if (data.llmTimeoutSec !== undefined) document.getElementById('llmTimeoutSec').value = data.llmTimeoutSec;
        const actionSwitches = data.llmActionSwitches || {};
        const actionControlMap = {
          CUT_TREES: 'llmActionCutTrees', GATHER: 'llmActionGather', LOOT_HOUSE: 'llmActionLootHouse',
          FISH: 'llmActionFish', EAT: 'llmActionEat', DRINK: 'llmActionDrink',
          IDLE: 'llmActionIdle', TREAT_INJURIES: 'llmActionTreatInjuries'
        };
        for (const [actionId, elementId] of Object.entries(actionControlMap)) {
          const control = document.getElementById(elementId);
          if (control) control.checked = typeof actionSwitches[actionId] === 'boolean' ? actionSwitches[actionId] : true;
        }
        const npcSocial = data.npcSocial || { enabled: true, minIntervalMinutes: 8, maxIntervalMinutes: 20, chancePerAttempt: 0.35, maxRounds: 3 };
        const socialEnabled = document.getElementById('npcSocialEnabled');
        if (socialEnabled) socialEnabled.checked = npcSocial.enabled !== false;
        if (document.getElementById('npcSocialMinInterval')) document.getElementById('npcSocialMinInterval').value = Number(npcSocial.minIntervalMinutes) || 8;
        if (document.getElementById('npcSocialMaxInterval')) document.getElementById('npcSocialMaxInterval').value = Number(npcSocial.maxIntervalMinutes) || 20;
        if (document.getElementById('npcSocialChance')) document.getElementById('npcSocialChance').value = Math.round((Number(npcSocial.chancePerAttempt) || 0) * 100);
        if (document.getElementById('npcSocialMaxRounds')) document.getElementById('npcSocialMaxRounds').value = Number(npcSocial.maxRounds) || 3;
        await loadLmStudioDevices(data.lmstudioGpu, data.lmstudioGgufPath);
        await loadTtsModels(data.ttsProvider || 'kokoro');
        await loadKokoroDevices(data.kokoroGpu);
        await loadChatterboxDevices(data.chatterboxGpu);
        await loadQwen3Devices(data.qwen3Gpu);
        if (data.openaiKey) document.getElementById('openaiKey').value = data.openaiKey;
        if (data.hfToken && document.getElementById('hfToken')) document.getElementById('hfToken').value = data.hfToken;
        updateKeyStatusHints(data);
        const volEl = document.getElementById('voiceVolume');
        if (volEl && typeof data.voiceVolume === 'number') {
          const pct = Math.round(data.voiceVolume * 100);
          volEl.value = pct;
          const volLbl = document.getElementById('voiceVolumeLabel');
          if (volLbl) volLbl.textContent = pct + '%';
        }
      } catch (e) {
        console.error(e);
        if (attempt < 15) {
          configRetryTimer = setTimeout(() => loadConfig(attempt + 1), 1000);
        }
      }
    }

    async function loadLmStudioDevices(selectedGpu, selectedGguf) {
      try {
        const res = await fetch('/api/lmstudio/devices');
        const data = await res.json();
        const gpuSel = document.getElementById('lmstudioGpu');
        const ggufSel = document.getElementById('lmstudioGguf');
        if (!gpuSel || !ggufSel) return;

        gpuSel.innerHTML = '<option value="app">LM Studio App Padrão (porta 1234)</option>';
        for (const d of (data.devices || [])) {
          const opt = document.createElement('option');
          opt.value = d.id;
          opt.textContent = d.id + ': ' + d.label;
          gpuSel.appendChild(opt);
        }
        gpuSel.value = selectedGpu || data.selectedGpu || 'app';

        ggufSel.innerHTML = '';
        if (!data.models || data.models.length === 0) {
          ggufSel.innerHTML = '<option value="">Nenhum arquivo .gguf encontrado</option>';
        } else {
          for (const m of data.models) {
            const opt = document.createElement('option');
            opt.value = m.path;
            opt.textContent = m.name + ' (' + m.sizeGb + ' GB)';
            ggufSel.appendChild(opt);
          }
          const targetPath = selectedGguf || data.selectedGgufPath;
          if (targetPath) ggufSel.value = targetPath;
        }
      } catch (e) {}
    }

    async function applyLmStudioGpu() {
      const deviceId = document.getElementById('lmstudioGpu').value;
      const modelPath = document.getElementById('lmstudioGguf').value;
      showAlert('Aplicando modelo (' + deviceId + ')... aguarde.', false);
      try {
        const res = await fetch('/api/lmstudio/gpu', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ deviceId, modelPath })
        });
        const data = await res.json();
        if (data.ok) {
          if (data.lmstudioUrl) document.getElementById('lmstudioUrl').value = data.lmstudioUrl;
          showAlert(data.message, false);
        } else {
          showAlert('Erro ao aplicar modelo: ' + (data.error || 'falha desconhecida'), true);
        }
      } catch (e) {
        showAlert('Erro ao aplicar modelo: ' + e.message, true);
      }
    }

    async function loadKokoroDevices(selectedGpu, retryCount = 0) {
      try {
        const res = await fetch('/api/kokoro/devices');
        const data = await res.json();
        const sel = document.getElementById('kokoroGpu');
        if (!sel || !data.ok) return;
        sel.innerHTML = '';
        for (const d of (data.devices || [])) {
          const opt = document.createElement('option');
          opt.value = d.id;
          opt.textContent = d.label;
          sel.appendChild(opt);
        }
        sel.value = selectedGpu || data.selectedGpu || data.activeDevice || 'cpu';
        if (!data.online && retryCount < 6) {
          setTimeout(() => loadKokoroDevices(selectedGpu, retryCount + 1), 2500);
        }
      } catch (e) {}
    }

    async function applyKokoroGpu() {
      const device = document.getElementById('kokoroGpu')?.value || 'cpu';
      showAlert('Alterando GPU do Kokoro-TTS para [' + device + ']...', false);
      try {
        const res = await fetch('/api/kokoro/gpu', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ device })
        });
        const data = await res.json();
        if (data.ok) {
          showAlert(data.message, false);
        } else {
          showAlert('Erro ao alterar GPU do Kokoro: ' + (data.error || 'falha'), true);
        }
      } catch (e) {
        showAlert('Erro ao alterar GPU do Kokoro: ' + e.message, true);
      }
    }

    async function restartServer() {
      const btn = document.getElementById('restartServerBtn');
      if (btn) {
        btn.disabled = true;
        btn.textContent = 'Reiniciando...';
      }
      showAlert('Reiniciando servidor...', false);
      try {
        await fetch('/api/restart', { method: 'POST' });
      } catch (e) {}
      const started = Date.now();
      const poll = async () => {
        if (Date.now() - started > 30000) {
          if (btn) {
            btn.disabled = false;
            btn.innerHTML = '&#8635; Reiniciar Servidor';
          }
          showAlert('Servidor demorou para voltar. Verifique a janela do terminal.', true);
          return;
        }
        try {
          const r = await fetch('/api/config', { cache: 'no-store' });
          if (r.ok && Date.now() - started > 1200) {
            window.location.reload();
            return;
          }
        } catch (e) {}
        setTimeout(poll, 700);
      };
      setTimeout(poll, 1000);
    }

    async function saveConfiguration() {
      if (!configLoaded) {
        await loadConfig();
        if (!configLoaded) {
          showAlert('Aguarde o servidor carregar a configuração atual antes de salvar.', true);
          return;
        }
      }
      const volEl = document.getElementById('voiceVolume');
      const kokoroGpu = document.getElementById('kokoroGpu')?.value || 'cpu';
      const chatterboxGpu = document.getElementById('chatterboxGpu')?.value || 'auto';
      const qwen3Gpu = document.getElementById('qwen3Gpu')?.value || 'auto';
      const ttsProvider = document.getElementById('ttsProviderSelect')?.value || currentTtsProvider || 'kokoro';
      const characterProvider = document.getElementById('characterProviderSelect')?.value || 'same';
      const lmstudioGpu = document.getElementById('lmstudioGpu')?.value || 'app';
      const lmstudioGgufPath = document.getElementById('lmstudioGguf')?.value || '';
      const llmActionSwitches = {
        CUT_TREES: document.getElementById('llmActionCutTrees')?.checked === true,
        GATHER: document.getElementById('llmActionGather')?.checked === true,
        LOOT_HOUSE: document.getElementById('llmActionLootHouse')?.checked === true,
        FISH: document.getElementById('llmActionFish')?.checked === true,
        EAT: document.getElementById('llmActionEat')?.checked === true,
        DRINK: document.getElementById('llmActionDrink')?.checked === true,
        IDLE: document.getElementById('llmActionIdle')?.checked === true,
        TREAT_INJURIES: document.getElementById('llmActionTreatInjuries')?.checked === true
      };
      const payload = {
        provider: currentProvider,
        characterProvider,
        ttsProvider,
        geminiKey: document.getElementById('geminiKey').value.trim(),
        geminiModel: document.getElementById('geminiModel')?.value || 'gemini-2.5-flash-lite',
        sttProvider: document.getElementById('sttProvider')?.value || 'local',
        sttLocalUrl: document.getElementById('sttLocalUrl')?.value.trim() || 'http://127.0.0.1:8000/v1/audio/transcriptions',
        sttVoiceIsolation: document.getElementById('sttVoiceIsolation')?.value || savedSttVoiceIsolation || 'standard',
        groqKey: document.getElementById('groqKey').value.trim(),
        ollamaUrl: document.getElementById('ollamaUrl').value.trim(),
        ollamaModel: document.getElementById('ollamaModel').value.trim(),
        lmstudioUrl: document.getElementById('lmstudioUrl').value.trim(),
        lmstudioModel: document.getElementById('lmstudioModel').value.trim() || 'auto',
        lmstudioGpu,
        lmstudioGgufPath,
        llmMaxTokens: Math.max(128, Math.min(32768, Math.round(Number(document.getElementById('llmMaxTokens')?.value) || 1800))),
        llmTemperature: Math.max(0, Math.min(2, Number(document.getElementById('llmTemperature')?.value ?? 0.8))),
        llmTimeoutSec: Math.max(5, Math.min(600, Math.round(Number(document.getElementById('llmTimeoutSec')?.value) || 60))),
        llmActionSwitches,
        openaiKey: document.getElementById('openaiKey').value.trim(),
        hfToken: document.getElementById('hfToken')?.value.trim() || '',
        kokoroGpu,
        chatterboxGpu,
        qwen3Gpu
      };
      if (volEl) {
        payload.voiceVolume = Math.round(Number(volEl.value || 150)) / 100;
      }

      try {
        const res = await fetch('/api/config', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        const data = await res.json();
        if (res.ok) {
          const npcSocialSettings = {
            enabled: document.getElementById('npcSocialEnabled')?.checked === true,
            minIntervalMinutes: Math.max(1, Math.min(1440, Math.round(Number(document.getElementById('npcSocialMinInterval')?.value) || 8))),
            maxIntervalMinutes: Math.max(1, Math.min(1440, Math.round(Number(document.getElementById('npcSocialMaxInterval')?.value) || 20))),
            chancePerAttempt: Math.max(0, Math.min(1, Number(document.getElementById('npcSocialChance')?.value ?? 35) / 100)),
            maxRounds: Math.max(1, Math.min(4, Math.round(Number(document.getElementById('npcSocialMaxRounds')?.value) || 3)))
          };
          const socialRes = await fetch('/api/npc-social/config', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ settings: npcSocialSettings })
          });
          if (!socialRes.ok) {
            const socialError = await socialRes.json().catch(() => ({}));
            throw new Error(socialError.error || 'Não foi possível salvar as opções de conversa NPC-NPC.');
          }
          savedSttProvider = payload.sttProvider;
          savedSttLocalUrl = payload.sttLocalUrl;
          savedSttVoiceIsolation = payload.sttVoiceIsolation;
          if (document.getElementById('sttIsolationQuickSelect')) {
            document.getElementById('sttIsolationQuickSelect').value = savedSttVoiceIsolation;
          }
          updateSttActiveMethodLabel();
          applyLiveBrowserAudioFilters();
          await loadConfig();
        }
        showAlert(data.message || 'Configuração salva!', false);
        loadVoices(ttsProvider);
      } catch (e) {
        showAlert('Erro ao salvar configuração: ' + e.message, true);
      }
    }

    async function testConnection() {
      showAlert('Gerando frase aleatória de teste com o provedor ativo...', false);
      try {
        const res = await fetch('/api/test', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({})
        });
        const data = await res.json();
        if (data.success) {
          showAlert('Frase gerada: "' + data.result.reply + '"', false);
        } else {
          showAlert('Falha no teste de texto: ' + data.error, true);
        }
      } catch (e) {
        showAlert('Erro ao testar: ' + e.message, true);
      }
    }

    async function testRadioVoice() {
      showAlert('Sintetizando voz juvenil de 12 anos da Clarice + Bip e filtro de Walkie-Talkie... ouça nos alto-falantes!', false);
      try {
        const res = await fetch('/api/test-voice', { method: 'POST' });
        const data = await res.json();
        if (data.success) {
          showAlert('Tocando transmissão de rádio (' + data.voice.durationSec + 's via ' + data.voice.ttsSource + ')!', false);
        } else {
          showAlert('Falha no teste de voz: ' + data.error, true);
        }
      } catch (e) {
        showAlert('Erro no teste de voz: ' + e.message, true);
      }
    }

    function showAlert(msg, isError) {
      for (const id of ['alertBox', 'voiceAlertBox']) {
        const box = document.getElementById(id);
        if (!box) continue;
        box.textContent = msg;
        box.className = 'alert-banner ' + (isError ? 'alert-error' : 'alert-success');
        box.style.display = 'block';
        setTimeout(() => { box.style.display = 'none'; }, 8000);
      }
    }

    let latestLogs = [];
    const renderedLogKeys = new Set();
    let logsInitialized = false;

    function getLogEntryKey(entry) {
      if (entry && entry.id !== undefined && entry.id !== null) return 'id:' + entry.id;
      return 'raw:' + (entry.timestamp || '') + '|' + (entry.type || '') + '|' + (entry.message || '');
    }

    function createLogLineElement(l) {
      const line = document.createElement('div');
      line.className = 'log-line';

      const timeSpan = document.createElement('span');
      timeSpan.className = 'log-time';
      timeSpan.textContent = '[' + (l.timestamp || '') + ']';

      const typeSpan = document.createElement('span');
      const safeType = String(l.type || 'INFO').replace(/[^A-Za-z0-9_-]/g, '');
      typeSpan.className = 'log-type type-' + safeType;
      typeSpan.textContent = String(l.type || 'INFO');

      line.appendChild(timeSpan);
      line.appendChild(document.createTextNode(' '));
      line.appendChild(typeSpan);
      line.appendChild(document.createTextNode(' ' + String(l.message ?? '')));
      return line;
    }

    function hasActiveLogSelection(container) {
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed || !sel.rangeCount) return false;
      const range = sel.getRangeAt(0);
      return container.contains(range.commonAncestorContainer) ||
        container.contains(sel.anchorNode) ||
        container.contains(sel.focusNode);
    }

    async function pollLogs() {
      try {
        const res = await fetch('/api/logs');
        const logs = await res.json();
        if (!Array.isArray(logs)) return;
        latestLogs = logs;

        const container = document.getElementById('logContainer');
        if (!container || logs.length === 0) return;

        // Não reescreve nem altera o DOM enquanto o usuário está selecionando texto
        if (logsInitialized && hasActiveLogSelection(container)) return;

        if (!logsInitialized) {
          const ordered = [...logs].reverse();
          const frag = document.createDocumentFragment();
          for (const l of ordered) {
            const key = getLogEntryKey(l);
            renderedLogKeys.add(key);
            frag.appendChild(createLogLineElement(l));
          }
          container.innerHTML = '';
          container.appendChild(frag);
          container.scrollTop = container.scrollHeight;
          logsInitialized = true;
          return;
        }

        // Coleta apenas logs novos (a API retorna do mais novo para o mais antigo)
        const newEntries = [];
        for (const l of logs) {
          const key = getLogEntryKey(l);
          if (renderedLogKeys.has(key)) break;
          renderedLogKeys.add(key);
          newEntries.push(l);
        }
        if (newEntries.length === 0) return;

        // Mantém auto-scroll somente se o usuário já estiver perto do final
        const wasNearBottom = (container.scrollHeight - container.scrollTop - container.clientHeight) < 60;

        // Insere em ordem cronológica (de cima para baixo, igual à CLI)
        newEntries.reverse();
        const frag = document.createDocumentFragment();
        for (const l of newEntries) {
          frag.appendChild(createLogLineElement(l));
        }
        container.appendChild(frag);

        if (wasNearBottom) {
          container.scrollTop = container.scrollHeight;
        }
      } catch (e) {}
    }

    async function copyAllLogs() {
      const btn = document.getElementById('copyLogsBtn');
      const text = [...latestLogs]
        .reverse()
        .map(l => `[${l.timestamp || ''}] [${l.type || 'INFO'}] ${l.message ?? ''}`)
        .join('\n');

      if (!text) {
        showAlert('Nenhum log para copiar ainda.', true);
        return;
      }

      let copied = false;
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          await navigator.clipboard.writeText(text);
          copied = true;
        }
      } catch (e) {}

      if (!copied) {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.left = '-9999px';
        document.body.appendChild(ta);
        ta.select();
        try {
          copied = document.execCommand('copy');
        } catch (e) {
          copied = false;
        }
        document.body.removeChild(ta);
      }

      if (copied) {
        if (btn) {
          const original = btn.dataset.originalLabel || btn.textContent;
          btn.dataset.originalLabel = original;
          btn.textContent = 'Copiado!';
          setTimeout(() => { btn.textContent = original; }, 2000);
        }
      } else {
        showAlert('Não foi possível copiar os logs para a área de transferência.', true);
      }
    }

    function formatKokoroVoiceLabel(v) {
      const prefixMap = {
        pf: "PT-BR Fem", pm: "PT-BR Masc",
        af: "EN-US Fem", am: "EN-US Masc",
        bf: "EN-UK Fem", bm: "EN-UK Masc",
        ef: "ES Fem", em: "ES Masc",
        ff: "FR Fem", hf: "HI Fem", hm: "HI Masc",
        if: "IT Fem", im: "IT Masc",
        jf: "JA Fem", jm: "JA Masc",
        zf: "ZH Fem", zm: "ZH Masc"
      };
      const p = v.slice(0, 2);
      const tag = prefixMap[p] || p.toUpperCase();
      return v + " (" + tag + ")";
    }

    const TTS_LANGUAGE_LABELS = {
      'pt-br': 'Português (pt-br)',
      'pt': 'Português (pt)',
      'en-us': 'Inglês US (en-us)',
      'en-gb': 'Inglês UK (en-gb)',
      'es': 'Espanhol (es)',
      'fr': 'Francês (fr)',
      'fr-fr': 'Francês (fr-fr)',
      'de': 'Alemão (de)',
      'it': 'Italiano (it)',
      'ja': 'Japonês (ja)',
      'ko': 'Coreano (ko)',
      'ru': 'Russo (ru)',
      'zh': 'Chinês (zh)',
      'hi': 'Hindi (hi)'
    };

    function formatTtsLanguageLabel(code) {
      const norm = String(code || '').trim().toLowerCase();
      return TTS_LANGUAGE_LABELS[norm] || norm;
    }

    function setSelectValueIfSupported(sel, preferred, fallback) {
      if (!sel || !sel.options || sel.options.length === 0) return;
      const options = Array.from(sel.options).map(o => o.value);
      const normPref = String(preferred || '').trim().toLowerCase();
      if (normPref && options.includes(normPref)) {
        sel.value = normPref;
      } else if (fallback && options.includes(fallback)) {
        sel.value = fallback;
      } else {
        sel.value = options[0];
      }
    }

    let voiceCatalog = { voices: [], languages: ['pt-br'], provider: 'kokoro' };
    let loadVoicesSeq = 0;

    async function loadVoices(providerOverride) {
      const reqSeq = ++loadVoicesSeq;
      try {
        const targetProvider = String(providerOverride || currentTtsProvider || '').toLowerCase();
        const qs = targetProvider ? ('?provider=' + encodeURIComponent(targetProvider)) : '';
        const res = await fetch('/api/voices' + qs);
        const data = await res.json();
        if (reqSeq !== loadVoicesSeq || !data.ok) return;
        const providerId = data.activeProvider || targetProvider;
        const neuttsLabels = {
          beatriz: 'beatriz (PT-BR Fem)', rafael: 'rafael (PT-BR Masc)',
          amelia: 'amelia (EN Fem)', oscar: 'oscar (EN Masc)',
          lucia: 'lucia (ES Fem)', carmen: 'carmen (ES Fem)', diego: 'diego (ES Masc)',
          camille: 'camille (FR Fem)', chloe: 'chloe (FR Fem)', louis: 'louis (FR Masc)',
          lena: 'lena (DE Fem)', jonas: 'jonas (DE Masc)', felix: 'felix (DE Masc)',
          giulia: 'giulia (IT Fem)', marco: 'marco (IT Masc)',
          haruka: 'haruka (JA Fem)', kenji: 'kenji (JA Masc)',
          minji: 'minji (KO Fem)', junho: 'junho (KO Masc)',
          mei: 'mei (ZH Fem)', wei: 'wei (ZH Masc)', hao: 'hao (ZH Masc)'
        };
        const voices = Array.isArray(data.voices) ? data.voices.map(String) : [];
        voices.sort((a, b) => {
          if (providerId === 'neutts-mini') {
            const aPt = (a === 'beatriz' || a === 'rafael') ? 0 : 1;
            const bPt = (b === 'beatriz' || b === 'rafael') ? 0 : 1;
            return aPt - bPt || a.localeCompare(b);
          }
          const aPt = a.startsWith('p') ? 0 : 1;
          const bPt = b.startsWith('p') ? 0 : 1;
          return aPt - bPt || a.localeCompare(b);
        });
        const useKokoroFmt = ['kokoro', 'chatterbox-turbo', 'qwen3-tts'].includes(providerId);
        voiceCatalog = {
          voices: voices.map(id => ({
            id,
            label: providerId === 'neutts-mini' ? (neuttsLabels[id] || id) : (useKokoroFmt ? formatKokoroVoiceLabel(id) : id)
          })),
          languages: (Array.isArray(data.languages) && data.languages.length > 0)
            ? [...new Set(data.languages.map(l => String(l).trim().toLowerCase()).filter(Boolean))]
            : ['pt-br'],
          provider: providerId
        };
        if (selectedGenCharId) renderSelectedCharacter();
      } catch (e) {}
    }

    let generatedChars = [];
    let selectedGenCharId = null;
    let currentDraftMeta = null;
    let npcPromptPreviewTimer = null;

    function getDraftFullnameSeed() {
      const el = document.getElementById('npcNameInput');
      if (!el || el.dataset.autoGenerated === 'true') return '';
      return el.value.trim();
    }

    function onNpcNameInput() {
      const el = document.getElementById('npcNameInput');
      if (el) delete el.dataset.autoGenerated;
      clearTimeout(npcPromptPreviewTimer);
      npcPromptPreviewTimer = setTimeout(() => {
        refreshNpcPromptPreview();
      }, 220);
    }

    function getDraftDescriptionSeed() {
      const el = document.getElementById('npcDescInput');
      if (!el || el.dataset.autoGenerated === 'true') return '';
      return el.value.trim();
    }

    function onNpcDescInput() {
      const el = document.getElementById('npcDescInput');
      if (el) delete el.dataset.autoGenerated;
      clearTimeout(npcPromptPreviewTimer);
      npcPromptPreviewTimer = setTimeout(() => {
        refreshNpcPromptPreview();
      }, 220);
    }

    async function refreshNpcPromptPreview() {
      const box = document.getElementById('npcPromptPreview');
      if (!box) return;
      const city = document.getElementById('genCity')?.value || 'random';
      const gender = document.getElementById('genGender')?.value || 'random';
      const ageRange = document.getElementById('genAgeRange')?.value || 'random';
      const profession = document.getElementById('genProfession')?.value || 'random';
      const fullname = getDraftFullnameSeed();
      const description = getDraftDescriptionSeed();
      const fixedLocation = (pzMapMarker && currentDraftMeta?.spawnLocation && currentDraftMeta.spawnLocation.x === pzMapMarker.x && currentDraftMeta.spawnLocation.y === pzMapMarker.y)
        ? currentDraftMeta.spawnLocation
        : null;
      try {
        const res = await fetch('/api/characters/preview-prompt', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ city, gender, ageRange, profession, fullname, description, z: pzMapZ, fixedLocation })
        });
        const data = await res.json();
        if (data.ok && data.fullPrompt) {
          box.value = data.fullPrompt;
        }
      } catch (e) {}
    }

    async function generateDraftNpc() {
      const btn = document.getElementById('btnRandomNpc');
      const city = document.getElementById('genCity')?.value || 'random';
      const gender = document.getElementById('genGender')?.value || 'random';
      const ageRange = document.getElementById('genAgeRange')?.value || 'random';
      const profession = document.getElementById('genProfession')?.value || 'random';
      const fullname = getDraftFullnameSeed();
      const hadUserName = Boolean(fullname);
      const description = getDraftDescriptionSeed();
      if (btn) { btn.disabled = true; btn.textContent = 'Gerando...'; }
      const thinking = document.getElementById('genThinkingEnabled')?.checked === true;
      showAlert(description
        ? 'Gerando personagem com base na sua descrição usando a IA...'
        : 'Gerando personagem aleatório + background com a IA...', false);
      try {
        const res = await fetch('/api/characters/generate-draft', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ city, gender, ageRange, profession, fullname, description, z: pzMapZ, thinking })
        });
        const data = await res.json();
        if (!data.ok || !data.character) {
          showAlert('Erro ao gerar rascunho: ' + (data.error || 'falha'), true);
          return;
        }
        const c = data.character;
        currentDraftMeta = c;
        if (c.promptSent) {
          const pBox = document.getElementById('npcPromptPreview');
          if (pBox) pBox.value = c.promptSent;
        }
        const nameEl = document.getElementById('npcNameInput');
        if (nameEl) {
          nameEl.value = c.fullname || '';
          if (hadUserName) delete nameEl.dataset.autoGenerated;
          else nameEl.dataset.autoGenerated = 'true';
        }
        const descEl = document.getElementById('npcDescInput');
        if (descEl) {
          descEl.value = c.llmJson
            ? JSON.stringify(c.llmJson, null, 2)
            : (c.personality?.backstory || '');
          descEl.dataset.autoGenerated = 'true';
        }
        if (c.spawnLocation && Number.isFinite(c.spawnLocation.x)) {
          setMapMarker(c.spawnLocation.x, c.spawnLocation.y, false, c.spawnLocation.z ?? 0);
          focusMapOn(c.spawnLocation.x, c.spawnLocation.y, 2.4);
        }
        showAlert('Rascunho gerado: ' + c.fullname + '! Salve o NPC para testar e ajustar a voz nas opções da conversa.', false);
      } catch (e) {
        showAlert('Erro ao gerar rascunho: ' + e.message, true);
      } finally {
        if (btn) { btn.disabled = false; btn.textContent = 'Aleatório'; }
      }
    }

    async function saveCurrentNpcToList() {
      const name = document.getElementById('npcNameInput')?.value.trim();
      if (!name) {
        showAlert('Digite um Nome para salvar o personagem na lista!', true);
        return;
      }
      const base = currentDraftMeta || {};
      const payload = {
        ...base,
        fullname: name,
        description: document.getElementById('npcDescInput')?.value.trim() || '',
        greeting: base.greeting || '',
        kokoroVoice: base.kokoroVoice || 'pf_dora',
        lang: base.lang || 'pt-br',
        pitchFactor: Number(base.pitchFactor) || 1.0,
        speed: Number(base.speed) || 1.0
      };
      try {
        const res = await fetch('/api/characters/save', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        const data = await res.json();
        if (data.ok) {
          generatedChars = data.characters || generatedChars;
          selectedGenCharId = data.character.id;
          currentDraftMeta = data.character;
          renderCharacterList();
          renderSelectedCharacter();
          showAlert('NPC "' + data.character.fullname + '" salvo na lista!', false);
        } else {
          showAlert('Erro ao salvar: ' + (data.error || 'falha'), true);
        }
      } catch (e) {
        showAlert('Erro ao salvar: ' + e.message, true);
      }
    }

    function escHtml(s) {
      return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    }

    async function loadCharacters() {
      try {
        const res = await fetch('/api/characters');
        const data = await res.json();
        if (!data.ok) return;
        generatedChars = data.characters || [];
        if (!selectedGenCharId && generatedChars.length > 0) {
          selectedGenCharId = generatedChars[0].id;
        }
        renderCharacterList();
        renderSelectedCharacter();
        if (selectedGenCharId) loadCharacterMemory(selectedGenCharId);
      } catch (e) {}
    }

    function renderCharacterList() {
      const box = document.getElementById('genList');
      const countEl = document.getElementById('genCountLabel');
      if (countEl) countEl.textContent = String(generatedChars.length);
      if (!box) return;
      if (generatedChars.length === 0) {
        box.innerHTML = '<div style="font-size:0.84rem; color:var(--text-muted);">Nenhum NPC gerado ainda.</div>';
        return;
      }
      box.innerHTML = generatedChars.map(c => {
        const active = c.id === selectedGenCharId;
        return '<div onclick="selectGeneratedChar(\'' + c.id + '\')" style="cursor:pointer; padding:8px 10px; border-radius:8px; border:1px solid ' + (active ? 'var(--primary)' : 'rgba(255,255,255,0.08)') + '; background:' + (active ? 'rgba(56,189,248,0.12)' : 'rgba(15,23,42,0.55)') + ';">'
          + '<div style="font-weight:600; font-size:0.88rem;">' + escHtml(c.fullname) + ' (' + c.age + 'a)</div>'
          + '<div style="font-size:0.76rem; color:var(--text-muted);">' + escHtml(c.profession) + ' · ' + escHtml(c.kokoroVoice) + '</div>'
          + '</div>';
      }).join('');
    }

    function selectGeneratedChar(id) {
      if (micEnabled && id !== selectedGenCharId) toggleNpcMic();
      selectedGenCharId = id;
      renderCharacterList();
      renderSelectedCharacter();
      loadCharacterMemory(id);
      const c = generatedChars.find(x => x.id === id);
      if (c && c.spawnLocation && Number.isFinite(c.spawnLocation.x)) {
        setMapMarker(c.spawnLocation.x, c.spawnLocation.y, false, c.spawnLocation.z ?? 0);
        focusMapOn(c.spawnLocation.x, c.spawnLocation.y, 0.75);
      }
    }

    const NPC_TRUST_LEVELS = [
      { level: 1, enumName: 'INIMIGO_MORTAL', color: '#991b1b', answersCalls: false },
      { level: 2, enumName: 'ODIO', color: '#b91c1c', answersCalls: false },
      { level: 3, enumName: 'HOSTIL', color: '#dc2626', answersCalls: false },
      { level: 4, enumName: 'AGRESSIVO', color: '#ef4444', answersCalls: false },
      { level: 5, enumName: 'AMEACADOR', color: '#f97316', answersCalls: false },
      { level: 6, enumName: 'RESSENTIDO', color: '#fb923c', answersCalls: false },
      { level: 7, enumName: 'DESCONFIADO', color: '#f59e0b', answersCalls: false },
      { level: 8, enumName: 'CETICO', color: '#eab308', answersCalls: false },
      { level: 9, enumName: 'CAUTELOSO', color: '#d4d4aa', answersCalls: false },
      { level: 10, enumName: 'DISTANTE', color: '#a3a3a3', answersCalls: false },
      { level: 11, enumName: 'NEUTRO', color: '#94a3b8', answersCalls: false },
      { level: 12, enumName: 'RECEPTIVO', color: '#7dd3fc', answersCalls: true },
      { level: 13, enumName: 'CORDIAL', color: '#38bdf8', answersCalls: true },
      { level: 14, enumName: 'COOPERATIVO', color: '#22d3ee', answersCalls: true },
      { level: 15, enumName: 'AMIGAVEL', color: '#2dd4bf', answersCalls: true },
      { level: 16, enumName: 'PARCEIRO', color: '#34d399', answersCalls: true },
      { level: 17, enumName: 'ALIADO', color: '#10b981', answersCalls: true },
      { level: 18, enumName: 'LEAL', color: '#22c55e', answersCalls: true },
      { level: 19, enumName: 'PROTETOR', color: '#4ade80', answersCalls: true },
      { level: 20, enumName: 'FAMILIA', color: '#86efac', answersCalls: true }
    ];

    function getNpcTrustInfo(val) {
      let num = Number(val);
      if (!Number.isFinite(num)) num = 0.5;
      if (num > 2) num = num / 100;
      const score = Math.round(Math.max(0, Math.min(1, num)) * 100) / 100;
      const level = Math.min(20, Math.floor(score * 20) + 1);
      const entry = NPC_TRUST_LEVELS[level - 1] || NPC_TRUST_LEVELS[10];
      return { ...entry, score };
    }

    function onNpcTrustInput(val) {
      const info = getNpcTrustInfo(val);
      const c = generatedChars.find(x => x.id === selectedGenCharId);
      if (c) c.trust = info.score;
      const lbl = document.getElementById('npcTrustLabel');
      const slider = document.getElementById('npcTrustSlider');
      if (lbl) {
        lbl.style.color = info.color;
        lbl.innerHTML = 'Confiança: <strong>' + info.score.toFixed(2) + '</strong> — Nível ' + info.level + '/20 (<strong>' + info.enumName + '</strong>) &bull; ' + (info.answersCalls ? 'Atende chamados' : 'Recusa chamados');
      }
      if (slider) slider.style.accentColor = info.color;
    }

    async function saveNpcTrust(val) {
      const c = generatedChars.find(x => x.id === selectedGenCharId);
      if (!c) return;
      const info = getNpcTrustInfo(val);
      c.trust = info.score;
      try {
        await fetch('/api/characters/trust', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ characterId: c.id, trust: info.score })
        });
      } catch (e) {}
    }

    const NPC_FRIENDSHIP_LEVELS = [
      { level: 1, enumName: 'INIMIGO_DETESTADO', color: '#991b1b' },
      { level: 2, enumName: 'DESPREZO', color: '#b91c1c' },
      { level: 3, enumName: 'ANTIPATIA', color: '#dc2626' },
      { level: 4, enumName: 'IRRITADO', color: '#ef4444' },
      { level: 5, enumName: 'DESAGRADAVEL', color: '#f97316' },
      { level: 6, enumName: 'CHATEADO', color: '#fb923c' },
      { level: 7, enumName: 'INCOMODADO', color: '#f59e0b' },
      { level: 8, enumName: 'FRIO', color: '#eab308' },
      { level: 9, enumName: 'INDIFERENTE', color: '#d4d4aa' },
      { level: 10, enumName: 'DISTANTE_SOCIAL', color: '#a3a3a3' },
      { level: 11, enumName: 'NEUTRO', color: '#94a3b8' },
      { level: 12, enumName: 'EDUCADO', color: '#93c5fd' },
      { level: 13, enumName: 'SIMPATICO', color: '#60a5fa' },
      { level: 14, enumName: 'COLEGA', color: '#38bdf8' },
      { level: 15, enumName: 'AMIGAVEL', color: '#22d3ee' },
      { level: 16, enumName: 'BOM_AMIGO', color: '#2dd4bf' },
      { level: 17, enumName: 'AMIGO_PROXIMO', color: '#34d399' },
      { level: 18, enumName: 'CONFIDENTE', color: '#10b981' },
      { level: 19, enumName: 'IRMAO_DE_ALMA', color: '#22c55e' },
      { level: 20, enumName: 'MELHOR_AMIGO', color: '#86efac' }
    ];

    function getNpcFriendshipInfo(val) {
      let num = Number(val);
      if (!Number.isFinite(num)) num = 0.5;
      if (num > 2) num = num / 100;
      const score = Math.round(Math.max(0, Math.min(1, num)) * 100) / 100;
      const level = Math.min(20, Math.floor(score * 20) + 1);
      const entry = NPC_FRIENDSHIP_LEVELS[level - 1] || NPC_FRIENDSHIP_LEVELS[10];
      return { ...entry, score };
    }

    function onNpcFriendshipInput(val) {
      const info = getNpcFriendshipInfo(val);
      const c = generatedChars.find(x => x.id === selectedGenCharId);
      if (c) c.friendship = info.score;
      const lbl = document.getElementById('npcFriendshipLabel');
      const slider = document.getElementById('npcFriendshipSlider');
      if (lbl) {
        lbl.style.color = info.color;
        lbl.innerHTML = 'Amizade: <strong>' + info.score.toFixed(2) + '</strong> — Nível ' + info.level + '/20 (<strong>' + info.enumName + '</strong>)';
      }
      if (slider) slider.style.accentColor = info.color;
    }

    async function saveNpcFriendship(val) {
      const c = generatedChars.find(x => x.id === selectedGenCharId);
      if (!c) return;
      const info = getNpcFriendshipInfo(val);
      c.friendship = info.score;
      try {
        await fetch('/api/characters/friendship', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ characterId: c.id, friendship: info.score })
        });
      } catch (e) {}
    }

    const NPC_ROMANCE_LEVELS = [
      { level: 1, enumName: 'DESCONHECIDO', label: 'Desconhecido', color: '#94a3b8' },
      { level: 2, enumName: 'CONHECIDO', label: 'Conhecido', color: '#a1a1aa' },
      { level: 3, enumName: 'SIMPATIA', label: 'Simpatia', color: '#f9a8d4' },
      { level: 4, enumName: 'CURIOSIDADE', label: 'Curiosidade', color: '#f472b6' },
      { level: 5, enumName: 'FLERTE_LEVE', label: 'Flerte Leve', color: '#ec4899' },
      { level: 6, enumName: 'INTERESSE_ROMANTICO', label: 'Interesse Romântico', color: '#db2777' },
      { level: 7, enumName: 'ATRACAO', label: 'Atração', color: '#e11d48' },
      { level: 8, enumName: 'ENAMORADO', label: 'Enamorado', color: '#fb7185' },
      { level: 9, enumName: 'APAIXONADO', label: 'Apaixonado', color: '#f43f5e' },
      { level: 10, enumName: 'PAIXAO_PROFUNDA', label: 'Paixão Profunda', color: '#fda4af' }
    ];

    function getNpcRomanceInfo(val) {
      let num = Number(val);
      if (!Number.isFinite(num)) num = 0;
      if (num > 2) num = num / 100;
      const score = Math.round(Math.max(0, Math.min(1, num)) * 100) / 100;
      const level = Math.min(10, Math.floor(score * 10) + 1);
      const entry = NPC_ROMANCE_LEVELS[level - 1] || NPC_ROMANCE_LEVELS[0];
      return { ...entry, score };
    }

    function onNpcRomanceInput(val) {
      const info = getNpcRomanceInfo(val);
      const c = generatedChars.find(x => x.id === selectedGenCharId);
      if (c) c.romance = info.score;
      const lbl = document.getElementById('npcRomanceLabel');
      const slider = document.getElementById('npcRomanceSlider');
      if (lbl) {
        lbl.style.color = info.color;
        lbl.innerHTML = 'Romance: <strong>' + info.score.toFixed(2) + '</strong> — Nível ' + info.level + '/10 (<strong>' + info.enumName + '</strong>)';
      }
      if (slider) slider.style.accentColor = info.color;
    }

    async function saveNpcRomance(val) {
      const c = generatedChars.find(x => x.id === selectedGenCharId);
      if (!c) return;
      const info = getNpcRomanceInfo(val);
      c.romance = info.score;
      try {
        await fetch('/api/characters/romance', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ characterId: c.id, romance: info.score })
        });
      } catch (e) {}
    }

    function renderSelectedCharacter() {
      const box = document.getElementById('genDetailBox');
      if (!box) return;
      const c = generatedChars.find(x => x.id === selectedGenCharId);
      if (!c) {
        box.innerHTML = '<div style="color:var(--text-muted); font-size:0.9rem;">Clique em <strong>Gerar Novo NPC</strong> para criar um personagem completo com a IA conectada.</div>';
        return;
      }
      const trustInfo = getNpcTrustInfo(c.trust);
      c.trust = trustInfo.score;
      const friendshipInfo = getNpcFriendshipInfo(c.friendship);
      c.friendship = friendshipInfo.score;
      const friendshipSliderHtml =
        '<div style="background:rgba(15,23,42,0.55); border:1px solid rgba(56,189,248,0.16); border-radius:8px; padding:8px 10px; margin-bottom:10px;">'
        + '<div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:5px;">'
        + '<span id="npcFriendshipLabel" style="font-size:0.8rem; color:' + friendshipInfo.color + ';">Amizade: <strong>' + friendshipInfo.score.toFixed(2) + '</strong> — Nível ' + friendshipInfo.level + '/20 (<strong>' + friendshipInfo.enumName + '</strong>)</span>'
        + '<span style="font-size:0.72rem; color:#64748b;">Detestado (0.00) · Neutro (0.50) · Melhor Amigo (1.00)</span>'
        + '</div>'
        + '<input type="range" id="npcFriendshipSlider" min="0" max="1" step="0.01" value="' + friendshipInfo.score.toFixed(2) + '" oninput="onNpcFriendshipInput(this.value)" onchange="saveNpcFriendship(this.value)" style="width:100%; cursor:pointer; accent-color:' + friendshipInfo.color + ';" />'
        + '</div>';
      const isAdult = (Number(c.age) || 0) >= 18;
      const romanceInfo = getNpcRomanceInfo(c.romance);
      c.romance = isAdult ? romanceInfo.score : 0;
      const romanceSliderHtml = isAdult
        ? '<div style="background:rgba(15,23,42,0.55); border:1px solid rgba(244,114,182,0.18); border-radius:8px; padding:8px 10px; margin-bottom:10px;">'
          + '<div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:5px;">'
          + '<span id="npcRomanceLabel" style="font-size:0.8rem; color:' + romanceInfo.color + ';">Romance: <strong>' + romanceInfo.score.toFixed(2) + '</strong> — Nível ' + romanceInfo.level + '/10 (<strong>' + romanceInfo.enumName + '</strong>)</span>'
          + '<span style="font-size:0.72rem; color:#64748b;">Desconhecido (0.00) · Paixão Profunda (1.00)</span>'
          + '</div>'
          + '<input type="range" id="npcRomanceSlider" min="0" max="1" step="0.01" value="' + romanceInfo.score.toFixed(2) + '" oninput="onNpcRomanceInput(this.value)" onchange="saveNpcRomance(this.value)" style="width:100%; cursor:pointer; accent-color:' + romanceInfo.color + ';" />'
          + '</div>'
        : '';
      const loc = c.spawnLocation || null;
      const locHtml = loc
        ? '<div style="font-size:0.82rem; color:#fbbf24; margin-bottom:6px;"><strong>Residência (Build 42):</strong> ' + escHtml(loc.town) + ' — ' + escHtml(loc.street) + ' (X=' + loc.x + ', Y=' + loc.y + ', Z=' + (loc.z || 0) + ') <a href="https://projectzomboidmap.com/?x=' + loc.x + '&y=' + loc.y + '&z=0" target="_blank" style="color:#38bdf8; text-decoration:underline; margin-left:6px;">Ver no Mapa</a></div>'
        : '';
      const rels = Array.isArray(c.relationships) && c.relationships.length > 0
        ? '<div style="font-size:0.82rem; color:#c084fc; margin-bottom:6px;"><strong>Relações:</strong> ' + c.relationships.map(r => escHtml(r.targetName || 'Sobrevivente') + ' (' + escHtml(r.relation) + ')').join(' · ') + '</div>'
        : '';
      box.innerHTML =
        '<div style="display:flex; justify-content:space-between; align-items:flex-start; gap:10px; margin-bottom:10px;">'
        + '<div><div class="npc-name-header-row">'
        + '<span id="npcDetailNameSlot"><span id="npcDetailNameText">' + escHtml(c.fullname) + '</span></span>'
        + '<button type="button" id="btnNpcNameEditToggle" class="npc-name-icon-btn" data-editing="false" onclick="toggleNpcFieldEdit(\'name\')" title="Editar nome" aria-label="Editar nome">'
        + '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>'
        + '</button>'
        + '<span>·</span>'
        + '<span id="npcDetailAgeSlot"><span id="npcDetailAgeText">' + c.age + ' anos</span></span>'
        + '<button type="button" id="btnNpcAgeEditToggle" class="npc-name-icon-btn" data-editing="false" onclick="toggleNpcFieldEdit(\'age\')" title="Editar idade" aria-label="Editar idade">'
        + '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>'
        + '</button>'
        + '<span>·</span>'
        + '<span id="npcDetailGenderSlot"><span id="npcDetailGenderText">(' + (c.gender === 'female' ? 'Fem' : 'Masc') + ')</span></span>'
        + '<button type="button" id="btnNpcGenderEditToggle" class="npc-name-icon-btn" data-editing="false" onclick="toggleNpcFieldEdit(\'gender\')" title="Editar sexo" aria-label="Editar sexo">'
        + '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>'
        + '</button>'
        + '</div>'
        + '<div style="font-size:0.84rem; color:#38bdf8;">' + escHtml(c.profession) + (c.personality?.trait ? ' — ' + escHtml(c.personality.trait) : '') + '</div></div>'
        + '<div style="display:flex; gap:6px;">'
        + '<button type="button" class="btn btn-secondary" style="padding:6px 10px; font-size:0.8rem;" onclick="speakGeneratedGreeting()">Testar voz atual</button>'
        + '<button type="button" class="btn btn-secondary" style="padding:6px 10px; font-size:0.8rem; color:#f87171;" onclick="deleteGeneratedNpc(\'' + c.id + '\')">Excluir</button>'
        + '</div></div>'
        + locHtml
        + '<div style="font-size:0.86rem; line-height:1.45; margin-bottom:8px;">'
        + '<div style="display:flex; align-items:center; gap:6px; margin-bottom:4px;">'
        + '<strong>Backstory:</strong>'
        + '<button type="button" id="btnNpcBackstoryEditToggle" class="npc-name-icon-btn" data-editing="false" onclick="toggleNpcFieldEdit(\'backstory\')" title="Editar backstory" aria-label="Editar backstory">'
        + NPC_PENCIL_ICON_SVG
        + '</button>'
        + '</div>'
        + '<div id="npcDetailBackstorySlot"><span id="npcDetailBackstoryText" style="white-space:pre-wrap;">' + escHtml(c.personality?.backstory || '') + '</span></div>'
        + '</div>'
        + rels
        + (c.greeting ? '<div style="font-size:0.85rem; background:rgba(0,0,0,0.28); padding:8px 10px; border-radius:8px; margin-bottom:10px; font-style:italic;">"' + escHtml(c.greeting) + '"</div>' : '')
        + buildConversationVoiceOptionsHtml(c)
        + '<details style="margin:10px 0; background:rgba(15,23,42,0.62); border:1px solid rgba(56,189,248,0.2); border-radius:8px; padding:8px 10px;">'
        + '<summary style="cursor:pointer; font-size:0.82rem; color:#7dd3fc; user-select:none;">Relacionamento (Confiança, Amizade' + (isAdult ? ', Romance' : '') + ')</summary>'
        + '<div style="margin-top:10px;">'
        + '<div style="background:rgba(15,23,42,0.55); border:1px solid rgba(255,255,255,0.08); border-radius:8px; padding:8px 10px; margin-bottom:10px;">'
        + '<div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:5px;">'
        + '<span id="npcTrustLabel" style="font-size:0.8rem; color:' + trustInfo.color + ';">Confiança: <strong>' + trustInfo.score.toFixed(2) + '</strong> — Nível ' + trustInfo.level + '/20 (<strong>' + trustInfo.enumName + '</strong>) &bull; ' + (trustInfo.answersCalls ? 'Atende chamados' : 'Recusa chamados') + '</span>'
        + '<span style="font-size:0.72rem; color:#64748b;">Negativo (0.00) · Neutro (0.50) · Família (1.00)</span>'
        + '</div>'
        + '<input type="range" id="npcTrustSlider" min="0" max="1" step="0.01" value="' + trustInfo.score.toFixed(2) + '" oninput="onNpcTrustInput(this.value)" onchange="saveNpcTrust(this.value)" style="width:100%; cursor:pointer; accent-color:' + trustInfo.color + ';" />'
        + '</div>'
        + friendshipSliderHtml
        + romanceSliderHtml
        + '</div>'
        + '</details>'
        + '<div class="npc-voice-controls">'
        + '<button type="button" id="btnNpcMicToggle" class="npc-mic-toggle" aria-label="Ativar microfone" aria-pressed="' + (micEnabled ? 'true' : 'false') + '" title="Ativar microfone" onclick="toggleNpcMic()">'
        + '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 14a3 3 0 0 0 3-3V5a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3Z"/><path d="M19 11a7 7 0 0 1-14 0M12 18v4m-4 0h8"/></svg>'
        + '</button>'
        + '<button type="button" id="btnNpcTtsToggle" title="Ativar/Desativar fala do TTS" aria-label="Ativar ou desativar resposta falada" onclick="toggleNpcTts()" style="position:absolute; right:0; top:50%; transform:translateY(-50%); width:40px; height:38px; border-radius:8px; cursor:pointer; font-size:18px; display:flex; align-items:center; justify-content:center; border:1px solid ' + (npcTtsEnabled ? '#34d399' : 'rgba(255,255,255,0.18)') + '; background:' + (npcTtsEnabled ? 'rgba(52,211,153,0.2)' : 'rgba(15,23,42,0.75)') + '; color:' + (npcTtsEnabled ? '#6ee7b7' : '#94a3b8') + ';">&#127911;</button>'
        + '</div>'
        + '<div id="npcMicStatus" class="npc-mic-status">Microfone desligado. Ative para conversar por voz; a fala é enviada após 2 segundos de silêncio.</div>'
        + '<div id="genChatReply" style="margin-top:8px; font-size:0.86rem; color:#e2e8f0; max-height:180px; overflow-y:auto;"></div>'
        + '<div id="npcMemoryBox" style="margin-top:10px; background:rgba(15,23,42,0.55); border:1px solid rgba(56,189,248,0.16); border-radius:8px; padding:8px 10px;">'
        + '<div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:4px;">'
        + '<span style="font-size:0.78rem; color:#38bdf8; font-weight:600;">Memória de Longo Prazo (persiste entre sessões)</span>'
        + '<button type="button" onclick="clearNpcMemory(\'' + c.id + '\')" style="background:transparent; border:1px solid rgba(248,113,113,0.35); color:#f87171; border-radius:6px; padding:2px 8px; font-size:0.72rem; cursor:pointer;">Limpar memória</button>'
        + '</div>'
        + '<div id="npcMemoryFacts" style="font-size:0.78rem; color:#94a3b8;">Carregando memória...</div>'
        + '</div>'
        + '<details style="margin-top:10px; background:rgba(2,6,23,0.65); border:1px solid rgba(255,255,255,0.08); border-radius:8px; padding:6px 10px;">'
        + '<summary style="cursor:pointer; font-size:0.78rem; color:#94a3b8; user-select:none;">Último prompt enviado para a LLM</summary>'
        + '<textarea id="npcChatPromptPreview" rows="12" readonly placeholder="Envie uma mensagem para visualizar exatamente o prompt (incluindo nível de confiança) enviado à LLM..." style="width:100%; margin-top:8px; padding:8px; border-radius:6px; background:rgba(2,6,23,0.85); color:#94a3b8; border:1px solid rgba(255,255,255,0.08); font-family:monospace; font-size:11px; line-height:1.4; resize:vertical;"></textarea>'
        + '</details>';
      renderNpcChatHistory(c);
    }

    const NPC_PENCIL_ICON_SVG = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>';
    const NPC_CHECK_ICON_SVG = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>';

    const NPC_EDITABLE_FIELDS = {
      name: {
        slotId: 'npcDetailNameSlot',
        btnId: 'btnNpcNameEditToggle',
        inputId: 'npcDetailNameInput',
        textId: 'npcDetailNameText',
        editTitle: 'Editar nome',
        saveTitle: 'Salvar nome',
        getDisplay: (c) => c.fullname || '',
        createControl: (c) => {
          const input = document.createElement('input');
          input.type = 'text';
          input.className = 'npc-name-edit-input';
          input.maxLength = 120;
          input.value = c.fullname || '';
          input.setAttribute('aria-label', 'Novo nome do NPC');
          return input;
        },
        readPayload: (el) => {
          const val = el.value.trim();
          if (!val) return { error: 'O nome do NPC não pode ficar em branco.' };
          return { payload: { fullname: val }, label: 'Nome do NPC atualizado para "' + val + '"!' };
        }
      },
      age: {
        slotId: 'npcDetailAgeSlot',
        btnId: 'btnNpcAgeEditToggle',
        inputId: 'npcDetailAgeInput',
        textId: 'npcDetailAgeText',
        editTitle: 'Editar idade',
        saveTitle: 'Salvar idade',
        getDisplay: (c) => (Number(c.age) || 30) + ' anos',
        createControl: (c) => {
          const input = document.createElement('input');
          input.type = 'number';
          input.className = 'npc-age-edit-input';
          input.min = '5';
          input.max = '90';
          input.value = String(Number(c.age) || 30);
          input.setAttribute('aria-label', 'Nova idade do NPC');
          return input;
        },
        readPayload: (el) => {
          const n = Number(el.value);
          if (!Number.isFinite(n) || n < 5 || n > 90) {
            return { error: 'Informe uma idade válida entre 5 e 90 anos.' };
          }
          const age = Math.round(n);
          return { payload: { age }, label: 'Idade do NPC atualizada para ' + age + ' anos!' };
        }
      },
      gender: {
        slotId: 'npcDetailGenderSlot',
        btnId: 'btnNpcGenderEditToggle',
        inputId: 'npcDetailGenderInput',
        textId: 'npcDetailGenderText',
        editTitle: 'Editar sexo',
        saveTitle: 'Salvar sexo',
        getDisplay: (c) => '(' + (c.gender === 'female' ? 'Fem' : 'Masc') + ')',
        createControl: (c) => {
          const sel = document.createElement('select');
          sel.className = 'npc-gender-edit-select';
          sel.setAttribute('aria-label', 'Novo sexo do NPC');
          sel.innerHTML = '<option value="male">Masculino</option><option value="female">Feminino</option>';
          sel.value = c.gender === 'female' ? 'female' : 'male';
          return sel;
        },
        readPayload: (el) => {
          const gender = el.value === 'female' ? 'female' : 'male';
          return { payload: { gender }, label: 'Sexo do NPC atualizado para ' + (gender === 'female' ? 'Feminino' : 'Masculino') + '!' };
        }
      },
      backstory: {
        slotId: 'npcDetailBackstorySlot',
        btnId: 'btnNpcBackstoryEditToggle',
        inputId: 'npcDetailBackstoryInput',
        textId: 'npcDetailBackstoryText',
        multiline: true,
        editTitle: 'Editar backstory',
        saveTitle: 'Salvar backstory',
        getDisplay: (c) => c.personality?.backstory || '',
        createControl: (c) => {
          const ta = document.createElement('textarea');
          ta.className = 'npc-backstory-edit-input';
          ta.rows = 5;
          ta.value = c.personality?.backstory || '';
          ta.setAttribute('aria-label', 'Novo backstory do NPC');
          return ta;
        },
        readPayload: (el) => {
          const val = el.value.trim();
          if (!val) return { error: 'O backstory do NPC não pode ficar em branco.' };
          return { payload: { backstory: val }, label: 'Backstory do NPC atualizado!' };
        }
      }
    };

    function setNpcFieldDisplayMode(fieldKey, c) {
      const cfg = NPC_EDITABLE_FIELDS[fieldKey];
      if (!cfg) return;
      const slot = document.getElementById(cfg.slotId);
      const btn = document.getElementById(cfg.btnId);
      if (slot) {
        const span = document.createElement('span');
        span.id = cfg.textId;
        if (cfg.multiline) span.style.whiteSpace = 'pre-wrap';
        span.textContent = c ? cfg.getDisplay(c) : '';
        slot.innerHTML = '';
        slot.appendChild(span);
      }
      if (btn) {
        btn.dataset.editing = 'false';
        btn.disabled = false;
        btn.className = 'npc-name-icon-btn';
        btn.title = cfg.editTitle;
        btn.setAttribute('aria-label', cfg.editTitle);
        btn.innerHTML = NPC_PENCIL_ICON_SVG;
      }
    }

    function toggleNpcNameEdit() {
      return toggleNpcFieldEdit('name');
    }

    function toggleNpcFieldEdit(fieldKey) {
      const cfg = NPC_EDITABLE_FIELDS[fieldKey];
      const c = generatedChars.find(x => x.id === selectedGenCharId);
      if (!cfg || !c) return;
      const btn = document.getElementById(cfg.btnId);
      const slot = document.getElementById(cfg.slotId);
      if (!btn || !slot) return;

      if (btn.dataset.editing === 'true') {
        saveEditedNpcField(fieldKey);
        return;
      }

      const control = cfg.createControl(c);
      control.id = cfg.inputId;
      control.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' && (!cfg.multiline || event.ctrlKey || event.metaKey)) {
          event.preventDefault();
          saveEditedNpcField(fieldKey);
        } else if (event.key === 'Escape') {
          event.preventDefault();
          setNpcFieldDisplayMode(fieldKey, c);
        }
      });
      slot.innerHTML = '';
      slot.appendChild(control);

      btn.dataset.editing = 'true';
      btn.className = 'npc-name-icon-btn is-saving';
      btn.title = cfg.saveTitle;
      btn.setAttribute('aria-label', cfg.saveTitle);
      btn.innerHTML = NPC_CHECK_ICON_SVG;

      control.focus();
      if (!cfg.multiline && typeof control.select === 'function') control.select();
    }

    async function saveEditedNpcField(fieldKey) {
      const cfg = NPC_EDITABLE_FIELDS[fieldKey];
      const c = generatedChars.find(x => x.id === selectedGenCharId);
      const control = cfg ? document.getElementById(cfg.inputId) : null;
      const btn = cfg ? document.getElementById(cfg.btnId) : null;
      if (!cfg || !c || !control) return;

      const parsed = cfg.readPayload(control);
      if (parsed.error) {
        showAlert(parsed.error, true);
        control.focus();
        return;
      }

      if (btn) btn.disabled = true;
      try {
        const res = await fetch('/api/characters/profile', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ characterId: c.id, ...parsed.payload })
        });
        const data = await res.json();
        if (!res.ok || !data.ok) {
          throw new Error(data.error || 'falha ao salvar alterações');
        }
        if (Array.isArray(data.characters)) {
          generatedChars = data.characters;
        } else if (data.character) {
          Object.assign(c, data.character);
        }
        renderCharacterList();
        renderSelectedCharacter();
        showAlert(parsed.label, false);
      } catch (e) {
        if (btn) btn.disabled = false;
        showAlert('Erro ao atualizar NPC: ' + e.message, true);
      }
    }

    async function loadMapTowns() {
      try {
        const res = await fetch('/api/map/towns');
        const data = await res.json();
        if (!data.ok) return;
        const totalEl = document.getElementById('mapResTotal');
        if (totalEl) totalEl.textContent = String(data.totalResidences || 0);
        const sel = document.getElementById('genCity');
        if (sel && Array.isArray(data.towns)) {
          sel.innerHTML = '<option value="random" selected>Aleatória (Todo Knox Country)</option>' +
            data.towns.map(t => '<option value="' + escHtml(t.name) + '">' + escHtml(t.name) + ' (' + t.residenceCount + ' casas)</option>').join('');
        }
      } catch (e) {}
    }

    async function generateInfiniteCharacter() {
      const btn = document.getElementById('btnGenChar');
      const theme = document.getElementById('genTheme').value.trim();
      const city = document.getElementById('genCity').value;
      const gender = document.getElementById('genGender').value;
      const thinking = document.getElementById('genThinkingEnabled')?.checked === true;
      if (btn) { btn.disabled = true; btn.textContent = 'Gerando...'; }
      showAlert('Pedindo para a IA criar um novo sobrevivente completo...', false);
      try {
        const res = await fetch('/api/characters/generate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ theme, city, gender, thinking })
        });
        const data = await res.json();
        if (data.ok && data.character) {
          generatedChars = data.characters || [data.character, ...generatedChars];
          selectedGenCharId = data.character.id;
          renderCharacterList();
          renderSelectedCharacter();
          showAlert('Novo NPC criado: ' + data.character.fullname + '!', false);
        } else {
          showAlert('Erro ao gerar personagem: ' + (data.error || 'falha desconhecida'), true);
        }
      } catch (e) {
        showAlert('Erro ao gerar personagem: ' + e.message, true);
      } finally {
        if (btn) { btn.disabled = false; btn.textContent = 'Gerar Novo NPC'; }
      }
    }

    async function speakGeneratedGreeting() {
      return testSelectedNpcVoice();
    }

    let npcSoundRadioEffect = false;

    function onNpcRadioEffectToggle(checked) {
      npcSoundRadioEffect = Boolean(checked);
    }

    function buildConversationVoiceOptionsHtml(c) {
      const voiceOptions = [...voiceCatalog.voices];
      const selectedVoice = String(c.kokoroVoice || (voiceCatalog.provider === 'neutts-mini' ? 'beatriz' : 'pf_dora'));
      if (selectedVoice && !voiceOptions.some(v => v.id === selectedVoice)) {
        voiceOptions.unshift({ id: selectedVoice, label: selectedVoice + ' (salva no NPC)' });
      }
      if (voiceOptions.length === 0) voiceOptions.push({ id: selectedVoice || 'pf_dora', label: selectedVoice || 'pf_dora' });
      const savedLang = String(c.lang || 'pt-br').toLowerCase();
      const languages = [...voiceCatalog.languages];
      if (savedLang && !languages.includes(savedLang)) languages.unshift(savedLang);
      if (languages.length === 0) languages.push('pt-br');
      const voiceOptionsHtml = voiceOptions.map(v => '<option value="' + escHtml(v.id) + '"' + (v.id === selectedVoice ? ' selected' : '') + '>' + escHtml(v.label) + '</option>').join('');
      const languageOptionsHtml = languages.map(code => '<option value="' + escHtml(code) + '"' + (code === savedLang ? ' selected' : '') + '>' + escHtml(formatTtsLanguageLabel(code)) + '</option>').join('');
      const greeting = String(c.greeting || '').trim() || ('Olá, eu sou ' + String(c.fullname || 'sobrevivente') + '.');
      return '<details style="margin:10px 0; background:rgba(15,23,42,0.62); border:1px solid rgba(56,189,248,0.2); border-radius:8px; padding:8px 10px;">'
        + '<summary style="cursor:pointer; font-size:0.82rem; color:#7dd3fc; user-select:none;">Opções da conversa e da voz</summary>'
        + '<div style="display:grid; grid-template-columns:1.4fr 1fr; gap:10px; margin-top:10px;">'
        + '<div><label for="npcConversationVoice" style="font-size:0.78rem;">Voz do TTS (' + escHtml(getSelectedTtsShortName(currentTtsProvider)) + ')</label>'
        + '<select id="npcConversationVoice" onchange="saveNpcVoiceOptions()" style="width:100%; margin-top:4px; padding:8px; border-radius:7px; background:rgba(15,23,42,0.9); color:#f8fafc; border:1px solid rgba(255,255,255,0.14);">' + voiceOptionsHtml + '</select></div>'
        + '<div><label for="npcConversationLang" style="font-size:0.78rem;">Idioma / Sotaque</label>'
        + '<select id="npcConversationLang" onchange="saveNpcVoiceOptions()" style="width:100%; margin-top:4px; padding:8px; border-radius:7px; background:rgba(15,23,42,0.9); color:#f8fafc; border:1px solid rgba(255,255,255,0.14);">' + languageOptionsHtml + '</select></div>'
        + '</div>'
        + '<label style="display:flex; align-items:center; gap:8px; margin-top:10px; font-size:0.8rem; color:#cbd5e1; cursor:pointer;">'
        + '<input id="npcRadioEffect" type="checkbox"' + (npcSoundRadioEffect ? ' checked' : '') + ' onchange="onNpcRadioEffectToggle(this.checked)" style="accent-color:#38bdf8; width:16px; height:16px;" />'
        + '<span>Aplicar efeito de rádio ao áudio (walkie-talkie)</span></label>'
        + '<label for="npcVoiceTestText" style="display:block; margin-top:10px; font-size:0.78rem;">Frase para testar esta voz</label>'
        + '<textarea id="npcVoiceTestText" rows="2" style="width:100%; margin-top:4px; padding:8px; border-radius:7px; background:rgba(2,6,23,0.75); color:#f8fafc; border:1px solid rgba(255,255,255,0.12); font:inherit; resize:vertical;">' + escHtml(greeting) + '</textarea>'
        + '<button type="button" class="btn btn-secondary" onclick="testSelectedNpcVoice()" style="margin-top:8px; padding:7px 11px; font-size:0.8rem;">Testar voz escolhida</button>'
        + '</details>';
    }

    function readSelectedNpcVoicePrefs(c) {
      const voiceSelect = document.getElementById('npcConversationVoice');
      const langSelect = document.getElementById('npcConversationLang');
      const radioCheckbox = document.getElementById('npcRadioEffect');
      return {
        voice: voiceSelect?.value || c.kokoroVoice || 'pf_dora',
        lang: langSelect?.value || c.lang || 'pt-br',
        applyRadioSound: radioCheckbox ? radioCheckbox.checked : npcSoundRadioEffect,
        pitch: Number(c.pitchFactor) || 1.0,
        speed: Number(c.speed) || 1.0
      };
    }

    async function saveNpcVoiceOptions() {
      const c = generatedChars.find(x => x.id === selectedGenCharId);
      if (!c) return;
      const prefs = readSelectedNpcVoicePrefs(c);
      c.kokoroVoice = prefs.voice;
      c.lang = prefs.lang;
      try {
        const res = await fetch('/api/characters/voice', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            characterId: c.id,
            voice: prefs.voice,
            lang: prefs.lang,
            pitch: prefs.pitch,
            speed: prefs.speed
          })
        });
        const data = await res.json();
        if (!data.ok) throw new Error(data.error || 'não foi possível salvar as opções de voz');
        renderCharacterList();
      } catch (e) {
        showAlert('Erro ao salvar as opções de voz: ' + e.message, true);
      }
    }

    async function testSelectedNpcVoice() {
      const c = generatedChars.find(x => x.id === selectedGenCharId);
      if (!c) return;
      const prefs = readSelectedNpcVoicePrefs(c);
      const testText = document.getElementById('npcVoiceTestText')?.value.trim() || c.greeting || ('Olá, eu sou ' + c.fullname + '.');
      c.kokoroVoice = prefs.voice;
      c.lang = prefs.lang;
      showAlert('Testando voz de ' + c.fullname + ' com ' + prefs.voice + '...', false);
      try {
        await fetch('/api/characters/voice', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            characterId: c.id,
            voice: prefs.voice,
            lang: prefs.lang,
            pitch: prefs.pitch,
            speed: prefs.speed
          })
        });
        const res = await fetch('/api/test-voice', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            text: testText,
            voice: prefs.voice,
            lang: prefs.lang,
            mode: prefs.applyRadioSound ? 'RADIO' : 'FACE_TO_FACE',
            pitch: prefs.pitch,
            speed: prefs.speed
          })
        });
        const data = await res.json();
        if (data.success) showAlert('Tocando ' + prefs.voice + ' (' + data.voice.durationSec + 's via ' + data.voice.ttsSource + ')!', false);
        else showAlert('Erro na voz: ' + data.error, true);
      } catch (e) {
        showAlert('Erro na voz: ' + e.message, true);
      }
    }

    const npcChatHistories = {};
    const npcMemoryFacts = {};

    function renderNpcMemoryFacts(charId) {
      const box = document.getElementById('npcMemoryFacts');
      if (!box) return;
      const facts = npcMemoryFacts[charId] || [];
      if (facts.length === 0) {
        box.innerHTML = '<span style="color:#64748b;">Nenhum fato marcante salvo ainda. A conversa e os valores de confiança/romance já são salvos automaticamente.</span>';
        return;
      }
      box.innerHTML = '<ul style="margin:4px 0 0 16px; padding:0; color:#cbd5e1;">'
        + facts.map(f => '<li style="margin-bottom:2px;">' + escHtml(f) + '</li>').join('')
        + '</ul>';
    }

    async function loadCharacterMemory(charId) {
      if (!charId) return;
      try {
        const res = await fetch('/api/characters/memory?characterId=' + encodeURIComponent(charId));
        const data = await res.json();
        if (!data.ok) return;
        npcChatHistories[charId] = Array.isArray(data.history) ? data.history : [];
        npcMemoryFacts[charId] = Array.isArray(data.facts) ? data.facts : [];
        const c = generatedChars.find(x => x.id === charId);
        if (c && selectedGenCharId === charId) {
          renderNpcChatHistory(c);
          renderNpcMemoryFacts(charId);
        }
      } catch (e) {}
    }

    async function clearNpcMemory(charId) {
      if (!charId) return;
      try {
        await fetch('/api/characters/memory/clear', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ characterId: charId })
        });
        npcChatHistories[charId] = [];
        npcMemoryFacts[charId] = [];
        const c = generatedChars.find(x => x.id === charId);
        if (c && selectedGenCharId === charId) {
          renderNpcChatHistory(c);
          renderNpcMemoryFacts(charId);
        }
        showAlert('Memória e histórico do personagem limpos.', false);
      } catch (e) {}
    }
    let npcTtsEnabled = true;
    let activeMicRec = null;
    let isMicListening = false;
    let micEnabled = false;
    let micStream = null;
    let micAudioContext = null;
    let micAnalyser = null;
    let micVadFrame = null;
    let micLastVoiceAt = 0;
    let micNoiseFloor = 0.004;
    let micNpcPlaybackStartAt = 0;
    let micNpcPlaybackUntil = 0;
    let micNpcReplyText = '';
    let micDeferredTranscript = '';
    let micDeferredCharacterId = null;
    let micDeferredFlushTimer = null;
    let micChatQueue = Promise.resolve();

    function toggleNpcTts() {
      npcTtsEnabled = !npcTtsEnabled;
      const btn = document.getElementById('btnNpcTtsToggle');
      if (btn) {
        btn.style.borderColor = npcTtsEnabled ? '#34d399' : 'rgba(255,255,255,0.18)';
        btn.style.background = npcTtsEnabled ? 'rgba(52,211,153,0.2)' : 'rgba(15,23,42,0.75)';
        btn.style.color = npcTtsEnabled ? '#6ee7b7' : '#94a3b8';
      }
      const st = document.getElementById('npcMicStatus');
      if (st && !micEnabled) st.textContent = 'Microfone desligado. Ative para conversar por voz; a fala é enviada após 2 segundos de silêncio.';
    }

    function renderNpcChatHistory(c) {
      const replyBox = document.getElementById('genChatReply');
      if (!replyBox || !c) return;
      const hist = npcChatHistories[c.id] || [];
      if (hist.length === 0) {
        replyBox.innerHTML = '';
        return;
      }
      replyBox.innerHTML = hist.map(h => {
        if (h.role === 'user') {
          return '<div style="margin-top:6px; line-height:1.35;"><span style="color:#94a3b8;"><strong>Você:</strong> ' + escHtml(h.text) + '</span></div>';
        }
        let timingHtml = '';
        if (h.timings) {
          const parts = [];
          if (h.timings.sttMs !== null && h.timings.sttMs !== undefined) parts.push('Áudio→Texto: ' + (h.timings.sttMs / 1000).toFixed(2) + 's');
          if (h.timings.llmMs !== undefined) parts.push('LLM: ' + (h.timings.llmMs / 1000).toFixed(2) + 's');
          if (h.timings.ttsMs !== undefined && h.timings.ttsMs > 0) parts.push('TTS: ' + (h.timings.ttsMs / 1000).toFixed(2) + 's');
          const total = ((h.timings.sttMs || 0) + (h.timings.llmMs || 0) + (h.timings.ttsMs || 0)) / 1000;
          parts.push('Total: ' + total.toFixed(2) + 's');
          timingHtml = '<div style="font-family:JetBrains Mono, monospace; font-size:0.72rem; color:#34d399; margin-top:2px;">' + parts.join(' &bull; ') + '</div>';
        }
        let deltaHtml = '';
        if (h.deltas && (h.deltas.trustDelta || h.deltas.friendshipDelta || h.deltas.romanceDelta)) {
          const dParts = [];
          const fmt = (label, v) => {
            const n = Number(v) || 0;
            if (!n) return '';
            const color = n > 0 ? '#34d399' : '#f87171';
            return '<span style="color:' + color + ';">' + label + ' ' + (n > 0 ? '+' : '') + n.toFixed(2) + '</span>';
          };
          const t = fmt('Confiança', h.deltas.trustDelta); if (t) dParts.push(t);
          const f = fmt('Amizade', h.deltas.friendshipDelta); if (f) dParts.push(f);
          const r = fmt('Romance', h.deltas.romanceDelta); if (r) dParts.push(r);
          if (dParts.length > 0) {
            deltaHtml = '<div style="font-family:JetBrains Mono, monospace; font-size:0.71rem; margin-top:2px;">' + dParts.join(' &bull; ') + '</div>';
          }
        }
        return '<div style="margin-top:4px; line-height:1.35;"><span style="color:#e2e8f0;"><strong>' + escHtml(c.fullname) + ':</strong> "' + escHtml(h.text) + '"</span>' + deltaHtml + timingHtml + '</div>';
      }).join('');
      replyBox.scrollTop = replyBox.scrollHeight;
    }

    function setNpcMicStatus(message, isError = false) {
      const st = document.getElementById('npcMicStatus');
      if (!st) return;
      st.textContent = message;
      st.style.color = isError ? '#f87171' : (micEnabled ? '#38bdf8' : '#94a3b8');
    }

    function updateNpcMicButton() {
      const btn = document.getElementById('btnNpcMicToggle');
      if (!btn) return;
      btn.setAttribute('aria-pressed', micEnabled ? 'true' : 'false');
      btn.setAttribute('aria-label', micEnabled ? 'Desativar microfone' : 'Ativar microfone');
      btn.title = micEnabled ? 'Desativar microfone' : 'Ativar microfone';
      btn.classList.toggle('is-listening', micEnabled && isMicListening);
      btn.classList.toggle('is-enabled', micEnabled);
    }

    async function toggleNpcMic() {
      if (micEnabled) {
        micEnabled = false;
        micNpcPlaybackStartAt = 0;
        micNpcPlaybackUntil = 0;
        micDeferredTranscript = '';
        micDeferredCharacterId = null;
        if (micDeferredFlushTimer) clearTimeout(micDeferredFlushTimer);
        micDeferredFlushTimer = null;
        const recorder = activeMicRec;
        activeMicRec = null;
        isMicListening = false;
        if (micVadFrame) cancelAnimationFrame(micVadFrame);
        micVadFrame = null;
        if (recorder && recorder.state !== 'inactive') {
          try {
            const stopped = new Promise(resolve => recorder.addEventListener('stop', resolve, { once: true }));
            recorder.stop();
            await stopped;
          } catch (e) {}
        }
        micStream?.getTracks().forEach(track => track.stop());
        micStream = null;
        micAnalyser = null;
        if (micAudioContext && micAudioContext.state !== 'closed') {
          try { await micAudioContext.close(); } catch (e) {}
        }
        micAudioContext = null;
        updateNpcMicButton();
        setNpcMicStatus('Microfone desligado.');
        return;
      }

      if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
        showAlert('Este navegador não oferece captura de áudio compatível. Use Chrome ou Edge em http://localhost:3000.', true);
        return;
      }
      if (sttLiveState.enabled) {
        await stopSttMic({ flushPending: true });
      }
      micEnabled = true;
      updateNpcMicButton();
      setNpcMicStatus('Solicitando acesso ao microfone…');
      try {
        await startNpcAudioCapture();
      } catch (e) {
        micEnabled = false;
        isMicListening = false;
        micStream?.getTracks().forEach(track => track.stop());
        micStream = null;
        updateNpcMicButton();
        setNpcMicStatus('Não foi possível iniciar o microfone: ' + e.message, true);
        showAlert('Não foi possível iniciar o microfone: ' + e.message, true);
      }
    }

    async function startNpcAudioCapture() {
      const tabVoices = document.getElementById('tabVoices');
      if (!tabVoices || tabVoices.style.display === 'none') throw new Error('Abra a aba de NPCs para ativar a captura.');
      if (!generatedChars.find(x => x.id === selectedGenCharId)) throw new Error('Selecione um NPC antes de ativar o microfone.');
      micStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: { ideal: 1 },
          echoCancellation: { ideal: true },
          noiseSuppression: { ideal: true },
          autoGainControl: { ideal: true }
        }
      });
      const micSettings = micStream.getAudioTracks()[0]?.getSettings?.() || {};
      const AudioContextCtor = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextCtor) throw new Error('Web Audio API não está disponível neste navegador.');
      micAudioContext = new AudioContextCtor();
      await micAudioContext.resume();
      micAnalyser = micAudioContext.createAnalyser();
      micAnalyser.fftSize = 1024;
      const npcSource = micAudioContext.createMediaStreamSource(micStream);
      const npcHpFilter = micAudioContext.createBiquadFilter();
      npcHpFilter.type = 'highpass';
      npcHpFilter.frequency.value = 95;
      npcHpFilter.Q.value = 0.7071;
      npcSource.connect(npcHpFilter);
      npcHpFilter.connect(micAnalyser);
      micNoiseFloor = 0.004;
      isMicListening = true;
      updateNpcMicButton();
      const suppressionLabel = micSettings.noiseSuppression === false
        ? 'O navegador não aplicou supressão de ruído.'
        : 'Supressão de ruído ativada pelo navegador.';
      setNpcMicStatus(suppressionLabel + ' Fale normalmente; envio após 2 segundos sem fala.', micSettings.noiseSuppression === false);
      runNpcMicVad();
    }

    function runNpcMicVad() {
      if (!micEnabled || !micAnalyser) return;
      const samples = new Float32Array(micAnalyser.fftSize);
      micAnalyser.getFloatTimeDomainData(samples);
      let sum = 0;
      for (let i = 0; i < samples.length; i++) sum += samples[i] * samples[i];
      const rms = Math.sqrt(sum / samples.length);
      const threshold = Math.max(0.012, Math.min(0.035, micNoiseFloor * 2.4));
      const now = performance.now();

      if (!activeMicRec) {
        if (rms > threshold) {
          startNpcUtteranceRecording();
          micLastVoiceAt = now;
        } else if (rms < 0.06) {
          micNoiseFloor = micNoiseFloor * 0.96 + rms * 0.04;
        }
      } else if (rms > threshold) {
        micLastVoiceAt = now;
      } else if (now - micLastVoiceAt >= 2000) {
        const recorder = activeMicRec;
        activeMicRec = null;
        if (recorder.state !== 'inactive') recorder.stop();
      }
      micVadFrame = requestAnimationFrame(runNpcMicVad);
    }

    function startNpcUtteranceRecording() {
      if (!micEnabled || !micStream || activeMicRec) return;
      const recorder = new MediaRecorder(micStream);
      const parts = [];
      const targetCharacterId = selectedGenCharId;
      const recordingStartedAt = performance.now();
      activeMicRec = recorder;
      recorder.ondataavailable = ev => { if (ev.data && ev.data.size > 0) parts.push(ev.data); };
      recorder.onstop = () => {
        if (micEnabled && !recorder._discard && parts.length > 0) {
          const blob = new Blob(parts, { type: recorder.mimeType || parts[0].type || 'audio/webm' });
          const overlappedNpcPlayback = recordingStartedAt < micNpcPlaybackUntil && performance.now() > micNpcPlaybackStartAt;
          queueNpcAudioTranscription(blob, targetCharacterId, overlappedNpcPlayback);
        }
      };
      recorder.onerror = () => setNpcMicStatus('Erro ao gravar áudio do microfone.', true);
      recorder.start(250);
      setNpcMicStatus('Ouvindo fala… o envio começa após 2 segundos de silêncio.');
    }

    async function audioBlobToWavBase64(blob) {
      const raw = await blob.arrayBuffer();
      const decodeContext = new (window.AudioContext || window.webkitAudioContext)();
      let decoded;
      try {
        decoded = await decodeContext.decodeAudioData(raw.slice(0));
      } finally {
        try { await decodeContext.close(); } catch (e) {}
      }
      const targetRate = 16000;
      const frameCount = Math.max(1, Math.floor(decoded.length * targetRate / decoded.sampleRate));
      const mono = new Float32Array(frameCount);
      const channels = Array.from({ length: decoded.numberOfChannels }, (_, i) => decoded.getChannelData(i));
      for (let i = 0; i < frameCount; i++) {
        const srcIndex = i * decoded.sampleRate / targetRate;
        const left = Math.floor(srcIndex);
        const mix = srcIndex - left;
        let sample = 0;
        for (const channel of channels) {
          const a = channel[Math.min(left, channel.length - 1)] || 0;
          const b = channel[Math.min(left + 1, channel.length - 1)] || a;
          sample += a + (b - a) * mix;
        }
        mono[i] = sample / channels.length;
      }
      return window.SttLiveUtils.encodePcmWavBase64(mono, targetRate);
    }

    function queueNpcAudioTranscription(blob, characterId, overlappedNpcPlayback) {
      micChatQueue = micChatQueue.then(async () => {
        const startedAt = performance.now();
        setNpcMicStatus('Supressão de ruído e transcrição em andamento…');
        const audioBase64 = await audioBlobToWavBase64(blob);
        const res = await fetch('/api/transcribe', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ audioBase64 })
        });
        const data = await res.json();
        if (!res.ok || !data.ok) throw new Error(data.error || 'Falha ao transcrever áudio.');
        let transcript = String(data.transcript || '').trim();
        if (transcript) {
          if (overlappedNpcPlayback) transcript = removeNpcEchoTranscript(transcript, micNpcReplyText);
          if (!transcript) {
            setNpcMicStatus('Eco da resposta do NPC descartado; microfone continua ouvindo.');
            return;
          }
          if (performance.now() < micNpcPlaybackUntil) {
            micDeferredTranscript = [micDeferredTranscript, transcript].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
            micDeferredCharacterId = characterId;
            scheduleDeferredMicTranscript();
            setNpcMicStatus('Fala guardada. Vou enviar depois que o áudio do NPC terminar.');
            return;
          }
          const combinedTranscript = [micDeferredTranscript, transcript].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
          const targetCharacterId = micDeferredCharacterId || characterId;
          micDeferredTranscript = '';
          micDeferredCharacterId = null;
          if (micDeferredFlushTimer) clearTimeout(micDeferredFlushTimer);
          micDeferredFlushTimer = null;
          setNpcMicStatus('Transcrição pronta. Aguardando resposta…');
          await chatWithGeneratedNpc(combinedTranscript, Math.round(performance.now() - startedAt), targetCharacterId);
        }
        if (micEnabled) {
          if (performance.now() < micNpcPlaybackUntil) setNpcMicStatus('Fala guardada até o áudio do NPC terminar.');
          else setNpcMicStatus(transcript ? 'Resposta concluída. Microfone continua ouvindo.' : 'Nenhuma fala clara detectada. Microfone continua ouvindo.');
        }
      }).catch(err => setNpcMicStatus('Falha na transcrição: ' + err.message, true));
    }

    function removeNpcEchoTranscript(transcript, npcReply) {
      const words = text => String(text || '').toLocaleLowerCase('pt-BR')
        .normalize('NFD').replace(/[\u0300-\u036f]/g, '').match(/[a-z0-9]+/g) || [];
      const stopWords = new Set(['a','o','as','os','um','uma','uns','umas','de','do','da','dos','das','e','ou','que','se','em','no','na','nos','nas','por','para','com','ao','aos','eu','voce','ele','ela','eles','elas','me','te','lhe','isso','essa','esse','esta','este','foi','ser','estar','tem','tinha','muito','mais','mas','como','quando','onde','porque']);
      const heard = words(transcript).filter(w => !stopWords.has(w));
      const said = new Set(words(npcReply).filter(w => !stopWords.has(w)));
      if (heard.length < 3 || said.size === 0) return transcript;
      const matching = heard.filter(w => said.has(w)).length;
      const ratio = matching / heard.length;
      return matching >= 3 && ratio >= 0.72 ? '' : transcript;
    }

    function scheduleDeferredMicTranscript() {
      if (!micDeferredTranscript) return;
      if (micDeferredFlushTimer) clearTimeout(micDeferredFlushTimer);
      const delay = Math.max(0, micNpcPlaybackUntil - performance.now());
      micDeferredFlushTimer = setTimeout(flushDeferredMicTranscript, delay);
    }

    function flushDeferredMicTranscript() {
      micDeferredFlushTimer = null;
      if (!micDeferredTranscript || !micEnabled || performance.now() < micNpcPlaybackUntil) return;
      const text = micDeferredTranscript;
      const characterId = micDeferredCharacterId || selectedGenCharId;
      micDeferredTranscript = '';
      micDeferredCharacterId = null;
      micChatQueue = micChatQueue.then(() => chatWithGeneratedNpc(text, 0, characterId))
        .catch(err => setNpcMicStatus('Falha ao enviar fala guardada: ' + err.message, true));
    }

    async function chatWithGeneratedNpc(overrideText = null, sttMs = null, characterIdOverride = null) {
      const c = generatedChars.find(x => x.id === (characterIdOverride || selectedGenCharId));
      if (!c) return;
      const replyBox = document.getElementById('genChatReply');
      const msg = String(overrideText || '').trim();
      if (!msg) return;
      if (!npcChatHistories[c.id]) npcChatHistories[c.id] = [];
      const historySnapshot = npcChatHistories[c.id].slice(-10);
      if (replyBox) {
        replyBox.innerHTML += '<div style="margin-top:4px; color:#94a3b8;"><strong>Você:</strong> ' + escHtml(msg) + ' <em>(pensando...)</em></div>';
        replyBox.scrollTop = replyBox.scrollHeight;
      }
      try {
        const trustVal = getNpcTrustInfo(c.trust).score;
        const friendshipVal = getNpcFriendshipInfo(c.friendship).score;
        const romanceVal = (Number(c.age) || 0) >= 18 ? getNpcRomanceInfo(c.romance).score : 0;
        const res = await fetch('/api/characters/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            characterId: c.id,
            message: msg,
            history: historySnapshot,
            speak: npcTtsEnabled,
            radioEffect: document.getElementById('npcRadioEffect')?.checked ?? npcSoundRadioEffect,
            trust: trustVal,
            friendship: friendshipVal,
            romance: romanceVal,
            sttMs: sttMs
          })
        });
        const data = await res.json();
        resumeNpcMicAfterResponse(data);
        if (data.ok) {
          if (data.stats) {
            c.trust = data.stats.trust;
            c.friendship = data.stats.friendship;
            c.romance = data.stats.romance;
            const ts = document.getElementById('npcTrustSlider'); if (ts) ts.value = c.trust.toFixed(2);
            onNpcTrustInput(c.trust);
            const fs = document.getElementById('npcFriendshipSlider'); if (fs) fs.value = c.friendship.toFixed(2);
            onNpcFriendshipInput(c.friendship);
            const rs = document.getElementById('npcRomanceSlider'); if (rs) rs.value = c.romance.toFixed(2);
            onNpcRomanceInput(c.romance);
          }
          const pBox = document.getElementById('npcChatPromptPreview');
          if (pBox && data.promptSent) pBox.value = data.promptSent;
          if (data.memory) {
            npcChatHistories[c.id] = Array.isArray(data.memory.history) ? data.memory.history : npcChatHistories[c.id];
            npcMemoryFacts[c.id] = Array.isArray(data.memory.facts) ? data.memory.facts : (npcMemoryFacts[c.id] || []);
            renderNpcMemoryFacts(c.id);
          } else {
            npcChatHistories[c.id].push({ role: 'user', text: msg });
            npcChatHistories[c.id].push({
              role: 'model',
              text: data.reply,
              timings: {
                sttMs: sttMs,
                llmMs: data.timings?.llmMs ?? 0,
                ttsMs: data.timings?.ttsMs ?? 0
              }
            });
          }
          renderNpcChatHistory(c);
          return data;
        } else {
          if (replyBox) replyBox.innerHTML += '<div style="margin-top:4px; color:#f87171;">Erro: ' + escHtml(data.error) + '</div>';
          return data;
        }
      } catch (e) {
        resumeNpcMicAfterResponse(null);
        if (replyBox) replyBox.innerHTML += '<div style="margin-top:4px; color:#f87171;">Erro: ' + escHtml(e.message) + '</div>';
        return null;
      }
    }

    function resumeNpcMicAfterResponse(data) {
      if (!micEnabled) return;
      const voice = data?.voice;
      if (npcTtsEnabled && data?.ok && voice?.ok && Number(voice.durationSec) > 0) {
        const playbackDelayMs = Math.max(0, Number(voice.playbackDelayMs) || 0);
        micNpcPlaybackStartAt = performance.now() + playbackDelayMs;
        micNpcPlaybackUntil = micNpcPlaybackStartAt + Number(voice.durationSec) * 1000 + 700;
        micNpcReplyText = String(data.reply || '');
        scheduleDeferredMicTranscript();
        setNpcMicStatus('Ouvindo e guardando falas; os prompts são enviados após o áudio do NPC terminar.');
      } else {
        micNpcPlaybackStartAt = 0;
        micNpcPlaybackUntil = 0;
        micNpcReplyText = '';
        if (micDeferredTranscript) flushDeferredMicTranscript();
      }
    }

    async function deleteGeneratedNpc(id) {
      try {
        const res = await fetch('/api/characters/delete', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ characterId: id })
        });
        const data = await res.json();
        if (data.ok) {
          generatedChars = data.characters || [];
          selectedGenCharId = generatedChars[0]?.id || null;
          renderCharacterList();
          renderSelectedCharacter();
        }
      } catch (e) {}
    }

    // ---------------------------------------------------------
    // Mapa Interativo Build 42 (Canvas + Pan + Zoom + Pin)
    // ---------------------------------------------------------
    let pzMapData = null;
    let pzMapLoading = false;
    let pzMapCam = { x: 8500, y: 8000, scale: 0.055 };
    let pzMapMarker = null; // { x, y, z, label }
    let pzMapBound = false;
    let pzMapZ = 0;
    let pzZMeta = { minZ: -17, maxZ: 27, floorCounts: {} };
    const pzRoomsCache = {};

    async function ensurePzMapLoaded() {
      if (pzMapData) {
        resizeAndDrawPzMap();
        return;
      }
      if (pzMapLoading) return;
      pzMapLoading = true;
      const infoEl = document.getElementById('mapClickedInfo');
      if (infoEl && !pzMapMarker) infoEl.textContent = 'Carregando vetor e andares do mapa Build 42...';
      try {
        const [vRes, zRes] = await Promise.all([
          fetch('/api/map/vector'),
          fetch('/api/map/zlevels')
        ]);
        const data = await vRes.json();
        const zData = await zRes.json();
        if (zData.ok) {
          pzZMeta = { minZ: zData.minZ ?? -17, maxZ: zData.maxZ ?? 27, floorCounts: zData.floorCounts || {} };
        }
        if (data.ok) {
          pzMapData = data;
          const jumpSel = document.getElementById('mapJumpCity');
          if (jumpSel && Array.isArray(data.towns)) {
            jumpSel.innerHTML = '<option value="">Ir para cidade...</option>' +
              data.towns.map(t => '<option value="' + t.x + ',' + t.y + '">' + escHtml(t.name) + ' (' + t.x + ', ' + t.y + ')</option>').join('') +
              '<option value="5578,12463,-17">Bunker Militar Secreto (Z=-17)</option>' +
              '<option value="12640,1750,27">Edifício Bateman Louisville (Z=27)</option>';
          }
          if (!pzMapMarker && infoEl) {
            infoEl.textContent = 'Clique no mapa para marcar um ponto vermelho (X, Y, Z=0).';
          }
          bindPzMapEvents();
          if (pzMapMarker) {
            focusMapOn(pzMapMarker.x, pzMapMarker.y, 2.4);
          } else {
            resetPzMapView();
          }
        }
      } catch (e) {
        if (infoEl) infoEl.textContent = 'Erro ao carregar mapa: ' + e.message;
      } finally {
        pzMapLoading = false;
      }
    }

    async function loadFloorRooms(z) {
      const zi = Math.round(Number(z) || 0);
      if (pzRoomsCache[zi]) return pzRoomsCache[zi];
      try {
        const res = await fetch('/api/map/floor?z=' + zi);
        const d = await res.json();
        if (d.ok && Array.isArray(d.rooms)) {
          pzRoomsCache[zi] = d.rooms;
          return d.rooms;
        }
      } catch (e) {}
      return [];
    }

    async function setPzFloor(newZ) {
      const clamped = Math.max(pzZMeta.minZ ?? -17, Math.min(pzZMeta.maxZ ?? 27, Math.round(newZ)));
      pzMapZ = clamped;
      const lbl = document.getElementById('mapFloorLabel');
      if (lbl) {
        lbl.textContent = 'Z=' + clamped;
        lbl.style.color = clamped < 0 ? '#22d3ee' : (clamped > 0 ? '#fbbf24' : '#38bdf8');
      }
      await loadFloorRooms(clamped);
      resizeAndDrawPzMap();
      if (pzMapMarker) {
        setMapMarker(pzMapMarker.x, pzMapMarker.y, true, clamped);
      }
    }

    let pzHasChangedFloor = false;

    function changePzFloor(delta) {
      if (delta !== 0) pzHasChangedFloor = true;
      setPzFloor(pzMapZ + delta);
    }

    function resetPzMapView() {
      const canvas = document.getElementById('pzMapCanvas');
      if (!canvas || !pzMapData) return;
      const w = canvas.clientWidth || 900;
      const h = canvas.clientHeight || 460;
      const b = pzMapData.bounds || { minX: 0, minY: 0, maxX: 19800, maxY: 15900 };
      const bw = Math.max(1, b.maxX - b.minX);
      const bh = Math.max(1, b.maxY - b.minY);
      pzMapCam.scale = Math.min(w / bw, h / bh) * 0.92;
      pzMapCam.x = (b.minX + b.maxX) / 2;
      pzMapCam.y = (b.minY + b.maxY) / 2;
      resizeAndDrawPzMap();
    }

    function focusMapOn(wx, wy, zoomScale) {
      pzMapCam.x = Number(wx) || 8500;
      pzMapCam.y = Number(wy) || 8000;
      if (zoomScale) pzMapCam.scale = zoomScale;
      resizeAndDrawPzMap();
    }

    function jumpMapToSelectedCity() {
      const v = document.getElementById('mapJumpCity')?.value;
      if (!v) return;
      const parts = v.split(',');
      if (parts.length >= 2) {
        const x = Number(parts[0]), y = Number(parts[1]);
        const targetZ = parts.length >= 3 ? Number(parts[2]) : 0;
        setPzFloor(targetZ);
        focusMapOn(x, y, parts.length >= 3 ? 1.8 : 0.42);
      }
    }

    async function setMapMarker(wx, wy, updateDraftSpawn = true, wz = null) {
      const x = Math.round(wx);
      const y = Math.round(wy);
      const z = wz !== null ? Math.round(Number(wz) || 0) : pzMapZ;
      pzMapMarker = { x, y, z, label: 'X=' + x + ', Y=' + y + ', Z=' + z };
      resizeAndDrawPzMap();
      const infoEl = document.getElementById('mapClickedInfo');
      if (infoEl) infoEl.textContent = 'Ponto Vermelho: X=' + x + ', Y=' + y + ', Z=' + z + ' (consultando...)';
      try {
        const res = await fetch('/api/map/describe?x=' + x + '&y=' + y + '&z=' + z);
        const d = await res.json();
        if (d.ok) {
          pzMapMarker.label = d.town + ' | ' + d.street + ' (' + x + ', ' + y + ', Z=' + z + ')';
          if (infoEl) {
            infoEl.textContent = 'Ponto Vermelho: X=' + x + ', Y=' + y + ', Z=' + z + ' — ' + d.town + ' · ' + d.street + ' [' + d.buildingLabel + ']';
          }
          if (updateDraftSpawn) {
            if (!currentDraftMeta) currentDraftMeta = {};
            currentDraftMeta.spawnLocation = {
              town: d.town,
              baseTown: d.baseTown,
              street: d.street,
              x, y, z,
              buildingType: d.buildingLabel,
              buildingLabel: d.buildingLabel
            };
            refreshNpcPromptPreview();
          }
          resizeAndDrawPzMap();
        }
      } catch (e) {}
    }

    function bindPzMapEvents() {
      const canvas = document.getElementById('pzMapCanvas');
      if (!canvas || pzMapBound) return;
      pzMapBound = true;

      let dragging = false;
      let startClientX = 0, startClientY = 0;
      let startCamX = 0, startCamY = 0;
      let maxMoved = 0;

      const screenToWorld = (clientX, clientY) => {
        const rect = canvas.getBoundingClientRect();
        const sx = clientX - rect.left;
        const sy = clientY - rect.top;
        const wx = pzMapCam.x + (sx - rect.width / 2) / pzMapCam.scale;
        const wy = pzMapCam.y + (sy - rect.height / 2) / pzMapCam.scale;
        return { wx, wy, sx, sy, rect };
      };

      canvas.addEventListener('mousedown', (e) => {
        if (e.button !== 0) return;
        dragging = true;
        startClientX = e.clientX;
        startClientY = e.clientY;
        startCamX = pzMapCam.x;
        startCamY = pzMapCam.y;
        maxMoved = 0;
        canvas.style.cursor = 'grabbing';
      });

      window.addEventListener('mousemove', (e) => {
        const hoverEl = document.getElementById('mapHoverCoord');
        const rect = canvas.getBoundingClientRect();
        if (hoverEl && e.clientX >= rect.left && e.clientX <= rect.right && e.clientY >= rect.top && e.clientY <= rect.bottom) {
          const p = screenToWorld(e.clientX, e.clientY);
          hoverEl.textContent = 'Cursor: X=' + Math.round(p.wx) + ', Y=' + Math.round(p.wy);
        }
        if (!dragging) return;
        const dx = e.clientX - startClientX;
        const dy = e.clientY - startClientY;
        maxMoved = Math.max(maxMoved, Math.hypot(dx, dy));
        pzMapCam.x = startCamX - dx / pzMapCam.scale;
        pzMapCam.y = startCamY - dy / pzMapCam.scale;
        resizeAndDrawPzMap();
      });

      window.addEventListener('mouseup', (e) => {
        if (!dragging) return;
        dragging = false;
        canvas.style.cursor = 'grab';
        if (maxMoved < 5) {
          const rect = canvas.getBoundingClientRect();
          if (e.clientX >= rect.left && e.clientX <= rect.right && e.clientY >= rect.top && e.clientY <= rect.bottom) {
            const p = screenToWorld(e.clientX, e.clientY);
            setMapMarker(p.wx, p.wy, true);
          }
        }
      });

      canvas.addEventListener('wheel', (e) => {
        e.preventDefault();
        const pBefore = screenToWorld(e.clientX, e.clientY);
        const zoomFactor = e.deltaY < 0 ? 1.22 : (1 / 1.22);
        const nextScale = Math.max(0.03, Math.min(14.0, pzMapCam.scale * zoomFactor));
        pzMapCam.scale = nextScale;
        pzMapCam.x = pBefore.wx - (pBefore.sx - pBefore.rect.width / 2) / nextScale;
        pzMapCam.y = pBefore.wy - (pBefore.sy - pBefore.rect.height / 2) / nextScale;
        resizeAndDrawPzMap();
      }, { passive: false });

      window.addEventListener('resize', resizeAndDrawPzMap);
    }

    function resizeAndDrawPzMap() {
      const canvas = document.getElementById('pzMapCanvas');
      if (!canvas || canvas.offsetParent === null) return;
      const dpr = window.devicePixelRatio || 1;
      const cw = canvas.clientWidth || 900;
      const ch = canvas.clientHeight || 460;
      if (canvas.width !== Math.round(cw * dpr) || canvas.height !== Math.round(ch * dpr)) {
        canvas.width = Math.round(cw * dpr);
        canvas.height = Math.round(ch * dpr);
      }
      const ctx = canvas.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      // Fundo Knox Country
      ctx.fillStyle = '#0c1614';
      ctx.fillRect(0, 0, cw, ch);

      if (!pzMapData) return;

      const s = pzMapCam.scale;
      const halfW = (cw / 2) / s;
      const halfH = (ch / 2) / s;
      const vMinX = pzMapCam.x - halfW;
      const vMaxX = pzMapCam.x + halfW;
      const vMinY = pzMapCam.y - halfH;
      const vMaxY = pzMapCam.y + halfH;

      const toSX = (wx) => (wx - pzMapCam.x) * s + cw / 2;
      const toSY = (wy) => (wy - pzMapCam.y) * s + ch / 2;

      // Grade de celulas (300x300) quando houver zoom medio
      if (s >= 0.08) {
        ctx.strokeStyle = 'rgba(255,255,255,0.04)';
        ctx.lineWidth = 1;
        const gx0 = Math.floor(vMinX / 300) * 300;
        const gy0 = Math.floor(vMinY / 300) * 300;
        ctx.beginPath();
        for (let x = gx0; x <= vMaxX; x += 300) {
          const sx = toSX(x);
          ctx.moveTo(sx, 0); ctx.lineTo(sx, ch);
        }
        for (let y = gy0; y <= vMaxY; y += 300) {
          const sy = toSY(y);
          ctx.moveTo(0, sy); ctx.lineTo(cw, sy);
        }
        ctx.stroke();
      }

      // Rios e Agua (com stroke da mesma cor para eliminar frestas de 1px entre celulas)
      ctx.fillStyle = '#153a5b';
      ctx.strokeStyle = '#153a5b';
      ctx.lineWidth = 1;
      for (const poly of (pzMapData.water || [])) {
        ctx.beginPath();
        for (let i = 0; i < poly.length; i += 2) {
          const sx = toSX(poly[i]);
          const sy = toSY(poly[i + 1]);
          if (i === 0) ctx.moveTo(sx, sy);
          else ctx.lineTo(sx, sy);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }

      // Ruas locais (streets.xml) em zoom medio/alto
      if (s >= 0.22 && Array.isArray(pzMapData.streetLines)) {
        ctx.strokeStyle = 'rgba(71, 85, 105, 0.55)';
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        for (const st of pzMapData.streetLines) {
          const pts = st[1];
          if (!pts || pts.length < 4) continue;
          ctx.lineWidth = Math.max(1.2, (st[0] || 8) * s * 0.65);
          ctx.beginPath();
          for (let i = 0; i < pts.length; i += 2) {
            const sx = toSX(pts[i]);
            const sy = toSY(pts[i + 1]);
            if (i === 0) ctx.moveTo(sx, sy);
            else ctx.lineTo(sx, sy);
          }
          ctx.stroke();
        }
      }

      // Estradas e Ferrovias (Polygon vs LineString)
      for (const r of (pzMapData.roads || [])) {
        const t = r[0];
        const pts = r[1];
        const isLine = r[2] === 1;
        if (s < 0.05 && t === 'l') continue;
        const color = t === 'p' ? '#7c5f34' : (t === 'r' ? '#475569' : (t === 's' ? '#4b5563' : '#334155'));
        ctx.beginPath();
        for (let i = 0; i < pts.length; i += 2) {
          const sx = toSX(pts[i]);
          const sy = toSY(pts[i + 1]);
          if (i === 0) ctx.moveTo(sx, sy);
          else ctx.lineTo(sx, sy);
        }
        if (isLine) {
          ctx.strokeStyle = color;
          ctx.lineWidth = Math.max(1.5, 4 * s);
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          ctx.stroke();
        } else {
          ctx.closePath();
          ctx.fillStyle = color;
          ctx.fill();
        }
      }

      // Predios e Residencias (esmaecem quando visualizando poroes ou andares superiores)
      const isGround = pzMapZ === 0;
      const visibleBuildingLabels = [];
      for (const b of (pzMapData.buildings || [])) {
        const bx = b[0], by = b[1], bw = b[2], bh = b[3], cat = b[4], houseNum = b[5], bKind = b[6];
        if (bx + bw < vMinX || bx > vMaxX || by + bh < vMinY || by > vMaxY) continue;
        const sx = toSX(bx);
        const sy = toSY(by);
        const sw = Math.max(1.4, bw * s);
        const sh = Math.max(1.4, bh * s);
        if (isGround) {
          ctx.fillStyle = cat === 0 ? '#d97706' : (cat === 1 ? '#38bdf8' : '#94a3b8');
        } else {
          ctx.fillStyle = 'rgba(148, 163, 184, 0.14)';
        }
        ctx.fillRect(sx, sy, sw, sh);
        if (houseNum !== undefined && houseNum !== null && s >= 0.85 && sw >= 10 && sh >= 8) {
          const isGar = bKind === 'garagem';
          visibleBuildingLabels.push({ x: sx + sw / 2, y: sy + sh / 2 + 3.5, num: isGar ? ('G' + houseNum) : String(houseNum), isGar });
        }
      }

      // Salas e Comodos do Andar Atual (pzMapZ) — apenas retangulos/bordas, sem texto de nome de comodo
      const floorRooms = pzRoomsCache[pzMapZ] || [];
      if (floorRooms.length > 0 && (pzMapZ !== 0 || s >= 0.45)) {
        const roomFill = pzMapZ < 0 ? 'rgba(34, 211, 238, 0.55)' : (pzMapZ > 0 ? 'rgba(250, 204, 21, 0.52)' : 'rgba(251, 191, 36, 0.25)');
        const roomStroke = pzMapZ < 0 ? '#67e8f9' : (pzMapZ > 0 ? '#fde047' : 'rgba(255,255,255,0.22)');
        for (const rm of floorRooms) {
          const rx = rm[0], ry = rm[1], rw = rm[2], rh = rm[3];
          if (rx + rw < vMinX || rx > vMaxX || ry + rh < vMinY || ry > vMaxY) continue;
          const sx = toSX(rx);
          const sy = toSY(ry);
          const sw = Math.max(pzMapZ !== 0 ? 4 : 1.5, rw * s);
          const sh = Math.max(pzMapZ !== 0 ? 4 : 1.5, rh * s);
          ctx.fillStyle = roomFill;
          ctx.fillRect(sx, sy, sw, sh);
          if (s >= 0.6) {
            ctx.strokeStyle = roomStroke;
            ctx.lineWidth = 1;
            ctx.strokeRect(sx, sy, sw, sh);
          }
        }
      }

      // Numeracao das residencias/construcoes (visivel em todos os andares Z)
      if (visibleBuildingLabels.length > 0) {
        ctx.font = '700 11px JetBrains Mono, monospace';
        ctx.textAlign = 'center';
        for (const lbl of visibleBuildingLabels) {
          ctx.lineWidth = 3;
          ctx.strokeStyle = 'rgba(2, 6, 23, 0.9)';
          ctx.strokeText(lbl.num, lbl.x, lbl.y);
          ctx.fillStyle = pzMapZ === 0 ? '#ffffff' : (pzMapZ < 0 ? '#67e8f9' : '#fde047');
          ctx.fillText(lbl.num, lbl.x, lbl.y);
        }
      }

      // Nomes de Ruas (em zoom alto)
      if (s >= 0.45) {
        ctx.font = '11px Outfit, sans-serif';
        ctx.fillStyle = 'rgba(226,232,240,0.72)';
        ctx.textAlign = 'center';
        for (const st of (pzMapData.streets || [])) {
          if (st.x < vMinX || st.x > vMaxX || st.y < vMinY || st.y > vMaxY) continue;
          ctx.fillText(st.name, toSX(st.x), toSY(st.y));
        }
      }

      // Nomes das Cidades
      ctx.font = '600 13px Outfit, sans-serif';
      ctx.textAlign = 'center';
      for (const t of (pzMapData.towns || [])) {
        const sx = toSX(t.x);
        const sy = toSY(t.y);
        if (sx < -80 || sx > cw + 80 || sy < -30 || sy > ch + 30) continue;
        ctx.fillStyle = 'rgba(0,0,0,0.65)';
        ctx.fillText(t.name, sx + 1, sy + 1);
        ctx.fillStyle = '#f8fafc';
        ctx.fillText(t.name, sx, sy);
      }

      // Marcadores de NPCs Salvos (sempre visiveis em qualquer andar Z)
      for (const c of generatedChars) {
        if (!c.spawnLocation) continue;
        const sx = toSX(c.spawnLocation.x);
        const sy = toSY(c.spawnLocation.y);
        if (sx < -20 || sx > cw + 20 || sy < -20 || sy > ch + 20) continue;
        const cz = Number(c.spawnLocation.z ?? 0);
        const sameZ = cz === pzMapZ;
        ctx.beginPath();
        ctx.arc(sx, sy, sameZ ? 4.5 : 5, 0, Math.PI * 2);
        ctx.fillStyle = sameZ ? '#34d399' : '#22d3ee';
        ctx.fill();
        ctx.strokeStyle = sameZ ? '#064e3b' : '#ffffff';
        ctx.lineWidth = 1.5;
        ctx.stroke();
        if (!sameZ && s >= 0.2) {
          ctx.font = '600 10px JetBrains Mono, monospace';
          ctx.fillStyle = '#67e8f9';
          ctx.textAlign = 'left';
          ctx.fillText('Z=' + cz, sx + 7, sy + 3);
        }
      }

      // Marcador Vermelho do Clique / Spawn Atual (visivel mesmo quando Z != pzMapZ)
      if (pzMapMarker) {
        const mx = toSX(pzMapMarker.x);
        const my = toSY(pzMapMarker.y);
        const mz = Number(pzMapMarker.z ?? 0);
        const diffZ = mz !== pzMapZ;

        ctx.beginPath();
        ctx.arc(mx, my, 13, 0, Math.PI * 2);
        ctx.fillStyle = diffZ ? 'rgba(34, 211, 238, 0.22)' : 'rgba(239, 68, 68, 0.22)';
        ctx.fill();
        if (diffZ) {
          ctx.save();
          ctx.setLineDash([3, 3]);
          ctx.strokeStyle = mz < 0 ? '#22d3ee' : '#fbbf24';
          ctx.lineWidth = 1.5;
          ctx.stroke();
          ctx.restore();
        }

        ctx.beginPath();
        ctx.arc(mx, my, 6, 0, Math.PI * 2);
        ctx.fillStyle = '#ef4444';
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2;
        ctx.stroke();

        const coordTag = '(' + pzMapMarker.x + ', ' + pzMapMarker.y + ', Z=' + mz + ')';
        ctx.font = '600 11px JetBrains Mono, monospace';
        const tw = ctx.measureText(coordTag).width;
        ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
        ctx.fillRect(mx + 8, my - 9, tw + 8, 17);
        ctx.fillStyle = diffZ ? '#67e8f9' : '#fca5a5';
        ctx.textAlign = 'left';
        ctx.fillText(coordTag, mx + 12, my + 3);
      }
    }

    async function pollStatus() {
      const pill = document.getElementById('serverStatusPill');
      const txt = document.getElementById('serverStatusText');
      if (!pill || !txt) return;
      try {
        const res = await fetch('/api/status');
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const data = await res.json();
        if (data.zomboidDetected) {
          pill.className = 'status-pill';
          txt.textContent = 'PZ Conectado (Em jogo)';
        } else if (data.zomboidProcAlive) {
          pill.className = 'status-pill menu';
          txt.textContent = 'PZ Aberto (Menu / Aguardando save)';
        } else {
          pill.className = 'status-pill disconnected';
          txt.textContent = 'PZ Desconectado';
        }
      } catch (e) {
        pill.className = 'status-pill disconnected';
        txt.textContent = 'Servidor Offline';
      }
    }

    window.addEventListener('beforeunload', () => {
      if (sttLiveState.enabled) {
        stopSttMic({ flushPending: false });
      }
    });

    loadConfig();
    loadVoices();
    loadMapTowns();
    loadCharacters();
    refreshNpcPromptPreview();
    pollStatus();
    pollLogs();
    setInterval(pollStatus, 3000);
    setInterval(pollLogs, 1500);
