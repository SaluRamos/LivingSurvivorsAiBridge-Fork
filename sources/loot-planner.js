/**
 * Living Survivors AI - sources/loot-planner.js
 * Planejador de saque (loot) via LLM ativa para o comando "lotear casa":
 *   - Normaliza itens do inventario do NPC e itens encontrados ao redor (1..N);
 *   - Monta systemPrompt + userPrompt com limites de carga, profissao/skills e lista completa;
 *   - Chama a LLM ativa via registry (sem fallback silencioso entre provedores);
 *   - Valida estritamente os IDs de retirada (takeIds) e descarte (dropIds).
 */

const { callLlmComplete } = require("./providers/llm/registry");
const { stripThinkBlocks, extractJsonObject } = require("./providers/llm/utils");

function defaultCallLlm({ config, systemPrompt, userPrompt, temperature, maxTokens, expectJson }) {
  return callLlmComplete(config, {
    systemPrompt,
    userPrompt,
    temperature,
    maxTokens,
    expectJson
  });
}

function toBoolFlag(val) {
  if (typeof val === "boolean") return val;
  if (typeof val === "number") return val !== 0;
  if (typeof val === "string") {
    const s = val.trim().toLowerCase();
    return s === "true" || s === "1" || s === "yes" || s === "sim";
  }
  return false;
}

function toFiniteNumber(val) {
  if (val === null || val === undefined || val === "") return null;
  if (typeof val === "boolean") return null;
  const num = Number(val);
  return Number.isFinite(num) ? num : null;
}

function roundWeight(val, fallback = 0) {
  const num = toFiniteNumber(val);
  if (num === null || num < 0) return fallback;
  return Math.round(num * 1000) / 1000;
}

function sanitizeText(str, maxLen = 280) {
  const cleaned = stripThinkBlocks(String(str || ""))
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u2014\u2013]/g, "-")
    .replace(/\u2026/g, "...")
    .replace(/\uFFFD+/g, "")
    .replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]|\uD83C[\uDF00-\uDFFF]|\uD83D[\uDC00-\uDE4F]/g, "")
    .replace(/[\u0000-\u001F\u007F]+/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim();
  if (!maxLen || cleaned.length <= maxLen) return cleaned;
  return cleaned.slice(0, maxLen).trim();
}

function normalizeLootItems(rawItems) {
  if (!Array.isArray(rawItems)) return [];
  const normalized = [];
  const seenIds = new Set();
  let nextAutoId = 1;

  for (const raw of rawItems) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;

    let id = null;
    if (raw.id === undefined || raw.id === null || raw.id === "") {
      while (seenIds.has(nextAutoId)) nextAutoId++;
      id = nextAutoId;
    } else {
      const parsedId = toFiniteNumber(raw.id);
      if (parsedId === null || !Number.isInteger(parsedId) || parsedId <= 0) continue;
      id = parsedId;
    }

    if (seenIds.has(id)) continue;
    seenIds.add(id);
    if (id >= nextAutoId) nextAutoId = id + 1;

    const rawLoc = String(raw.location || "floor").trim() || "floor";
    const location = rawLoc.toLowerCase();
    const fullType = sanitizeText(raw.fullType || "", 120);
    const name = sanitizeText(raw.name || fullType || `Item ${id}`, 120) || `Item ${id}`;
    const category = sanitizeText(raw.category || "Item", 64) || "Item";
    const weight = roundWeight(raw.weight, 0);
    const equipped = toBoolFlag(raw.equipped);
    const x = toFiniteNumber(raw.x);
    const y = toFiniteNumber(raw.y);
    const z = toFiniteNumber(raw.z);

    normalized.push({
      id,
      name,
      fullType,
      category,
      weight,
      location,
      equipped,
      x,
      y,
      z
    });
  }

  return normalized;
}

function formatNpcSkills(skills) {
  if (!skills) return "nenhuma destacada";
  if (typeof skills === "string") {
    return sanitizeText(skills, 240) || "nenhuma destacada";
  }
  if (Array.isArray(skills)) {
    const parts = skills
      .map((entry) => {
        if (!entry) return "";
        if (typeof entry === "string") return sanitizeText(entry, 60);
        if (typeof entry === "object") {
          const label = sanitizeText(entry.name || entry.skill || entry.id || "", 48);
          const lvl = toFiniteNumber(entry.level ?? entry.value);
          return label ? (lvl !== null ? `${label}: ${lvl}` : label) : "";
        }
        return "";
      })
      .filter(Boolean);
    return parts.length > 0 ? parts.join(", ") : "nenhuma destacada";
  }
  if (typeof skills === "object") {
    const parts = Object.entries(skills)
      .map(([key, val]) => {
        const cleanKey = sanitizeText(key, 48);
        if (!cleanKey || val === null || val === undefined) return "";
        if (typeof val === "object") {
          const lvl = toFiniteNumber(val.level ?? val.value);
          return lvl !== null ? `${cleanKey}: ${lvl}` : "";
        }
        const num = toFiniteNumber(val);
        return num !== null ? `${cleanKey}: ${num}` : `${cleanKey}: ${sanitizeText(val, 32)}`;
      })
      .filter(Boolean);
    return parts.length > 0 ? parts.join(", ") : "nenhuma destacada";
  }
  return "nenhuma destacada";
}

function formatItemLine(item) {
  const eqFlag = item.equipped ? "SIM" : "NAO";
  const typePart = item.fullType ? ` | tipo: ${item.fullType}` : "";
  const coordPart = (item.x !== null && item.y !== null)
    ? ` | pos: (${item.x}, ${item.y}, ${item.z ?? 0})`
    : "";
  return `- [ID ${item.id}] ${item.name} | peso: ${item.weight.toFixed(2)} | categoria: ${item.category} | local: ${item.location} | equipado: ${eqFlag}${typePart}${coordPart}`;
}

function buildLootPrompt(rawInput) {
  const req = (rawInput && rawInput.requestData && !rawInput.items && !rawInput.npc)
    ? rawInput.requestData
    : (rawInput || {});

  const npcRaw = (req.npc && typeof req.npc === "object") ? req.npc : {};
  const fullname = sanitizeText(npcRaw.fullname || "Sobrevivente", 80) || "Sobrevivente";
  const profession = sanitizeText(npcRaw.profession || "Sobrevivente", 64) || "Sobrevivente";
  const currentWeight = roundWeight(npcRaw.currentWeight, 0);
  const rawMaxCarry = toFiniteNumber(npcRaw.maxCarry);
  const maxCarry = (rawMaxCarry !== null && rawMaxCarry > 0) ? roundWeight(rawMaxCarry, 13) : 13;
  const rawOverload = toFiniteNumber(npcRaw.overloadCarry);
  const overloadCarry = (rawOverload !== null && rawOverload >= maxCarry)
    ? roundWeight(rawOverload, maxCarry * 1.5)
    : roundWeight(maxCarry * 1.5, maxCarry);

  const comfortFree = roundWeight(Math.max(0, maxCarry - currentWeight), 0);
  const overloadFree = roundWeight(Math.max(0, overloadCarry - currentWeight), 0);
  const skillsLine = formatNpcSkills(npcRaw.skills);
  const scope = sanitizeText(req.scope || "house", 48) || "house";
  const radiusNum = toFiniteNumber(req.radius);
  const radiusText = radiusNum !== null && radiusNum > 0 ? `${radiusNum} tiles` : "local atual";

  const items = normalizeLootItems(req.items);
  const inventoryItems = items.filter((it) => it.location === "inventory");
  const worldItems = items.filter((it) => it.location !== "inventory");

  const inventorySection = inventoryItems.length > 0
    ? inventoryItems.map(formatItemLine).join("\n")
    : "  (nenhum item no inventario)";
  const worldSection = worldItems.length > 0
    ? worldItems.map(formatItemLine).join("\n")
    : "  (nenhum item disponivel ao redor)";

  const systemPrompt = `Voce e o modulo tatico de planejamento de saque (loot) de um NPC sobrevivente em Project Zomboid (Build 42).
Sua tarefa e decidir quais itens ao redor o NPC deve PEGAR (takeIds) e quais itens do proprio inventario o NPC deve LARGAR no chao (dropIds) para otimizar sobrevivencia e peso carregado.

REGRAS DE PRIORIDADE E PESO:
1. Limite confortavel = maxCarry; limite absoluto de sobrecarga = overloadCarry.
   - Tente manter o peso final (currentWeight - peso_dropIds + peso_takeIds) <= maxCarry sempre que possivel.
   - NUNCA ultrapasse overloadCarry. Se ja estiver pesado ou precisar pegar algo muito valioso, largue itens pesados e inuteis do inventario (dropIds).
2. Priorize itens essenciais de sobrevivencia: primeiros socorros (bandagens, desinfetante, remedios), agua/garrafas cheias, comida nao perecivel, armas boas e municao compativeis com a profissao/habilidades do NPC, ferramentas uteis (abridor de latas, martelo, chave de fenda, pe de cabra, lanterna, pilhas) e mochilas.
3. Evite lixo pesado ou redundante (comida podre, sucatas pesadas sem utilidade imediata, excesso de itens duplicados).
4. NAO largue itens com "equipado: SIM" (roupas vestidas, mochila equipada, arma equipada), a menos que haja substituicao direta muito superior ou emergencia extrema de peso.

REGRAS ESTRITAS DOS IDS E FORMATO JSON:
- Retorne EXCLUSIVAMENTE um objeto JSON valido, sem markdown (\`\`\`json), sem comentarios e sem texto fora do JSON.
- "takeIds": lista de IDs inteiros positivos APENAS de itens cujo "local" NAO seja "inventory" (ex.: floor, corpse, fridge, counter).
- "dropIds": lista de IDs inteiros positivos APENAS de itens cujo "local" SEJA "inventory".
- NUNCA invente IDs que nao estejam na lista fornecida e NUNCA coloque um item de "inventory" em "takeIds" nem um item de fora em "dropIds".
- Se nao valer a pena pegar ou largar nada, use listas vazias [].

Formato obrigatorio:
{
  "takeIds": [2, 5],
  "dropIds": [1],
  "reason": "Explicacao breve em portugues do Brasil."
}`;

  const overloadAlert = currentWeight > maxCarry
    ? " [ATENCAO: NPC acima do peso confortavel maxCarry!]"
    : "";

  const userPrompt = `DADOS DO NPC E SITUACAO:
- Nome: ${fullname}
- Profissao: ${profession}
- Habilidades: ${skillsLine}
- Escopo do saque: ${scope} | Raio: ${radiusText}
- Peso atual (currentWeight): ${currentWeight.toFixed(2)}${overloadAlert}
- Capacidade confortavel (maxCarry): ${maxCarry.toFixed(2)} (folga confortavel: ${comfortFree.toFixed(2)})
- Limite maximo de sobrecarga (overloadCarry): ${overloadCarry.toFixed(2)} (folga ate sobrecarga: ${overloadFree.toFixed(2)})

ITENS NO INVENTARIO ATUAL DO NPC (local = "inventory" -> apenas dropIds permitido):
${inventorySection}

ITENS NO MUNDO / CONTAINERS AO REDOR (local != "inventory" -> apenas takeIds permitido):
${worldSection}

Retorne APENAS o JSON valido com "takeIds", "dropIds" e "reason":`;

  return {
    systemPrompt,
    userPrompt,
    items,
    npc: {
      id: sanitizeText(npcRaw.id || "", 80),
      fullname,
      profession,
      currentWeight,
      maxCarry,
      overloadCarry
    },
    scope,
    radius: radiusNum
  };
}

function parsePositiveIntId(val) {
  if (typeof val === "number") {
    return Number.isInteger(val) && val > 0 ? val : null;
  }
  if (typeof val === "string") {
    const trimmed = val.trim();
    if (/^\d+$/.test(trimmed)) {
      const n = Number(trimmed);
      return Number.isSafeInteger(n) && n > 0 ? n : null;
    }
  }
  return null;
}

function filterValidIds(rawList, itemById, predicate) {
  if (!Array.isArray(rawList)) return [];
  const out = [];
  const seen = new Set();

  for (const entry of rawList) {
    const id = parsePositiveIntId(entry);
    if (id === null || seen.has(id)) continue;
    const item = itemById.get(id);
    if (!item || !predicate(item)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

function normalizeLootDecision(rawDecision, rawItems) {
  let parsed = rawDecision;
  if (typeof rawDecision === "string") {
    parsed = extractJsonObject(rawDecision);
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("A IA nao retornou um JSON valido para o planejamento de loot.");
  }

  const items = normalizeLootItems(rawItems);
  const itemById = new Map(items.map((it) => [it.id, it]));

  const takeIds = filterValidIds(parsed.takeIds, itemById, (item) => item.location !== "inventory");
  const dropIds = filterValidIds(parsed.dropIds, itemById, (item) => item.location === "inventory");
  const reason = sanitizeText(parsed.reason || parsed.motivo || "", 280);

  return {
    takeIds,
    dropIds,
    reason
  };
}

async function planLootWithLlm({ requestData, config = {}, callLlm = defaultCallLlm } = {}) {
  if (!requestData || typeof requestData !== "object" || Array.isArray(requestData)) {
    throw new Error("Dados da requisicao de loot ausentes.");
  }
  if (typeof callLlm !== "function") {
    throw new Error("Funcao callLlm invalida no planejador de loot.");
  }

  const { systemPrompt, userPrompt, items, npc } = buildLootPrompt(requestData);

  // Modo estrito: nao captura nem faz fallback silencioso para outro provedor LLM.
  const rawResponse = await callLlm({
    config,
    systemPrompt,
    userPrompt,
    temperature: 0.2,
    maxTokens: 700,
    expectJson: true
  });

  const parsed = typeof rawResponse === "string"
    ? extractJsonObject(rawResponse)
    : rawResponse;

  const decision = normalizeLootDecision(parsed, items);

  return {
    requestId: String(requestData.requestId ?? requestData.id ?? "").trim(),
    npcId: npc.id || String(requestData.npcId || "").trim(),
    takeIds: decision.takeIds,
    dropIds: decision.dropIds,
    reason: decision.reason
  };
}

module.exports = {
  planLootWithLlm,
  buildLootPrompt,
  normalizeLootDecision,
  normalizeLootItems
};
