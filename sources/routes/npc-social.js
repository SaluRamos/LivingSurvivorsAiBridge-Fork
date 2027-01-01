const { attemptNpcConversation, findRelationship, ensureNpcPairRelationship } = require("../domain/npc-social");
const { getTrustLevelInfo, getFriendshipLevelInfo, getRomanceLevelInfo } = require("../relationships");
const { getConfig, loadGeneratedCharacters, saveGeneratedCharacters, addLog } = require("../config-store");
const { getModSocialConfig, isGameActive, syncNpcRosterToIpc } = require("../ipc-bridge");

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

function findByUuid(characters, uuid) {
  const clean = String(uuid || "").trim().toLowerCase();
  if (!clean) return null;
  return characters.find((character) => String(character.uuid || "").toLowerCase() === clean) || null;
}

function findByUuidOrId(characters, ref) {
  const clean = String(ref || "").trim();
  if (!clean) return null;
  const lower = clean.toLowerCase();
  return characters.find((c) => String(c.uuid || "").toLowerCase() === lower || String(c.id || "") === clean) || null;
}

function buildPairSnapshot(character, other) {
  const relA = findRelationship(character, other.uuid);
  const relB = findRelationship(other, character.uuid);
  const trustRaw = (relA && relB)
    ? (Number(relA.trust ?? 0.5) + Number(relB.trust ?? 0.5)) / 2
    : (relA ? relA.trust : (relB ? relB.trust : 0.5));
  const friendshipRaw = (relA && relB)
    ? (Number(relA.friendship ?? 0.5) + Number(relB.friendship ?? 0.5)) / 2
    : (relA ? relA.friendship : (relB ? relB.friendship : 0.5));
  const minorLocked = Number(character.age) < 18 || Number(other.age) < 18;
  const romanceRaw = minorLocked
    ? 0
    : ((relA && relB)
      ? (Number(relA.romance ?? 0) + Number(relB.romance ?? 0)) / 2
      : (relA ? relA.romance : (relB ? relB.romance : 0)));
  const minAge = Math.min(Number(character.age) || 30, Number(other.age) || 30);
  const trustInfo = getTrustLevelInfo(trustRaw ?? 0.5);
  const friendshipInfo = getFriendshipLevelInfo(friendshipRaw ?? 0.5);
  const romanceInfo = getRomanceLevelInfo(romanceRaw ?? 0, minAge);
  const primary = relA || relB || {};
  return {
    uuid: String(other.uuid),
    id: String(other.id || ""),
    name: String(other.fullname || "Sobrevivente"),
    age: Number(other.age) || 30,
    profession: String(other.profession || "Sobrevivente"),
    trust: trustInfo.score,
    friendship: friendshipInfo.score,
    romance: romanceInfo.score,
    trustInfo,
    friendshipInfo,
    romanceInfo,
    conversationCount: Math.max(Number(relA?.conversationCount) || 0, Number(relB?.conversationCount) || 0),
    lastConversationAt: primary.lastConversationAt || null,
    history: Array.isArray(primary.history) ? primary.history.slice(-20) : []
  };
}

module.exports = async function handleNpcSocialRoutes(req, res, url) {
  if (url.pathname === "/api/npc-social/relationships" && req.method === "GET") {
    const characters = loadGeneratedCharacters();
    const uuid = url.searchParams.get("uuid") || url.searchParams.get("characterId");
    const character = findByUuidOrId(characters, uuid);
    if (!character) {
      sendJson(res, 404, { ok: false, error: "NPC não encontrado pelo uuid." });
      return true;
    }
    const includeAll = url.searchParams.get("includeAll") === "1";
    if (includeAll) {
      const pTrust = getTrustLevelInfo(character.trust);
      const pFriend = getFriendshipLevelInfo(character.friendship);
      const pRom = getRomanceLevelInfo(character.romance, character.age);
      const playerRelationship = {
        type: "player",
        id: "player",
        name: "Jogador (Player)",
        trust: pTrust.score,
        friendship: pFriend.score,
        romance: pRom.score,
        trustInfo: pTrust,
        friendshipInfo: pFriend,
        romanceInfo: pRom
      };
      const relationships = characters
        .filter((other) => other && other.uuid && String(other.uuid) !== String(character.uuid))
        .map((other) => buildPairSnapshot(character, other));
      sendJson(res, 200, { ok: true, id: character.id, uuid: character.uuid, playerRelationship, relationships });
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

  if (url.pathname === "/api/npc-social/relationship" && req.method === "POST") {
    let payload;
    try {
      payload = await readJsonBody(req);
    } catch (error) {
      sendJson(res, 400, { ok: false, error: error.message || "JSON inválido." });
      return true;
    }
    const characters = loadGeneratedCharacters();
    const initiator = findByUuidOrId(characters, payload.initiatorUuid || payload.initiatorId || payload.characterId);
    const target = findByUuidOrId(characters, payload.targetUuid || payload.targetId || payload.otherCharacterId);
    if (!initiator || !target || String(initiator.uuid) === String(target.uuid)) {
      sendJson(res, 404, { ok: false, error: "Envie dois NPCs distintos que existam." });
      return true;
    }
    const pair = ensureNpcPairRelationship(initiator, target);
    const minAge = Math.min(Number(initiator.age) || 30, Number(target.age) || 30);
    const nextTrust = payload.trust !== undefined ? getTrustLevelInfo(payload.trust) : getTrustLevelInfo(pair.trust);
    const nextFriend = payload.friendship !== undefined ? getFriendshipLevelInfo(payload.friendship) : getFriendshipLevelInfo(pair.friendship);
    const nextRom = payload.romance !== undefined ? getRomanceLevelInfo(payload.romance, minAge) : getRomanceLevelInfo(pair.romance, minAge);
    for (const rel of [pair.a, pair.b]) {
      rel.trust = nextTrust.score;
      rel.friendship = nextFriend.score;
      rel.romance = minAge < 18 ? 0 : nextRom.score;
    }
    saveGeneratedCharacters(characters);
    try { syncNpcRosterToIpc(characters); } catch (e) {}
    addLog("SOCIAL", `Relação ${initiator.fullname} <-> ${target.fullname}: Conf ${nextTrust.score.toFixed(2)} | Amiz ${nextFriend.score.toFixed(2)} | Rom ${nextRom.score.toFixed(2)}`);
    sendJson(res, 200, {
      ok: true,
      pair: {
        initiatorUuid: String(initiator.uuid),
        targetUuid: String(target.uuid),
        trust: nextTrust.score,
        friendship: nextFriend.score,
        romance: nextRom.score,
        trustInfo: nextTrust,
        friendshipInfo: nextFriend,
        romanceInfo: nextRom
      }
    });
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

    isGameActive();
    const config = getModSocialConfig(getConfig());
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
