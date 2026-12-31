# TO-DO — LivingSurvivorsAI-Bridge & Fork

- [ ] **Refazer visão/telemetria 3D em formato de texto** (`screen-vision.js` removido; estruturar envio limpo e somente em texto do Lua para a LLM — cômodos, itens, zumbis, móveis, clima, postura, ferimentos, sons — sem nenhuma captura de tela).
- [ ] *(Opcional)* **Upgrade de STT:** trocar Web Speech API em `public/app.js` por `MediaRecorder` + `faster-whisper` local (`POST /api/stt`).
- [x] **HUD primeira pessoa (`Viewpoint` / tecla `V` direta para NPC):** retornar o atalho/opção da tecla `[V]` ao olhar diretamente para um NPC em primeira pessoa, enviando o prompt/áudio diretamente para aquele NPC específico.
- [x] **Roteamento de voz sem alvo visual (`V` livre) e apelidos (`nickname`) de NPCs:**
  - Quando a tecla `V` for pressionada sem olhar para nenhum NPC específico, o Bridge deve identificar para qual NPC a mensagem foi direcionada buscando o nome (ou apelido) do NPC no texto do jogador normalizado (tudo em minúsculas e sem acentos).
  - Suportar `nickname` persistente por NPC, definido pelo jogador por mensagem de voz: a LLM deve ter permissão para responder com o novo `nickname` em JSON (atualizando o cadastro/roster do NPC) além de confirmar verbalmente dentro do jogo que o apelido foi definido.

## Ações, conversas e conhecimento do mundo dos NPCs

- [ ] Estruturar as atividades dos NPCs como ações extensíveis e adicionar seus controles à aba principal de detalhes, com estado, condições de início e parâmetros definidos por atividade.
- [ ] Implementar atividades com animações equivalentes às do jogador, incluindo pesca, exercício, lavar-se na pia, mecânica no capô do carro, coleta de recursos, cortar árvores, assistir TV, cozinhar, tratar ferimentos, usar o banheiro, lotear casas e transferir itens.
- [ ] Permitir camadas de animação simultâneas, como sentar enquanto o tronco executa leitura ou fumo, usando os pesos de ossos do AnimSet.
- [ ] Criar conversas iniciadas pelo NPC com temporização e aleatoriedade configuráveis, solicitando à LLM tópicos como conhecer o jogador, planejar sobrevivência, narrar histórias e contar piadas.
- [ ] Registrar áreas visitadas e familiaridade de cada NPC, identificar bases por frequência de visita e usar esse conhecimento para rotinas, contato com o jogador e fechamento de portas, cortinas e janelas.
