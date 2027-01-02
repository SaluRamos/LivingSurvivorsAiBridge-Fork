/**
 * Living Survivors AI - sources/domain/npc-routing.js
 * Roteamento deterministico de fala/PTT para NPCs com normalizacao de texto
 * (tudo em minusculas e sem acentos) sobre nome completo, partes do nome e apelidos.
 */

const CONNECTOR_TOKENS = new Set([
  "da", "de", "do", "dos", "das", "e", "del", "la", "las", "el", "los", "van", "von", "mc"
]);

const KIND_WEIGHTS = Object.freeze({
  nickname_full: 100,
  quoted_alias: 90,
  fullname_full: 85,
  nickname_part: 72,
  first_name: 60,
  name_part: 45
});

function stripAccentsLower(text) {
  return String(text || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

function tokenizeNormalized(text) {
  const norm = stripAccentsLower(text);
  if (!norm) return [];
  return norm.match(/[a-z0-9]+/g) || [];
}

function findTokenSequenceIndex(haystackTokens, needleTokens) {
  if (!Array.isArray(haystackTokens) || !Array.isArray(needleTokens) || needleTokens.length === 0) {
    return -1;
  }
  const nLen = needleTokens.length;
  const maxStart = haystackTokens.length - nLen;
  if (maxStart < 0) return -1;

  for (let i = 0; i <= maxStart; i++) {
    let matched = true;
    for (let j = 0; j < nLen; j++) {
      if (haystackTokens[i + j] !== needleTokens[j]) {
        matched = false;
        break;
      }
    }
    if (matched) return i;
  }
  return -1;
}

function extractCharacterMatchCandidates(character) {
  if (!character || typeof character !== "object") return [];
  const candidates = [];
  const seenKey = new Set();

  function pushCandidate(tokens, kind) {
    if (!Array.isArray(tokens) || tokens.length === 0) return;
    const joined = tokens.join(" ");
    if (joined.length < 2) return;
    const key = `${kind}:${joined}`;
    if (seenKey.has(key)) return;
    seenKey.add(key);
    candidates.push({ tokens, joined, kind, weight: KIND_WEIGHTS[kind] || 40 });
  }

  const nicknameRaw = String(character.nickname || "").trim();
  if (nicknameRaw) {
    const nickTokens = tokenizeNormalized(nicknameRaw);
    pushCandidate(nickTokens, "nickname_full");
    if (nickTokens.length > 1) {
      for (const tok of nickTokens) {
        if (tok.length >= 2 && !CONNECTOR_TOKENS.has(tok)) {
          pushCandidate([tok], "nickname_part");
        }
      }
    }
  }

  const fullnameRaw = String(character.fullname || "").trim();
  if (fullnameRaw) {
    const quoteMatches = [...fullnameRaw.matchAll(/['"«»]([^'"«»]{2,28})['"«»]/g)];
    for (const m of quoteMatches) {
      const aliasTokens = tokenizeNormalized(m[1]);
      pushCandidate(aliasTokens, "quoted_alias");
      if (aliasTokens.length > 1) {
        for (const tok of aliasTokens) {
          if (tok.length >= 2 && !CONNECTOR_TOKENS.has(tok)) {
            pushCandidate([tok], "quoted_alias");
          }
        }
      }
    }

    const unquotedFull = fullnameRaw.replace(/['"«»][^'"«»]*['"«»]/g, " ").replace(/\s+/g, " ").trim();
    const unquotedTokens = tokenizeNormalized(unquotedFull);
    const fullTokens = tokenizeNormalized(fullnameRaw);

    if (unquotedTokens.length > 1) pushCandidate(unquotedTokens, "fullname_full");
    if (fullTokens.length > 1) pushCandidate(fullTokens, "fullname_full");

    const baseTokens = unquotedTokens.length > 0 ? unquotedTokens : fullTokens;
    let firstAdded = false;
    for (const tok of baseTokens) {
      if (CONNECTOR_TOKENS.has(tok)) continue;
      if (!firstAdded) {
        if (tok.length >= 2) {
          pushCandidate([tok], "first_name");
          firstAdded = true;
        }
      } else if (tok.length >= 3) {
        pushCandidate([tok], "name_part");
      }
    }
  }

  return candidates;
}

function findBestNpcMatchFromTranscript(transcript, characters, options = {}) {
  const transcriptTokens = tokenizeNormalized(transcript);
  if (transcriptTokens.length === 0 || !Array.isArray(characters) || characters.length === 0) {
    return null;
  }

  const nearbySet = options.nearbyIds instanceof Set
    ? options.nearbyIds
    : new Set(Array.isArray(options.nearbyIds) ? options.nearbyIds.map(String) : []);
  const preferredId = options.preferredFallbackId ? String(options.preferredFallbackId) : "";

  let bestOverall = null;

  for (let i = 0; i < characters.length; i++) {
    const ch = characters[i];
    if (!ch || typeof ch !== "object") continue;
    const candidates = extractCharacterMatchCandidates(ch);
    let bestForChar = null;

    for (const cand of candidates) {
      const pos = findTokenSequenceIndex(transcriptTokens, cand.tokens);
      if (pos < 0) continue;

      let score = cand.weight
        + cand.tokens.length * 4
        + Math.min(2, cand.joined.length * 0.05)
        - pos * 0.01;

      if (ch.id && nearbySet.has(String(ch.id))) {
        score += 12;
      }
      if (ch.id && preferredId && String(ch.id) === preferredId) {
        score += 6;
      }

      if (!bestForChar || score > bestForChar.score) {
        bestForChar = {
          character: ch,
          index: i,
          score,
          matchedBy: cand.kind,
          matchedToken: cand.joined,
          tokenPos: pos,
          normalizedTranscript: transcriptTokens.join(" ")
        };
      }
    }

    if (bestForChar && (!bestOverall || bestForChar.score > bestOverall.score)) {
      bestOverall = bestForChar;
    }
  }

  return bestOverall;
}

function findRecordIndexByRef(characters, targetRef) {
  if (!Array.isArray(characters) || characters.length === 0 || !targetRef) return -1;
  const refId = String(targetRef.id || "").trim();
  const refName = stripAccentsLower(targetRef.fullname || "");
  return characters.findIndex((c) => {
    if (!c) return false;
    if (refId && c.id === refId) return true;
    if (refName && stripAccentsLower(c.fullname || "") === refName) return true;
    return false;
  });
}

function resolveVoiceTargetCharacter({ characters = [], transcript = "", cmdData = null, heartbeatNearestNpc = null, heartbeatNearbyIds = null } = {}) {
  if (!Array.isArray(characters) || characters.length === 0) {
    return { index: -1, record: null, routeReason: "no_characters", matchedBy: null, matchedToken: null };
  }

  const cmdNpc = cmdData && typeof cmdData.npc === "object" ? cmdData.npc : null;
  const visualTargeted = cmdData?.visualTargeted === true || cmdNpc?.visualTargeted === true;

  if (visualTargeted && cmdNpc && (cmdNpc.id || cmdNpc.fullname)) {
    const idx = findRecordIndexByRef(characters, cmdNpc);
    if (idx >= 0) {
      return {
        index: idx,
        record: characters[idx],
        routeReason: "visual_target_direct",
        matchedBy: "viewpoint_raycast",
        matchedToken: characters[idx].id
      };
    }
  }

  const nearbyIds = new Set();
  for (const source of [cmdData?.nearbyNpcIds, heartbeatNearbyIds]) {
    if (!Array.isArray(source)) continue;
    for (const id of source) {
      if (id) nearbyIds.add(String(id));
    }
  }
  if (cmdNpc?.id) nearbyIds.add(String(cmdNpc.id));
  if (heartbeatNearestNpc?.id) nearbyIds.add(String(heartbeatNearestNpc.id));

  const nearbyPool = nearbyIds.size > 0
    ? characters.filter((c) => c && c.id && nearbyIds.has(String(c.id)))
    : characters;
  const candidatePool = nearbyPool.length > 0 ? nearbyPool : characters;

  const transcriptMatch = findBestNpcMatchFromTranscript(transcript, candidatePool, {
    nearbyIds,
    preferredFallbackId: cmdNpc?.id || heartbeatNearestNpc?.id || ""
  });

  if (transcriptMatch) {
    const originalIndex = characters.indexOf(transcriptMatch.character);
    return {
      index: originalIndex >= 0 ? originalIndex : transcriptMatch.index,
      record: transcriptMatch.character,
      routeReason: "transcript_name_match",
      matchedBy: transcriptMatch.matchedBy,
      matchedToken: transcriptMatch.matchedToken
    };
  }

  const fallbackRef = (cmdNpc && (cmdNpc.id || cmdNpc.fullname))
    ? cmdNpc
    : ((heartbeatNearestNpc && (heartbeatNearestNpc.id || heartbeatNearestNpc.fullname)) ? heartbeatNearestNpc : null);

  if (fallbackRef) {
    const fbIdx = findRecordIndexByRef(characters, fallbackRef);
    if (fbIdx >= 0) {
      return {
        index: fbIdx,
        record: characters[fbIdx],
        routeReason: "nearest_npc_fallback",
        matchedBy: null,
        matchedToken: null
      };
    }
  }

  return { index: -1, record: null, routeReason: "no_target_found", matchedBy: null, matchedToken: null };
}

module.exports = {
  stripAccentsLower,
  tokenizeNormalized,
  extractCharacterMatchCandidates,
  findBestNpcMatchFromTranscript,
  resolveVoiceTargetCharacter
};
