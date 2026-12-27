# TO-DO — LivingSurvivorsAI-Bridge & Fork

- [ ] **Refazer visão/telemetria 3D em formato de texto** (`screen-vision.js` removido; estruturar envio limpo e somente em texto do Lua para a LLM — cômodos, itens, zumbis, móveis, clima, postura, ferimentos, sons — sem nenhuma captura de tela).
- [ ] **Testar `LivingSurvivorsAI-Fork` no Project Zomboid Build 42:** spawn via `living_npc_roster.json`, rádio dinâmico, 3 status (`trust`, `friendship`, `romance`) + deltas e teleporte `F8` integrado.
- [ ] **Testar Chatterbox Turbo na GPU (`cuda:0` / RTX 5060 Ti):** validar troca entre os 54 presets de voz em `chatterbox-tts/voices/*.wav` sem fallback silencioso.
- [ ] *(Opcional)* **Upgrade de STT:** trocar Web Speech API em `public/app.js` por `MediaRecorder` + `faster-whisper` local (`POST /api/stt`).
