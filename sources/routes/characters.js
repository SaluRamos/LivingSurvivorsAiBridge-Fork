/**
 * routes/characters.js
 * Rotas de criação, edição, confiança, chat, prévia de prompt e exclusão de NPCs.
 */

const { getTrustLevelInfo, getFriendshipLevelInfo, getRomanceLevelInfo, buildRandomCharacterPrompt, generateRandomCharacter, generateRandomPhraseForNpc, generateCharacterChatReply } = require("../ai-providers");
const { Character } = require("../domain/Character");
const { getRelationshipEnumsCatalog } = require("../domain/relationship-enums");
const { speakElenaReply } = require("../voice-engine");
const lmGpu = require("../lmstudio-gpu");
const { getConfig, saveConfig, loadGeneratedCharacters, saveGeneratedCharacters: _saveGeneratedCharacters, normalizeJsonBackstory, getCharacterMemory, updateCharacterMemory, addLog } = require("../config-store");
const { syncNpcRosterToIpc, getRuntimeWorldContextForNpc } = require("../ipc-bridge");

function parseJsonObjectSafe(rawText) {
  const trimmed = String(rawText || "").trim();
  if (!trimmed.startsWith("{")) return null;
  try {
    const parsed = JSON.parse(trimmed);
    return (parsed && typeof parsed === "object" && !Array.isArray(parsed)) ? parsed : null;
  } catch (e) {
    return null;
  }
}

function applyCharacterIdentityUpdates(character, payload = {}) {
  const applied = {};
  if (payload.fullname !== undefined || payload.name !== undefined) {
    const nextName = String(payload.fullname ?? payload.name ?? "").trim().slice(0, 120);
    if (!nextName) {
      return { error: "O nome do personagem não pode ficar em branco." };
    }
    character.fullname = nextName;
    applied.fullname = nextName;
  }
  if (payload.age !== undefined) {
    const rawAge = Number(payload.age);
    if (!Number.isFinite(rawAge) || rawAge < 5 || rawAge > 90) {
      return { error: "A idade deve ser um número entre 5 e 90 anos." };
    }
    const nextAge = Math.round(rawAge);
    character.age = nextAge;
    if (nextAge < 18) {
      character.romance = 0;
    }
    applied.age = nextAge;
  }
  if (payload.gender !== undefined) {
    const rawGender = String(payload.gender || "").trim().toLowerCase();
    if (!rawGender) {
      return { error: "Sexo inválido." };
    }
    const nextGender = /^(f|fem|feminino|female|mulher|woman)/.test(rawGender) ? "female" : "male";
    character.gender = nextGender;
    applied.gender = nextGender;
  }
  if (payload.backstory !== undefined) {
    const nextBackstory = String(payload.backstory || "").trim();
    if (!nextBackstory) {
      return { error: "O backstory do personagem não pode ficar em branco." };
    }
    const parsedBackstoryJson = parseJsonObjectSafe(nextBackstory);
    if (parsedBackstoryJson) {
      if (parsedBackstoryJson.fullname && applied.fullname === undefined) {
        character.fullname = String(parsedBackstoryJson.fullname).trim().slice(0, 120) || character.fullname;
      }
      if (parsedBackstoryJson.age !== undefined && applied.age === undefined) {
        const parsedAge = Number(parsedBackstoryJson.age);
        if (Number.isFinite(parsedAge) && parsedAge >= 5 && parsedAge <= 90) {
          character.age = Math.round(parsedAge);
          if (character.age < 18) character.romance = 0;
        }
      }
      if (parsedBackstoryJson.gender && applied.gender === undefined) {
        character.gender = String(parsedBackstoryJson.gender).toLowerCase().startsWith("f") ? "female" : "male";
      }
      if (parsedBackstoryJson.profession) {
        character.profession = String(parsedBackstoryJson.profession).trim() || character.profession;
      }
      const nextTrait = String(parsedBackstoryJson.trait || parsedBackstoryJson.personality?.trait || character.personality?.trait || "").trim() || "Sobrevivente pragmático";
      const nextValues = String(parsedBackstoryJson.values || parsedBackstoryJson.psychology?.values || character.psychology?.values || "").trim() || "Valoriza lealdade e sobrevivência.";
      character.psychology = { values: nextValues };
      const normalized = normalizeJsonBackstory(nextBackstory, {
        ...character,
        personality: { trait: nextTrait },
        psychology: character.psychology
      });
      character.personality = { trait: nextTrait, backstory: normalized };
      character.llmJson = JSON.parse(normalized);
    } else {
      character.personality = {
        ...(character.personality || {}),
        backstory: nextBackstory
      };
      if (character.llmJson && typeof character.llmJson === "object") {
        character.llmJson.backstory = nextBackstory;
      }
    }
    applied.backstory = character.personality.backstory;
  }
  if (Object.keys(applied).length === 0) {
    return { error: "Nenhum campo válido enviado para atualização." };
  }
  if (payload.backstory === undefined) {
    if (character.personality && typeof character.personality.backstory === "string") {
      character.personality.backstory = normalizeJsonBackstory(character.personality.backstory, character);
    }
    if (character.llmJson && typeof character.llmJson === "object") {
      for (const [key, val] of Object.entries(applied)) {
        if (val !== undefined) character.llmJson[key] = val;
      }
    }
  }
  return { applied };
}

function saveGeneratedCharacters(list) {
  _saveGeneratedCharacters(list);
  try { syncNpcRosterToIpc(list); } catch (e) {}
}

function extractQuickFacts(userMsg, existingFacts = []) {
  const txt = String(userMsg || "").trim();
  if (!txt) return [];
  const lower = txt.toLowerCase();
  const found = [];

  const nameMatch = txt.match(/(?:meu nome [eé]|me chamo|pode me chamar de|eu sou (?:o|a)?)\s+([A-ZÀ-Ú][a-zà-ú]{1,20}(?:\s+[A-ZÀ-Ú][a-zà-ú]{1,20})?)/i);
  if (nameMatch && nameMatch[1]) {
    const cleanName = nameMatch[1].trim();
    if (!/^(um|uma|de|do|da|aqui|agora|seu|sua)$/i.test(cleanName)) {
      found.push(`A pessoa em contato disse que se chama ${cleanName}.`);
    }
  }
  if (/\b(prometo|juro|te ajudo|vou te ajudar|pode contar comigo|vou voltar)\b/i.test(lower)) {
    found.push(`A pessoa em contato fez uma promessa: "${txt.slice(0, 90)}"`);
  }
  if (/\b(toma|te dou|trouxe|dividir|divido)\b.{0,25}\b(comida|agua|água|remedio|remédio|curativo|arma|munição|municao|gasolina)\b/i.test(lower)) {
    found.push(`A pessoa em contato ofereceu/dividiu suprimentos: "${txt.slice(0, 90)}"`);
  }
  if (/\b(vou te matar|atirar em voc[eê]|te roubar|cala a boca|idiota|babaca)\b/i.test(lower)) {
    found.push(`A pessoa em contato foi hostil/ameaçadora: "${txt.slice(0, 90)}"`);
  }
  if (/\b(amo voc[eê]|gosto de voc[eê]|me apaixonei|namora|beijar)\b/i.test(lower)) {
    found.push(`A pessoa em contato demonstrou afeto romântico: "${txt.slice(0, 90)}"`);
  }

  const normalizeFact = fact => String(fact).replace(/^O jogador\b/i, "A pessoa em contato").toLowerCase();
  const existingSet = new Set(existingFacts.map(normalizeFact));
  return found.filter(f => !existingSet.has(normalizeFact(f)));
}

module.exports = async function handleCharacterRoutes(req, res, url) {
  const config = getConfig();
  // API: Catálogo único dos enums de relacionamento (fonte única da verdade para Mod/UI)
  if (url.pathname === "/api/relationships/enums" && req.method === "GET") {
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ ok: true, ...getRelationshipEnumsCatalog() }));
    return true;
  }

  // API: Gerador de Personagens Infinitos (LLM)
  if (url.pathname === "/api/characters" && req.method === "GET") {
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ ok: true, characters: loadGeneratedCharacters() }));
    return true;
  }

  if (url.pathname === "/api/characters/preview-prompt" && req.method === "POST") {
    let body = "";
    req.on("data", chunk => body += chunk);
    req.on("end", () => {
      try {
        const payload = body.trim() ? JSON.parse(body) : {};
        const existingList = loadGeneratedCharacters();
        const built = buildRandomCharacterPrompt({ ...payload, existingCharacters: existingList });
        const fullPrompt = `[SYSTEM]\n${built.systemPrompt}\n\n[USER]\n${built.userPrompt}`;
        res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: true, fullPrompt, residence: built.residence }));
      } catch (err) {
        res.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: false, error: err.message }));
      }
    });
    return true;
  }

  if (url.pathname === "/api/characters/generate-draft" && req.method === "POST") {
    let body = "";
    req.on("data", chunk => body += chunk);
    req.on("end", async () => {
      try {
        const payload = body.trim() ? JSON.parse(body) : {};
        const existingList = loadGeneratedCharacters();
        const charProvider = (config.characterProvider && config.characterProvider !== "same") ? config.characterProvider : config.provider;
        if (charProvider === "lmstudio" && config.lmstudioGpu && config.lmstudioGpu !== "app" && config.lmstudioGgufPath) {
          try {
            const started = await lmGpu.startOnGpu(config.lmstudioGpu, config.lmstudioGgufPath, 1235, addLog);
            if (started?.url && config.lmstudioUrl !== started.url) saveConfig({ lmstudioUrl: started.url });
          } catch (e) {}
        }
        const charConfig = { ...config, provider: charProvider };
        const descNote = String(payload.description || "").trim() ? ", com descrição base" : "";
        addLog("IA", `Gerando rascunho aleatório via [${charProvider.toUpperCase()}] (Cidade: ${payload.city || "Aleatória"}, thinking ${payload.thinking === true ? "ligado" : "desligado"}${descNote})...`);
        const character = await generateRandomCharacter(charConfig, { ...payload, existingCharacters: existingList });
        addLog("IA", `Rascunho criado: ${character.fullname} (${character.age}a, ${character.profession}) em ${character.spawnLocation?.town || "Knox Country"}`);
        res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: true, character }));
      } catch (err) {
        addLog("ERRO", `Falha ao gerar rascunho: ${err.message}`);
        res.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: false, error: err.message }));
      }
    });
    return true;
  }

  if (url.pathname === "/api/characters/random-phrase" && req.method === "POST") {
    let body = "";
    req.on("data", chunk => body += chunk);
    req.on("end", async () => {
      try {
        const payload = body.trim() ? JSON.parse(body) : {};
        const phrase = await generateRandomPhraseForNpc(config, payload);
        res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: true, phrase }));
      } catch (err) {
        addLog("ERRO", `Falha ao gerar frase aleatória: ${err.message}`);
        res.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: false, error: err.message }));
      }
    });
    return true;
  }

  if (url.pathname === "/api/characters/save" && req.method === "POST") {
    let body = "";
    req.on("data", chunk => body += chunk);
    req.on("end", () => {
      try {
        const payload = body.trim() ? JSON.parse(body) : {};
        const list = loadGeneratedCharacters();
        const name = String(payload.fullname || "").trim() || "Sobrevivente Sem Nome";
        const rawDesc = String(payload.description || payload.personality?.backstory || "").trim();
        const parsedDesc = parseJsonObjectSafe(rawDesc);
        const age = Math.max(5, Math.min(90, Math.round(Number(payload.age ?? parsedDesc?.age) || 30)));
        const gender = String(payload.gender || parsedDesc?.gender || "").toLowerCase().startsWith("f") ? "female" : "male";
        const profession = String(payload.profession || parsedDesc?.profession || "Sobrevivente").trim();
        const trait = String(parsedDesc?.trait || parsedDesc?.personality?.trait || payload.personality?.trait || "").trim() || "Sobrevivente pragmático";
        const values = String(parsedDesc?.values || parsedDesc?.psychology?.values || payload.psychology?.values || "").trim() || "Valoriza lealdade e sobrevivência.";
        const desc = parsedDesc
          ? normalizeJsonBackstory(rawDesc, {
              fullname: name,
              gender,
              age,
              profession,
              spawnLocation: payload.spawnLocation || null,
              personality: { trait },
              psychology: { values }
            })
          : (rawDesc || "Sobrevivente criado no editor.");
        const id = payload.id && String(payload.id).trim() ? String(payload.id).trim() : `gen_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
        const existingIdx = list.findIndex(c => c.id === id);
        const existingNick = existingIdx >= 0 ? Character.sanitizeNickname(list[existingIdx].nickname) : "";
        const nextNick = payload.nickname !== undefined ? Character.sanitizeNickname(payload.nickname) : existingNick;
        const entry = {
          id,
          fullname: name,
          nickname: nextNick,
          age,
          gender,
          profession,
          personality: {
            trait,
            backstory: desc
          },
          psychology: {
            values
          },
          spawnLocation: payload.spawnLocation || null,
          relationships: Array.isArray(payload.relationships) ? payload.relationships : [],
          kokoroVoice: String(payload.kokoroVoice || "pf_dora").trim(),
          pitchFactor: Number(payload.pitchFactor) || 1.0,
          speed: Number(payload.speed) || 1.0,
          lang: String(payload.lang || "pt-br").trim(),
          mode: "FACE_TO_FACE",
          greeting: String(payload.greeting || "").trim(),
          needs: payload.needs || { hunger: 30, thirst: 28, fatigue: 35, health: 95 },
          trust: typeof payload.trust === "number" ? payload.trust : 0.5,
          friendship: typeof payload.friendship === "number" ? payload.friendship : 0.5,
          romance: age < 18 ? 0 : (typeof payload.romance === "number" ? payload.romance : 0),
          state: payload.state || { currentOrder: "Aguardando" },
          createdAt: payload.createdAt || new Date().toISOString()
        };
        const saved = {
          ...entry,
          createdAt: payload.createdAt || new Date().toISOString()
        };
        if (existingIdx >= 0) list[existingIdx] = saved;
        else list.unshift(saved);
        saveGeneratedCharacters(list.slice(0, 100));
        addLog("IA", `NPC salvo na lista: ${entry.fullname} (${entry.kokoroVoice}, pitch ${entry.pitchFactor}x)`);
        res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: true, character: entry, characters: list.slice(0, 100) }));
      } catch (err) {
        res.writeHead(400, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: false, error: err.message }));
      }
    });
    return true;
  }

  if ((url.pathname === "/api/characters/name" || url.pathname === "/api/characters/profile") && req.method === "POST") {
    let body = "";
    req.on("data", chunk => body += chunk);
    req.on("end", () => {
      try {
        const payload = body.trim() ? JSON.parse(body) : {};
        const characterId = String(payload.characterId || "").trim();
        const list = loadGeneratedCharacters();
        const character = list.find(c => c && c.id === characterId);
        if (!character) {
          res.writeHead(404, { "Content-Type": "application/json; charset=utf-8" });
          res.end(JSON.stringify({ ok: false, error: "Personagem não encontrado." }));
          return;
        }
        const prevSnapshot = `${character.fullname} (${character.age}a, ${character.gender})`;
        const result = applyCharacterIdentityUpdates(character, payload);
        if (result.error) {
          res.writeHead(400, { "Content-Type": "application/json; charset=utf-8" });
          res.end(JSON.stringify({ ok: false, error: result.error }));
          return;
        }
        saveGeneratedCharacters(list);
        addLog("IA", `Dados do NPC atualizados: "${prevSnapshot}" -> "${character.fullname} (${character.age}a, ${character.gender})"`);
        res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: true, character, characters: list }));
      } catch (err) {
        res.writeHead(400, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: false, error: err.message }));
      }
    });
    return true;
  }

  if (url.pathname === "/api/characters/voice" && req.method === "POST") {
    let body = "";
    req.on("data", chunk => body += chunk);
    req.on("end", () => {
      try {
        const payload = body.trim() ? JSON.parse(body) : {};
        const characterId = String(payload.characterId || "").trim();
        const list = loadGeneratedCharacters();
        const character = list.find(c => c && c.id === characterId);
        if (!character) {
          res.writeHead(404, { "Content-Type": "application/json; charset=utf-8" });
          res.end(JSON.stringify({ ok: false, error: "Personagem não encontrado." }));
          return;
        }
        if (payload.voice !== undefined) character.kokoroVoice = String(payload.voice || "pf_dora").trim().slice(0, 80);
        if (payload.lang !== undefined) character.lang = String(payload.lang || "pt-br").trim().toLowerCase().slice(0, 20);
        if (payload.pitch !== undefined) {
          const pitch = Number(payload.pitch);
          if (Number.isFinite(pitch)) character.pitchFactor = Math.max(0.5, Math.min(2, pitch));
        }
        if (payload.speed !== undefined) {
          const speed = Number(payload.speed);
          if (Number.isFinite(speed)) character.speed = Math.max(0.5, Math.min(2, speed));
        }
        saveGeneratedCharacters(list);
        addLog("VOZ", `Opções de conversa atualizadas para ${character.fullname}: ${character.kokoroVoice}, ${character.lang}.`);
        res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: true, voice: character.kokoroVoice, lang: character.lang }));
      } catch (err) {
        res.writeHead(400, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: false, error: err.message }));
      }
    });
    return true;
  }

  if (url.pathname === "/api/characters/generate" && req.method === "POST") {
    let body = "";
    req.on("data", chunk => body += chunk);
    req.on("end", async () => {
      try {
        const payload = body.trim() ? JSON.parse(body) : {};
        const existingList = loadGeneratedCharacters();
        const charProvider = (config.characterProvider && config.characterProvider !== "same") ? config.characterProvider : config.provider;
        if (charProvider === "lmstudio" && config.lmstudioGpu && config.lmstudioGpu !== "app" && config.lmstudioGgufPath) {
          try {
            const started = await lmGpu.startOnGpu(config.lmstudioGpu, config.lmstudioGgufPath, 1235, addLog);
            if (started?.url && config.lmstudioUrl !== started.url) saveConfig({ lmstudioUrl: started.url });
          } catch (e) {}
        }
        const charConfig = { ...config, provider: charProvider };
        addLog("IA", `Gerando novo sobrevivente aleatório via [${charProvider.toUpperCase()}] (Cidade: ${payload.city || "Aleatória"}, thinking ${payload.thinking === true ? "ligado" : "desligado"})...`);
        const character = await generateRandomCharacter(charConfig, { ...payload, existingCharacters: existingList });
        existingList.unshift(character);
        saveGeneratedCharacters(existingList.slice(0, 100));
        addLog("IA", `Personagem gerado: ${character.fullname} (${character.age}a, ${character.profession}) em ${character.spawnLocation?.town || "Knox County"} (${character.spawnLocation?.x}, ${character.spawnLocation?.y})`);
        res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: true, character, characters: existingList.slice(0, 100) }));
      } catch (err) {
        addLog("ERRO", `Falha ao gerar personagem: ${err.message}`);
        res.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: false, error: err.message }));
      }
    });
    return true;
  }

  if (url.pathname === "/api/characters/trust" && req.method === "POST") {
    let body = "";
    req.on("data", chunk => body += chunk);
    req.on("end", () => {
      try {
        const payload = body.trim() ? JSON.parse(body) : {};
        const list = loadGeneratedCharacters();
        const character = list.find(c => c.id === payload.characterId);
        if (!character) {
          res.writeHead(404, { "Content-Type": "application/json; charset=utf-8" });
          res.end(JSON.stringify({ ok: false, error: "Personagem não encontrado." }));
          return true;
        }
        const levelInfo = getTrustLevelInfo(payload.trust);
        character.trust = levelInfo.score;
        saveGeneratedCharacters(list);
        addLog("IA", `Confiança de ${character.fullname} ajustada para ${levelInfo.score.toFixed(2)} (Nível ${levelInfo.level}/20 — ${levelInfo.enumName})`);
        res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: true, trust: levelInfo.score, levelInfo }));
      } catch (err) {
        res.writeHead(400, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: false, error: err.message }));
      }
    });
    return true;
  }

  if (url.pathname === "/api/characters/friendship" && req.method === "POST") {
    let body = "";
    req.on("data", chunk => body += chunk);
    req.on("end", () => {
      try {
        const payload = body.trim() ? JSON.parse(body) : {};
        const list = loadGeneratedCharacters();
        const character = list.find(c => c.id === payload.characterId);
        if (!character) {
          res.writeHead(404, { "Content-Type": "application/json; charset=utf-8" });
          res.end(JSON.stringify({ ok: false, error: "Personagem não encontrado." }));
          return true;
        }
        const levelInfo = getFriendshipLevelInfo(payload.friendship);
        character.friendship = levelInfo.score;
        saveGeneratedCharacters(list);
        addLog("IA", `Amizade de ${character.fullname} ajustada para ${levelInfo.score.toFixed(2)} (Nível ${levelInfo.level}/20 — ${levelInfo.enumName})`);
        res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: true, friendship: levelInfo.score, levelInfo }));
      } catch (err) {
        res.writeHead(400, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: false, error: err.message }));
      }
    });
    return true;
  }

  if (url.pathname === "/api/characters/romance" && req.method === "POST") {
    let body = "";
    req.on("data", chunk => body += chunk);
    req.on("end", () => {
      try {
        const payload = body.trim() ? JSON.parse(body) : {};
        const list = loadGeneratedCharacters();
        const character = list.find(c => c.id === payload.characterId);
        if (!character) {
          res.writeHead(404, { "Content-Type": "application/json; charset=utf-8" });
          res.end(JSON.stringify({ ok: false, error: "Personagem não encontrado." }));
          return true;
        }
        const levelInfo = getRomanceLevelInfo(payload.romance, character.age);
        character.romance = levelInfo.score;
        saveGeneratedCharacters(list);
        addLog("IA", `Romance de ${character.fullname} ajustado para ${levelInfo.score.toFixed(2)} (Nível ${levelInfo.level}/10 — ${levelInfo.enumName})`);
        res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: true, romance: levelInfo.score, levelInfo }));
      } catch (err) {
        res.writeHead(400, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: false, error: err.message }));
      }
    });
    return true;
  }

  if (url.pathname === "/api/characters/memory" && req.method === "GET") {
    const characterId = String(url.searchParams.get("characterId") || "").trim();
    if (!characterId) {
      res.writeHead(400, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ ok: false, error: "characterId obrigatório." }));
      return true;
    }
    const mem = getCharacterMemory(characterId);
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ ok: true, characterId, history: mem.history, facts: mem.facts, updatedAt: mem.updatedAt }));
    return true;
  }

  if (url.pathname === "/api/characters/memory/clear" && req.method === "POST") {
    let body = "";
    req.on("data", chunk => body += chunk);
    req.on("end", () => {
      try {
        const payload = body.trim() ? JSON.parse(body) : {};
        const characterId = String(payload.characterId || "").trim();
        updateCharacterMemory(characterId, () => ({ history: [], facts: [] }));
        addLog("IA", `Memória e histórico de conversa limpos para [${characterId}].`);
        res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: true, history: [], facts: [] }));
      } catch (err) {
        res.writeHead(400, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: false, error: err.message }));
      }
    });
    return true;
  }

  if (url.pathname === "/api/characters/memory/fact" && req.method === "POST") {
    let body = "";
    req.on("data", chunk => body += chunk);
    req.on("end", () => {
      try {
        const payload = body.trim() ? JSON.parse(body) : {};
        const characterId = String(payload.characterId || "").trim();
        const action = String(payload.action || "add").toLowerCase();
        const text = String(payload.text || "").trim();
        const next = updateCharacterMemory(characterId, (cur) => {
          if (action === "remove") {
            const idx = Number(payload.index);
            if (Number.isInteger(idx) && idx >= 0 && idx < cur.facts.length) {
              cur.facts.splice(idx, 1);
            }
          } else if (text) {
            cur.facts.push(text.slice(0, 180));
          }
          return cur;
        });
        res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: true, facts: next.facts }));
      } catch (err) {
        res.writeHead(400, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: false, error: err.message }));
      }
    });
    return true;
  }

  if (url.pathname === "/api/characters/chat" && req.method === "POST") {
    let body = "";
    req.on("data", chunk => body += chunk);
    req.on("end", async () => {
      try {
        const payload = JSON.parse(body || "{}");
        const list = loadGeneratedCharacters();
        const character = list.find(c => c.id === payload.characterId);
        if (!character) {
          res.writeHead(404, { "Content-Type": "application/json; charset=utf-8" });
          res.end(JSON.stringify({ ok: false, error: "Personagem não encontrado." }));
          return true;
        }
        const msg = String(payload.message || "").trim() || "Oi, quem é você? Como sobreviveu até aqui?";
        const storedMem = getCharacterMemory(character.id);
        const history = storedMem.history.length > 0
          ? storedMem.history.slice(-12)
          : (Array.isArray(payload.history) ? payload.history.slice(-12) : []);
        const facts = storedMem.facts || [];
        const trustInfo = getTrustLevelInfo(payload.trust !== undefined ? payload.trust : character.trust);
        const friendshipInfo = getFriendshipLevelInfo(payload.friendship !== undefined ? payload.friendship : character.friendship);
        const romanceInfo = getRomanceLevelInfo(payload.romance !== undefined ? payload.romance : character.romance, character.age);
        const charWithStats = { ...character, trust: trustInfo.score, friendship: friendshipInfo.score, romance: romanceInfo.score };
        const ctx = {
          communicationMode: payload.radioEffect === true || payload.mode === "RADIO" ? "RADIO" : "FACE_TO_FACE",
          selectedLanguage: String(character.lang || "pt-br").toLowerCase().startsWith("en") ? "EN" : (String(character.lang || "pt-br").toLowerCase().startsWith("es") ? "ES" : "PT"),
          stage: "FREE_ROAM",
          psychology: {
            ...(character.psychology || {}),
            stress: 28,
            morale: 68,
            fear: 22,
            energy: 80,
            stance: "OPINIONATED_ALLY",
            stanceReason: "Tem personalidade própria e reage conforme seu backstory."
          }
        };
        addLog("PZ", `[SIMULAÇÃO] Para "${character.fullname}" [Conf ${trustInfo.score.toFixed(2)} ${trustInfo.enumName} | Amiz ${friendshipInfo.score.toFixed(2)} ${friendshipInfo.enumName}]: "${msg}"`);
        const tLlmStart = Date.now();
        const runtimeWorldCtx = getRuntimeWorldContextForNpc(character.id);
        const aiRes = await generateCharacterChatReply(config, charWithStats, msg, history, facts, runtimeWorldCtx);
        const llmMs = Date.now() - tLlmStart;
        const deltas = aiRes.deltas || { trustDelta: 0, friendshipDelta: 0, romanceDelta: 0 };
        const newTrustInfo = getTrustLevelInfo(trustInfo.score + (deltas.trustDelta || 0));
        const newFriendshipInfo = getFriendshipLevelInfo(friendshipInfo.score + (deltas.friendshipDelta || 0));
        const newRomanceInfo = getRomanceLevelInfo(romanceInfo.score + (deltas.romanceDelta || 0), character.age);
        const nextNickname = aiRes.nickname ? Character.sanitizeNickname(aiRes.nickname) : "";
        const nicknameChanged = Boolean(nextNickname && nextNickname !== (character.nickname || ""));
        if (deltas.trustDelta || deltas.friendshipDelta || deltas.romanceDelta || nicknameChanged) {
          character.trust = newTrustInfo.score;
          character.friendship = newFriendshipInfo.score;
          character.romance = newRomanceInfo.score;
          if (nicknameChanged) {
            character.nickname = nextNickname;
            addLog("IA", `[APELIDO ${character.fullname} -> "${character.nickname}"]`);
          }
          saveGeneratedCharacters(list);
          if (deltas.trustDelta || deltas.friendshipDelta || deltas.romanceDelta) {
            addLog("IA", `[STATUS ${character.fullname}] Conf ${deltas.trustDelta >= 0 ? "+" : ""}${deltas.trustDelta.toFixed(2)} -> ${newTrustInfo.score.toFixed(2)} | Amiz ${deltas.friendshipDelta >= 0 ? "+" : ""}${deltas.friendshipDelta.toFixed(2)} -> ${newFriendshipInfo.score.toFixed(2)} | Rom ${deltas.romanceDelta >= 0 ? "+" : ""}${deltas.romanceDelta.toFixed(2)} -> ${newRomanceInfo.score.toFixed(2)}`);
          }
        }
        addLog("IA", `[${character.fullname}] (${(llmMs / 1000).toFixed(2)}s): "${aiRes.reply}"`);
        let voiceRes = null;
        let ttsMs = 0;
        if (payload.speak !== false) {
          const tTtsStart = Date.now();
          voiceRes = await speakElenaReply(config, aiRes.reply, ctx, addLog, {
            kokoroVoice: character.kokoroVoice,
            kokoroLang: character.lang || "pt-br",
            pitchFactor: character.pitchFactor,
            kokoroSpeed: character.speed || 1.0
          }, character);
          ttsMs = Date.now() - tTtsStart;
          addLog("VOZ", `Síntese TTS (${character.fullname}): ${(ttsMs / 1000).toFixed(2)}s`);
        }
        const newFacts = extractQuickFacts(msg, facts);
        const savedMem = updateCharacterMemory(character.id, (cur) => {
          cur.history.push({ role: "user", text: msg, ts: new Date().toISOString() });
          cur.history.push({ role: "model", text: aiRes.reply, ts: new Date().toISOString(), deltas });
          for (const nf of newFacts) cur.facts.push(nf);
          return cur;
        });
        res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({
          ok: true,
          reply: aiRes.reply,
          nickname: character.nickname || "",
          action: aiRes.action,
          actionArgs: aiRes.actionArgs || {},
          actionValidationError: aiRes.actionValidationError || null,
          trustLevel: newTrustInfo,
          friendshipLevel: newFriendshipInfo,
          romanceLevel: newRomanceInfo,
          deltas,
          stats: { trust: newTrustInfo.score, friendship: newFriendshipInfo.score, romance: newRomanceInfo.score },
          promptSent: aiRes.promptSent || "",
          memory: { history: savedMem.history, facts: savedMem.facts },
          voice: voiceRes,
          timings: { llmMs, ttsMs }
        }));
      } catch (err) {
        addLog("ERRO", `Erro no chat do personagem: ${err.message}`);
        res.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: false, error: err.message }));
      }
    });
    return true;
  }

  if (url.pathname === "/api/characters/delete" && req.method === "POST") {
    let body = "";
    req.on("data", chunk => body += chunk);
    req.on("end", () => {
      try {
        const payload = JSON.parse(body || "{}");
        const list = loadGeneratedCharacters().filter(c => c.id !== payload.characterId);
        saveGeneratedCharacters(list);
        res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: true, characters: list }));
      } catch (err) {
        res.writeHead(400, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: false, error: err.message }));
      }
    });
    return true;
  }
  return false;
};
