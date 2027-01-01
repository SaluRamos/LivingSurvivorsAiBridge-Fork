let currentProvider = "gemini";
    let currentCharacterProvider = "same";
    let currentTtsProvider = "kokoro";
    let ttsModelsCatalog = [];
    let savedSttProvider = "local";
    let savedSttLocalUrl = "http://127.0.0.1:8000/v1/audio/transcriptions";
    let savedSttVoiceIsolation = "standard";
    let configLoaded = false;
    let configRetryTimer = null;
    const sttAudioPreviewState = {
      recording: false,
      busy: false,
      stream: null,
      audioContext: null,
      sourceNode: null,
      processorNode: null,
      silentGainNode: null,
      chunks: [],
      sampleCount: 0,
      sampleRate: 48000,
      startedAt: 0,
      timer: null,
      rawWavBlob: null,
      audioUrls: {},
      noiseReductionDb: {}
    };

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
    }

    function selectTtsProvider(id) {
      currentTtsProvider = id || 'kokoro';
      const sel = document.getElementById('ttsProviderSelect');
      if (sel) sel.value = currentTtsProvider;
      updateTtsLabelsUi();
      const info = ttsModelsCatalog.find(m => m.id === currentTtsProvider);
      if (window.NpcStudio?.refreshVoices) void window.NpcStudio.refreshVoices(currentTtsProvider);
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
      const activeTab = ['npc-studio', 'stt', 'animation-viewer'].includes(tab) ? tab : 'main';
      if (activeTab !== 'stt' && sttAudioPreviewState.recording) {
        void stopSttAudioPreviewRecording();
      }
      document.getElementById('tabMain').style.display = activeTab === 'main' ? 'grid' : 'none';
      const npcStudioEl = document.getElementById('tabNpcStudio');
      if (npcStudioEl) npcStudioEl.style.display = activeTab === 'npc-studio' ? 'flex' : 'none';
      document.getElementById('tabStt').style.display = activeTab === 'stt' ? 'flex' : 'none';
      document.getElementById('tabAnimationViewer').style.display = activeTab === 'animation-viewer' ? 'flex' : 'none';
      document.getElementById('tabBtnMain').className = 'btn ' + (activeTab === 'main' ? 'btn-primary' : 'btn-secondary');
      const npcStudioBtn = document.getElementById('tabBtnNpcStudio');
      if (npcStudioBtn) npcStudioBtn.className = 'btn ' + (activeTab === 'npc-studio' ? 'btn-primary' : 'btn-secondary');
      document.getElementById('tabBtnStt').className = 'btn ' + (activeTab === 'stt' ? 'btn-primary' : 'btn-secondary');
      document.getElementById('tabBtnAnimationViewer').className = 'btn ' + (activeTab === 'animation-viewer' ? 'btn-primary' : 'btn-secondary');
      if (activeTab !== 'npc-studio' && sttExternalSink) {
        stopSttMic({ flushPending: false });
        sttExternalSink = null;
      }
      if (activeTab === 'npc-studio') {
        window.NpcStudio?.open();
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
      lastStatusNote: '',
      sessionSttMs: 0,
      lastTranscMs: 0
    };

    let sttExternalSink = null;

    function getExternalSttSnapshot() {
      return {
        enabled: sttLiveState.enabled,
        starting: sttLiveState.starting,
        isSpeaking: sttLiveState.isSpeaking,
        inFlight: sttLiveState.inFlight,
        statusNote: sttLiveState.lastStatusNote,
        externalActive: Boolean(sttExternalSink)
      };
    }

    function getSttMethodDescription(provider, localUrl) {
      const p = String(provider || 'local').toLowerCase();
      if (p === 'gemini') return 'Google Gemini (nuvem)';
      if (p === 'groq') return 'Groq Whisper Large v3 Turbo (nuvem)';
      if (p === 'openai') return 'OpenAI Whisper (nuvem)';
      return 'Local — Whisper (' + (localUrl || 'http://127.0.0.1:8000/v1/audio/transcriptions') + ')';
    }

    function getVoiceIsolationLabel(mode) {
      const m = String(mode || 'standard').toLowerCase();
      if (m === 'off') return 'Sem supressão';
      return 'Supressão de ruído';
    }

    function updateSttActiveMethodLabel() {
      const el = document.getElementById('sttActiveMethodLabel');
      if (!el) return;
      el.textContent = 'Método STT ativo: ' + getSttMethodDescription(savedSttProvider, savedSttLocalUrl) +
        ' · Supressão de ruído: ' + getVoiceIsolationLabel(savedSttVoiceIsolation);
    }

    function applyLiveBrowserAudioFilters() {
      const mode = String(savedSttVoiceIsolation || 'standard').toLowerCase();
      if (sttLiveState.highPassNode) {
        sttLiveState.highPassNode.frequency.value = mode === 'off' ? 10 : 95;
      }
      if (sttLiveState.lowPassNode) {
        sttLiveState.lowPassNode.frequency.value = mode === 'off' ? 20000 : 7200;
      }
    }

    async function onQuickIsolationChange(mode) {
      const norm = String(mode) === 'off' ? 'off' : 'standard';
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

    function setSttAudioPreviewStatus(message, isError = false) {
      const status = document.getElementById('sttAudioPreviewStatus');
      if (!status) return;
      status.textContent = message;
      status.style.color = isError ? '#fca5a5' : '';
    }

    function updateSttAudioPreviewUi() {
      const recordButton = document.getElementById('btnSttAudioPreviewRecord');
      const playback = document.getElementById('sttAudioPreviewPlayback');
      const ready = Boolean(sttAudioPreviewState.rawWavBlob);
      if (recordButton) {
        recordButton.disabled = sttAudioPreviewState.busy;
        recordButton.className = sttAudioPreviewState.recording ? 'btn btn-danger-active' : 'btn btn-secondary';
        recordButton.textContent = sttAudioPreviewState.recording ? 'Parar gravação' : 'Gravar áudio de teste';
      }
      if (playback) playback.style.display = ready ? 'flex' : 'none';
      for (const id of ['btnSttPreviewOff', 'btnSttPreviewSuppressed']) {
        const button = document.getElementById(id);
        if (button) button.disabled = !ready || sttAudioPreviewState.recording || sttAudioPreviewState.busy;
      }
    }

    function clearSttAudioPreviewUrls() {
      for (const objectUrl of Object.values(sttAudioPreviewState.audioUrls)) {
        URL.revokeObjectURL(objectUrl);
      }
      sttAudioPreviewState.audioUrls = {};
      sttAudioPreviewState.noiseReductionDb = {};
      const player = document.getElementById('sttAudioPreviewPlayer');
      if (player) {
        player.pause();
        player.removeAttribute('src');
        player.load();
      }
    }

    async function toggleSttAudioPreviewRecording() {
      if (sttAudioPreviewState.recording) {
        await stopSttAudioPreviewRecording();
        return;
      }
      if (sttLiveState.enabled || sttLiveState.starting) {
        setSttAudioPreviewStatus('Pare primeiro o microfone de transcrição para gravar a comparação.', true);
        return;
      }
      if (!navigator.mediaDevices?.getUserMedia) {
        setSttAudioPreviewStatus('Este navegador não oferece captura de áudio compatível.', true);
        return;
      }
      const AudioContextCtor = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextCtor || !window.SttLiveUtils) {
        setSttAudioPreviewStatus('A captura Web Audio não está disponível neste navegador.', true);
        return;
      }

      clearSttAudioPreviewUrls();
      sttAudioPreviewState.rawWavBlob = null;
      sttAudioPreviewState.chunks = [];
      sttAudioPreviewState.sampleCount = 0;
      sttAudioPreviewState.busy = true;
      updateSttAudioPreviewUi();
      setSttAudioPreviewStatus('Solicitando acesso ao microfone...');
      let stream = null;
      let audioContext = null;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            channelCount: { ideal: 1 },
            echoCancellation: false,
            noiseSuppression: false,
            autoGainControl: false
          }
        });
        audioContext = new AudioContextCtor();
        await audioContext.resume();
        const sourceNode = audioContext.createMediaStreamSource(stream);
        const processorNode = audioContext.createScriptProcessor(4096, 1, 1);
        const silentGainNode = audioContext.createGain();
        silentGainNode.gain.value = 0;
        processorNode.onaudioprocess = (event) => {
          if (!sttAudioPreviewState.recording) return;
          const input = event.inputBuffer.getChannelData(0);
          const copy = new Float32Array(input.length);
          copy.set(input);
          sttAudioPreviewState.chunks.push(copy);
          sttAudioPreviewState.sampleCount += copy.length;
          if (sttAudioPreviewState.sampleCount >= sttAudioPreviewState.sampleRate * 30) {
            void stopSttAudioPreviewRecording();
          }
        };
        sourceNode.connect(processorNode);
        processorNode.connect(silentGainNode);
        silentGainNode.connect(audioContext.destination);

        sttAudioPreviewState.recording = true;
        sttAudioPreviewState.stream = stream;
        sttAudioPreviewState.audioContext = audioContext;
        sttAudioPreviewState.sourceNode = sourceNode;
        sttAudioPreviewState.processorNode = processorNode;
        sttAudioPreviewState.silentGainNode = silentGainNode;
        sttAudioPreviewState.sampleRate = audioContext.sampleRate;
        sttAudioPreviewState.busy = false;
        sttAudioPreviewState.startedAt = Date.now();
        sttAudioPreviewState.timer = setInterval(() => {
          const seconds = Math.min(30, Math.floor((Date.now() - sttAudioPreviewState.startedAt) / 1000));
          setSttAudioPreviewStatus('Gravando áudio bruto... ' + seconds + 's / 30s.');
        }, 250);
        updateSttAudioPreviewUi();
        setSttAudioPreviewStatus('Gravando áudio bruto... 0s / 30s.');
      } catch (err) {
        for (const track of (stream?.getTracks() || [])) track.stop();
        if (audioContext && audioContext.state !== 'closed') await audioContext.close().catch(() => {});
        sttAudioPreviewState.recording = false;
        sttAudioPreviewState.busy = false;
        setSttAudioPreviewStatus('Não foi possível gravar: ' + err.message, true);
        updateSttAudioPreviewUi();
      }
    }

    async function stopSttAudioPreviewRecording() {
      if (!sttAudioPreviewState.recording) return;
      sttAudioPreviewState.recording = false;
      if (sttAudioPreviewState.timer) clearInterval(sttAudioPreviewState.timer);
      sttAudioPreviewState.timer = null;
      try { sttAudioPreviewState.sourceNode?.disconnect(); } catch (e) {}
      try { sttAudioPreviewState.processorNode?.disconnect(); } catch (e) {}
      try { sttAudioPreviewState.silentGainNode?.disconnect(); } catch (e) {}
      for (const track of (sttAudioPreviewState.stream?.getTracks() || [])) track.stop();
      const audioContext = sttAudioPreviewState.audioContext;
      sttAudioPreviewState.stream = null;
      sttAudioPreviewState.sourceNode = null;
      sttAudioPreviewState.processorNode = null;
      sttAudioPreviewState.silentGainNode = null;
      sttAudioPreviewState.audioContext = null;
      if (audioContext && audioContext.state !== 'closed') await audioContext.close().catch(() => {});

      const sampleCount = sttAudioPreviewState.sampleCount;
      if (sampleCount < sttAudioPreviewState.sampleRate) {
        sttAudioPreviewState.chunks = [];
        sttAudioPreviewState.sampleCount = 0;
        setSttAudioPreviewStatus('A gravação ficou curta demais. Grave pelo menos 1 segundo.', true);
        updateSttAudioPreviewUi();
        return;
      }
      const samples = window.SttLiveUtils.mergeFloat32Chunks(sttAudioPreviewState.chunks);
      const wavBytes = window.SttLiveUtils.encodePcmWavBytes(samples, sttAudioPreviewState.sampleRate);
      sttAudioPreviewState.rawWavBlob = new Blob([wavBytes], { type: 'audio/wav' });
      sttAudioPreviewState.chunks = [];
      updateSttAudioPreviewUi();
      setSttAudioPreviewStatus('Áudio pronto. Escolha um dos três modos para ouvir a mesma gravação.');
    }

    async function playSttAudioPreview(mode) {
      const modeConfig = {
        off: { button: 'btnSttPreviewOff', label: 'sem supressão' },
        standard: { button: 'btnSttPreviewSuppressed', label: 'supressão de ruído' }
      }[mode];
      if (!modeConfig || !sttAudioPreviewState.rawWavBlob || sttAudioPreviewState.busy) return;

      sttAudioPreviewState.busy = true;
      updateSttAudioPreviewUi();
      let objectUrl = sttAudioPreviewState.audioUrls[mode];
      let reductionLabel = Number.isFinite(sttAudioPreviewState.noiseReductionDb[mode])
        ? ' (redução medida ' + sttAudioPreviewState.noiseReductionDb[mode] + ' dB)'
        : '';
      try {
        if (!objectUrl && mode === 'off') {
          objectUrl = URL.createObjectURL(sttAudioPreviewState.rawWavBlob);
          sttAudioPreviewState.audioUrls[mode] = objectUrl;
        } else if (!objectUrl) {
          setSttAudioPreviewStatus('Aplicando ' + modeConfig.label + '...');
          const response = await fetch('/api/stt-audio-preview?mode=' + encodeURIComponent(mode), {
            method: 'POST',
            headers: { 'Content-Type': 'audio/wav' },
            body: sttAudioPreviewState.rawWavBlob
          });
          if (!response.ok) {
            const responseText = await response.text();
            let errorMessage = responseText || 'Falha ao aplicar a supressão.';
            try { errorMessage = JSON.parse(responseText).error || errorMessage; } catch (e) {}
            throw new Error(errorMessage);
          }
          const resultBlob = await response.blob();
          const reductionHeader = response.headers.get('X-Stt-Preview-Noise-Reduction-Db');
          if (reductionHeader !== null) {
            const reductionDb = Number(reductionHeader);
            if (Number.isFinite(reductionDb)) {
              sttAudioPreviewState.noiseReductionDb[mode] = reductionDb;
              reductionLabel = ' (redução medida ' + reductionDb + ' dB)';
            }
          }
          objectUrl = URL.createObjectURL(resultBlob);
          sttAudioPreviewState.audioUrls[mode] = objectUrl;
        }

        const player = document.getElementById('sttAudioPreviewPlayer');
        if (!player) return;
        player.pause();
        player.src = objectUrl;
        player.load();
        await player.play();
        const buttonIds = ['btnSttPreviewOff', 'btnSttPreviewSuppressed'];
        for (const id of buttonIds) {
          const button = document.getElementById(id);
          if (button) button.className = id === modeConfig.button ? 'btn btn-primary' : 'btn btn-secondary';
        }
        setSttAudioPreviewStatus('Reproduzindo ' + modeConfig.label + reductionLabel + '.');
      } catch (err) {
        setSttAudioPreviewStatus('Não foi possível reproduzir: ' + err.message, true);
      } finally {
        sttAudioPreviewState.busy = false;
        updateSttAudioPreviewUi();
      }
    }

    function setSttBanner(message, isError = false) {
      if (isError && message && sttExternalSink && typeof sttExternalSink.onError === 'function') {
        sttExternalSink.onError(message);
        return;
      }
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
      const text = window.SttLiveUtils
        ? window.SttLiveUtils.formatLiveTranscript(sttLiveState.committedText, sttLiveState.livePartialText)
        : [sttLiveState.committedText, sttLiveState.livePartialText].filter(Boolean).join(' ').trim();
      if (sttExternalSink && typeof sttExternalSink.onTranscript === 'function') {
        const sttMs = Math.max(0, Math.round(sttLiveState.sessionSttMs || sttLiveState.lastTranscMs || 0));
        sttExternalSink.onTranscript(text, sttLiveState.committedText, sttLiveState.livePartialText, { sttMs });
        return;
      }
      const result = document.getElementById('sttTestResult');
      if (!result) return;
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
      if (sttExternalSink && typeof sttExternalSink.onStateChange === 'function') {
        sttExternalSink.onStateChange(getExternalSttSnapshot());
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
          sttLiveState.lastTranscMs = elapsedMs;
          if (job.isFinal) {
            sttLiveState.sessionSttMs += elapsedMs;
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
        sttExternalSink = null;
        await startSttMic();
      }
    }

    window.LivingTranscripter = {
      getState: getExternalSttSnapshot,
      async toggleForExternal(sink) {
        if (sttLiveState.starting) return;
        if (sttLiveState.enabled) {
          await stopSttMic({ flushPending: true });
          return;
        }
        sttLiveState.clearEpoch += 1;
        sttLiveState.committedText = '';
        sttLiveState.livePartialText = '';
        sttLiveState.partialUtteranceId = 0;
        sttLiveState.lastCompletedPartialUtteranceId = 0;
        sttLiveState.lastCompletedPartialSamples = 0;
        sttLiveState.lastStatusNote = '';
        sttLiveState.sessionSttMs = 0;
        sttLiveState.lastTranscMs = 0;
        sttExternalSink = sink || null;
        updateSttMicUiState();
        await startSttMic();
      },
      async stopExternal(opts = { flushPending: true }) {
        if (!sttExternalSink) return;
        if (sttLiveState.enabled) {
          await stopSttMic(opts);
        }
        if (!opts?.flushPending) {
          sttExternalSink = null;
        }
      }
    };

    async function startSttMic() {
      if (sttAudioPreviewState.recording) {
        setSttBanner('Finalize a gravação de comparação antes de iniciar o microfone de transcrição.', true);
        return;
      }
      if (!navigator.mediaDevices?.getUserMedia) {
        setSttBanner('Este navegador não oferece captura de áudio compatível. Use Chrome ou Edge em http://localhost:3000.', true);
        return;
      }
      const AudioContextCtor = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextCtor) {
        setSttBanner('Web Audio API não está disponível neste navegador.', true);
        return;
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
        savedSttVoiceIsolation = data.sttVoiceIsolation === 'off' ? 'off' : 'standard';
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
        if (window.NpcStudio?.refreshVoices) void window.NpcStudio.refreshVoices(ttsProvider);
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
      const box = document.getElementById('alertBox');
      if (!box) return;
      box.textContent = msg;
      box.className = 'alert-banner ' + (isError ? 'alert-error' : 'alert-success');
      box.style.display = 'block';
      setTimeout(() => { box.style.display = 'none'; }, 8000);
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

    function escHtml(s) {
      return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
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
    pollStatus();
    pollLogs();
    setInterval(pollStatus, 3000);
    setInterval(pollLogs, 1500);
