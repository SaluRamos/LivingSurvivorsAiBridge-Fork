const {
  DEFAULT_NPC_SOCIAL_CONFIG,
  normalizeNpcSocialConfig,
  attemptNpcConversation
} = require("../domain/npc-social");
const { getTrustLevelInfo, getFriendshipLevelInfo, getRomanceLevelInfo } = require("../relationships");
const { getConfig, saveConfig, loadGeneratedCharacters, saveGeneratedCharacters, addLog } = require("../config-store");

const JSON_HEADERS = { "Content-Type": "application/json; charset=utf-8" };

function sendJson(res, status, payload) {
  res.writeHead(status, JSON_HEADERS);
  res.end(JSON.stringify(payload));
}

async function readJsonBody(req) {
  let raw = "";
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 64 * 1024) throw new Error("O corpo da requisição ultrapassa 64 KB.");
  }
  if (!raw.trim()) return {};
  const payload = JSON.parse(raw);
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) throw new Error("O corpo precisa ser um objeto JSON.");
  return payload;
}

function getSocialSettings(config) {
  return normalizeNpcSocialConfig(config.npcSocial || DEFAULT_NPC_SOCIAL_CONFIG);
}

function findByUuid(characters, uuid) {
  const clean = String(uuid || "").trim().toLowerCase();
  if (!clean) return null;
  return characters.find((character) => String(character.uuid || "").toLowerCase() === clean) || null;
}

module.exports = async function handleNpcSocialRoutes(req, res, url) {
  if (url.pathname === "/api/npc-social/config" && req.method === "GET") {
    const settings = getSocialSettings(getConfig());
    sendJson(res, 200, { ok: true, settings });
    return true;
  }

  if (url.pathname === "/api/npc-social/config" && req.method === "POST") {
    try {
      const payload = await readJsonBody(req);
      const settings = normalizeNpcSocialConfig({ ...getSocialSettings(getConfig()), ...(payload.settings || payload) });
      saveConfig({ npcSocial: settings });
      sendJson(res, 200, { ok: true, settings });
    } catch (error) {
      sendJson(res, 400, { ok: false, error: error.message || "Configuração inválida." });
    }
    return true;
  }

  if (url.pathname === "/api/npc-social/relationships" && req.method === "GET") {
    const uuid = url.searchParams.get("uuid");
    const character = findByUuid(loadGeneratedCharacters(), uuid);
    if (!character) {
      sendJson(res, 404, { ok: false, error: "NPC não encontrado pelo uuid." });
      return true;
    }
    const relationships = (Array.isArray(character.relationships) ? character.relationships : [])
      .filter((entry) => entry && typeof entry === "object" && entry.targetUuid)
      .map((entry) => ({
        uuid: String(entry.targetUuid),
        id: String(entry.targetId || ""),
        name: String(entry.targetName || "Sobrevivente"),
        trust: Number(entry.trust) || 0,
        friendship: Number(entry.friendship) || 0,
        romance: Number(entry.romance) || 0,
        trustInfo: getTrustLevelInfo(entry.trust),
        friendshipInfo: getFriendshipLevelInfo(entry.friendship),
        romanceInfo: getRomanceLevelInfo(entry.romance, Math.min(Number(character.age) || 30, Number(entry.targetAge) || 30)),
        conversationCount: Number(entry.conversationCount) || 0,
        lastConversationAt: entry.lastConversationAt || null,
        history: Array.isArray(entry.history) ? entry.history.slice(-20) : []
      }));
    sendJson(res, 200, { ok: true, uuid: character.uuid, relationships });
    return true;
  }

  if (url.pathname === "/api/npc-social/attempt" && req.method === "POST") {
    let payload;
    try {
      payload = await readJsonBody(req);
    } catch (error) {
      sendJson(res, 400, { ok: false, error: error.message || "JSON inválido." });
      return true;
    }

    const config = getConfig();
    const characters = loadGeneratedCharacters();
    const initiator = findByUuid(characters, payload.initiatorUuid);
    const target = findByUuid(characters, payload.targetUuid);
    if (!initiator || !target || initiator.uuid === target.uuid) {
      sendJson(res, 404, { ok: false, error: "Envie dois NPCs distintos que existam pelo uuid." });
      return true;
    }
    try {
      const result = await attemptNpcConversation({
        config,
        characters,
        initiator,
        target,
        context: payload,
        saveCharacters: saveGeneratedCharacters,
        log: addLog
      });
      if (!result.ok) {
        sendJson(res, 400, { ok: false, error: "Envie dois NPCs distintos que existam pelo uuid." });
        return true;
      }
      sendJson(res, 200, result);
    } catch (error) {
      saveGeneratedCharacters(characters);
      addLog("ERRO", `[NPC-NPC] Conversa não gerada (${initiator.fullname} / ${target.fullname}): ${error.message}`);
      sendJson(res, 503, {
        ok: false,
        error: `Conversa NPC-NPC indisponível: ${error.message}`,
        nextAttemptAt: Number(initiator.npcSocial?.nextAttemptAt) || null
      });
    }
    return true;
  }

  return false;
};
