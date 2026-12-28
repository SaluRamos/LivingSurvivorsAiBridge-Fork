# TO-DO — LivingSurvivorsAI-Bridge & Fork

- [ ] **Refazer visão/telemetria 3D em formato de texto** (`screen-vision.js` removido; estruturar envio limpo e somente em texto do Lua para a LLM — cômodos, itens, zumbis, móveis, clima, postura, ferimentos, sons — sem nenhuma captura de tela).
- [ ] **Testar `LivingSurvivorsAI-Fork` no Project Zomboid Build 42:** spawn via `living_npc_roster.json`, rádio dinâmico, 3 status (`trust`, `friendship`, `romance`) + deltas e teleporte `F8` integrado.
- [ ] **Testar Chatterbox Turbo na GPU (`cuda:0` / RTX 5060 Ti):** validar troca entre os 54 presets de voz em `chatterbox-tts/voices/*.wav` sem fallback silencioso.
- [ ] *(Opcional)* **Upgrade de STT:** trocar Web Speech API em `public/app.js` por `MediaRecorder` + `faster-whisper` local (`POST /api/stt`).
- [x] **HUD primeira pessoa (`Viewpoint` / tecla `V` direta para NPC):** retornar o atalho/opção da tecla `[V]` ao olhar diretamente para um NPC em primeira pessoa, enviando o prompt/áudio diretamente para aquele NPC específico.
- [x] **Roteamento de voz sem alvo visual (`V` livre) e apelidos (`nickname`) de NPCs:**
  - Quando a tecla `V` for pressionada sem olhar para nenhum NPC específico, o Bridge deve identificar para qual NPC a mensagem foi direcionada buscando o nome (ou apelido) do NPC no texto do jogador normalizado (tudo em minúsculas e sem acentos).
  - Suportar `nickname` persistente por NPC, definido pelo jogador por mensagem de voz: a LLM deve ter permissão para responder com o novo `nickname` em JSON (atualizando o cadastro/roster do NPC) além de confirmar verbalmente dentro do jogo que o apelido foi definido.
