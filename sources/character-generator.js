/**
 * Living Survivors AI - sources/character-generator.js
 * Geracao de personagens aleatorios, frases de teste e chat de NPCs via registry LLM.
 */

const { callLlmComplete } = require("./providers/llm/registry");
const {
  stripThinkBlocks,
  stripMarkdownCodeFences,
  extractJsonObject,
  extractJsonStringField
} = require("./providers/llm/utils");
const { Character } = require("./domain/Character");
const { getTrustLevelInfo, getFriendshipLevelInfo, getRomanceLevelInfo, clampStatusDelta } = require("./relationships");
const { summarizeWorldTelemetry } = require("./domain/world-telemetry");
const { buildAvailableActionInstructions, validateLlmGameAction } = require("./domain/llm-game-actions");

function callActiveLlmRaw(config, systemPrompt, userPrompt, temperature = 0.92, maxTokens = 750, expectJson = false, thinking = false) {
  return callLlmComplete(config, { systemPrompt, userPrompt, temperature, maxTokens, expectJson, thinking });
}
const { pickRandomResidence, describeCoord } = require("./map-data");

const VALID_PT_KOKORO_VOICES = new Set(["pf_dora", "pm_alex", "pm_santa"]);

const AGE_RANGE_BOUNDS = {
  "0-12": [5, 12],
  "12-18": [12, 18],
  "18-25": [18, 25],
  "25-35": [25, 35],
  "35-50": [35, 50],
  "50-65": [50, 65],
  "65-90": [65, 90]
};

// Todas as 25 profissoes oficiais do Project Zomboid Build 42 (zombie.scripting.objects.CharacterProfession)
const PZ_B42_PROFESSIONS = [
  { id: "tailor", label: "Alfaiate", value: "Alfaiate" },
  { id: "fireofficer", label: "Bombeiro", value: "Bombeiro" },
  { id: "carpenter", label: "Carpinteiro", value: "Carpinteiro" },
  { id: "burgerflipper", label: "Chapista", value: "Chapista" },
  { id: "chef", label: "Chef", value: "Chef" },
  { id: "unemployed", label: "Desempregado (Profissão Personalizada)", value: "Desempregado" },
  { id: "electrician", label: "Eletricista", value: "Eletricista" },
  { id: "nurse", label: "Enfermeiro", value: "Enfermeiro" },
  { id: "engineer", label: "Engenheiro", value: "Engenheiro" },
  { id: "farmer", label: "Fazendeiro", value: "Fazendeiro" },
  { id: "smither", label: "Ferreiro", value: "Ferreiro" },
  { id: "parkranger", label: "Guarda Florestal", value: "Guarda Florestal" },
  { id: "fisherman", label: "Guia de Pesca", value: "Guia de Pesca" },
  { id: "burglar", label: "Ladrão", value: "Ladrão" },
  { id: "lumberjack", label: "Lenhador", value: "Lenhador" },
  { id: "mechanics", label: "Mecânico", value: "Mecânico" },
  { id: "doctor", label: "Médico", value: "Médico" },
  { id: "rancher", label: "Pecuarista", value: "Pecuarista" },
  { id: "constructionworker", label: "Pedreiro", value: "Pedreiro" },
  { id: "fitnessInstructor", label: "Personal Trainer", value: "Personal Trainer" },
  { id: "policeofficer", label: "Policial", value: "Policial" },
  { id: "securityguard", label: "Segurança", value: "Segurança" },
  { id: "metalworker", label: "Soldador", value: "Soldador" },
  { id: "repairman", label: "Técnico", value: "Técnico" },
  { id: "veteran", label: "Veterano", value: "Veterano" }
];

function randInt(min, max) {
  return min + Math.floor(Math.random() * (max - min + 1));
}

const { getTtsModelInfo } = require("./tts-models");

function pickRandomVoiceFor(gender, age, ttsProvider = "kokoro", ttsLanguage = "pt-br") {
  const providerId = String(ttsProvider || "kokoro").toLowerCase();
  let voice = "pm_alex";
  let pitchFactor = 1.0;
  if (age <= 12) {
    voice = "pf_dora";
    pitchFactor = 1.16 + Math.random() * 0.10;
  } else if (gender === "female") {
    voice = "pf_dora";
    pitchFactor = 0.94 + Math.random() * 0.12;
  } else if (age >= 45) {
    voice = "pm_santa";
    pitchFactor = 0.88 + Math.random() * 0.10;
  } else {
    voice = Math.random() < 0.25 ? "pm_santa" : "pm_alex";
    pitchFactor = 0.94 + Math.random() * 0.12;
  }
  if (providerId && providerId !== "kokoro" && providerId !== "auto") {
    const model = getTtsModelInfo(providerId);
    if (model && model.id === providerId) {
      voice = model.getDefaultVoice({ language: ttsLanguage || "pt-br", gender });
    }
  }
  return {
    voice,
    kokoroVoice: voice,
    pitchFactor: Math.round(pitchFactor * 100) / 100
  };
}

function buildRandomCharacterPrompt(options = {}) {
  const rawDescription = String(options.description || options.theme || "").trim();
  const hasCustomDescription = rawDescription.length > 0
    && rawDescription.toLowerCase() !== "aleatório"
    && rawDescription.toLowerCase() !== "aleatorio";
  const requestedFullname = String(options.fullname || options.name || "").trim();
  const fullnameExplicit = requestedFullname.length > 0;
  const requestedProfession = String(options.profession || "random").trim();
  const professionExplicit = Boolean(
    requestedProfession
    && !["random", "aleatório", "aleatorio"].includes(requestedProfession.toLowerCase())
  );
  const requestedGender = String(options.gender || "random").toLowerCase();
  const requestedAgeRange = String(options.ageRange || "random").trim();
  const requestedCity = String(options.city || "random").trim();
  const existingChars = Array.isArray(options.existingCharacters) ? options.existingCharacters : [];

  const genderExplicit = requestedGender === "male" || requestedGender === "female";
  const gender = requestedGender === "male"
    ? "male"
    : (requestedGender === "female"
      ? "female"
      : (Math.random() < 0.5 ? "male" : "female"));

  const bounds = AGE_RANGE_BOUNDS[requestedAgeRange] || null;
  const ageExplicit = Boolean(bounds);
  const age = bounds ? randInt(bounds[0], bounds[1]) : randInt(10, 78);

  const { kokoroVoice, pitchFactor } = pickRandomVoiceFor(gender, age);

  const residence = options.fixedLocation || pickRandomResidence(requestedCity, options.z);
  const descInfo = describeCoord(residence.x, residence.y, residence.z || 0);
  const rawLocationLabel = residence.buildingLabel || descInfo.buildingLabel || residence.type || "Residência";
  const baseBuildingLabel = String(rawLocationLabel).replace(/\s*·\s*Sala:\s*[^\]|]+/gi, "").trim() || "Residência";
  const houseNum = descInfo.houseNumber ?? residence.houseNumber ?? null;
  const labelWithNum = (houseNum !== null && !/\d+$/.test(baseBuildingLabel))
    ? `${baseBuildingLabel} ${houseNum}`
    : baseBuildingLabel;
  const prep = /^(resid|garagem)/i.test(labelWithNum) ? "na" : (/^área|^area/i.test(labelWithNum) ? "em" : "no");
  const locationLabel = `está ${prep} ${labelWithNum}`;
  const rawStreet = String(descInfo.street || residence.street || "Local").trim();
  const streetLabel = /^(rua|av\.?|avenida|estrada|rodovia|alameda|travessa|praça|praca)\b/i.test(rawStreet)
    ? rawStreet
    : `Rua ${rawStreet}`;
  const locationLine = `${descInfo.town || residence.town} · ${streetLabel} [${locationLabel}] (coordenada X=${residence.x}, Y=${residence.y}, Z=${residence.z || 0})`;
  const includeRelationships = options.includeRelationships === true;
  const sameTownPeers = includeRelationships
    ? existingChars
        .filter(c => c && c.spawnLocation && (c.spawnLocation.baseTown === residence.baseTown || c.spawnLocation.town === residence.town))
        .slice(0, 4)
    : [];
  const otherPeers = includeRelationships
    ? (sameTownPeers.length > 0 ? sameTownPeers : existingChars.slice(0, 3))
    : [];

  const peersContext = otherPeers.length > 0
    ? `\nSobreviventes já existentes na região (você PODE criar uma relação/história conectada com 0, 1 ou 2 deles se fizer sentido):\n` +
      otherPeers.map(p => `- ID "${p.id}": ${p.fullname} (${p.age}a, ${p.profession}, local: ${p.spawnLocation?.town || "Knox Country"}, ${p.spawnLocation?.street || ""})`).join("\n")
    : "";

  const genderLabel = gender === "female" ? "Feminino" : "Masculino";
  const relSchemaLine = includeRelationships
    ? `,\n  "relationships": [\n    { "targetId": "ID de outro NPC existente (opcional)", "targetName": "Nome", "relation": "Como se conhecem ou o que aconteceu entre eles" }\n  ]`
    : "";

  let systemPrompt;
  let userPrompt;

  if (hasCustomDescription) {
    const ageText = ageExplicit ? `${age} anos` : "compatível com a descrição";
    const optionalSchemaFields = [
      !fullnameExplicit ? `  "fullname": "Nome e Sobrenome (ou alcunha) compatíveis com a descrição e estilo do personagem",` : "",
      !genderExplicit ? `  "gender": "male ou female (coerente com a descrição)",` : "",
      !ageExplicit ? `  "age": 35,` : "",
      !professionExplicit ? `  "profession": "Profissão ou ocupação compatível com a descrição e idade (${ageText})",` : "",
      `  "trait": "Traço de personalidade marcante compatível com a descrição",`
    ].filter(Boolean).join("\n");

    systemPrompt = `Retorne APENAS um objeto JSON válido em PORTUGUÊS DO BRASIL (sem texto antes ou depois, sem markdown).
Use a DESCRIÇÃO DO USUÁRIO como base principal e obrigatória para criar este personagem.
Você DEVE seguir o desejo do usuário fielmente — inclusive criando personagens caricatos, excêntricos, exagerados, cômicos ou dramáticos quando a descrição pedir, sem suavizar nem transformar em uma pessoa genérica.

Diretrizes:
1. FIDELIDADE À DESCRIÇÃO (PRIORIDADE MÁXIMA): aproveite nome ou apelido (se sugeridos), profissão, manias, excentricidades, humor, arquétipo e todos os elementos pedidos pelo usuário.
2. CARICATURA PERMITIDA: se o usuário descreveu um personagem caricato ou fora do comum, abrace esse exagero e dê personalidade forte e marcante na ficha.
3. AMBIENTAÇÃO EM KNOX (1993): situe o personagem na cidade, rua e coordenadas informadas em Knox County (julho de 1993), conectando sua história ao surto sem descaracterizar o conceito pedido pelo usuário.
4. ATRIBUTOS TRAVADOS: respeite rigorosamente os atributos que vierem marcados como FIXOS; defina os demais em total harmonia com a descrição.

Estrutura obrigatória do JSON:
{
${optionalSchemaFields ? `${optionalSchemaFields}\n` : ""}  "backstory": "História específica baseada na descrição do usuário (sem limite de tamanho ou número de frases), explicando quem era antes do surto em ${residence.baseTown}, o que fez no colapso de julho de 1993 e como acabou perto de ${residence.street}.",
  "values": "Valores, obsessões, medos e limites marcantes coerentes com a descrição."${relSchemaLine}
}`;

    userPrompt = `Descrição base fornecida pelo usuário (USE COMO BASE PRINCIPAL DO PERSONAGEM):
"${rawDescription}"

Atributos e localização:
- Nome: ${fullnameExplicit ? `${requestedFullname} (FIXO — não alterar)` : "Livre (defina no JSON conforme a descrição)"}
- Sexo: ${genderExplicit ? `${genderLabel} (FIXO — não alterar)` : "Livre (defina no JSON conforme a descrição)"}
- Idade: ${ageExplicit ? `${age} anos (FIXA — não alterar)` : "Livre (defina um número inteiro no JSON conforme a descrição)"}
- Profissão: ${professionExplicit ? `${requestedProfession} (FIXA — não alterar)` : "Livre (defina no JSON conforme a descrição)"}
- Localização: ${locationLine}${peersContext}
Responda exclusivamente com o JSON do personagem.`;
  } else {
    const fullnameSchemaLine = !fullnameExplicit
      ? `  "fullname": "Nome e Sobrenome realistas compatíveis com sexo e idade",\n`
      : "";
    const professionSchemaLine = !professionExplicit
      ? `  "profession": "Profissão ou ocupação compatível com a idade (${age} anos)",\n`
      : "";
    const fixedNameLine = fullnameExplicit
      ? `- Nome: ${requestedFullname} (FIXO — não alterar)\n`
      : "";
    const fixedProfessionLine = professionExplicit
      ? `- Profissão: ${requestedProfession} (FIXA — não alterar)\n`
      : "";
    const lockedLabels = [
      fullnameExplicit ? "nome" : "",
      professionExplicit ? "profissão" : "",
      "idade",
      "sexo"
    ].filter(Boolean);
    const lockedText = lockedLabels.length > 1
      ? `${lockedLabels.slice(0, -1).join(", ")} nem ${lockedLabels[lockedLabels.length - 1]}`
      : lockedLabels[0];

    systemPrompt = `Retorne APENAS um objeto JSON válido em PORTUGUÊS DO BRASIL (sem texto antes ou depois, sem markdown).
Os atributos fixos do personagem já foram definidos — NÃO altere ${lockedText}.

Você cria fichas de pessoas comuns que tentam sobreviver ao colapso da Zona de Exclusão de Knox, no Kentucky, em julho de 1993. Siga estas diretrizes:
1. REALISMO DE 1993: tecnologia, roupas, cultura e expressões devem ser compatíveis com o início dos anos 1990 ou herdadas dos anos 1980. Não inclua smartphones, internet banda larga ou equipamento tático moderno.
2. PESSOAS COMUNS: crie alguém com profissão e recursos cotidianos, ao menos uma limitação ou vulnerabilidade e problemas plausíveis de antes do surto, como dívida, divórcio, emprego ruim, trauma, vício ou doença crônica. Não transforme a pessoa em especialista infalível em sobrevivência.
3. GEOGRAFIA: respeite a cidade, rua e coordenadas informadas. A origem, o trabalho, a demografia, a cultura local e os detalhes da história devem combinar com esse lugar real do mapa de Knox.
4. COLAPSO DE KNOX: a pessoa sobreviveu inexplicavelmente à cepa aérea. Entre 4 e 15 de julho de 1993, viu a sociedade desmoronar e acompanhou notícias cada vez mais confusas pelo rádio ou pela televisão, até o silêncio.
5. COERÊNCIA: conecte passado, personalidade, perdas e abrigo atual em detalhes específicos, sem contradizer os atributos fornecidos.

Estrutura obrigatória do JSON:
{
${fullnameSchemaLine}  "trait": "Traço de personalidade marcante compatível com o personagem",
${professionSchemaLine}  "backstory": "História específica (sem limite de tamanho ou número de frases) sobre quem era antes do surto em ${residence.baseTown}, o que perdeu durante o colapso de julho de 1993 e como encontrou abrigo perto de ${residence.street}.",
  "values": "Valores morais, medos profundos e limites do que aceita ou recusa fazer."${relSchemaLine}
}`;

    userPrompt = `Dados do sobrevivente:
${fixedNameLine}${fixedProfessionLine}- Sexo: ${genderLabel}
- Idade: ${age} anos
- Localização: ${locationLine}${peersContext}
Responda exclusivamente com o JSON do personagem.`;
  }

  return {
    systemPrompt,
    userPrompt,
    residence,
    otherPeers,
    requestedFullname,
    fullnameExplicit,
    requestedProfession,
    professionExplicit,
    gender,
    age,
    genderExplicit,
    ageExplicit,
    hasCustomDescription,
    kokoroVoice,
    pitchFactor
  };
}

function normalizeParsedGender(rawGender, fallbackGender) {
  const g = String(rawGender || "").trim().toLowerCase();
  if (/^(f|fem|feminino|female|mulher|woman)/.test(g)) return "female";
  if (/^(m|masc|masculino|male|homem|man)/.test(g)) return "male";
  return fallbackGender;
}

async function generateRandomCharacter(config, options = {}) {
  const {
    systemPrompt,
    userPrompt: defaultUserPrompt,
    residence,
    otherPeers,
    requestedFullname,
    fullnameExplicit,
    requestedProfession,
    professionExplicit,
    gender: fallbackGender,
    age: fallbackAge,
    genderExplicit,
    ageExplicit,
    hasCustomDescription,
    kokoroVoice: fallbackVoice,
    pitchFactor: fallbackPitch
  } = buildRandomCharacterPrompt(options);
  const userPrompt = String(options.customUserPrompt || "").trim() || defaultUserPrompt;

  let parsed = null;
  let lastParseErr = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    const raw = await callActiveLlmRaw(config, systemPrompt, userPrompt, attempt === 0 ? 0.88 : 0.65, 1800, true, options.thinking === true);
    const obj = extractJsonObject(raw);
    if (!obj) {
      lastParseErr = new Error("A IA não retornou um JSON válido para o personagem.");
      continue;
    }
    parsed = obj;
    break;
  }
  if (!parsed) {
    throw lastParseErr || new Error("Falha ao interpretar JSON do personagem.");
  }

  const fullname = fullnameExplicit
    ? requestedFullname
    : (String(parsed.fullname || "").trim() || "Sobrevivente Desconhecido");

  const profession = professionExplicit
    ? requestedProfession
    : (String(parsed.profession || "").trim() || "Sobrevivente");

  const gender = (hasCustomDescription && !genderExplicit)
    ? normalizeParsedGender(parsed.gender, fallbackGender)
    : fallbackGender;

  const parsedAge = Number(parsed.age);
  const age = (hasCustomDescription && !ageExplicit && Number.isFinite(parsedAge) && parsedAge >= 5 && parsedAge <= 90)
    ? Math.round(parsedAge)
    : fallbackAge;

  const resolvedTrait = String(parsed.trait || parsed.personality?.trait || "").trim() || "Sobrevivente pragmático";
  const resolvedBackstory = String(
    parsed.backstory || parsed.personality?.backstory || `Sobreviveu aos primeiros dias em ${residence.baseTown}.`
  ).trim();
  const resolvedValues = String(
    parsed.values || parsed.psychology?.values || "Valoriza lealdade e sobrevivência."
  ).trim();

  const voicePick = (gender !== fallbackGender || age !== fallbackAge)
    ? pickRandomVoiceFor(gender, age, config?.ttsProvider, config?.ttsLanguage)
    : pickRandomVoiceFor(fallbackGender, fallbackAge, config?.ttsProvider, config?.ttsLanguage);

  const validPeerIds = new Set(otherPeers.map(p => p.id));
  const relationships = Array.isArray(parsed.relationships)
    ? parsed.relationships
        .filter(r => r && r.relation && (!r.targetId || validPeerIds.has(String(r.targetId)) || String(r.targetName || "").trim()))
        .slice(0, 3)
        .map(r => ({
          targetId: r.targetId ? String(r.targetId) : "",
          targetName: String(r.targetName || "").trim(),
          relation: String(r.relation || "").trim()
        }))
    : [];

  const completeLlmJson = {
    ...parsed,
    fullname,
    gender,
    age,
    profession,
    trait: resolvedTrait,
    backstory: resolvedBackstory,
    values: resolvedValues
  };
  if (relationships.length > 0) {
    completeLlmJson.relationships = relationships;
  }

  const id = `gen_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
  return {
    id,
    fullname,
    age,
    gender,
    profession,
    personality: {
      trait: resolvedTrait,
      backstory: resolvedBackstory
    },
    psychology: {
      values: resolvedValues
    },
    llmJson: completeLlmJson,
    spawnLocation: {
      town: residence.town,
      baseTown: residence.baseTown,
      street: residence.street,
      x: residence.x,
      y: residence.y,
      z: residence.z || 0,
      buildingType: residence.type || "Residential"
    },
    relationships,
    voice: voicePick.voice || voicePick.kokoroVoice,
    kokoroVoice: voicePick.kokoroVoice,
    pitchFactor: Math.round(voicePick.pitchFactor * 100) / 100,
    greeting: String(parsed.greeting || "").trim(),
    needs: { hunger: 30, thirst: 28, fatigue: 35, health: 95 },
    trust: 50,
    state: { currentOrder: "Aguardando" },
    createdAt: new Date().toISOString(),
    providerUsed: String(config?.provider || "lmstudio").toUpperCase(),
    promptSent: `[SYSTEM]\n${systemPrompt}\n\n[USER]\n${userPrompt}`
  };
}

function stripStageDirections(text) {
  return String(text || "")
    .replace(/\([^)]{1,180}\)/g, " ")
    .replace(/\*[^*]{1,120}\*/g, " ")
    .replace(/\r?\n+/g, " ")
    .replace(/\s{2,}/g, " ")
    .replace(/^["'\u201C\u201D\s]+|["'\u201C\u201D\s]+$/g, "")
    .trim();
}

async function generateRandomPhraseForNpc(config, options = {}) {
  const name = String(options.name || "Sobrevivente").trim();
  const description = String(options.description || "").trim();
  const lang = String(options.lang || "pt-br").toLowerCase();
  const mode = String(options.mode || "FACE_TO_FACE").toUpperCase();
  const trustInfo = getTrustLevelInfo(options.trust);

  const langHint = lang.startsWith("en")
    ? "in natural English"
    : (lang.startsWith("es") ? "en español natural" : "em português do Brasil natural");

  const modeHint = mode === "RADIO"
    ? "em contato por walkie-talkie; seja breve e considere a distância e a urgência"
    : "em uma conversa frente a frente com outra pessoa";

  const { getTtsPromptHint } = require("./tts-models");
  const ttsTagHint = getTtsPromptHint(config?.ttsProvider);

  const systemPrompt = `Você é ${name}, uma pessoa tentando sobreviver em Knox, Kentucky, em 1993.
Ficha e lembranças: ${description || "Você é uma pessoa comum tentando sobreviver ao colapso."}
Considere esses fatos como parte da sua própria vida. Suas necessidades, valores, limites e decisões são seus; aja com iniciativa, discorde, recuse, negocie ou proponha alternativas quando isso fizer sentido.
Responda APENAS com a fala direta em primeira pessoa ${langHint}, sem aspas extras, sem nome antes, sem markdown, 1 a 2 frases curtas.
PROIBIDO incluir descrições de ações, sentimentos, gestos ou tom de voz entre parênteses (...) ou asteriscos *...*.
Confiança na pessoa com quem está em contato (${trustInfo.score.toFixed(2)} / 1.00 — ${trustInfo.enumName}):
- A confiança influencia o quanto você considera essa pessoa segura. ${trustInfo.answersCalls ? "Pode atender pedidos razoáveis, conforme seus valores e a situação." : "Mantenha distância e não aceite chamados ou pedidos por obrigação."}
${ttsTagHint}`;

  const userPrompt = `Confiança atual: ${trustInfo.score.toFixed(2)}/1.00 (${trustInfo.enumName}, nível ${trustInfo.level}/20).
Contexto da conversa: ${modeHint}.
Diga algo novo e natural que você diria agora, coerente com sua vida e com esse nível de confiança.`;

  const raw = await callActiveLlmRaw(config, systemPrompt, userPrompt, 0.95, 420, false, false);
  const cleaned = stripStageDirections(raw);
  if (!cleaned) {
    throw new Error("A IA retornou uma frase vazia.");
  }
  return cleaned;
}

async function generateCharacterChatReply(config, character, message, history = [], longTermFacts = [], worldContext = null, options = {}) {
  const npcInitiated = options?.npcInitiated === true;
  const sender = options?.sender && options.sender.type === "npc" ? options.sender : null;
  const isNpcSender = Boolean(sender);
  const senderDisplayName = isNpcSender
    ? String(sender.nickname || sender.fullname || "Outro Sobrevivente").trim()
    : "";
  const contactLabel = isNpcSender ? senderDisplayName : "a pessoa em contato";
  const name = character?.fullname || "Sobrevivente";
  const currentNickname = Character.sanitizeNickname(character?.nickname);
  const age = character?.age || 30;
  const minParticipantAge = isNpcSender ? Math.min(Number(age) || 30, Number(sender.age) || 30) : age;
  const genderLabel = String(character?.gender || "").toLowerCase().startsWith("f") ? "Feminino" : "Masculino";
  const profession = character?.profession || "Sobrevivente";
  const trait = character?.personality?.trait || "";
  const backstory = character?.personality?.backstory || "";
  const values = character?.psychology?.values || "";
  const trustInfo = getTrustLevelInfo(character?.trust);
  const friendshipInfo = getFriendshipLevelInfo(character?.friendship);
  const romanceInfo = getRomanceLevelInfo(character?.romance, minParticipantAge);
  const romanceBlock = !romanceInfo.disabled
    ? `\n3) ROMANCE (${romanceInfo.score.toFixed(2)} / 1.00 — Nível ${romanceInfo.level}/10: ${romanceInfo.enumName}):\n- Governa flerte, intimidade afetiva e tensão romântica com ${contactLabel}. Deixe essa relação evoluir apenas de acordo com o que ambos demonstram.`
    : "";
  const factsArr = Array.isArray(longTermFacts)
    ? longTermFacts.filter(Boolean).slice(-12).map(f => String(f).replace(/^O jogador\b/i, "A pessoa em contato"))
    : [];
  const memoryBlock = factsArr.length > 0
    ? `\n\nMemória de longo prazo (fatos que você lembra de sessões anteriores):\n` + factsArr.map(f => `- ${f}`).join("\n")
    : "";
  const loc = character?.spawnLocation
    ? `${character.spawnLocation.town} (${character.spawnLocation.street})`
    : "Knox Country";
  const rels = Array.isArray(character?.relationships) && character.relationships.length > 0
    ? character.relationships
      .filter(r => r && (r.targetName || r.relation))
      .map(r => r.relation
        ? `${r.targetName}: ${r.relation}`
        : `${r.targetName} (Confiança ${(Number(r.trust ?? 0.5)).toFixed(2)}, Amizade ${(Number(r.friendship ?? 0.5)).toFixed(2)}, Romance ${(Number(r.romance ?? 0)).toFixed(2)})`)
      .join("; ")
    : "";
  let timeContextLine = "";
  if (worldContext && typeof worldContext.hasWristWatch === "boolean") {
    const gameTime = String(worldContext.gameTime || "").trim();
    if (worldContext.hasWristWatch && gameTime) {
      timeContextLine = `\n- Horário atual (relógio de pulso): ${gameTime}`;
    } else if (!worldContext.hasWristWatch) {
      timeContextLine = `\n- Relógio no pulso: não possui (não tem como saber que horas são)`;
    }
  }
  let inventoryBlock = "";
  if (worldContext && Array.isArray(worldContext.inventory)) {
    if (worldContext.inventory.length === 0) {
      inventoryBlock = "\n- Inventário atual: vazio (nenhum item)";
    } else {
      const lines = worldContext.inventory.map((it) => {
        const itemName = String(it?.name || "Item").trim() || "Item";
        const wNum = Number(it?.weight);
        const weightStr = Number.isFinite(wNum) ? `${wNum.toFixed(2)} kg` : "0.00 kg";
        const cNum = Number(it?.condition);
        const cMax = Number(it?.conditionMax);
        let condStr = "sem desgaste";
        if (Number.isFinite(cNum) && Number.isFinite(cMax) && cMax > 0) {
          const pct = Math.max(0, Math.min(100, Math.round((cNum / cMax) * 100)));
          condStr = `${cNum}/${cMax} (${pct}%${cNum <= 0 ? " - quebrado" : ""})`;
        }
        const tags = [];
        if (it?.equipped) tags.push("equipado");
        if (it?.container) tags.push(`dentro de ${it.container}`);
        const extra = tags.length > 0 ? ` [${tags.join(", ")}]` : "";
        return `  * ${itemName} — peso: ${weightStr}, condição: ${condStr}${extra}`;
      });
      inventoryBlock = `\n- Inventário atual (${worldContext.inventory.length} ${worldContext.inventory.length === 1 ? "item" : "itens"}):\n${lines.join("\n")}`;
    }
  }
  const worldTelemetryText = worldContext?.worldTelemetry
    ? summarizeWorldTelemetry(worldContext.worldTelemetry)
    : "";
  const worldTelemetryBlock = worldTelemetryText
    ? `\n\nTELEMETRIA OBSERVADA DO AMBIENTE E DO GRUPO (dados do jogo e mapa):\n${worldTelemetryText}\nUse estes dados recentes para orientar sua fala e planos. Diferencie zumbis que perseguem o grupo daqueles apenas próximos. Não invente nomes de estabelecimentos quando o mapa só informa o tipo do comércio.`
    : "";
  const actionContext = {
    availableActions: worldContext?.availableActions || ["NONE", "REFUSE", "FOLLOW", "WAIT", "HEAL"],
    actionSwitches: worldContext?.actionSwitches || config?.llmActionSwitches || {}
  };
  const actionInstructions = buildAvailableActionInstructions(actionContext);

  const { getTtsPromptHint } = require("./tts-models");
  const ttsTagHint = getTtsPromptHint(config?.ttsProvider);
  const senderContextLine = isNpcSender
    ? `\n- INTERLOCUTOR ATUAL (quem enviou esta mensagem): ${senderDisplayName} (${Number(sender.age) || 30} anos, profissão: ${sender.profession || "Sobrevivente"}${sender.trait ? `, traço: ${sender.trait}` : ""}). Você está respondendo diretamente a ${senderDisplayName}, NÃO ao jogador.`
    : `\n- INTERLOCUTOR ATUAL: Jogador (Player).`;

  const systemPrompt = `Você é ${name}, uma pessoa tentando sobreviver em Knox, Kentucky, durante o colapso de julho de 1993.
Os dados abaixo descrevem você e sua própria vida. Fale a partir das suas lembranças, necessidades e opiniões; não invente outra identidade nem contradiga sua ficha.
Sua vida e suas decisões são suas. Tome iniciativa quando houver motivo, avalie riscos por conta própria, discorde, recuse, negocie condições ou sugira outro plano de acordo com seus valores, estado físico e relação com as pessoas ao seu redor.
- Nome: ${name}${currentNickname ? ` | Apelido (nickname): ${currentNickname}` : " | Apelido (nickname): Nenhum definido"} | Sexo: ${genderLabel} | Idade: ${age} anos
- Profissão antes do surto: ${profession}
- Personalidade: ${trait}
- Localização atual: ${loc}${timeContextLine}${inventoryBlock}${senderContextLine}
- Conhecimento pessoal de locais e bases: use as áreas visitadas e a familiaridade recebidas na telemetria quando considerar rotinas, rotas ou sugerir um abrigo.
- Backstory: ${backstory}
- Valores e limites: ${values}${rels ? `\n- Relações conhecidas: ${rels}` : ""}

STATUS ATUAIS DO RELACIONAMENTO COM ${contactLabel.toUpperCase()} (cada um afeta a fala de forma INDEPENDENTE):
1) CONFIANÇA (${trustInfo.score.toFixed(2)} / 1.00 — Nível ${trustInfo.level}/20: ${trustInfo.enumName}):
- Governa segurança e cooperação com ${contactLabel}: ${trustInfo.answersCalls ? "pode atender pedidos razoáveis, avaliando riscos e seus próprios limites." : "não aceite chamados ou pedidos por obrigação; mantenha distância quando necessário."}
2) AMIZADE (${friendshipInfo.score.toFixed(2)} / 1.00 — Nível ${friendshipInfo.level}/20: ${friendshipInfo.enumName}):
- Governa tom emocional, paciência e simpatia com ${contactLabel}. Confiança e amizade são independentes: você pode cooperar sem gostar da pessoa, ou ser gentil sem confiar nela.${romanceBlock}${memoryBlock}${worldTelemetryBlock}

Regras da conversa:
- HISTÓRICO UNIFICADO DO GRUPO: Você faz parte de um grupo compartilhado com o Jogador e outros sobreviventes. O histórico abaixo contém TODAS as mensagens recentes entre qualquer pessoa do grupo; lembre-se do que todos disseram, mas responda agora especificamente para ${contactLabel}.
- ${npcInitiated
    ? "Você está iniciando a conversa. O jogador ainda não falou. Comece com uma frase breve e natural, adequada ao que você observou e à relação atual, sem fingir que o jogador já fez uma pergunta."
    : `Responda diretamente à mensagem recebida de ${contactLabel}, em PORTUGUÊS DO BRASIL natural e em primeira pessoa, refletindo CONFIANÇA, AMIZADE${!romanceInfo.disabled ? " e ROMANCE" : ""} que você tem especificamente com ${contactLabel}.`}
- NÃO repita frases anteriores nem dê o mesmo discurso novamente. Mantenha uma conversa fluida e real.
- Seja conciso (1 a 3 frases curtas).
- No campo "reply", coloque APENAS a fala direta dita em voz alta. PROIBIDO incluir descrições de ações, sentimentos, gestos ou tom de voz entre parênteses (...) ou asteriscos *...*.
- APELIDO (NICKNAME): Você pode definir ou atualizar seu apelido se ${contactLabel} sugerir ou combinar um com você (por exemplo: "vou te chamar de Doc", "seu apelido agora é X", "pode ser Chico?"). Nesse caso, preencha "nickname" com o apelido curto e confirme na fala em "reply". Caso contrário, retorne "nickname": null.
${npcInitiated ? 'Como este turno é uma iniciativa sua, retorne "action": "NONE" e deltas de relacionamento iguais a 0.' : actionInstructions}
${ttsTagHint}

AVALIAÇÃO DINÂMICA DOS STATUS (delta de -0.10 a +0.10 por turno; use 0.00 quando neutro):
- "trustDelta": +0.02 a +0.08 por honestidade, ajuda, proteção ou cumprir promessas; -0.02 a -0.10 por mentira, ameaça ou traição.
- "friendshipDelta": +0.02 a +0.08 por educação, humor, empatia ou conversa agradável; -0.02 a -0.10 por xingamentos, grosseria ou desprezo.${!romanceInfo.disabled ? '\n- "romanceDelta": +0.02 a +0.08 por flerte recíproco/carinho romântico; -0.02 a -0.08 por rejeição fria ou grosseria pesada.' : '\n- "romanceDelta": sempre 0.'}

RESPONDA EXCLUSIVAMENTE EM JSON VÁLIDO (sem blocos markdown \`\`\`json ou texto fora do JSON):
{
  "reply": "Apenas a fala direta",
  "nickname": null,
  "action": "NONE",
  "actionArgs": {},
  "trustDelta": 0.00,
  "friendshipDelta": 0.00,
  "romanceDelta": 0.00
}`;

  const histText = Array.isArray(history) && history.length > 0
    ? "Histórico recente da conversa em grupo (todas as mensagens do grupo):\n" + history.slice(-24).map(h => {
        const speaker = h.authorName || (h.role === "user" ? (h.senderName || (isNpcSender ? senderDisplayName : "Jogador (Player)")) : name);
        const listener = h.targetName || (h.role === "user" ? name : (h.senderName || "Jogador (Player)"));
        const isSelf = (h.authorId && character?.id && h.authorId === character.id) || (!h.authorId && h.role === "model");
        return `${isSelf ? `Você (${speaker})` : speaker} [para ${listener}]: ${h.text}`;
      }).join("\n") + "\n\n"
    : "";

  const userPrompt = npcInitiated
    ? `${histText}Inicie agora uma conversa curta com o jogador. Diga a primeira fala, sem atribuir uma fala ao jogador. Retorne o JSON com sua fala:`
    : `${histText}Mensagem recebida agora de ${isNpcSender ? senderDisplayName : "Jogador"}: ${message}\nRetorne o JSON com sua resposta:`;

  const raw = await callActiveLlmRaw(config, systemPrompt, userPrompt, 0.82, 900, true, false);
  let parsedReply = "";
  let parsedNickname = "";
  let trustDelta = 0;
  let friendshipDelta = 0;
  let romanceDelta = 0;
  let actionInput = { action: "NONE", actionArgs: {} };
  const obj = extractJsonObject(raw);
  if (obj) {
    parsedReply = obj.reply || obj.fala || obj.message || "";
    const rawNick = obj.nickname !== undefined ? obj.nickname : obj.apelido;
    parsedNickname = Character.sanitizeNickname(rawNick);
    trustDelta = npcInitiated ? 0 : clampStatusDelta(obj.trustDelta);
    friendshipDelta = npcInitiated ? 0 : clampStatusDelta(obj.friendshipDelta);
    romanceDelta = (npcInitiated || romanceInfo.disabled) ? 0 : clampStatusDelta(obj.romanceDelta);
    actionInput = { action: obj.action, actionArgs: obj.actionArgs };
  } else {
    const recoveredField = extractJsonStringField(raw, ["reply", "fala", "message"]);
    const recoveredNick = extractJsonStringField(raw, ["nickname", "apelido"]);
    if (recoveredNick) {
      parsedNickname = Character.sanitizeNickname(recoveredNick);
    }
    if (recoveredField) {
      parsedReply = recoveredField;
    } else {
      const cleanedFallback = stripMarkdownCodeFences(stripThinkBlocks(raw));
      if (!cleanedFallback.startsWith("{")) {
        parsedReply = cleanedFallback;
      }
    }
  }
  const reply = stripStageDirections(
    String(parsedReply || "").replace(new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*:\\s*`, "i"), "")
  );
  if (!reply) throw new Error("A IA retornou uma resposta vazia.");
  const validatedAction = npcInitiated
    ? { action: "NONE", actionArgs: {}, ok: true, error: null }
    : validateLlmGameAction(actionInput, actionContext);
  const responseAction = npcInitiated
    ? "NONE"
    : (validatedAction.action === "NONE" && !trustInfo.answersCalls
    ? "REFUSE"
    : validatedAction.action);
  return {
    reply,
    nickname: npcInitiated ? null : (parsedNickname || null),
    action: responseAction,
    actionArgs: validatedAction.actionArgs,
    actionValidationError: validatedAction.ok ? null : validatedAction.error,
    trustLevel: trustInfo,
    friendshipLevel: friendshipInfo,
    romanceLevel: romanceInfo,
    deltas: { trustDelta, friendshipDelta, romanceDelta },
    promptSent: `[SYSTEM]\n${systemPrompt}\n\n[USER]\n${userPrompt}`
  };
}
module.exports = {
  PZ_B42_PROFESSIONS,
  buildRandomCharacterPrompt,
  generateRandomCharacter,
  generateRandomPhraseForNpc,
  generateCharacterChatReply,
  stripStageDirections
};
