# LivingSurvivorsAI — Regras de Negócio & Arquitetura

## 0. Glossário & Nomenclatura Oficial
- **`bridge` / `server`:** servidor Node.js que roda LLM, TTS, gerencia `characters` e é a **única** fonte dos **enums** (`TrustEnum`, `FriendshipEnum`, `RomanceEnum` em `sources/domain/relationship-enums.js`).
- **`mod`:** client Lua que roda dentro do jogo Project Zomboid Build 42 (`LivingSurvivorsAI-Fork`), comunica com o `bridge` via IPC e instancia o `character` dentro do jogo (não duplica enums; consome valores/rótulos enviados pelo `bridge`).
- **`character`:** NPC.
- **`status`:** atributos do `character` (ex.: confiança, amizade, romance, vida máxima, níveis de habilidades, etc.), exibidos na tela de detalhes do `character` no `mod` (`LivingNpcDetailsUI.lua`).
- **`PZ` / `B42`:** Project Zomboid / Build 42.
- **`LLM`:** modelo de linguagem que gera respostas, fichas e deltas (`gemini`, `groq`, `ollama`, `lmstudio`, `openai`).
- **`TTS`:** motor de síntese de voz (`kokoro`, `chatterbox-turbo`, `chatterbox-multilingual`, `neutts-mini`, `zonos3-mini`, `sapi`).
- **`STT`:** transcrição de voz do jogador para texto.
- **`PTT`:** *Push-to-Talk* — segurar `V` para gravar áudio e soltar para enviar ao `character`.
- **`IPC`:** troca de arquivos JSON entre `bridge` e `mod` (`living_*.json`).
- **`roster`:** lista oficial de `characters` ativos (`living_npc_roster.json`, vinda de `resources/generated-survivors.json`).
- **`preset` (de voz):** arquivo `.wav` de referência usado para definir o timbre do `character` (54 arquivos em `chatterbox-tts/voices/`).
- **`delta`:** variação de um `status` por turno retornada pela `LLM` (`trustDelta`, `friendshipDelta`, `romanceDelta`, em `[-0.10, +0.10]`).
- **`enum`:** níveis nomeados e imutáveis dos `status` (existem **apenas** no `bridge`).
- **`ModData`:** armazenamento nativo do save do `PZ` usado pelo `mod` em Lua.
- **`Workshop`:** pasta original do mod na Steam (**somente leitura**, nunca editar).
- **`fallback`:** alternativa automática acionada quando o motor/provedor principal falha. Neste projeto, **fallback silencioso entre provedores `LLM` ou `TTS` é proibido** em modo estrito — falhas devem ser retornadas e logadas explicitamente.

---

## 1. Estrutura de Repositórios e Pastas
- **Bridge Server (Node.js):** `C:\Users\SaluC\Zomboid\LivingSurvivorsAI-Bridge`
  - `sources/`: todo o código Node.js (`server.js`, `ipc-bridge.js`, `ai-providers.js`, `voice-engine.js`, `tts-servers.js`, `tts-models.js`, `*-setup.js`, `config-store.js`, `map-data.js`, `audio-io.js`, `lmstudio-gpu.js`, `routes/`).
  - `resources/`: dados, configurações, mapas do Project Zomboid e frontend web (`pz-map-index.json`, `pz-map-vector.json`, `pz-map-zlevels.json`, `config.json`, `config.example.json`, `generated-survivors.json`, `character-memories.json`, `public/`).
  - Raiz: `iniciar_servidor.bat`, `package.json`, `README.md`, `TODO.md`, `.gitignore` e os ambientes Python isolados `kokoro-tts/`, `chatterbox-tts/`, `chatterbox-multilingual-tts/`, `neutts-mini-tts/`, `zonos3-mini-tts/`, `whisper-stt/` e `cohere-stt/` (mantidos na raiz para não quebrar os `.venv/`).
- **Fork Local do Mod (Project Zomboid Build 42):** `C:\Users\SaluC\Zomboid\mods\LivingSurvivorsAI-Fork\42\media\lua\`
  - ID: `LivingSurvivorsAI_Fork` (`name=Living Survivors AI (Fork)`).
  - **Regra absoluta:** nunca modificar a pasta original da Workshop (`G:\Steam\steamapps\workshop\content\108600\3856520832\mods\LivingSurvivorsAI`).
- **Referência decompilada do Project Zomboid (somente leitura):** `D:\pz_decompield` (fontes Java descompilados da Build 42, índice de classes e mapas de API/modding; detalhes na seção 11).

---

## 2. NPCs & Roster Dinâmico (Sem Campanha Fixa)
- Os NPCs fixos da campanha original (Clarice, Frank, Daniel, Hannah, Marcus Vance, O Comandante) estão **desativados** no fluxo do Bridge e no `LivingSurvivorsAI-Fork` (`LivingQuestState.CUSTOM_ROSTER_MODE = true`).
- A fonte única de verdade de NPCs é **`resources/generated-survivors.json`** (no Bridge) sincronizado para **`living_npc_roster.json`** nos canais IPC monitorados:
  - `C:\Users\SaluC\Zomboid\mod_storage\livingsurvivorsai\`
  - `C:\Users\SaluC\Zomboid\mod_storage\livingsurvivorsai_dev\`
  - `C:\Users\SaluC\Zomboid\Lua\`
- O Lua (`LivingRoster.lua` / `LivingWorldNPC.lua`) spawna fisicamente **apenas** os NPCs presentes em `living_npc_roster.json`, nas coordenadas reais `(x, y, z)`.
- Cada NPC recebe frequência de rádio dinâmica (`100.1 MHz`, `100.3 MHz`, ...). A estação fixa de `102.2 MHz` (`LivingEmergencyRadio.lua`) fica desativada.
- **Teleporte rápido (`F8`):** integrado diretamente no fork via `LivingTeleportUI.lua`, usando `LivingRoster.getNpcs(true)` e `LivingWorldNPC.moveCharacterInstant`.

---

## 3. Sistema de Relacionamento (3 Status Independentes)
- **Confiança (`trust`, `0.00–1.00`, 20 níveis):** governa segurança, cooperação e obediência. **Corte obrigatório:** atende chamados/ordens apenas quando `trust >= 0.55`.
- **Amizade (`friendship`, `0.00–1.00`, 20 níveis):** governa tom emocional, paciência e simpatia (independente da confiança).
- **Romance (`romance`, `0.00–1.00`, 10 níveis):** **trava obrigatória** — oculto e travado em `0.00` para personagens com `age < 18`.
- **Deltas da LLM:** limitados a `[-0.10, +0.10]` por turno (`trustDelta`, `friendshipDelta`, `romanceDelta`), persistidos em `resources/generated-survivors.json` e sincronizados via `living_ai_response.json` e `ModData` no Lua.
- **Pegadinha crítica de normalização legado `0..100`:** usar **sempre** `if (num > 2) num = num / 100` (nunca `num > 1`, pois `1.00 + 0.05 = 1.05` viraria `0.01`).

---

## 4. Memória Persistente
- Histórico recente e fatos de longo prazo persistem em `resources/character-memories.json` (`history` até 40 mensagens, `facts` até 20 fatos).
- Fatos extraídos automaticamente com latência zero e injetados no prompt da LLM.

---

## 5. Motores de TTS Locais & Regras de Áudio
- **Sem fallback silencioso em modo estrito:** quando `ttsProvider` é um motor local estrito (`kokoro`, `chatterbox-turbo`, `chatterbox-multilingual`, `neutts-mini`, `zonos3-mini`), falhas **não** podem cair silenciosamente para outro motor ou SAPI — devem retornar erro explícito (`HTTP 503` em `/api/test-voice` e log `[ERRO]`).
- **Sem cache de áudio TTS:** não reintroduzir `ttsPcmCache` (`CACHE_LEDA` / `CACHE_PUCK` / `CACHE_AOEDE`).
- **Inicialização síncrona:** o `sources/server.js` aguarda `/health` dos servidores TTS locais selecionados (`startKokoroServerIfInstalled`, `startChatterboxServerIfSelected`, `startChatterboxMultilingualIfSelected`, `startNeuTtsMiniServerIfSelected`, `startZonos3MiniServerIfSelected`).
- **Auto-instalação CUDA:** ao detectar GPU NVIDIA via `nvidia-smi` sem CUDA no `.venv`, os scripts `*-setup.js` devem instalar automaticamente `torch` e `torchaudio` com `--index-url https://download.pytorch.org/whl/cu128` (compatível com RTX 50-series Blackwell / Python 3.14).
- **Portas padrão:**
  - `8880`: Kokoro-82M (usar CPU no Windows devido ao erro DirectML `80070057` em `ConvTranspose`).
  - `8881`: Chatterbox Turbo (focado em inglês + tags paralinguísticas; mantém shim no-op para `perth.PerthImplicitWatermarker` e conversão `float32` em `norm_loudness` / `log_mel_spectrogram`).
- **Rótulos da UI:** nunca hardcodar nomes de motor TTS (como `Kokoro-82M`); usar sempre `getSelectedTtsShortName(currentTtsProvider)`.

### 5.1 Padrão de Projeto (Contrato Obrigatório) para Novos Motores TTS
Para testar e adicionar novos motores TTS sem quebrar os existentes, **todo** motor integrado ao Bridge deve seguir este contrato:
1. **Isolamento total (um motor não mexe no outro):**
   - Criar pasta própria na raiz: `<id>-tts/` com `.venv/` isolado, `<id>_server.py` e script `sources/<id>-setup.js`.
   - Nunca compartilhar ou sobrescrever `.venv/`, dependências Python, portas ou lógica de outro motor.
2. **Registro único em `sources/tts-models.js` (fonte da verdade para LLM, backend e UI):**
   - `id`, `label`, `description`, `defaultUrl`, `supportsGpu`, `autoSetup`, `configGpuKey`.
   - **`tags` + `llmTagInstructions` (obrigatório):** lista estruturada de tags inline suportadas e instruções exatas injetadas no prompt da LLM (ou aviso explícito para **não** emitir tags se o motor não suportar).
   - **`languages` (obrigatório):** lista explícita dos idiomas/códigos suportados pelo motor (ex.: `["pt-br", "en-us", "es"]`).
   - **`voices` / `GET /voices` (obrigatório):** lista das vozes suportadas (exposta dinamicamente por `GET /voices` no servidor local ou declarada no catálogo para motores em nuvem/OS).
3. **Aceleração por GPU obrigatória (quando aplicável):**
   - Expor opção para tentar rodar na GPU (`auto`, `cuda:0`, ..., `cpu`), salva em `resources/config.json` (`<id>Gpu`).
   - No `sources/<id>-setup.js`, detectar GPU NVIDIA via `nvidia-smi` e instalar automaticamente o wheel CUDA compatível (`cu128` para RTX 50-series / Python 3.14) se o `.venv` estiver apenas em CPU.
   - Manter fallback seguro para `cpu` quando não houver GPU compatível.
4. **Contrato HTTP padrão para servidores TTS locais:**
   - `GET /health` → `{ ok, engine, model, device }`
   - `GET /devices` → `{ ok, activeDevice, hasCuda, devices: [{ id, label }] }`
   - `GET /voices` → `{ ok, count, voices: [{ id, file }] }`
   - `POST /device` → recarrega o modelo no dispositivo informado e retorna `{ ok, device }`
   - `POST /tts` → recebe `{ text, voice, lang, ... }` e retorna **PCM 16-bit mono `24000 Hz`** (`audio/pcm`).
5. **Logs e diagnóstico completos:**
   - Logar no startup `torch`, `cuda_available`, `devices`, dispositivo selecionado e modelo carregado.
   - Nunca truncar tracebacks de `stderr` em menos de 400 caracteres; logar `code` e `signal` ao encerrar o processo.
   - `sources/tts-servers.js` deve aguardar `/health` via `waitForHealth()` antes de concluir a inicialização.

### 5.2 Padrão de Projeto (Strategy + Registry) para Provedores LLM
- Registro único em `sources/providers/llm/registry.js` (`getLlmProvider`, `getAllLlmProviders`, `callLlmComplete`), exposto via `GET /api/llm/models`.
- Cada provedor fica isolado em `sources/providers/llm/adapters/<id>.js` (`gemini.js`, `groq.js`, `ollama.js`, `lmstudio.js`, `openai.js`).
- Contrato obrigatório do adaptador:
  - Metadados: `id`, `label`, `requiresKey`, `configKeyField`, `supportsJsonMode`, `supportsVision`, `supportsGpu`.
  - Método único: `async complete({ config, systemPrompt, userPrompt, temperature, maxTokens, expectJson })`.
- **Sem fallback silencioso:** falhas no provedor LLM selecionado devem propagar o erro explicitamente — **nunca** alternar silenciosamente para outro provedor (ex.: `gemini` → `groq`) nem para resposta offline fixa.
- Para adicionar um novo provedor LLM, basta criar o adaptador em `adapters/<id>.js` e registrá-lo em `registry.js`.

### 5.3 Cohere Transcribe 2 Nano — STT local
- O provedor STT `cohere` deve executar localmente os pesos abertos `CohereLabs/cohere-transcribe-2.0-nano`; nunca enviar áudio à API da Cohere nem exigir chave Cohere.
- O ambiente Python é isolado em `cohere-stt/.venv/`, criado por `sources/cohere-stt-setup.js`. O servidor local atende somente em `127.0.0.1:8001` e carrega os pesos do Hugging Face na primeira inicialização.
- Falha de instalação, download ou inferência deve ser exibida/logada explicitamente. Não fazer fallback silencioso para STT em nuvem.

---

## 6. Privacidade & Telemetria do Jogo
- **PROIBIDO captura de tela automática:** `screen-vision.js` foi removido definitivamente. A percepção do mundo deve ser **exclusivamente via telemetria 3D em texto** enviada pelo Lua (ver `TODO.md`).

---

## 7. Mapa Build 42 & Prompt de Criação
- Arquivos vetoriais ficam em `resources/pz-map-*.json`.
- Prompt de criação usa schema JSON mínimo: `fullname`, `profession`, `backstory`, `values`.
- Numeração por rua (direita = ímpar, esquerda = par) e garagens vinculadas à casa vizinha (`G{num}`).

---

## 8. Princípios SOLID
Todo código novo ou refatorado neste projeto deve seguir os princípios **SOLID**:
- **S — Single Responsibility:** cada módulo tem uma única responsabilidade (ex.: adaptador HTTP de LLM/TTS, `config-store.js`, `ipc-bridge.js`, `map-data.js`, `routes/*`). Não misturar prompts de negócio, persistência, UI e chamadas HTTP no mesmo arquivo.
- **O — Open/Closed:** adicionar um novo provedor LLM ou motor TTS deve ser feito criando um novo adaptador isolado e registrando-o no `registry.js` / `tts-models.js`, sem modificar adaptadores existentes.
- **L — Liskov Substitution:** todos os adaptadores do mesmo tipo devem respeitar exatamente o mesmo contrato (mesma assinatura `complete()` para LLM; mesmos endpoints `/health`, `/devices`, `/voices`, `/device`, `/tts` para TTS local) e serem intercambiáveis sem ifs especiais no chamador.
- **I — Interface Segregation:** contratos pequenos e específicos por domínio (não obrigar motores em nuvem a implementar gerenciamento de GPU ou setup Python).
- **D — Dependency Inversion:** fluxos de alto nível (`server.js`, `routes/*`, `voice-engine.js`, `ai-providers.js`) dependem dos registros/contratos (`registry.js`, `tts-models.js`), e não de implementações concretas espalhadas em `if/switch`.

---

## 9. Convenções de Validação & Git
- Após editar arquivos JS: rodar `node --check <arquivo>`.
- Após editar arquivos Python: rodar `python -m py_compile <arquivo>`.
- Após editar arquivos Lua: rodar `luac -p <arquivo>` (usando `Lua 5.1.5` em `C:\Program Files (x86)\Lua\5.1\luac.exe`).
- Rodar testes automatizados: `npm test` (`node --test --test-force-exit tests/*.test.js`), que inclui validação de sintaxe de todos os `.lua` do `LivingSurvivorsAI-Fork` (`tests/lua-syntax.test.js`).
- Nunca commitar chaves pessoais, dados locais ou ambientes pesados (`resources/config.json`, `resources/generated-survivors.json`, `resources/character-memories.json`, `resources/pz-map-*.json`, `*-tts/.venv/`, `kokoro-tts/models/`, `*.onnx`, `*.bin`, `*.gguf`).

### 9.1 Sincronização obrigatória da documentação da API
- Sempre que qualquer API do Bridge ou contrato IPC mudar, atualizar na mesma alteração a aba **Documentação API** do painel (`resources/public/api-docs.js`). Isso inclui endpoints HTTP, arquivos IPC, campos, tipos, comandos, validações, valores padrão, respostas e erros observáveis pelo mod ou por clientes locais.
- Manter exemplos e descrições coerentes com o comportamento implementado. Ao adicionar, remover ou renomear canais IPC, atualizar também os agrupamentos e contagens exibidos pela tela.
- Se a tela passar a carregar novos arquivos estáticos, registrá-los em `STATIC_FILES` no `sources/server.js` e verificar que as rotas retornam HTTP 200.
- Considerar a atualização da documentação parte obrigatória da conclusão da mudança de API.

---

## 10. Arquitetura do Mod Lua (`LivingSurvivorsAI-Fork` — Build 42)
Caminho ativo carregado pelo Project Zomboid Build 42: `C:\Users\SaluC\Zomboid\mods\LivingSurvivorsAI-Fork\42\media\lua\`.

### Módulos principais
- **`shared/`** (carregados em client e server):
  - `LivingRoster.lua`: lê `living_npc_roster.json`, normaliza `trust`/`friendship`/`romance` (`> 2` → `/100`), trava `romance = 0` para `age < 18` e atribui frequência dinâmica (`100.1`, `100.3`, ...).
  - `LivingSurvivorData.lua`: constrói e recupera NPCs **exclusivamente** via `LivingRoster`.
  - `LivingQuestState.lua`: mantém `CUSTOM_ROSTER_MODE = true`, canais dinâmicos de rádio e persistência de `savedTrustScore`, `savedFriendshipScore` e `savedRomanceScore` no `ModData`.
  - `LivingJSON.lua`, `LivingPsychology.lua`, `LivingSocialSystem.lua`, `LivingDecisions.lua`, `LivingI18n.lua`.
- **`client/`** (executa no client do jogador):
  - `LivingClientMain.lua`: entrypoint do client (`Events.OnGameStart`), carrega `LivingRoster` e `LivingTeleportUI`.
  - `LivingBridgeClient.lua`: cliente IPC — escreve `living_heartbeat.json` (~1s), `living_ai_request.json` e `living_voice_cmd.json`; faz polling em `living_ai_response.json` e aplica deltas via `applyStatusDeltasToSurvivor()`.
  - `LivingWorldNPC.lua`: spawn físico 3D (`tryAutoSpawnCompanions`), aparência dinâmica, movimento, combate, audição 3D e `moveCharacterInstant()`.
  - `LivingDialogueUI.lua`: UI de diálogo, aplica `trustDelta`/`friendshipDelta`/`romanceDelta` ao vivo e exige `trust >= 0.55` para obedecer ordens.
  - `LivingRadioClient.lua`: resolve frequências dinamicamente via `LivingRoster.getNpcByFrequency()`.
  - `LivingTeleportUI.lua`: janela de teleporte rápido integrada na tecla **`F8`**.
  - `LivingContextMenu.lua`, `LivingDecisionsUI.lua`, `LivingInventoryUI.lua`, `LivingSocialManager.lua`.
- **`server/`**:
  - `LivingEmergencyRadio.lua`: estação fixa `102.2 MHz` desativada quando `CUSTOM_ROSTER_MODE = true`.

### Protocolo IPC (arquivos em `mod_storage/livingsurvivorsai/`, `mod_storage/livingsurvivorsai_dev/` e `Lua/`)
- **Bridge → Jogo:** `living_npc_roster.json` (lista compacta de NPCs com `id`, `fullname`, `gender`, `age`, `profession`, `town`, `street`, `x`, `y`, `z`, `freq`, `freqText`, `trust`, `friendship`, `romance`) e `living_ai_response.json` (`reply`, `action`, `trustDelta`, `friendshipDelta`, `romanceDelta`, `mood`, etc.).
- **Jogo → Bridge:** `living_heartbeat.json` (`ts`, `inGame`), `living_ai_request.json` (fala/voz + `survivor` com os 3 status `0..1` + `history` + `questContext`) e `living_voice_cmd.json` (`START_RECORD` / `CANCEL_RECORD` / `STOP_AUDIO`).
- **Validação local no Windows:** `luac` (Lua `5.1.5`, mesma base do Kahlua do PZ) está instalado em `C:\Program Files (x86)\Lua\5.1\luac.exe`. Sempre rodar `luac -p <arquivo>` ou `npm test` (`tests/lua-syntax.test.js`) após editar arquivos Lua; para checar assinaturas Java/Lua do B42 antes de testar no jogo, consultar a referência em `D:\pz_decompield` (seção 11), lembrando que a validação definitiva em runtime ainda ocorre ao carregar o mod no PZ.

---

## 11. Referência do Código-Base & API Build 42 (`D:\pz_decompield`)
Ao investigar APIs do Project Zomboid Build 42, assinaturas Java expostas ao Lua/Kahlua, eventos, hooks, animações (`AnimSets`), pathfinding ou fluxo interno do jogo para evoluir o `LivingSurvivorsAI-Fork` ou o `Bridge`, usar **`D:\pz_decompield`** como base de consulta estática (**somente leitura**).

- **Build de referência documentada:** revisão `bda9fe80f6` (`G:\Steam\steamapps\common\ProjectZomboid\projectzomboid.jar`, SHA-256 `88987DF1947615122EF2E565F16EA61AD8C090E32107EFED7511416CA45E436F`, coletada em `2026-12-30`).
- **Principais pontos de entrada em `D:\pz_decompield`:**
  - `analysis/modder-knowledge-hub.md`: guia central organizado por perguntas práticas, domínios e roteiro de investigação.
  - `analysis/mod-api-reference.md`: catálogo da superfície Java/Kahlua exposta (`LuaManager.Exposer`, globais `@LuaMethod`, eventos, hooks, `@UsedFromLua` / `@HiddenFromLua`).
  - `analysis/class-index.jsonl` e `analysis/class-index-summary.md`: índice estrutural das 5.141 entradas sob `zombie/` (classes, campos, métodos, sobrecargas e descritores).
  - `analysis/class-map-*.md` (`core`, `gameplay`, `world`, `network`, `scripting-support`, `infrastructure`, `root-profanity`), `analysis/action-reaction-flows.md`, `analysis/input-lua-callsite-index.md`, `analysis/mod-loading-flow.md`, `analysis/asset-map.md`, `analysis/architecture-overview.md`: mapas por subsistema/domínio.
  - `decompiled/game/zombie/`: 3.128 arquivos `.java` descompilados (Vineflower 1.12.0) — usar para confirmar assinaturas exatas e comportamento real nos corpos dos métodos.
  - `decompiled/all/`: JAR completo descompilado (inclui Kahlua `se.krka.kahlua.*` e bibliotecas empacotadas).
  - `decompiled/zombie-buddy/`: código descompilado referente ao `ZombieBuddy`.
  - **Lua e assets oficiais do jogo base (somente leitura):** `G:\Steam\steamapps\common\ProjectZomboid\media\` (especialmente `media/lua/`), úteis para conferir padrões oficiais da B42 (timed actions, UI, `AnimSets`).
- **Regras de uso da referência:**
  - Nunca editar arquivos dentro de `D:\pz_decompield` ou `G:\Steam\steamapps\common\ProjectZomboid` a partir de tarefas deste projeto.
  - Não assumir comportamento apenas por assinatura ou nota marcada como `Assinatura inventariada`, `Leitura inicial`, `Parcial` ou `Pendente` em `analysis/` — sempre abrir o `.java` correspondente em `decompiled/game/zombie/` para confirmar argumentos, retorno, validações e lado (`client`/`server`/`shared`).
  - Busca rápida sugerida: `rg -n "<ClasseOuMetodo>" D:\pz_decompield\analysis D:\pz_decompield\decompiled\game\zombie`.

### 12. Animações Mixamo para o Project Zomboid
- Para adicionar ou substituir animações humanoides provenientes do Mixamo, usar obrigatoriamente o conversor `sources/tools/retarget-mixamo-to-pz.js`. Ele retargeta os FBX para o esqueleto `Human` de Build 42 e grava `.x` em `LivingSurvivorsAI-Fork/42/media/anims_X/Bob/`.
- Exemplo de conversão e registro de uma dança, executado na raiz do Bridge:
  `node sources/tools/retarget-mixamo-to-pz.js "C:\Users\SaluC\Downloads\Dance.fbx" Living_Dance --dance-set ALifeDance --force`
- O argumento `--dance-set <BumpType>` cria/atualiza o AnimSet `alife_<nome-sem-o-prefixo-ALife>.xml` com o `m_AnimName` correspondente e o bump type informado. Para sequências compostas por mais de um FBX, passar `--append-input "<outro-arquivo.fbx>"` uma vez por trecho. O conversor junta os trechos em um único clip `.x`, adequado para animações divididas em partes.
- Mudanças em animações do mod devem ligar o bump type ao XML correspondente em `42/media/AnimSets/zombie/bumped/` e selecionar o bump type no Lua. Não editar os assets originais do jogo.
- Ao investigar o comportamento e as APIs de animação, `AnimSets`, rigs, eventos ou chamadas Lua, consultar `D:\pz_decompield` e, quando necessário, confirmar o código nos arquivos Java descompilados. A referência é somente leitura. Para padrões oficiais de Lua/assets, usar também `G:\Steam\steamapps\common\ProjectZomboid\media\`, igualmente somente leitura.
