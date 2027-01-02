(() => {
  const endpoints = [
    {
      group: "http", file: "POST /api/voices/clone", title: "Salvar voz zero-shot permanente",
      description: "Recebe uma amostra de áudio em WAV e salva permanentemente em resources/voices/<nome>.wav para motores com clonagem zero-shot (chatterbox-turbo, chatterbox-multilingual e zonos3-mini). Nomes duplicados são rejeitados com HTTP 409.",
      fields: [
        ["name", "string", "Nome único da voz (2 a 48 caracteres alfanuméricos, '-' ou '_')."],
        ["audioBase64", "string", "Áudio WAV PCM codificado em base64 (até 15 MB)."],
        ["provider", "string", "Opcional. Se informado, valida se o motor TTS suporta clonagem zero-shot."],
        ["voice", "object", "Em HTTP 201, retorna { id, file, sizeBytes } da voz salva."]
      ],
      example: `{ "ok": true, "voice": { "id": "joao_silva", "file": "joao_silva.wav", "sizeBytes": 240044 } }`
    },
    {
      group: "http", file: "POST /api/test-voice", title: "Teste de voz TTS",
      description: "Sintetiza uma frase com o provedor TTS configurado. Por padrão, reproduz no servidor. Com browserPlayback true, retorna o WAV para reprodução no navegador, sem enfileirar a fala no servidor. Falhas de síntese retornam HTTP 503.",
      fields: [
        ["text, lang, mode", "string", "Frase opcional, idioma (padrão ttsLanguage configurado, ex: pt-br) e modo FACE_TO_FACE ou RADIO (padrão RADIO)."],
        ["voice, preset, pitch, speed", "mixed", "Parâmetros opcionais de voz do modelo selecionado, perfil e prosódia."],
        ["browserPlayback", "boolean", "Opcional, padrão false. Quando true, inclui audioBase64 no retorno."],
        ["stream", "boolean", "Opcional, padrão false. Quando true, retorna application/x-ndjson para reprodução pelo cliente. O Bridge não reproduz o áudio desse teste no servidor."],
        ["type, pcm, mode", "string", "Eventos separados por nova linha: audio com PCM16 mono 24 kHz em base64, done com totais, ou error. mode indica native (Kokoro ou NeuTTS Mini), segmented (SAPI, Chatterbox Turbo, Chatterbox Multilingual V3 e ZONOS3-Mini, por frases), ou buffered (Auto e rádio)."],
        ["firstAudioMs, generationMs, durationSec", "number", "No stream, primeiro áudio disponível no Bridge desde o início da síntese, tempo total e duração do áudio. O painel mede também o agendamento da reprodução desde o clique."],
        ["voice.generationMs", "number", "Tempo em milissegundos para sintetizar e processar a voz, incluindo a renderização WAV. Exclui a espera na fila de reprodução e a inicialização prévia do servidor TTS."],
        ["voice.durationSec", "number", "Duração do áudio gerado em segundos."],
        ["voice.audioBase64", "string", "WAV codificado em base64, presente quando browserPlayback é true."]
      ],
      example: `{ "success": true, "voice": { "ok": true, "generationMs": 1840, "durationSec": 5.2, "audioBase64": "..." } }`
    },
    {
      group: "http", file: "GET /api/tts/models · GET /api/voices?provider=zonos3-mini", title: "Zyphra ZONOS3-Mini",
      description: "Motor local zonos3-mini (Zyphra/ZONOS3-Mini, MoE 800M total / 100M ativos, ZAC-1 44.1 kHz reamostrado para 24 kHz). Os pesos são baixados na primeira inicialização. O servidor escuta em 127.0.0.1:8885, expõe 43 idiomas, 27 vozes nativas (Leonor/Thiago PT) e clonagem zero-shot com os presets .wav.",
      fields: [
        ["GET /health", "object", "No motor local, retorna ok, engine, model e device."],
        ["GET /devices · GET /voices", "object", "No motor local, retorna dispositivos e a lista combinada de vozes nativas e presets .wav."],
        ["POST /device", "object", "No motor local, recebe device e retorna ok e device ativo. Aceita auto, cpu ou cuda:N."],
        ["POST /tts", "audio/pcm", "No motor local, recebe text, lang (padrão pt-br), voice, gender, speed e audio_prompt_path opcional. Retorna PCM16 mono 24 kHz e os cabeçalhos X-TTS-Voice e X-TTS-Device."]
      ],
      example: `{ "text": "Olá, tudo bem?", "lang": "pt-br", "voice": "Leonor" }`
    },
    {
      group: "http", file: "GET /api/zonos3-mini/devices · POST /api/zonos3-mini/gpu", title: "Dispositivo do Zyphra ZONOS3-Mini",
      description: "Consulta o dispositivo ativo e salva a seleção. O Bridge aplica a mudança imediatamente quando o motor está online e salva para a próxima inicialização quando está offline.",
      fields: [
        ["device", "string", "Em POST, use auto (padrão), cpu ou cuda:N. Entrada inválida retorna HTTP 400."],
        ["online, devices, activeDevice, selectedGpu", "mixed", "Em GET, informa disponibilidade, dispositivos possíveis, dispositivo ativo e seleção salva. activeDevice é nulo enquanto o servidor está offline."],
        ["applied, message", "boolean | string", "Em POST, informa se a mudança já foi aplicada. Uma falha ao trocar o dispositivo no servidor ativo retorna HTTP 503."]
      ],
      example: `{ "ok": true, "selectedGpu": "cuda:0", "activeDevice": "cuda:0", "applied": true }`
    },
    {
      group: "http", file: "GET /api/tts/models · GET /api/voices?provider=chatterbox-multilingual", title: "Chatterbox Multilingual V3 500M",
      description: "Motor local chatterbox-multilingual. Os pesos são baixados na primeira inicialização. O servidor escuta em 127.0.0.1:8884. O catálogo informa os 23 idiomas, a voz padrão e os presets .wav encontrados quando o motor está online. O teste de voz usa HTTP 503 para falha de síntese.",
      fields: [
        ["GET /health", "object", "No motor local, retorna ok, engine, model e device."],
        ["GET /devices · GET /voices", "object", "No motor local, retorna dispositivos e voz padrão ou referências disponíveis. Cada voz tem id e file."],
        ["POST /device", "object", "No motor local, recebe device e retorna ok e device ativo. Aceita auto, cpu ou cuda:N."],
        ["POST /tts", "audio/pcm", "No motor local, recebe text, lang (padrão pt), voice e audio_prompt_path opcional. Retorna PCM16 mono 24 kHz e o cabeçalho X-TTS-Voice. Entradas inválidas retornam HTTP 400; falhas de inferência, HTTP 500."]
      ],
      example: `{ "text": "Bom dia, tudo bem?", "lang": "pt-br", "voice": "default" }`
    },
    {
      group: "http", file: "GET /api/chatterbox-multilingual/devices · POST /api/chatterbox-multilingual/gpu", title: "Dispositivo do Chatterbox Multilingual",
      description: "Consulta o dispositivo ativo e salva a seleção. O Bridge aplica a mudança imediatamente quando o motor está online e salva para a próxima inicialização quando está offline.",
      fields: [
        ["device", "string", "Em POST, use auto (padrão), cpu ou cuda:N. Entrada inválida retorna HTTP 400."],
        ["online, devices, activeDevice, selectedGpu", "mixed", "Em GET, informa disponibilidade, dispositivos possíveis, dispositivo ativo e seleção salva. activeDevice é nulo enquanto o servidor está offline."],
        ["applied, message", "boolean | string", "Em POST, informa se a mudança já foi aplicada. Uma falha ao trocar o dispositivo no servidor ativo retorna HTTP 503."]
      ],
      example: `{ "ok": true, "selectedGpu": "cuda:0", "activeDevice": "cuda:0", "applied": true }`
    },
    {
      group: "http", file: "POST /tts · servidores locais Kokoro e NeuTTS Mini", title: "Streaming PCM dos motores locais",
      description: "Com stream true, o servidor local entrega PCM à medida que o motor gera. Chamadas sem esse campo mantêm a resposta audio/pcm completa.",
      fields: [
        ["text, voice, lang", "string", "Frase, voz e idioma aceitos pelo motor."],
        ["stream", "boolean", "Padrão false. Quando true, seleciona respostas application/x-ndjson."],
        ["type, pcm, error", "string", "Eventos audio (pcm em base64, PCM16 mono 24 kHz), done, ou error se a síntese falhar após começar a resposta. Erro antes do áudio retorna HTTP 500 com JSON."]
      ],
      example: `{"type":"audio","pcm":"..."}\n{"type":"done"}`
    },
    {
      group: "http", file: "GET /api/kokoro/devices · POST /api/kokoro/gpu", title: "Dispositivo do Kokoro",
      description: "Lista os dispositivos disponíveis e salva a seleção do Kokoro. A primeira inicialização com CUDA instala o ONNX Runtime para NVIDIA no ambiente do Kokoro. Uma seleção explícita do Kokoro retorna erro quando a síntese falha.",
      fields: [
        ["device", "string", "Dispositivo em POST, com padrão cpu. Aceita cpu, cuda:N ou dml:N."],
        ["devices, online", "array | boolean", "Lista de pares id e label e disponibilidade do servidor Kokoro em GET."],
        ["activeDevice, selectedGpu", "string | null", "Dispositivo ativo e configuração salva em GET. activeDevice é nulo quando o servidor está offline."],
        ["applied, message", "boolean | string", "Indica se a seleção foi aplicada ao servidor ativo ou ficou salva para o próximo início do Bridge."],
        ["X-TTS-Device", "string", "Cabeçalho da resposta PCM de POST /tts do servidor local Kokoro. Informa o dispositivo que gerou o áudio."],
        ["error", "string", "POST com dispositivo inválido retorna ok false e HTTP 400."]
      ],
      example: `{ "ok": true, "device": "cuda:0", "applied": true }`
    },
    {
      group: "http", file: "GET /api/vision/status · POST /api/vision/start · POST /api/vision/test", title: "Vision Test local",
      description: "Consulta o estado, inicializa o llama-server dedicado ou executa uma inferência Live Eyes com Dive-Vision. Instale os arquivos com npm run setup:vision. A inferência inicializa o modelo se necessário e não usa provedores externos. O tempo inclui a chamada local e a leitura da resposta, após a inicialização.",
      fields: [
        ["image", "string", "Em POST /api/vision/test, data URL base64 PNG, JPEG ou WebP de até 10 MB."],
        ["prompt", "string", "Objetivo visual de até 4000 caracteres. Quando omitido, usa a descrição padrão. A resposta pode vir em inglês."],
        ["state, filesReady, busy", "string | boolean", "Estado stopped, starting ou ready, disponibilidade dos arquivos e inferência em andamento, retornados por status e start."],
        ["answer, elapsedMs, model", "string | number", "Resposta, duração em milissegundos e modelo, retornados por test."],
        ["error", "string", "Falhas retornam ok false e error. HTTP 400 para entrada inválida, 413 para corpo excessivo, 409 para teste simultâneo e 503 para falha do modelo."]
      ],
      example: `{
  "ok": true,
  "answer": "Uma sala iluminada.",
  "elapsedMs": 1250,
  "model": "Dive-Vision 0.8B Q4_K_M"
}`
    },
    {
      group: "http", file: "GET /api/llm/provider-models · POST /api/llm/provider-models", title: "Modelos disponíveis de Groq e OpenAI",
      description: "Lista modelos de chat compatíveis para os seletores de Groq e OpenAI. Quando há chave configurada (ou enviada em POST), consulta /v1/models ao vivo filtrando modelos de áudio/embeddings; sem chave ou em falha de rede, retorna o catálogo padrão em fallback.",
      fields: [
        ["provider, scope, apiKey", "string", "Provedor (groq ou openai), escopo (conversation ou character) e chave opcional em POST para pré-carregar modelos antes de salvar."],
        ["source", "string", "live quando obtido da API do provedor ou fallback para o catálogo padrão."],
        ["models, defaultModel", "array | string", "Lista de objetos { id, label } e identificador padrão sugerido."]
      ],
      example: `{
  "ok": true,
  "provider": "groq",
  "scope": "conversation",
  "source": "live",
  "defaultModel": "llama-3.3-70b-versatile",
  "models": [{ "id": "llama-3.3-70b-versatile", "label": "llama-3.3-70b-versatile" }]
}`
    },
    {
      group: "http", file: "GET /api/config · POST /api/config", title: "Configuração de IA, voz e parâmetros",
      description: "A interface local lê a configuração mascarada e envia alterações de provedores, modelos, parâmetros e dispositivos locais. As opções com prefixo character pertencem à geração de personagens. Chaves são mascaradas nas respostas e valores vazios ou mascarados em POST preservam o segredo salvo. Para apagar uma chave de personagem, envie clear_characterGeminiKey, clear_characterGroqKey ou clear_characterOpenaiKey como true.",
      fields: [
        ["provider", "string", "Provedor de conversa: gemini, groq, ollama, lmstudio ou openai."],
        ["geminiModel, groqModel, openaiModel", "string", "Modelos configurados para o provedor de conversa."],
        ["characterProvider", "string", "Provedor da geração: same, gemini, groq, ollama, lmstudio ou openai."],
        ["characterLlmConfigInitialized", "boolean", "Indica que as opções separadas de geração foram salvas. Configurações legadas são copiadas para esse escopo ao salvar um provedor de personagem separado pela primeira vez."],
        ["characterGeminiKey, characterGroqKey, characterOpenaiKey", "string", "Credenciais exclusivas para geração de personagens. Valores de resposta vêm mascarados."],
        ["clear_characterGeminiKey, clear_characterGroqKey, clear_characterOpenaiKey", "boolean", "Quando true em POST, apaga a chave exclusiva da geração de personagens correspondente."],
        ["characterGeminiModel, characterGroqModel, characterOpenaiModel", "string", "Modelos configurados exclusivamente para geração de personagens."],
        ["characterOllamaUrl, characterOllamaModel", "string", "Endpoint e modelo Ollama exclusivos para geração de personagens."],
        ["characterLmstudioUrl, characterLmstudioModel", "string", "Endpoint e modelo LM Studio exclusivos para geração de personagens."],
        ["characterLlmMaxTokens", "integer", "Limite de geração de personagens, entre 128 e 32768."],
        ["characterLlmTemperature", "number", "Temperatura de geração de personagens, entre 0 e 2."],
        ["characterLlmTimeoutSec", "integer", "Timeout da geração de personagens, entre 5 e 600 segundos."],
        ["sttProvider", "string", "Provedor STT configurado: local, gemini, groq ou cohere."],
        ["sttLocalUrl", "string", "Endpoint OpenAI-compatível usado pelo Whisper STT local."],
        ["sttGpu", "string", "Dispositivo configurado para Whisper STT local."],
        ["cohereSttGpu", "string", "Dispositivo para Cohere Transcribe 2 Nano local: auto, cpu, cuda ou cuda:N. Alterar com Cohere ativo reinicia o servidor local."],
        ["kokoroGpu", "string", "Dispositivo do Kokoro: cpu, cuda:N para NVIDIA ou dml:N para DirectML."],
        ["chatterboxMultilingualGpu, chatterboxMultilingualUrl", "string", "Dispositivo do Chatterbox Multilingual V3 (auto, cpu ou cuda:N) e URL local (por padrão http://127.0.0.1:8884)."],
        ["zonos3MiniGpu, zonos3MiniUrl", "string", "Dispositivo do Zyphra ZONOS3-Mini (auto, cpu ou cuda:N) e URL local (por padrão http://127.0.0.1:8885)."],
        ["sttVoiceIsolation", "string", "Supressão de ruído antes do STT: standard ou off."],
        ["ttsProvider", "string", "Motor TTS ativo: kokoro, chatterbox-turbo, chatterbox-multilingual, neutts-mini, zonos3-mini ou sapi. Deve suportar ttsLanguage."],
        ["ttsLanguage", "string", "Idioma preferido do enum oficial (ex: pt-br, en-us, en-gb, es, fr, de, it, ja, ko, zh) usado para gerar todas as vozes TTS."],
        ["geminiKey, groqKey, openaiKey, llmMaxTokens, llmTemperature, llmTimeoutSec", "mixed", "Configurações de conversa. Chaves são mascaradas nas respostas. Outros campos descrevem os valores e limites equivalentes para conversa."]
      ],
      example: `{
  "provider": "groq",
  "characterProvider": "gemini",
  "characterGeminiKey": "AIzaSy..._slQ",
  "characterGeminiModel": "gemini-2.5-flash-lite",
  "characterLlmMaxTokens": 1800,
  "characterLlmTemperature": 0.8,
  "characterLlmTimeoutSec": 60,
  "sttProvider": "cohere",
  "cohereSttGpu": "cuda:0"
}`
    },
    {
      group: "requests", file: "living_heartbeat.json", title: "Heartbeat e telemetria",
      description: "Snapshot periódico do estado do jogo. O Bridge usa o timestamp recente para detectar uma partida ativa e consulta os dados para direcionar diálogos, contexto da LLM e interações sociais.",
      fields: [
        ["ts", "number", "Timestamp Unix em milissegundos."],
        ["inGame", "boolean", "Indica se existe uma partida ativa."],
        ["nearestNpc", "object | null", "NPC próximo. Pode conter id, fullname, distance, x, y, z, hasWristWatch e inventory."],
        ["gameTime", "string | null", "Hora do mundo do jogo, formatada pelo mod."],
        ["npcSettings", "object | null", "Configurações do sistema de NPCs enviadas durante a partida."],
        ["npcWatches", "object | null", "Estados de relógio dos NPCs disponíveis para contexto."],
        ["npcInventories", "object | null", "Inventários resumidos indexados pelo id do NPC."],
        ["worldTelemetry", "object | null", "Telemetria 3D textual. Pode conter center, zombies, objects, nearbyNpcs, groupMembers, vehicles e location."],
        ["visitedAreas", "object | null", "Áreas visitadas por NPC, indexadas por id."]
      ],
      example: `{
  "ts": 1800000000000,
  "inGame": true,
  "gameTime": "09:30",
  "nearestNpc": { "id": "npc-001", "fullname": "Ana Silva", "distance": 4.2, "x": 10620, "y": 10230, "z": 0, "hasWristWatch": true, "inventory": [] },
  "npcSettings": {},
  "npcWatches": {},
  "npcInventories": {},
  "worldTelemetry": {},
  "visitedAreas": {}
}`
    },
    {
      group: "requests", file: "living_ai_request.json", title: "Diálogo por texto ou iniciativa do NPC",
      description: "Solicita uma resposta de diálogo. O mesmo canal atende falas iniciadas pelo jogador e diálogos espontâneos iniciados pelo NPC.",
      fields: [
        ["id", "string", "Identificador do pedido. É devolvido em id e eventId na resposta."],
        ["playerMessage", "string", "Texto do jogador. Obrigatório para diálogo iniciado pelo jogador."],
        ["npcInitiated", "boolean", "Use true para iniciativa do NPC. Nesse caso playerMessage pode ser vazio."],
        ["voiceReplyEnabled", "boolean", "Se false, não solicita reprodução de voz para a resposta."],
        ["survivor", "object", "Referência do NPC-alvo. O Bridge procura primeiro por id e depois por fullname."],
        ["ts", "number", "Timestamp Unix em milissegundos."],
        ["gameTime, npcWatches, npcInventories, worldTelemetry", "mixed", "Contexto opcional do jogo que acompanha pedidos PTT e enriquece a resposta."]
      ],
      example: `{
  "id": "dialogue_1800000000000",
  "npcInitiated": false,
  "playerMessage": "Você encontrou suprimentos?",
  "voiceReplyEnabled": true,
  "survivor": { "id": "npc-001", "fullname": "Ana Silva" },
  "ts": 1800000000000
}`
    },
    {
      group: "requests", file: "living_voice_cmd.json", title: "Controle de gravação e áudio",
      description: "Controla o Push-to-Talk e a reprodução. O Bridge consome e limpa o arquivo após tratar o comando. STOP_RECORD envia o áudio ao STT e o resultado do diálogo volta por living_ai_response.json. Este canal não tem arquivo de confirmação próprio.",
      fields: [
        ["cmd", "string", "Comandos: START_RECORD, STOP_RECORD, CANCEL_RECORD e STOP_AUDIO."],
        ["ts", "number", "Timestamp Unix em milissegundos."],
        ["npc", "object", "Contexto opcional do alvo, normalmente id/fullname e visualTargeted."],
        ["visualTargeted", "boolean", "Indica seleção visual do alvo em primeira pessoa."],
        ["nearbyNpcIds", "string[]", "IDs de NPCs próximos para roteamento da fala."],
        ["gameTime, npcWatches, npcInventories", "mixed", "Contexto opcional capturado pelo mod no início ou fim da gravação."]
      ],
      example: `{
  "cmd": "START_RECORD",
  "ts": 1800000000000,
  "npc": { "id": "npc-001", "fullname": "Ana Silva" },
  "visualTargeted": true,
  "nearbyNpcIds": ["npc-001"],
  "gameTime": "09:30"
}`
    },
    {
      group: "requests", file: "living_status_update.json", title: "Sincronização de status",
      description: "Envia ao Bridge status alterados no jogo. O Bridge normaliza os valores, persiste o personagem e atualiza o roster IPC.",
      fields: [
        ["npcId", "string", "ID do NPC existente no roster do Bridge."],
        ["trust", "number", "Confiança entre 0 e 1. Opcional."],
        ["friendship", "number", "Amizade entre 0 e 1. Opcional."],
        ["romance", "number", "Romance entre 0 e 1. Opcional. O Bridge mantém zero para menores de 18 anos."],
        ["ts", "number", "Timestamp Unix em milissegundos."]
      ],
      example: `{
  "npcId": "npc-001",
  "trust": 0.62,
  "friendship": 0.48,
  "romance": 0.1,
  "ts": 1800000000000
}`
    },
    {
      group: "requests", file: "living_loot_request.json", title: "Planejamento de itens e inventário",
      description: "Pede à LLM um plano para pegar e largar itens observados pelo NPC. IDs retornados correspondem a items[].id desta solicitação.",
      fields: [
        ["requestId", "string", "Identificador correlacionado com a resposta."],
        ["npc", "object", "Dados do NPC: id, fullname, profession, skills, currentWeight, maxCarry e overloadCarry."],
        ["scope", "string", "Escopo da busca, como residência ou área externa."],
        ["radius", "number", "Raio de busca em tiles."],
        ["items", "object[]", "Itens com id, name, fullType, category, weight, location, equipped, x, y e z."]
      ],
      example: `{
  "requestId": "npc-001_loot_1800000000000",
  "npc": { "id": "npc-001", "fullname": "Ana Silva", "profession": "Chef", "skills": {}, "currentWeight": 4.5, "maxCarry": 13, "overloadCarry": 19.5 },
  "scope": "residence",
  "radius": 15,
  "items": [{ "id": 1, "name": "Lata de sopa", "fullType": "Base.CannedSoup", "category": "Food", "weight": 0.8, "location": "container", "equipped": false, "x": 10620, "y": 10230, "z": 0 }]
}`
    },
    {
      group: "requests", file: "living_enum_request.json", title: "Pedido do catálogo de relacionamentos",
      description: "Solicitação da sincronização inicial dos enums. O Bridge responde escrevendo living_relationship_enums.json no mesmo diretório IPC.",
      fields: [["cmd", "string", "Use GET_ENUMS."], ["ts", "number", "Timestamp Unix em milissegundos."]],
      example: `{
  "cmd": "GET_ENUMS",
  "ts": 1800000000000
}`
    },
    {
      group: "requests", file: "living_npc_social_request.json", title: "Iniciar conversa entre NPCs",
      description: "Pede uma conversa entre dois NPCs próximos. IDs podem ser id ou UUID. A telemetria recente do heartbeat precisa indicar proximidade e contexto seguro.",
      fields: [
        ["id", "string", "ID do pedido, devolvido como requestId na resposta."],
        ["initiatorId", "string", "ID ou UUID do NPC que inicia a conversa."],
        ["targetId", "string", "ID ou UUID do NPC-alvo. Deve ser diferente de initiatorId."],
        ["ts", "number", "Timestamp Unix em milissegundos."]
      ],
      example: `{
  "id": "dialogue_1800000000000_npc-001_npc-002",
  "initiatorId": "npc-001",
  "targetId": "npc-002",
  "ts": 1800000000000
}`
    },
    {
      group: "requests", file: "living_npc_social_voice_cmd.json", title: "Sintetizar fala entre NPCs",
      description: "Solicita TTS para um turno recebido em living_npc_social_response.json. O Bridge publica living_npc_social_voice_status.json durante e após a reprodução.",
      fields: [
        ["id", "string", "ID único da fala."],
        ["conversationId", "string", "ID da conversa retornada pelo Bridge."],
        ["turnIndex", "number", "Índice do turno na sequência."],
        ["command", "string", "Comando aceito: SPEAK."],
        ["speakerId", "string", "ID ou UUID do NPC que fala."],
        ["text", "string", "Texto a sintetizar. O Bridge limita o texto a 500 caracteres."],
        ["mood", "string", "Estado emocional opcional, padrão NEUTRAL."],
        ["ts", "number", "Timestamp Unix em milissegundos."]
      ],
      example: `{
  "id": "conversation-001_1_1800000000000",
  "conversationId": "conversation-001",
  "turnIndex": 1,
  "command": "SPEAK",
  "speakerId": "npc-001",
  "text": "Precisamos procurar mantimentos.",
  "mood": "NEUTRAL",
  "ts": 1800000000000
}`
    },
    {
      group: "responses", file: "living_npc_roster.json", title: "Roster de NPCs",
      description: "Roster oficial sincronizado pelo Bridge. O mod usa entradas com coordenadas válidas para criar e posicionar NPCs no mundo.",
      fields: [
        ["updatedAt", "string", "Data ISO da geração do payload."],
        ["npcs", "object[]", "Entradas com id, uuid, fullname, nickname, gender, age, profession, town, street, x, y, z, freq, freqText, trust, friendship e romance. Podem incluir labels, relações e personalização."],
        ["legacyNpcSettings", "object", "Configurações compartilhadas npcSocial e llmActionSwitches."]
      ],
      example: `{
  "updatedAt": "2027-01-01T12:00:00.000Z",
  "npcs": [{
    "id": "npc-001", "uuid": "00000000-0000-4000-8000-000000000001",
    "fullname": "Ana Silva", "nickname": "", "gender": "female", "age": 29,
    "profession": "Chef", "town": "Muldraugh", "street": "Main Street",
    "x": 10620, "y": 10230, "z": 0, "freq": 100100, "freqText": "100.1 MHz",
    "trust": 0.5, "friendship": 0.5, "romance": 0,
    "trustLabel": "Neutra", "friendshipLabel": "Conhecida", "romanceLabel": ""
  }],
  "legacyNpcSettings": { "npcSocial": {}, "llmActionSwitches": {} }
}`
    },
    {
      group: "responses", file: "living_relationship_enums.json", title: "Catálogo de níveis de relacionamento",
      description: "Catálogo versionado vindo do Bridge, fonte única dos enums. O arquivo contém 20 níveis de confiança, 20 de amizade e 10 de romance.",
      fields: [
        ["version", "number", "Versão do formato do catálogo."],
        ["updatedAt", "string", "Data ISO da geração do payload."],
        ["callTrustThreshold", "number", "Limiar de confiança para atender chamados, atualmente 0.55."],
        ["minorRomanceMaxAge", "number", "Romance fica em zero abaixo desta idade, atualmente 18."],
        ["trust, friendship, romance", "object[]", "Níveis com level, minScore, maxScore, enumName e label. Alguns têm signed, zone ou answersCalls."]
      ],
      example: `{
  "version": 1,
  "updatedAt": "2027-01-01T12:00:00.000Z",
  "callTrustThreshold": 0.55,
  "minorRomanceMaxAge": 18,
  "trust": [{ "level": 1, "minScore": 0, "maxScore": 0.04, "enumName": "INIMIGO_MORTAL", "label": "Inimigo Mortal" }],
  "friendship": [{ "level": 1, "minScore": 0, "maxScore": 0.04, "enumName": "INIMIGO_DETESTADO", "label": "Detestado" }],
  "romance": [{ "level": 1, "minScore": 0, "maxScore": 0.09, "enumName": "DESCONHECIDO", "label": "Desconhecido" }]
}`
    },
    {
      group: "responses", file: "living_ai_response.json", title: "Resposta de diálogo",
      description: "Resposta à solicitação living_ai_request.json. O mod usa reply, action, actionArgs e os status/deltas para atualizar a conversa e o personagem.",
      fields: [
        ["id, eventId", "string", "Identificador correlacionado com a solicitação."],
        ["npcId, npcName, nickname", "string", "Identidade do NPC que respondeu."],
        ["playerTranscript", "string", "Texto reconhecido ou enviado pelo jogador. Vazio para iniciativa do NPC."],
        ["npcInitiated", "boolean", "Indica iniciativa do NPC."],
        ["reply", "string", "Texto da resposta."],
        ["action", "string", "Ação de jogo autorizada ou NONE."],
        ["actionArgs", "object", "Argumentos da ação."],
        ["trust, friendship, romance", "number", "Valores finais entre 0 e 1."],
        ["trustDelta, friendshipDelta, romanceDelta", "number", "Variações do turno, limitadas pelo domínio a -0.10…+0.10."],
        ["labels, validation, voice e timings", "mixed", "Campos adicionais incluem labels, actionValidationError, voicePlayed, timestamps e latências. No diálogo presencial com streaming, npcSpeechStartedAt usa o instante em que o primeiro bloco foi entregue à saída de áudio do Windows. Pode ser nulo se a reprodução não começar."]
      ],
      example: `{
  "id": "dialogue-001", "eventId": "dialogue-001",
  "npcId": "npc-001", "npcName": "Ana Silva", "nickname": "",
  "playerTranscript": "Você encontrou suprimentos?", "npcInitiated": false,
  "reply": "Encontrei algumas latas na casa ao norte.",
  "action": "NONE", "actionArgs": {},
  "trust": 0.52, "friendship": 0.51, "romance": 0,
  "trustLabel": "Neutra", "friendshipLabel": "Conhecida", "romanceLabel": "",
  "trustDelta": 0.02, "friendshipDelta": 0.01, "romanceDelta": 0,
  "voicePlayed": true, "timestamp": 1800000000000
}`
    },
    {
      group: "responses", file: "living_loot_response.json", title: "Plano de coleta e descarte",
      description: "Resposta a living_loot_request.json. Os arrays contêm os IDs dos itens recebidos. Quando ok é false, os arrays vêm vazios e error explica a falha.",
      fields: [
        ["ok", "boolean", "Indica se o plano foi gerado."],
        ["requestId", "string", "ID da solicitação correspondente."],
        ["npcId", "string", "ID do NPC."],
        ["takeIds", "number[]", "IDs dos itens que o NPC deve pegar."],
        ["dropIds", "number[]", "IDs dos itens que o NPC deve largar."],
        ["reason", "string", "Justificativa resumida do plano."],
        ["error", "string", "Mensagem presente quando ok é false."],
        ["ts", "number", "Timestamp Unix em milissegundos."]
      ],
      example: `{
  "ok": true,
  "requestId": "npc-001_loot_1800000000000",
  "npcId": "npc-001",
  "takeIds": [1],
  "dropIds": [],
  "reason": "Item leve e útil.",
  "ts": 1800000000000
}`
    },
    {
      group: "responses", file: "living_npc_social_response.json", title: "Transcrição de conversa entre NPCs",
      description: "Conversa publicada após pedido do mod ou interação social detectada pela telemetria. O mod percorre conversation.turns e solicita voz turno a turno.",
      fields: [
        ["id", "string", "ID da conversa."],
        ["requestId", "string", "ID do pedido original quando solicitado pelo mod. Pode não existir em conversas espontâneas."],
        ["ts", "number", "Timestamp Unix em milissegundos."],
        ["conversation", "object", "Inclui id, initiatorId, targetId, participantUuids e turns."],
        ["conversation.turns[]", "object[]", "Turnos com speakerId, speakerUuid, speakerName, text e mood. A posição vira turnIndex."],
        ["error", "string", "Mensagem de falha quando não foi possível iniciar a conversa."]
      ],
      example: `{
  "requestId": "dialogue-001",
  "id": "conversation-001",
  "ts": 1800000000000,
  "conversation": {
    "id": "conversation-001", "initiatorId": "npc-001", "targetId": "npc-002",
    "participantUuids": ["uuid-001", "uuid-002"],
    "turns": [{ "speakerId": "npc-001", "speakerUuid": "uuid-001", "speakerName": "Ana Silva", "text": "Precisamos procurar mantimentos.", "mood": "NEUTRAL" }]
  }
}`
    },
    {
      group: "responses", file: "living_npc_social_voice_status.json", title: "Estado da voz de conversa entre NPCs",
      description: "Confirma o início e a conclusão do TTS solicitado por living_npc_social_voice_cmd.json. O mod correlaciona o estado pelo id.",
      fields: [
        ["id", "string", "ID da fala solicitada."],
        ["conversationId", "string", "ID da conversa."],
        ["turnIndex", "number", "Índice do turno."],
        ["status", "string", "started, finished ou error."],
        ["durationMs", "number", "Duração aproximada da fala, quando disponível."],
        ["error", "string", "Detalhes da falha quando status é error."],
        ["ts", "number", "Timestamp Unix em milissegundos."]
      ],
      example: `{
  "id": "conversation-001_1_1800000000000",
  "conversationId": "conversation-001",
  "turnIndex": 1,
  "durationMs": 2100,
  "status": "finished",
  "ts": 1800000000000
}`
    }
  ];

  const escapeHtml = (value) => String(value)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/\"/g, "&quot;").replace(/'/g, "&#39;");

  function render() {
    const root = document.getElementById("apiDocsContent");
    if (!root || root.dataset.ready === "true") return;
    root.dataset.ready = "true";
    root.innerHTML = `
      <div class="card api-docs-intro">
        <div class="api-docs-title-row"><div><div class="card-title">Documentação API</div><p class="card-desc">Referência dos canais usados pelo mod Living Survivors AI e pelo Bridge para trocar dados com o Project Zomboid.</p></div><span class="api-docs-badge">IPC local · JSON</span></div>
        <div class="api-docs-notice"><strong>Transporte usado pelo mod</strong><span>O mod não chama endpoints HTTP. Ele grava e lê arquivos JSON em <code>%USERPROFILE%/Zomboid/Lua/</code> e <code>%USERPROFILE%/Zomboid/mod_storage/</code>. O Bridge monitora <code>livingsurvivorsai</code>, <code>livingsurvivorsai_dev</code> e <code>Lua</code>. O heartbeat é atualizado aproximadamente a cada segundo. As rotas HTTP do Bridge atendem a interface web e ferramentas locais.</span></div>
        <div class="api-docs-flow"><span>Mod grava pedido</span><b>→</b><span>Bridge lê e limpa o arquivo</span><b>→</b><span>Bridge grava resposta</span><b>→</b><span>Mod lê e limpa a resposta</span></div>
        <label class="api-docs-search-label" for="apiDocsSearch">Filtrar canais</label><input id="apiDocsSearch" class="api-docs-search" type="search" placeholder="Buscar por arquivo, campo ou função..." autocomplete="off" />
      </div>
      <div class="api-docs-groups">
        <section class="api-docs-group" data-api-group="http"><div class="api-docs-group-heading"><div><h2>HTTP local do painel</h2><p>Configuração consumida pela interface web e por ferramentas locais.</p></div><span>1 rota</span></div><div class="api-docs-list" id="apiDocsHttp"></div></section>
        <section class="api-docs-group" data-api-group="requests"><div class="api-docs-group-heading"><div><h2>Mod → Bridge</h2><p>Arquivos escritos pelo mod e processados pelo Bridge.</p></div><span>8 canais</span></div><div class="api-docs-list" id="apiDocsRequests"></div></section>
        <section class="api-docs-group" data-api-group="responses"><div class="api-docs-group-heading"><div><h2>Bridge → Mod</h2><p>Arquivos produzidos pelo Bridge e consumidos pelo mod.</p></div><span>6 canais</span></div><div class="api-docs-list" id="apiDocsResponses"></div></section>
      </div>`;

    const makeCard = (endpoint) => `
      <details class="api-doc-card" data-api-search="${escapeHtml([endpoint.file, endpoint.title, endpoint.description, endpoint.fields.flat().join(" ")].join(" ").toLowerCase())}">
        <summary><span class="api-doc-file">${escapeHtml(endpoint.file)}</span><span class="api-doc-summary-title">${escapeHtml(endpoint.title)}</span><span class="api-doc-chevron" aria-hidden="true">⌄</span></summary>
        <div class="api-doc-body"><p>${escapeHtml(endpoint.description)}</p><h3>Campos</h3>
          <div class="api-doc-fields">${endpoint.fields.map(([name, type, description]) => `<div class="api-doc-field"><code>${escapeHtml(name)}</code><span class="api-doc-type">${escapeHtml(type)}</span><span>${escapeHtml(description)}</span></div>`).join("")}</div>
          <h3>Exemplo</h3><pre><code>${escapeHtml(endpoint.example)}</code></pre>
        </div>
      </details>`;

    document.getElementById("apiDocsHttp").innerHTML = endpoints.filter((item) => item.group === "http").map(makeCard).join("");
    document.getElementById("apiDocsRequests").innerHTML = endpoints.filter((item) => item.group === "requests").map(makeCard).join("");
    document.getElementById("apiDocsResponses").innerHTML = endpoints.filter((item) => item.group === "responses").map(makeCard).join("");
    document.getElementById("apiDocsSearch").addEventListener("input", (event) => {
      const query = String(event.target.value || "").trim().toLowerCase();
      document.querySelectorAll(".api-doc-card").forEach((card) => { card.hidden = query !== "" && !card.dataset.apiSearch.includes(query); });
      document.querySelectorAll(".api-docs-group").forEach((group) => { group.hidden = !group.querySelector(".api-doc-card:not([hidden])"); });
    });
  }

  window.ApiDocs = { open: render };
})();
