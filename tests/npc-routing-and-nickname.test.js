const test = require("node:test");
const assert = require("node:assert/strict");

const { Character } = require("../sources/domain/Character");
const {
  stripAccentsLower,
  tokenizeNormalized,
  findBestNpcMatchFromTranscript,
  resolveVoiceTargetCharacter
} = require("../sources/domain/npc-routing");
const { buildRosterPayload } = require("../sources/ipc-bridge");
const { generateCharacterChatReply } = require("../sources/character-generator");

function withMockFetch(mockImpl, fn) {
  const originalFetch = global.fetch;
  global.fetch = mockImpl;
  return Promise.resolve()
    .then(fn)
    .finally(() => {
      global.fetch = originalFetch;
    });
}

test("Character manages, sanitizes, and serializes persistent nickname to JSON and roster", () => {
  const npc = Character.create({
    id: "npc_nick_1",
    fullname: "Carlos Eduardo Mendes",
    nickname: ' "Cadú" ',
    age: 29,
    gender: "male",
    profession: "Médico",
    spawnLocation: { town: "Rosewood", street: "Main St", x: 8100, y: 11500, z: 0 }
  });

  assert.equal(npc.nickname, "Cadú");
  assert.equal(npc.toJSON().nickname, "Cadú");
  assert.equal(npc.toRosterEntry(0).nickname, "Cadú");

  npc.setNickname("  Doutor   Silva  ");
  assert.equal(npc.nickname, "Doutor Silva");

  assert.equal(Character.sanitizeNickname("null"), "");
  assert.equal(Character.sanitizeNickname(""), "");

  const roster = buildRosterPayload([npc.toJSON()]);
  assert.equal(roster.npcs.length, 1);
  assert.equal(roster.npcs[0].nickname, "Doutor Silva");
});

test("stripAccentsLower and tokenizeNormalized normalize Portuguese diacritics and punctuation", () => {
  assert.equal(stripAccentsLower("Olá João, Inês & Zé!"), "ola joao, ines & ze!");
  assert.deepEqual(
    tokenizeNormalized("Ei João, pede pro 'Luke' e pra Maria-Clara!"),
    ["ei", "joao", "pede", "pro", "luke", "e", "pra", "maria", "clara"]
  );
});

test("findBestNpcMatchFromTranscript resolves accent-insensitive names, nicknames, and whole-token boundaries", () => {
  const chars = [
    { id: "c1", fullname: "João Pedro Ferreira", nickname: "Zé Pequeno" },
    { id: "c2", fullname: "Inês Vasconcelos", nickname: "" },
    { id: "c3", fullname: "Ana Souza", nickname: "Falcão" },
    { id: "c4", fullname: "Lucas 'Luke' Silva", nickname: "" }
  ];

  // Match pelo nome completo sem acentos / tudo minusculo
  const m1 = findBestNpcMatchFromTranscript("fala ai joao, cobre os fundos!", chars);
  assert.equal(m1?.character?.id, "c1");

  const m2 = findBestNpcMatchFromTranscript("INES voce viu aquela caixa?", chars);
  assert.equal(m2?.character?.id, "c2");

  // Match por nickname definido em voz (com acentos removidos)
  const m3 = findBestNpcMatchFromTranscript("e ai ze pequeno, vamos embora", chars);
  assert.equal(m3?.character?.id, "c1");
  assert.equal(m3?.matchedBy, "nickname_full");

  const m4 = findBestNpcMatchFromTranscript("falcao olha o telhado!", chars);
  assert.equal(m4?.character?.id, "c3");
  assert.equal(m4?.matchedBy, "nickname_full");

  // Match por apelido entre aspas no fullname
  const m5 = findBestNpcMatchFromTranscript("luke vem pra ca rapido", chars);
  assert.equal(m5?.character?.id, "c4");
  assert.equal(m5?.matchedBy, "quoted_alias");

  // Limite de palavra evita falso positivo ("banana" nao casa com "Ana")
  const falsePos = findBestNpcMatchFromTranscript("comi uma banana agora", chars);
  assert.equal(falsePos, null);
});

test("findBestNpcMatchFromTranscript prefers nearby NPC on ambiguous shared first name", () => {
  const chars = [
    { id: "distant", fullname: "João Carlos Pereira", nickname: "" },
    { id: "near", fullname: "João Paulo Costa", nickname: "" }
  ];

  const resolved = findBestNpcMatchFromTranscript("João, olha aquela janela!", chars, {
    nearbyIds: ["near"]
  });
  assert.equal(resolved?.character?.id, "near");
});

test("resolveVoiceTargetCharacter respects visualTargeted direct override vs free [V] routing", () => {
  const chars = [
    { id: "martha", fullname: "Martha Higgins", nickname: "Vovó" },
    { id: "luke", fullname: "Lucas Vasconcelos", nickname: "Doc" }
  ];

  // 1) Olhando diretamente para Martha em 1a pessoa (visualTargeted = true) -> vai direto para Martha
  const direct = resolveVoiceTargetCharacter({
    characters: chars,
    transcript: "Doc, pega aquela mochila pra mim!",
    cmdData: {
      visualTargeted: true,
      npc: { id: "martha", fullname: "Martha Higgins", visualTargeted: true }
    },
    heartbeatNearestNpc: { id: "luke", fullname: "Lucas Vasconcelos" }
  });
  assert.equal(direct.record?.id, "martha");
  assert.equal(direct.routeReason, "visual_target_direct");

  // 2) [V] livre sem alvo visual, falando o nickname "doc" enquanto Martha está mais perto -> roteia para Lucas (Doc)
  const routed = resolveVoiceTargetCharacter({
    characters: chars,
    transcript: "ei doc, ta tudo bem ai atras?",
    cmdData: {
      visualTargeted: false,
      npc: { id: "martha", fullname: "Martha Higgins", visualTargeted: false },
      nearbyNpcIds: ["martha", "luke"]
    },
    heartbeatNearestNpc: { id: "martha", fullname: "Martha Higgins" }
  });
  assert.equal(routed.record?.id, "luke");
  assert.equal(routed.routeReason, "transcript_name_match");
  assert.equal(routed.matchedToken, "doc");

  // 3) [V] livre sem citar nenhum nome -> cai para o NPC mais proximo
  const fallback = resolveVoiceTargetCharacter({
    characters: chars,
    transcript: "cuidado com o zumbi na porta!",
    cmdData: {
      visualTargeted: false,
      npc: { id: "martha", fullname: "Martha Higgins", visualTargeted: false }
    }
  });
  assert.equal(fallback.record?.id, "martha");
  assert.equal(fallback.routeReason, "nearest_npc_fallback");

  // 4) [V] livre sozinho longe de todos e sem citar nome -> nao dispara para ninguem
  const alone = resolveVoiceTargetCharacter({
    characters: chars,
    transcript: "nossa que chuva forte",
    cmdData: { visualTargeted: false, npc: null, nearbyNpcIds: [] },
    heartbeatNearestNpc: null
  });
  assert.equal(alone.record, null);
  assert.equal(alone.routeReason, "no_target_found");

  // 5) Multiplos NPCs perto sem olhar diretamente: mencao a palavra/nome de NPC distante nao rouba dos locais
  const charsWithDistant = [
    ...chars,
    { id: "distant_dias", fullname: "Marcos Dias", nickname: "" }
  ];
  const localOnly = resolveVoiceTargetCharacter({
    characters: charsWithDistant,
    transcript: "estamos sem agua ha dois dias!",
    cmdData: {
      visualTargeted: false,
      npc: { id: "martha", fullname: "Martha Higgins", visualTargeted: false },
      nearbyNpcIds: ["martha", "luke"]
    },
    heartbeatNearestNpc: { id: "martha", fullname: "Martha Higgins" }
  });
  assert.equal(localOnly.record?.id, "martha");
  assert.equal(localOnly.routeReason, "nearest_npc_fallback");

  // 6) Dois NPCs proximos com o mesmo primeiro nome: desempata pelo mais proximo (preferredFallbackId)
  const sharedFirst = [
    { id: "joao_far", fullname: "João Carlos Pereira", nickname: "" },
    { id: "joao_near", fullname: "João Paulo Costa", nickname: "" }
  ];
  const tieBroken = resolveVoiceTargetCharacter({
    characters: sharedFirst,
    transcript: "Joao, vem cobrir a porta!",
    cmdData: {
      visualTargeted: false,
      npc: { id: "joao_near", fullname: "João Paulo Costa", visualTargeted: false },
      nearbyNpcIds: ["joao_far", "joao_near"]
    },
    heartbeatNearestNpc: { id: "joao_near", fullname: "João Paulo Costa" }
  });
  assert.equal(tieBroken.record?.id, "joao_near");
  assert.equal(tieBroken.routeReason, "transcript_name_match");
});

test("generateCharacterChatReply parses LLM-assigned nickname alongside spoken confirmation reply", async () => {
  const char = {
    id: "npc_1",
    fullname: "Lucas Vasconcelos",
    nickname: "",
    age: 24,
    gender: "male",
    profession: "Entregador de Pizza",
    trust: 0.8,
    friendship: 0.8,
    romance: 0.0
  };

  await withMockFetch(
    async (_url, init) => {
      const bodyObj = JSON.parse(init.body);
      assert.match(bodyObj.systemInstruction.parts[0].text, /"nickname"/);
      return {
        ok: true,
        async json() {
          return {
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        reply: "Fechado! Pode me chamar de Relampago agora.",
                        nickname: "Relampago",
                        trustDelta: 0.02,
                        friendshipDelta: 0.05,
                        romanceDelta: 0
                      })
                    }
                  ]
                }
              }
            ]
          };
        }
      };
    },
    async () => {
      const res = await generateCharacterChatReply(
        { provider: "gemini", geminiKey: "test-key", ttsProvider: "sapi" },
        char,
        "A partir de hoje seu apelido vai ser Relampago!"
      );
      assert.equal(res.reply, "Fechado! Pode me chamar de Relampago agora.");
      assert.equal(res.nickname, "Relampago");
      assert.equal(res.deltas.friendshipDelta, 0.05);
    }
  );
});

test("NPC-initiated conversation prompt starts the NPC speaking without inventing player input", async () => {
  const char = {
    id: "npc_starts_dialogue",
    fullname: "Marta Lima",
    age: 31,
    gender: "female",
    profession: "Cozinheira",
    trust: 0.6,
    friendship: 0.5,
    romance: 0
  };
  let systemPrompt = "";
  let userPrompt = "";
  await withMockFetch(
    async (_url, init) => {
      const body = JSON.parse(init.body);
      systemPrompt = body.systemInstruction.parts[0].text;
      userPrompt = body.contents.at(-1).parts[0].text;
      return {
        ok: true,
        async json() {
          return {
            candidates: [{ content: { parts: [{ text: JSON.stringify({
              reply: "Você se importa se eu te contar uma ideia?",
              nickname: "Cozinheira",
              action: "EAT",
              trustDelta: 0.08,
              friendshipDelta: 0.08,
              romanceDelta: 0.08
            }) }] } }]
          };
        }
      };
    },
    async () => {
      const result = await generateCharacterChatReply(
        { provider: "gemini", geminiKey: "test-key", ttsProvider: "sapi" },
        char,
        "",
        [],
        [],
        null,
        { npcInitiated: true }
      );
      assert.equal(result.reply, "Você se importa se eu te contar uma ideia?");
      assert.equal(result.nickname, null);
      assert.equal(result.action, "NONE");
      assert.deepEqual(result.deltas, { trustDelta: 0, friendshipDelta: 0, romanceDelta: 0 });
    }
  );
  assert.match(systemPrompt, /Você está iniciando a conversa/);
  assert.match(userPrompt, /Inicie agora uma conversa curta com o jogador/);
  assert.doesNotMatch(userPrompt, /Mensagem recebida agora/);
});

test("generateCharacterChatReply includes game time only when NPC wears a wristwatch and keeps it as secondary info", async () => {
  const char = {
    id: "npc_watch",
    fullname: "Ana Oliveira",
    age: 28,
    gender: "female",
    profession: "Enfermeira",
    trust: 0.7,
    friendship: 0.7,
    romance: 0.0
  };

  let capturedPrompts = [];
  await withMockFetch(
    async (_url, init) => {
      const bodyObj = JSON.parse(init.body);
      capturedPrompts.push(bodyObj.systemInstruction.parts[0].text);
      return {
        ok: true,
        async json() {
          return {
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        reply: "Tudo certo por aqui.",
                        nickname: null,
                        trustDelta: 0,
                        friendshipDelta: 0,
                        romanceDelta: 0
                      })
                    }
                  ]
                }
              }
            ]
          };
        }
      };
    },
    async () => {
      await generateCharacterChatReply(
        { provider: "gemini", geminiKey: "test-key", ttsProvider: "sapi" },
        char,
        "Como voce esta?",
        [],
        [],
        { hasWristWatch: true, gameTime: "14:35" }
      );
      await generateCharacterChatReply(
        { provider: "gemini", geminiKey: "test-key", ttsProvider: "sapi" },
        char,
        "Como voce esta?",
        [],
        [],
        { hasWristWatch: false, gameTime: "14:35" }
      );
      await generateCharacterChatReply(
        { provider: "gemini", geminiKey: "test-key", ttsProvider: "sapi" },
        char,
        "Como voce esta?"
      );
    }
  );

  assert.equal(capturedPrompts.length, 3);
  assert.match(capturedPrompts[0], /- Horário atual \(relógio de pulso\): 14:35/);
  assert.doesNotMatch(capturedPrompts[1], /14:35/);
  assert.match(capturedPrompts[1], /não tem como saber que horas são/i);
  assert.doesNotMatch(capturedPrompts[2], /relógio de pulso/i);
});

test("generateCharacterChatReply lists all NPC inventory items with weight and condition", async () => {
  const char = {
    id: "npc_inv",
    fullname: "Carlos Mendes",
    age: 35,
    gender: "male",
    profession: "Bombeiro",
    trust: 0.7,
    friendship: 0.7,
    romance: 0.0
  };

  let capturedPrompts = [];
  await withMockFetch(
    async (_url, init) => {
      const bodyObj = JSON.parse(init.body);
      capturedPrompts.push(bodyObj.systemInstruction.parts[0].text);
      return {
        ok: true,
        async json() {
          return {
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        reply: "Estou carregando meu machado e uma vara de pesca.",
                        nickname: null,
                        trustDelta: 0,
                        friendshipDelta: 0,
                        romanceDelta: 0
                      })
                    }
                  ]
                }
              }
            ]
          };
        }
      };
    },
    async () => {
      await generateCharacterChatReply(
        { provider: "gemini", geminiKey: "test-key", ttsProvider: "sapi" },
        char,
        "O que voce tem ai?",
        [],
        [],
        {
          inventory: [
            { name: "Machado de Bombeiro", weight: 3.0, condition: 8, conditionMax: 10, equipped: true },
            { name: "Vara de Pesca", weight: 1.25, condition: 5, conditionMax: 10, container: "Mochila" },
            { name: "Atadura", weight: 0.1 }
          ]
        }
      );
      await generateCharacterChatReply(
        { provider: "gemini", geminiKey: "test-key", ttsProvider: "sapi" },
        char,
        "O que voce tem ai?",
        [],
        [],
        { inventory: [] }
      );
    }
  );

  assert.equal(capturedPrompts.length, 2);
  assert.match(capturedPrompts[0], /Inventário atual \(3 itens\):/);
  assert.match(capturedPrompts[0], /Machado de Bombeiro — peso: 3\.00 kg, condição: 8\/10 \(80%\) \[equipado\]/);
  assert.match(capturedPrompts[0], /Vara de Pesca — peso: 1\.25 kg, condição: 5\/10 \(50%\) \[dentro de Mochila\]/);
  assert.match(capturedPrompts[0], /Atadura — peso: 0\.10 kg, condição: sem desgaste/);
  assert.match(capturedPrompts[1], /Inventário atual: vazio \(nenhum item\)/);
});
