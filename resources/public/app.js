let currentProvider = "gemini";
    let currentCharacterProvider = "same";
    let currentTtsProvider = "kokoro";
    let savedTtsProvider = "kokoro";
    let currentTtsLanguage = "pt-br";
    let savedTtsLanguage = "pt-br";
    let ttsTestInProgress = false;
    let ttsModelsCatalog = [];
    let ttsLanguagesCatalog = [];
    let savedSttProvider = "local";
    let savedSttLocalUrl = "http://127.0.0.1:8000/v1/audio/transcriptions";
    let savedSttVoiceIsolation = "standard";
    let lastSttProviderResult = null;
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

    function normalizeClientTtsLang(code) {
      const raw = String(code || "pt-br").trim().toLowerCase().replace(/_/g, "-");
      if (raw === "pt" || raw === "pt-pt") return "pt-br";
      if (raw === "en") return "en-us";
      return raw || "pt-br";
    }

    function isModelSupportingLanguage(model, languageCode) {
      const target = normalizeClientTtsLang(languageCode);
      const langs = Array.isArray(model?.languages) ? model.languages : [];
      return langs.some(lang => normalizeClientTtsLang(lang) === target);
    }

    function getTtsLanguageLabel(code) {
      const norm = normalizeClientTtsLang(code);
      const found = ttsLanguagesCatalog.find(entry => entry.code === norm);
      return found ? `${found.label} [${found.shortLabel}]` : norm.toUpperCase();
    }

    function renderTtsLanguageOptions(selectedLang) {
      const sel = document.getElementById('ttsLanguageSelect');
      if (!sel || ttsLanguagesCatalog.length === 0) return;
      sel.innerHTML = '';
      for (const entry of ttsLanguagesCatalog) {
        const opt = document.createElement('option');
        opt.value = entry.code;
        opt.textContent = `${entry.label} [${entry.shortLabel}]`;
        sel.appendChild(opt);
      }
      const normalized = normalizeClientTtsLang(selectedLang);
      sel.value = ttsLanguagesCatalog.some(entry => entry.code === normalized)
        ? normalized
        : (ttsLanguagesCatalog[0]?.code || 'pt-br');
      currentTtsLanguage = sel.value;
    }

    function renderTtsProviderOptions(preferredProvider) {
      const sel = document.getElementById('ttsProviderSelect');
      if (!sel || ttsModelsCatalog.length === 0) return;
      const langShort = (ttsLanguagesCatalog.find(entry => entry.code === currentTtsLanguage)?.shortLabel)
        || currentTtsLanguage.toUpperCase();

      sel.innerHTML = '';
      let blockedCount = 0;
      let firstCompatible = null;
      for (const m of ttsModelsCatalog) {
        const compatible = isModelSupportingLanguage(m, currentTtsLanguage);
        if (compatible && !firstCompatible) firstCompatible = m.id;
        if (!compatible) blockedCount++;
        const opt = document.createElement('option');
        opt.value = m.id;
        opt.disabled = !compatible;
        const baseText = m.supportsZeroShotCloning ? `${m.label} · Zero-Shot` : m.label;
        opt.textContent = compatible ? baseText : `${baseText} — bloqueado: não suporta ${langShort}`;
        sel.appendChild(opt);
      }

      const desired = String(preferredProvider || currentTtsProvider || 'kokoro').toLowerCase();
      const desiredModel = ttsModelsCatalog.find(m => m.id === desired);
      const desiredCompatible = desiredModel && isModelSupportingLanguage(desiredModel, currentTtsLanguage);
      const resolvedId = desiredCompatible ? desired : (firstCompatible || desired);

      const noteEl = document.getElementById('ttsLanguageCompatibilityNote');
      if (noteEl) {
        if (!desiredCompatible && desiredModel) {
          noteEl.textContent = `${getSelectedTtsShortName(desiredModel.id)} foi bloqueado por não suportar ${langShort}; selecionado automaticamente ${getSelectedTtsShortName(resolvedId)}.`;
          noteEl.style.color = '#fbbf24';
        } else if (blockedCount > 0) {
          noteEl.textContent = `${blockedCount} motor(es) bloqueado(s) por não suportarem ${langShort}.`;
          noteEl.style.color = '#94a3b8';
        } else {
          noteEl.textContent = `Todos os motores suportam ${langShort}.`;
          noteEl.style.color = '#94a3b8';
        }
      }

      selectTtsProvider(resolvedId);
    }

    function onTtsLanguageChange(langCode) {
      currentTtsLanguage = normalizeClientTtsLang(langCode);
      renderTtsProviderOptions(currentTtsProvider);
    }

    async function loadTtsModels(selectedId, selectedLanguage) {
      try {
        const res = await fetch('/api/tts/models');
        const data = await res.json();
        if (!data.ok || !Array.isArray(data.models)) return;
        ttsModelsCatalog = data.models;
        ttsLanguagesCatalog = Array.isArray(data.languages) ? data.languages : [];
        renderTtsLanguageOptions(selectedLanguage || data.activeLanguage || 'pt-br');
        renderTtsProviderOptions(selectedId || data.active || 'kokoro');
      } catch (e) {}
    }

    function formatTtsVoiceTestLabel(voiceId, providerId) {
      const p = String(providerId || '').toLowerCase();
      if (p === 'neutts-mini') {
        const map = {
          beatriz: 'beatriz (PT-BR Fem)', rafael: 'rafael (PT-BR Masc)',
          amelia: 'amelia (EN Fem)', oscar: 'oscar (EN Masc)'
        };
        if (map[voiceId]) return map[voiceId];
      }
      const prefixMap = {
        pf: 'PT-BR Fem', pm: 'PT-BR Masc', af: 'EN-US Fem', am: 'EN-US Masc',
        bf: 'EN-UK Fem', bm: 'EN-UK Masc', ef: 'ES Fem', em: 'ES Masc',
        ff: 'FR Fem', hf: 'HI Fem', hm: 'HI Masc', if: 'IT Fem', im: 'IT Masc',
        jf: 'JA Fem', jm: 'JA Masc', zf: 'ZH Fem', zm: 'ZH Masc'
      };
      const pref = String(voiceId || '').slice(0, 2);
      return prefixMap[pref] ? `${voiceId} (${prefixMap[pref]})` : String(voiceId || '');
    }

    async function loadTtsTestVoices(preferredVoice = null) {
      const sel = document.getElementById('ttsTestVoiceSelect');
      const langBadge = document.getElementById('ttsTestActiveLangLabel');
      if (langBadge) {
        langBadge.textContent = getTtsLanguageLabel(savedTtsLanguage);
      }
      updateZeroShotPanelVisibility();
      if (!sel || !configLoaded) return;
      const prev = preferredVoice || sel.value;
      try {
        const res = await fetch('/api/voices?provider=' + encodeURIComponent(savedTtsProvider));
        const data = await res.json();
        if (!data.ok || !Array.isArray(data.voices)) return;
        updateZeroShotPanelVisibility(data.supportsZeroShotCloning);
        sel.innerHTML = '';
        for (const v of data.voices) {
          const opt = document.createElement('option');
          opt.value = v;
          opt.textContent = formatTtsVoiceTestLabel(v, savedTtsProvider);
          sel.appendChild(opt);
        }
        const preferredDefault = data.presets?.[0]?.voice || data.voices[0] || '';
        sel.value = (prev && data.voices.includes(prev)) ? prev : preferredDefault;
      } catch (e) {}
    }

    function updateZeroShotPanelVisibility(explicitSupport) {
      const panel = document.getElementById('ttsZeroShotPanel');
      if (!panel) return;
      const modelInfo = ttsModelsCatalog.find(model => model.id === savedTtsProvider);
      const supported = typeof explicitSupport === 'boolean'
        ? explicitSupport
        : Boolean(modelInfo?.supportsZeroShotCloning);
      panel.style.display = supported ? 'flex' : 'none';
    }

    function setZeroShotCloneProgress(percent, label) {
      const wrap = document.getElementById('ttsCloneProgressWrap');
      const fill = document.getElementById('ttsCloneProgressFill');
      const text = document.getElementById('ttsCloneProgressText');
      if (wrap) wrap.hidden = false;
      const pct = Math.max(0, Math.min(100, Math.round(Number(percent) || 0)));
      if (fill) fill.style.width = pct + '%';
      if (text) text.textContent = label ? `${pct}% · ${label}` : `${pct}%`;
    }

    function setZeroShotCloneStatus(message, isError = false, isSuccess = false) {
      const el = document.getElementById('ttsCloneStatus');
      if (!el) return;
      el.textContent = message || '';
      el.style.color = isError ? '#fca5a5' : (isSuccess ? '#86efac' : '#94a3b8');
    }

    function encodeMonoPcmWav24k(samples) {
      const sampleRate = 24000;
      const dataBytes = samples.length * 2;
      const buffer = new ArrayBuffer(44 + dataBytes);
      const view = new DataView(buffer);
      const writeAscii = (offset, str) => {
        for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
      };
      writeAscii(0, 'RIFF');
      view.setUint32(4, 36 + dataBytes, true);
      writeAscii(8, 'WAVEfmt ');
      view.setUint32(16, 16, true);
      view.setUint16(20, 1, true);
      view.setUint16(22, 1, true);
      view.setUint32(24, sampleRate, true);
      view.setUint32(28, sampleRate * 2, true);
      view.setUint16(32, 2, true);
      view.setUint16(34, 16, true);
      writeAscii(36, 'data');
      view.setUint32(40, dataBytes, true);
      let offset = 44;
      for (let i = 0; i < samples.length; i++) {
        const s = Math.max(-1, Math.min(1, samples[i]));
        view.setInt16(offset, s < 0 ? s * 32768 : s * 32767, true);
        offset += 2;
      }
      return new Uint8Array(buffer);
    }

    function bytesToBase64(bytes) {
      let binary = '';
      const chunk = 0x8000;
      for (let i = 0; i < bytes.length; i += chunk) {
        binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
      }
      return btoa(binary);
    }

    async function convertAudioFileToWavBase64(file) {
      setZeroShotCloneProgress(15, 'Lendo arquivo...');
      const arrayBuf = await file.arrayBuffer();
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) {
        if (!file.name.toLowerCase().endsWith('.wav')) {
          throw new Error('Navegador sem suporte a conversão Web Audio; envie um arquivo .wav.');
        }
        return bytesToBase64(new Uint8Array(arrayBuf));
      }
      setZeroShotCloneProgress(40, 'Decodificando áudio...');
      const ctx = new AudioCtx();
      try {
        const decoded = await ctx.decodeAudioData(arrayBuf.slice(0));
        const targetRate = 24000;
        const length = Math.max(1, Math.ceil(decoded.duration * targetRate));
        setZeroShotCloneProgress(62, 'Convertendo para 24 kHz mono...');
        const offline = new OfflineAudioContext(1, length, targetRate);
        const mono = offline.createBuffer(1, decoded.length, decoded.sampleRate);
        const outCh = mono.getChannelData(0);
        const channels = decoded.numberOfChannels || 1;
        for (let c = 0; c < channels; c++) {
          const chData = decoded.getChannelData(c);
          for (let i = 0; i < decoded.length; i++) {
            outCh[i] += chData[i] / channels;
          }
        }
        const src = offline.createBufferSource();
        src.buffer = mono;
        src.connect(offline.destination);
        src.start(0);
        const rendered = await offline.startRendering();
        const wavBytes = encodeMonoPcmWav24k(rendered.getChannelData(0));
        return bytesToBase64(wavBytes);
      } finally {
        await ctx.close().catch(() => {});
      }
    }

    async function createZeroShotVoice() {
      const nameInput = document.getElementById('ttsCloneVoiceName');
      const fileInput = document.getElementById('ttsCloneVoiceFile');
      const saveBtn = document.getElementById('ttsCloneSaveBtn');
      const wrap = document.getElementById('ttsCloneProgressWrap');
      const rawName = nameInput?.value.trim() || '';
      const file = fileInput?.files?.[0];

      if (!rawName) {
        setZeroShotCloneStatus('Informe um nome único para a nova voz.', true);
        return;
      }
      if (!file) {
        setZeroShotCloneStatus('Selecione um arquivo de áudio para clonar a voz.', true);
        return;
      }

      const normalizedCheck = rawName.replace(/\s+/g, '_').toLowerCase();
      const existingOpts = Array.from(document.getElementById('ttsTestVoiceSelect')?.options || []);
      if (existingOpts.some(opt => String(opt.value || '').toLowerCase() === normalizedCheck)) {
        setZeroShotCloneStatus(`Já existe uma voz chamada "${rawName}". Escolha outro nome.`, true);
        return;
      }

      if (saveBtn) saveBtn.disabled = true;
      setZeroShotCloneStatus('Preparando áudio de referência...', false);
      try {
        const audioBase64 = await convertAudioFileToWavBase64(file);
        setZeroShotCloneProgress(82, 'Salvando no Bridge...');
        const res = await fetch('/api/voices/clone', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: rawName,
            provider: savedTtsProvider,
            audioBase64
          })
        });
        const data = await res.json();
        if (!res.ok || !data.ok) {
          throw new Error(data.error || `HTTP ${res.status}`);
        }
        setZeroShotCloneProgress(95, 'Atualizando vozes...');
        const createdId = data.voice?.id || rawName;
        await loadTtsTestVoices(createdId);
        if (window.NpcStudio?.refreshVoices) void window.NpcStudio.refreshVoices(savedTtsProvider);
        setZeroShotCloneProgress(100, 'Voz salva!');
        setZeroShotCloneStatus(`Voz "${createdId}" salva permanentemente e selecionada. Clique em Falar abaixo para testar!`, false, true);
        if (nameInput) nameInput.value = '';
        if (fileInput) fileInput.value = '';
      } catch (err) {
        if (wrap) wrap.hidden = true;
        setZeroShotCloneStatus(err.message || 'Falha ao salvar a voz.', true);
      } finally {
        if (saveBtn) saveBtn.disabled = false;
      }
    }

    function getSelectedTtsShortName(id) {
      const key = String(id || currentTtsProvider || 'kokoro').toLowerCase();
      const catalogLabel = ttsModelsCatalog.find(model => model.id === key)?.shortLabel;
      if (catalogLabel) return catalogLabel;
      if (key === 'chatterbox-turbo') return 'Chatterbox Turbo';
      if (key === 'neutts-mini') return 'NeuTTS Mini 1';
      if (key === 'zonos3-mini') return 'ZONOS3-Mini';
      if (key === 'sapi') return 'Windows SAPI';
      return 'Kokoro-82M';
    }

    function updateTtsLabelsUi() {
      const shortName = getSelectedTtsShortName(currentTtsProvider);
      const engineEl = document.getElementById('ttsVoiceEngineName');
      if (engineEl) engineEl.textContent = shortName;
      updateTtsTestEngineLabel();
    }

    function updateTtsTestEngineLabel() {
      const engineEl = document.getElementById('ttsTestActiveEngineLabel');
      updateZeroShotPanelVisibility();
      if (!engineEl) return;
      if (!configLoaded) {
        engineEl.textContent = 'Carregando o modelo TTS salvo nas Configurações...';
        return;
      }
      const savedName = getSelectedTtsShortName(savedTtsProvider);
      const pending = currentTtsProvider !== savedTtsProvider;
      engineEl.textContent = pending
        ? 'Modelo usado pelo teste: ' + savedName + ' · há uma alteração pendente em Configurações.'
        : 'Modelo usado pelo teste: ' + savedName;
    }

    let ttsSamplePlayback = null;
    let ttsPendingRequestAbort = null;

    function discardTtsSamplePlayback() {
      if (ttsPendingRequestAbort) {
        try { ttsPendingRequestAbort.abort(); } catch (e) {}
        ttsPendingRequestAbort = null;
      }
      const current = ttsSamplePlayback;
      if (!current) return;
      ttsSamplePlayback = null;
      if (current.dispose) {
        current.dispose();
      } else {
        current.audio.pause();
        current.audio.removeAttribute('src');
        current.audio.load();
      }
      current.button.textContent = 'Falar';
    }

    function resetTtsSample(sampleIndex) {
      const card = document.querySelector('[data-tts-sample="' + Number(sampleIndex) + '"]');
      const activeButton = card?.querySelector('[data-tts-test-button]');
      const statusEl = card?.querySelector('[data-tts-status]');
      if (ttsSamplePlayback?.sampleIndex === sampleIndex || ttsTestInProgress) {
        discardTtsSamplePlayback();
      }
      if (activeButton) {
        activeButton.disabled = false;
        activeButton.textContent = 'Falar';
      }
      if (statusEl) {
        statusEl.textContent = '';
        statusEl.style.color = '';
      }
    }

    async function playTtsSampleStream(response, current, statusEl, requestedAt) {
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      const context = current.context;
      let pending = '';
      let nextStart = 0;
      let playing = 0;
      let done = false;
      let scheduledMs;
      const modeLabels = { native: 'streaming do motor', segmented: 'por frases', buffered: 'áudio completo' };
      function showTiming(event) {
        statusEl.textContent = event.ttsSource + ' · ' + modeLabels[event.mode] +
          ' · TTFA no Bridge: ' + event.firstAudioMs + ' ms' +
          ' · reprodução agendada: ' + scheduledMs + ' ms' +
          (event.type === 'done'
            ? ' · geração: ' + (event.generationMs / 1000).toFixed(2) + ' s · áudio: ' + event.durationSec.toFixed(1) + ' s'
            : '');
        statusEl.style.color = '#86efac';
      }
      try {
        for (;;) {
          const result = await reader.read();
          if (result.done) break;
          pending += decoder.decode(result.value, { stream: true });
          let end;
          while ((end = pending.indexOf('\n')) !== -1) {
            const event = JSON.parse(pending.slice(0, end));
            pending = pending.slice(end + 1);
            if (event.type === 'error') throw new Error(event.error);
            if (event.type === 'done') {
              done = true;
              showTiming(event);
              if (!playing && ttsSamplePlayback === current) discardTtsSamplePlayback();
              continue;
            }
            if (event.type !== 'audio') continue;
            const pcm = atob(event.pcm);
            if (!pcm.length || pcm.length % 2) throw new Error('Bloco PCM inválido.');
            const buffer = context.createBuffer(1, pcm.length / 2, 24000);
            const samples = buffer.getChannelData(0);
            for (let i = 0; i < samples.length; i++) {
              const value = pcm.charCodeAt(i * 2) | (pcm.charCodeAt(i * 2 + 1) << 8);
              samples[i] = (value << 16 >> 16) / 32768;
            }
            const node = context.createBufferSource();
            node.buffer = buffer;
            node.connect(context.destination);
            const start = Math.max(nextStart, context.currentTime + 0.035);
            node.start(start);
            nextStart = start + buffer.duration;
            playing++;
            node.onended = () => {
              playing--;
              if (done && !playing && ttsSamplePlayback === current) discardTtsSamplePlayback();
            };
            if (scheduledMs === undefined) {
              scheduledMs = Math.round(performance.now() - requestedAt + (start - context.currentTime) * 1000);
              current.button.disabled = false;
              current.button.textContent = context.state === 'running' ? 'Pausar voz' : 'Reproduzir voz';
              showTiming(event);
            }
          }
        }
        if (!done) throw new Error('O fluxo de áudio foi interrompido.');
      } finally {
        await reader.cancel().catch(() => {});
        reader.releaseLock();
      }
    }

    async function testTtsSample(sampleIndex) {
      const card = document.querySelector('[data-tts-sample="' + Number(sampleIndex) + '"]');
      const phraseEl = card?.querySelector('[data-tts-phrase]');
      const statusEl = card?.querySelector('[data-tts-status]');
      if (!card || !phraseEl || !statusEl) return;
      const activeButton = card.querySelector('[data-tts-test-button]');
      if (ttsSamplePlayback?.sampleIndex === sampleIndex) {
        const current = ttsSamplePlayback;
        if (current.audio.paused) {
          try {
            await current.audio.play();
            if (current.context) activeButton.textContent = 'Pausar voz';
          } catch (error) {
            statusEl.textContent = 'Erro na reprodução: ' + error.message;
            statusEl.style.color = '#fca5a5';
          }
        } else {
          current.audio.pause();
          if (current.context) activeButton.textContent = 'Retomar voz';
        }
        return;
      }
      if (ttsTestInProgress) return;
      if (!configLoaded) {
        statusEl.textContent = 'Aguarde a configuração salva do TTS carregar.';
        statusEl.style.color = '#fca5a5';
        return;
      }

      discardTtsSamplePlayback();
      const buttons = [...document.querySelectorAll('[data-tts-test-button]')];
      ttsTestInProgress = true;
      for (const button of buttons) button.disabled = true;
      if (activeButton) activeButton.textContent = 'Gerando voz...';
      statusEl.style.color = '';
      statusEl.textContent = 'Sintetizando com ' + getSelectedTtsShortName(savedTtsProvider) + '...';

      let streamed;
      const requestedAt = typeof performance !== 'undefined' ? performance.now() : 0;
      try {
        if (typeof AudioContext !== 'undefined') {
          const context = new AudioContext();
          const abort = new AbortController();
          streamed = {
            sampleIndex, button: activeButton, context, abort,
            audio: {
              get paused() { return context.state !== 'running'; },
              play() { return context.resume(); },
              pause() { return context.suspend(); }
            },
            dispose() { abort.abort(); context.close().catch(() => {}); }
          };
          context.resume().catch(() => {});
        }
        const requestAbort = typeof AbortController !== 'undefined' ? new AbortController() : null;
        ttsPendingRequestAbort = requestAbort;
        const selectedTestVoice = document.getElementById?.('ttsTestVoiceSelect')?.value || '';
        const selectedTestLang = (typeof savedTtsLanguage !== 'undefined' && savedTtsLanguage) ? savedTtsLanguage : 'pt-br';
        const response = await fetch('/api/test-voice', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            text: phraseEl.textContent.trim(),
            lang: selectedTestLang,
            ...(selectedTestVoice ? { voice: selectedTestVoice } : {}),
            mode: 'FACE_TO_FACE',
            browserPlayback: true,
            stream: Boolean(streamed)
          }),
          signal: streamed?.abort.signal || requestAbort?.signal
        });
        if (ttsPendingRequestAbort === requestAbort) ttsPendingRequestAbort = null;
        if (streamed && response.ok && response.headers.get('content-type')?.includes('application/x-ndjson')) {
          ttsSamplePlayback = streamed;
          await playTtsSampleStream(response, streamed, statusEl, requestedAt);
          return;
        }
        const data = await response.json();
        streamed?.dispose();
        streamed = null;
        if (!response.ok || !data.success) {
          throw new Error(data.error || 'Falha ao sintetizar esta frase.');
        }
        const voice = data.voice || {};
        const duration = Number(voice.durationSec);
        const generationMs = Number(voice.generationMs);
        const source = voice.ttsSource ? ' · ' + voice.ttsSource : '';
        statusEl.textContent = 'Áudio gerado via ' + getSelectedTtsShortName(savedTtsProvider) + source +
          (Number.isFinite(generationMs) ? ' · geração: ' + (generationMs / 1000).toFixed(2) + ' s' : '') +
          (Number.isFinite(duration) && duration > 0 ? ' · áudio: ' + duration.toFixed(1) + ' s' : '');
        statusEl.style.color = '#86efac';
        if (!voice.audioBase64) throw new Error('O servidor não retornou o áudio.');
        const audio = new Audio('data:audio/wav;base64,' + voice.audioBase64);
        const current = { sampleIndex, audio, button: activeButton };
        ttsSamplePlayback = current;
        audio.addEventListener('play', () => {
          if (ttsSamplePlayback === current) activeButton.textContent = 'Pausar voz';
        });
        audio.addEventListener('pause', () => {
          if (ttsSamplePlayback === current && !audio.ended) activeButton.textContent = 'Retomar voz';
        });
        audio.addEventListener('ended', () => {
          if (ttsSamplePlayback === current) discardTtsSamplePlayback();
        });
        try {
          await audio.play();
        } catch (error) {
          activeButton.textContent = 'Reproduzir voz';
        }
      } catch (error) {
        if (streamed && ttsSamplePlayback === streamed) discardTtsSamplePlayback();
        else streamed?.dispose();
        if (error?.name !== 'AbortError') {
          statusEl.textContent = 'Erro no teste TTS: ' + error.message;
          statusEl.style.color = '#fca5a5';
        }
      } finally {
        ttsPendingRequestAbort = null;
        ttsTestInProgress = false;
        for (const button of buttons) button.disabled = false;
        if (activeButton && ttsSamplePlayback?.sampleIndex !== sampleIndex) activeButton.textContent = 'Falar';
      }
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
      const cmGrp = document.getElementById('chatterboxMultilingualGpuGroup');
      const nmGrp = document.getElementById('neuttsMiniTokenGroup');
      const zmGrp = document.getElementById('zonos3MiniGpuGroup');
      if (kGrp) kGrp.style.display = currentTtsProvider === 'kokoro' ? 'block' : 'none';
      if (cbGrp) cbGrp.style.display = currentTtsProvider === 'chatterbox-turbo' ? 'block' : 'none';
      if (cmGrp) cmGrp.style.display = currentTtsProvider === 'chatterbox-multilingual' ? 'block' : 'none';
      if (nmGrp) nmGrp.style.display = currentTtsProvider === 'neutts-mini' ? 'block' : 'none';
      if (zmGrp) zmGrp.style.display = currentTtsProvider === 'zonos3-mini' ? 'block' : 'none';
      const tagsBox = document.getElementById('ttsTagsBox');
      if (tagsBox) {
        if (info) {
          const tagsHtml = (info.tags && info.tags.length > 0)
            ? '<div class="tts-tag-list">' + info.tags.map(t =>
                '<div class="tts-tag-item"><code class="tts-tag-code">' + escHtml(t.tag) + '</code><span>' + escHtml(t.description) + '</span></div>'
              ).join('') + '</div>'
            : '<div class="tts-tag-empty">Nenhuma tag especial suportada neste motor.</div>';
          tagsBox.innerHTML = '<strong>Tags para a LLM (' + escHtml(info.id) + '):</strong>' + tagsHtml;
        } else {
          tagsBox.textContent = '';
        }
      }
      updateProviderGroupsVisibility();
    }

    async function loadChatterboxDevices(selectedGpu, retryCount = 0, multilingual = false) {
      const id = multilingual ? 'chatterbox-multilingual' : 'chatterbox-turbo';
      const route = multilingual ? 'chatterbox-multilingual' : 'chatterbox';
      const field = multilingual ? 'chatterboxMultilingualGpu' : 'chatterboxGpu';
      try {
        const res = await fetch('/api/' + route + '/devices');
        const data = await res.json();
        const sel = document.getElementById(field);
        if (!sel || !data.ok) return;
        sel.innerHTML = '';
        for (const d of (data.devices || [])) {
          const opt = document.createElement('option');
          opt.value = d.id;
          opt.textContent = d.label;
          sel.appendChild(opt);
        }
        sel.value = selectedGpu || data.selectedGpu || data.activeDevice || 'auto';
        if (!data.online && currentTtsProvider === id && retryCount < 6) {
          setTimeout(() => loadChatterboxDevices(selectedGpu, retryCount + 1, multilingual), 3000);
        }
      } catch (e) {}
    }

    async function applyChatterboxGpu(multilingual = false) {
      const route = multilingual ? 'chatterbox-multilingual' : 'chatterbox';
      const field = multilingual ? 'chatterboxMultilingualGpu' : 'chatterboxGpu';
      const device = document.getElementById(field)?.value || 'auto';
      const label = getSelectedTtsShortName(multilingual ? 'chatterbox-multilingual' : 'chatterbox-turbo');
      showAlert('Alterando GPU do ' + label + ' para [' + device + ']...', false);
      try {
        const res = await fetch('/api/' + route + '/gpu', {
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

    async function loadZonos3MiniDevices(selectedGpu, retryCount = 0) {
      try {
        const res = await fetch('/api/zonos3-mini/devices');
        const data = await res.json();
        const sel = document.getElementById('zonos3MiniGpu');
        if (!sel || !data.ok) return;
        sel.innerHTML = '';
        for (const d of (data.devices || [])) {
          const opt = document.createElement('option');
          opt.value = d.id;
          opt.textContent = d.label;
          sel.appendChild(opt);
        }
        sel.value = selectedGpu || data.selectedGpu || data.activeDevice || 'auto';
        if (!data.online && currentTtsProvider === 'zonos3-mini' && retryCount < 6) {
          setTimeout(() => loadZonos3MiniDevices(selectedGpu, retryCount + 1), 3000);
        }
      } catch (e) {}
    }

    async function applyZonos3MiniGpu() {
      const device = document.getElementById('zonos3MiniGpu')?.value || 'auto';
      showAlert('Alterando GPU do ZONOS3-Mini para [' + device + ']...', false);
      try {
        const res = await fetch('/api/zonos3-mini/gpu', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ device })
        });
        const data = await res.json();
        showAlert(data.ok ? data.message : ('Erro: ' + (data.error || 'falha')), !data.ok);
      } catch (e) {
        showAlert('Erro ao alterar GPU do ZONOS3-Mini: ' + e.message, true);
      }
    }

    function switchTab(tab) {
      const activeTab = ['settings', 'npc-studio', 'stt', 'noise-test', 'tts-test', 'vision-test', 'animation-viewer', 'api-docs'].includes(tab) ? tab : 'console';
      if (activeTab !== 'noise-test' && sttAudioPreviewState.recording) {
        void stopSttAudioPreviewRecording();
      }
      document.getElementById('tabSettings').style.display = activeTab === 'settings' ? 'flex' : 'none';
      document.getElementById('tabConsole').style.display = activeTab === 'console' ? 'flex' : 'none';
      const npcStudioEl = document.getElementById('tabNpcStudio');
      if (npcStudioEl) npcStudioEl.style.display = activeTab === 'npc-studio' ? 'flex' : 'none';
      document.getElementById('tabStt').style.display = activeTab === 'stt' ? 'flex' : 'none';
      const noiseTestEl = document.getElementById('tabNoiseTest');
      if (noiseTestEl) noiseTestEl.style.display = activeTab === 'noise-test' ? 'flex' : 'none';
      document.getElementById('tabTtsTest').style.display = activeTab === 'tts-test' ? 'flex' : 'none';
      document.getElementById('tabVisionTest').style.display = activeTab === 'vision-test' ? 'flex' : 'none';
      document.getElementById('tabAnimationViewer').style.display = activeTab === 'animation-viewer' ? 'flex' : 'none';
      document.getElementById('tabApiDocs').style.display = activeTab === 'api-docs' ? 'flex' : 'none';
      document.getElementById('tabBtnConsole').className = 'btn ' + (activeTab === 'console' ? 'btn-primary' : 'btn-secondary');
      document.getElementById('tabBtnSettings').className = 'btn ' + (activeTab === 'settings' ? 'btn-primary' : 'btn-secondary');
      const npcStudioBtn = document.getElementById('tabBtnNpcStudio');
      if (npcStudioBtn) npcStudioBtn.className = 'btn ' + (activeTab === 'npc-studio' ? 'btn-primary' : 'btn-secondary');
      document.getElementById('tabBtnStt').className = 'btn ' + (activeTab === 'stt' ? 'btn-primary' : 'btn-secondary');
      const noiseTestBtn = document.getElementById('tabBtnNoiseTest');
      if (noiseTestBtn) noiseTestBtn.className = 'btn ' + (activeTab === 'noise-test' ? 'btn-primary' : 'btn-secondary');
      document.getElementById('tabBtnTtsTest').className = 'btn ' + (activeTab === 'tts-test' ? 'btn-primary' : 'btn-secondary');
      document.getElementById('tabBtnVisionTest').className = 'btn ' + (activeTab === 'vision-test' ? 'btn-primary' : 'btn-secondary');
      document.getElementById('tabBtnAnimationViewer').className = 'btn ' + (activeTab === 'animation-viewer' ? 'btn-primary' : 'btn-secondary');
      document.getElementById('tabBtnApiDocs').className = 'btn ' + (activeTab === 'api-docs' ? 'btn-primary' : 'btn-secondary');
      if (activeTab !== 'npc-studio' && sttExternalSink) {
        stopSttMic({ flushPending: false });
        sttExternalSink = null;
      }
      if (activeTab === 'npc-studio') {
        window.NpcStudio?.open();
      } else if (activeTab === 'stt') {
        updateSttActiveMethodLabel();
        updateSttMicUiState();
      } else if (activeTab === 'vision-test') {
        window.VisionTest?.open();
      } else if (activeTab === 'tts-test') {
        updateTtsTestEngineLabel();
        void loadTtsTestVoices();
      } else if (activeTab === 'animation-viewer') {
        window.PzAnimationViewer?.open();
      } else if (activeTab === 'api-docs') {
        window.ApiDocs?.open();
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
      if (p === 'cohere') return 'Cohere Transcribe 2 Nano (local)';
      return 'Whisper - Local (' + (localUrl || 'http://127.0.0.1:8000/v1/audio/transcriptions') + ')';
    }

    function getVoiceIsolationLabel(mode) {
      const m = String(mode || 'standard').toLowerCase();
      if (m === 'off') return 'Sem supressão';
      return 'Supressão de ruído';
    }

    function updateSttActiveMethodLabel() {
      const el = document.getElementById('sttActiveMethodLabel');
      if (!configLoaded) {
        if (el) el.textContent = 'Carregando método STT salvo nas Configurações...';
        const pendingVerificationEl = document.getElementById('sttProviderVerificationLabel');
        if (pendingVerificationEl) pendingVerificationEl.textContent = 'Aguardando a leitura da configuração do servidor.';
        return;
      }
      if (el) el.textContent = 'Configurado nas Configurações: ' + getSttMethodDescription(savedSttProvider, savedSttLocalUrl) +
        ' · Supressão de ruído: ' + getVoiceIsolationLabel(savedSttVoiceIsolation);

      const verificationEl = document.getElementById('sttProviderVerificationLabel');
      if (!verificationEl) return;
      verificationEl.style.color = '';
      if (!lastSttProviderResult) {
        verificationEl.textContent = 'Última transcrição: aguardando confirmação do servidor.';
        return;
      }
      if (lastSttProviderResult.error) {
        verificationEl.textContent = 'Última tentativa de transcrição falhou: ' + lastSttProviderResult.error;
        verificationEl.style.color = '#fca5a5';
        return;
      }

      const provider = String(lastSttProviderResult.provider || '').toLowerCase();
      if (provider === 'voice-isolation-gate') {
        verificationEl.textContent = 'Último segmento: a supressão reteve o áudio; o STT não foi chamado.';
        return;
      }
      if (provider === 'none') {
        verificationEl.textContent = 'Último segmento: o servidor não acionou um provedor STT.';
        return;
      }

      const actualProviderById = {
        'local-whisper': 'local',
        'gemini-stt': 'gemini',
        'groq-whisper-large-v3-turbo': 'groq',
        'cohere-transcribe-2.0-nano-local': 'cohere'
      };
      const actualProvider = actualProviderById[provider];
      const actualDescription = actualProvider
        ? getSttMethodDescription(actualProvider, lastSttProviderResult.localUrl || savedSttLocalUrl)
        : 'Provedor STT retornado pelo servidor: ' + provider;
      const matchesConfiguration = actualProvider === savedSttProvider;
      verificationEl.textContent = matchesConfiguration
        ? 'Último provedor usado: ' + actualDescription + ' · confirmado conforme as Configurações.'
        : 'Último provedor usado: ' + actualDescription + ' · diferente do método configurado.';
      verificationEl.style.color = matchesConfiguration ? '#86efac' : '#fca5a5';
    }

    function recordSttProviderResult(provider) {
      lastSttProviderResult = {
        provider: String(provider || ''),
        localUrl: savedSttLocalUrl
      };
      updateSttActiveMethodLabel();
    }

    function recordSttProviderFailure(error) {
      lastSttProviderResult = { error: String(error || 'Erro desconhecido.') };
      updateSttActiveMethodLabel();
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
        recordButton.className = sttAudioPreviewState.recording ? 'btn btn-danger-active' : 'btn btn-primary';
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
      setSttAudioPreviewStatus('Áudio pronto. Escolha um modo abaixo para ouvir e comparar.');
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

    function syncManualSttTranscriptEdit(event) {
      const result = event?.currentTarget || document.getElementById('sttTestResult');
      if (!result) return;

      sttLiveState.clearEpoch += 1;
      sttLiveState.committedText = result.value;
      sttLiveState.livePartialText = '';
      sttLiveState.partialUtteranceId = 0;
      sttLiveState.lastCompletedPartialUtteranceId = 0;
      sttLiveState.lastCompletedPartialSamples = 0;
      sttLiveState.preRollChunks = [];
      sttLiveState.preRollSamples = 0;
      if (sttLiveState.isSpeaking) {
        sttLiveState.isSpeaking = false;
        sttLiveState.onsetStreak = 0;
        sttLiveState.utteranceChunks = [];
        sttLiveState.utteranceSampleCount = 0;
        sttLiveState.speechSampleCount = 0;
        sttLiveState.lastPartialSentSamples = 0;
        sttLiveState.lastPartialSentAt = 0;
      }
    }

    document.getElementById('sttTestResult')?.addEventListener('input', syncManualSttTranscriptEdit);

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
          recordSttProviderResult(data.provider);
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
          recordSttProviderFailure(err.message);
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

    window.LivingTranscriber = {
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
      const conversationProviders = new Set([currentProvider]);
      const selectedSttProvider = document.getElementById('sttProvider')?.value;
      const conversationSharedProviders = new Set(conversationProviders);
      if (selectedSttProvider && selectedSttProvider !== 'local' && selectedSttProvider !== 'cohere') conversationSharedProviders.add(selectedSttProvider);
      const conversationGroups = {
        gemini: 'groupGemini',
        groq: 'groupGroq',
        ollama: 'groupOllama',
        lmstudio: 'groupLmstudio',
        openai: 'groupOpenai'
      };
      for (const [provider, elementId] of Object.entries(conversationGroups)) {
        const group = document.getElementById(elementId);
        if (group) group.style.display = conversationSharedProviders.has(provider) ? 'block' : 'none';
      }
      const conversationModelGroups = {
        gemini: 'groupGeminiModel',
        groq: 'groupGroqModel',
        openai: 'groupOpenaiModel'
      };
      for (const [provider, elementId] of Object.entries(conversationModelGroups)) {
        const modelGroup = document.getElementById(elementId);
        if (modelGroup) modelGroup.style.display = currentProvider === provider ? 'block' : 'none';
      }
      const cohereSttGpuGroup = document.getElementById('cohereSttGpuGroup');
      if (cohereSttGpuGroup) cohereSttGpuGroup.style.display = selectedSttProvider === 'cohere' ? 'block' : 'none';
      const sttLocalUrlGroup = document.getElementById('sttLocalUrlGroup');
      if (sttLocalUrlGroup) sttLocalUrlGroup.style.display = (!selectedSttProvider || selectedSttProvider === 'local') ? 'block' : 'none';

      const characterGroups = {
        gemini: 'characterGroupGemini',
        groq: 'characterGroupGroq',
        ollama: 'characterGroupOllama',
        lmstudio: 'characterGroupLmstudio',
        openai: 'characterGroupOpenai'
      };
      for (const [provider, elementId] of Object.entries(characterGroups)) {
        const group = document.getElementById(elementId);
        if (group) group.style.display = currentCharacterProvider === provider ? 'block' : 'none';
      }
      const characterModelGroups = {
        gemini: 'characterGroupGeminiModel',
        groq: 'characterGroupGroqModel',
        openai: 'characterGroupOpenaiModel'
      };
      for (const [provider, elementId] of Object.entries(characterModelGroups)) {
        const group = document.getElementById(elementId);
        if (group) group.style.display = currentCharacterProvider === provider ? 'block' : 'none';
      }
      const characterParams = document.getElementById('characterLlmParamsGroup');
      if (characterParams) characterParams.style.display = currentCharacterProvider !== 'same' ? 'block' : 'none';

      const apiKeysSection = document.getElementById('settingsApiKeysSection');
      if (apiKeysSection) {
        const anyApiKeyVisible = ['gemini', 'groq', 'openai'].some(
          p => conversationSharedProviders.has(p) || currentCharacterProvider === p
        );
        apiKeysSection.style.display = anyApiKeyVisible ? 'grid' : 'none';
      }
    }

    function setSelectValuePreservingOption(selectEl, value) {
      if (!selectEl || value === undefined || value === null) return;
      const trimmed = String(value).trim();
      if (!trimmed) return;
      const exists = Array.from(selectEl.options).some(opt => opt.value === trimmed);
      if (!exists) {
        const opt = document.createElement('option');
        opt.value = trimmed;
        opt.textContent = trimmed;
        selectEl.appendChild(opt);
      }
      selectEl.value = trimmed;
    }

    async function refreshLlmModelOptions(provider, scope = 'conversation') {
      const normalized = String(provider || '').toLowerCase();
      if (normalized !== 'groq' && normalized !== 'openai') return;
      const isCharacter = scope === 'character';
      const selectId = isCharacter
        ? (normalized === 'groq' ? 'characterGroqModel' : 'characterOpenaiModel')
        : (normalized === 'groq' ? 'groqModel' : 'openaiModel');
      const keyInputId = isCharacter
        ? (normalized === 'groq' ? 'characterGroqKey' : 'characterOpenaiKey')
        : (normalized === 'groq' ? 'groqKey' : 'openaiKey');
      const selectEl = document.getElementById(selectId);
      if (!selectEl) return;

      const previousValue = selectEl.value;
      const rawKey = document.getElementById(keyInputId)?.value.trim() || '';
      const apiKey = rawKey && !rawKey.includes('...') ? rawKey : '';

      try {
        const res = await fetch('/api/llm/provider-models', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ provider: normalized, scope, apiKey })
        });
        if (!res.ok) return;
        const data = await res.json();
        const models = Array.isArray(data?.models) ? data.models : [];
        if (models.length === 0) return;

        selectEl.innerHTML = '';
        for (const m of models) {
          const id = String(m?.id || '').trim();
          if (!id) continue;
          const opt = document.createElement('option');
          opt.value = id;
          opt.textContent = m?.label && m.label !== id ? `${m.label} (${id})` : id;
          selectEl.appendChild(opt);
        }
        setSelectValuePreservingOption(selectEl, previousValue || data.defaultModel || models[0]?.id);
      } catch (e) {}
    }

    function selectProvider(p) {
      currentProvider = p;
      const sel = document.getElementById('providerSelect');
      if (sel) sel.value = p;
      updateProviderGroupsVisibility();
      if (p === 'groq' || p === 'openai') void refreshLlmModelOptions(p, 'conversation');
    }

    function selectCharacterProvider(p) {
      currentCharacterProvider = p || 'same';
      const sel = document.getElementById('characterProviderSelect');
      if (sel) sel.value = currentCharacterProvider;
      updateProviderGroupsVisibility();
      if (currentCharacterProvider === 'groq' || currentCharacterProvider === 'openai') {
        void refreshLlmModelOptions(currentCharacterProvider, 'character');
      }
    }

    function updateKeyStatusHints(data) {
      const pairs = [
        ['geminiKeyStatus', data?.hasGeminiKey || Boolean(data?.geminiKey), data?.geminiKey],
        ['groqKeyStatus', data?.hasGroqKey || Boolean(data?.groqKey), data?.groqKey],
        ['openaiKeyStatus', data?.hasOpenaiKey || Boolean(data?.openaiKey), data?.openaiKey],
        ['characterGeminiKeyStatus', data?.hasCharacterGeminiKey || Boolean(data?.characterGeminiKey), data?.characterGeminiKey],
        ['characterGroqKeyStatus', data?.hasCharacterGroqKey || Boolean(data?.characterGroqKey), data?.characterGroqKey],
        ['characterOpenaiKeyStatus', data?.hasCharacterOpenaiKey || Boolean(data?.characterOpenaiKey), data?.characterOpenaiKey]
      ];
      for (const [elId, hasKey, masked] of pairs) {
        const el = document.getElementById(elId);
        if (!el) continue;
        if (hasKey && masked) {
          el.textContent = 'Salva (' + masked + ')';
          el.style.color = '#34d399';
        } else {
          el.textContent = 'Nenhuma chave salva.';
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
        if (data.groqModel) setSelectValuePreservingOption(document.getElementById('groqModel'), data.groqModel);
        if (data.openaiModel) setSelectValuePreservingOption(document.getElementById('openaiModel'), data.openaiModel);
        if (document.getElementById('sttProvider')) {
          const sttSelect = document.getElementById('sttProvider');
          savedSttProvider = ['local', 'gemini', 'groq', 'cohere'].includes(data.sttProvider) ? data.sttProvider : 'local';
          sttSelect.value = savedSttProvider;
          const cohereSttGpu = document.getElementById('cohereSttGpu');
          if (cohereSttGpu) {
            const configuredDevice = String(data.cohereSttGpu || 'auto').toLowerCase();
            cohereSttGpu.value = ['auto', 'cpu', 'cuda:0'].includes(configuredDevice) ? configuredDevice : 'auto';
          }
          updateProviderGroupsVisibility();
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
        const characterTextFields = [
          'characterGeminiKey', 'characterGeminiModel', 'characterGroqKey', 'characterGroqModel',
          'characterOpenaiKey', 'characterOpenaiModel', 'characterOllamaUrl', 'characterOllamaModel',
          'characterLmstudioUrl', 'characterLmstudioModel'
        ];
        for (const field of characterTextFields) {
          const element = document.getElementById(field);
          if (!element || data[field] === undefined || data[field] === null) continue;
          if (element.tagName === 'SELECT') setSelectValuePreservingOption(element, data[field]);
          else element.value = data[field];
        }
        if (data.provider === 'groq' || data.provider === 'openai') {
          void refreshLlmModelOptions(data.provider, 'conversation');
        }
        if (data.characterProvider === 'groq' || data.characterProvider === 'openai') {
          void refreshLlmModelOptions(data.characterProvider, 'character');
        }
        for (const field of ['clearCharacterGeminiKey', 'clearCharacterGroqKey', 'clearCharacterOpenaiKey']) {
          const element = document.getElementById(field);
          if (element) element.checked = false;
        }
        if (data.characterLlmMaxTokens !== undefined) document.getElementById('characterLlmMaxTokens').value = data.characterLlmMaxTokens;
        if (data.characterLlmTemperature !== undefined) document.getElementById('characterLlmTemperature').value = Number(data.characterLlmTemperature).toFixed(2);
        if (data.characterLlmTimeoutSec !== undefined) document.getElementById('characterLlmTimeoutSec').value = data.characterLlmTimeoutSec;
        await loadLmStudioDevices(data.lmstudioGpu, data.lmstudioGgufPath);
      savedTtsProvider = data.ttsProvider || 'kokoro';
      savedTtsLanguage = normalizeClientTtsLang(data.ttsLanguage || 'pt-br');
      await loadTtsModels(savedTtsProvider, savedTtsLanguage);
      void loadTtsTestVoices();
        await loadKokoroDevices(data.kokoroGpu);
        await loadChatterboxDevices(data.chatterboxGpu);
        await loadChatterboxDevices(data.chatterboxMultilingualGpu, 0, true);
        await loadZonos3MiniDevices(data.zonos3MiniGpu);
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
      const chatterboxMultilingualGpu = document.getElementById('chatterboxMultilingualGpu')?.value || 'auto';
      const zonos3MiniGpu = document.getElementById('zonos3MiniGpu')?.value || 'auto';
      const ttsProvider = document.getElementById('ttsProviderSelect')?.value || currentTtsProvider || 'kokoro';
      const ttsLanguage = document.getElementById('ttsLanguageSelect')?.value || currentTtsLanguage || 'pt-br';
      const characterProvider = document.getElementById('characterProviderSelect')?.value || 'same';
      const lmstudioGpu = document.getElementById('lmstudioGpu')?.value || 'app';
      const lmstudioGgufPath = document.getElementById('lmstudioGguf')?.value || '';
      const payload = {
        provider: currentProvider,
        characterProvider,
        clear_characterGeminiKey: Boolean(document.getElementById('clearCharacterGeminiKey')?.checked),
        clear_characterGroqKey: Boolean(document.getElementById('clearCharacterGroqKey')?.checked),
        clear_characterOpenaiKey: Boolean(document.getElementById('clearCharacterOpenaiKey')?.checked),
        characterGeminiKey: document.getElementById('characterGeminiKey')?.value.trim() || '',
        characterGeminiModel: document.getElementById('characterGeminiModel')?.value || 'gemini-2.5-flash-lite',
        characterGroqKey: document.getElementById('characterGroqKey')?.value.trim() || '',
        characterGroqModel: document.getElementById('characterGroqModel')?.value.trim() || 'llama-3.3-70b-versatile',
        characterOpenaiKey: document.getElementById('characterOpenaiKey')?.value.trim() || '',
        characterOpenaiModel: document.getElementById('characterOpenaiModel')?.value.trim() || 'gpt-4o-mini',
        characterOllamaUrl: document.getElementById('characterOllamaUrl')?.value.trim() || 'http://127.0.0.1:11434',
        characterOllamaModel: document.getElementById('characterOllamaModel')?.value.trim() || 'llama3:latest',
        characterLmstudioUrl: document.getElementById('characterLmstudioUrl')?.value.trim() || 'http://127.0.0.1:1234',
        characterLmstudioModel: document.getElementById('characterLmstudioModel')?.value.trim() || 'auto',
        characterLlmMaxTokens: Math.max(128, Math.min(32768, Math.round(Number(document.getElementById('characterLlmMaxTokens')?.value) || 1800))),
        characterLlmTemperature: Math.max(0, Math.min(2, Number(document.getElementById('characterLlmTemperature')?.value ?? 0.8))),
        characterLlmTimeoutSec: Math.max(5, Math.min(600, Math.round(Number(document.getElementById('characterLlmTimeoutSec')?.value) || 60))),
        ttsProvider,
        ttsLanguage,
        geminiKey: document.getElementById('geminiKey').value.trim(),
        geminiModel: document.getElementById('geminiModel')?.value || 'gemini-2.5-flash-lite',
        groqModel: document.getElementById('groqModel')?.value || 'llama-3.3-70b-versatile',
        openaiModel: document.getElementById('openaiModel')?.value || 'gpt-4o-mini',
        sttProvider: document.getElementById('sttProvider')?.value || 'local',
        sttLocalUrl: document.getElementById('sttLocalUrl')?.value.trim() || 'http://127.0.0.1:8000/v1/audio/transcriptions',
        cohereSttGpu: document.getElementById('cohereSttGpu')?.value || 'auto',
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
        chatterboxMultilingualGpu,
        zonos3MiniGpu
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
          if (savedSttProvider !== payload.sttProvider || savedSttLocalUrl !== payload.sttLocalUrl) {
            lastSttProviderResult = null;
          }
          savedSttProvider = payload.sttProvider;
          savedSttLocalUrl = payload.sttLocalUrl;
          savedSttVoiceIsolation = payload.sttVoiceIsolation;
          savedTtsProvider = payload.ttsProvider;
          savedTtsLanguage = payload.ttsLanguage;
          if (document.getElementById('sttIsolationQuickSelect')) {
            document.getElementById('sttIsolationQuickSelect').value = savedSttVoiceIsolation;
          }
          updateSttActiveMethodLabel();
          updateTtsTestEngineLabel();
          applyLiveBrowserAudioFilters();
          await loadConfig();
          void loadTtsTestVoices();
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

    document.addEventListener('click', (event) => {
      const button = event.target.closest('[data-password-toggle]');
      if (!button) return;
      const input = document.getElementById(button.dataset.passwordToggle);
      if (!input) return;

      const isVisible = input.type === 'password';
      input.type = isVisible ? 'text' : 'password';
      const action = isVisible ? 'Ocultar' : 'Exibir';
      const label = button.dataset.passwordLabel || 'valor';
      button.setAttribute('aria-label', action + ' ' + label);
      button.title = action + ' ' + label;
      button.setAttribute('aria-pressed', String(isVisible));
    });

    for (const [keyInputId, provider, scope] of [
      ['groqKey', 'groq', 'conversation'],
      ['openaiKey', 'openai', 'conversation'],
      ['characterGroqKey', 'groq', 'character'],
      ['characterOpenaiKey', 'openai', 'character']
    ]) {
      document.getElementById(keyInputId)?.addEventListener('change', () => {
        void refreshLlmModelOptions(provider, scope);
      });
    }

    loadConfig();
    pollStatus();
    pollLogs();
    setInterval(pollStatus, 3000);
    setInterval(pollLogs, 1500);
