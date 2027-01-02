/**
 * routes/characters.js
 * Rotas de criação, edição, confiança, chat, prévia de prompt e exclusão de NPCs.
 */

const crypto = require("crypto");
const { getTrustLevelInfo, getFriendshipLevelInfo, getRomanceLevelInfo, buildRandomCharacterPrompt, generateRandomCharacter, generateRandomPhraseForNpc, generateCharacterChatReply } = require("../ai-providers");
const { Character } = require("../domain/Character");
const { ensureNpcPairRelationship, applyPairDeltas } = require("../domain/npc-social");
const { getRelationshipEnumsCatalog } = require("../domain/relationship-enums");
const { speakElenaReply } = require("../voice-engine");
const lmGpu = require("../lmstudio-gpu");
const { getConfig, saveConfig, loadGeneratedCharacters, saveGeneratedCharacters: _saveGeneratedCharacters, normalizeJsonBackstory, getCharacterMemory, updateCharacterMemory, getGroupChatMemory, updateGroupChatMemory, mutateGroupChatMessage, addLog } = require("../config-store");
const { syncNpcRosterToIpc, getRuntimeWorldContextForNpc } = require("../ipc-bridge");
const { resolveCharacterLlmConfig } = require("../providers/llm/character-config");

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
  if (payload.profession !== undefined) {
    const nextProf = String(payload.profession || "").trim().slice(0, 80);
    if (!nextProf) {
      return { error: "A profissão do personagem não pode ficar em branco." };
    }
    character.profession = nextProf;
    applied.profession = nextProf;
  }
  if (payload.professionId !== undefined) {
    const nextProfId = String(payload.professionId || "").trim().slice(0, 80);
    if (nextProfId) {
      character.professionId = nextProfId;
      applied.professionId = nextProfId;
    } else {
      delete character.professionId;
    }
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
      if (parsedBackstoryJson.profession && applied.profession === undefined) {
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

function extractQuickFacts(userMsg, existingFacts = [], speakerLabel = "A pessoa em contato") {
  const txt = String(userMsg || "").trim();
  if (!txt) return [];
  const lower = txt.toLowerCase();
  const found = [];
  const actor = String(speakerLabel || "A pessoa em contato").trim() || "A pessoa em contato";

  const nameMatch = txt.match(/(?:meu nome [eé]|me chamo|pode me chamar de|eu sou (?:o|a)?)\s+([A-ZÀ-Ú][a-zà-ú]{1,20}(?:\s+[A-ZÀ-Ú][a-zà-ú]{1,20})?)/i);
  if (nameMatch && nameMatch[1]) {
    const cleanName = nameMatch[1].trim();
    if (!/^(um|uma|de|do|da|aqui|agora|seu|sua)$/i.test(cleanName)) {
      found.push(`${actor} disse que se chama ${cleanName}.`);
    }
  }
  if (/\b(prometo|juro|te ajudo|vou te ajudar|pode contar comigo|vou voltar)\b/i.test(lower)) {
    found.push(`${actor} fez uma promessa: "${txt.slice(0, 90)}"`);
  }
  if (/\b(toma|te dou|trouxe|dividir|divido)\b.{0,25}\b(comida|agua|água|remedio|remédio|curativo|arma|munição|municao|gasolina)\b/i.test(lower)) {
    found.push(`${actor} ofereceu/dividiu suprimentos: "${txt.slice(0, 90)}"`);
  }
  if (/\b(vou te matar|atirar em voc[eê]|te roubar|cala a boca|idiota|babaca)\b/i.test(lower)) {
    found.push(`${actor} foi hostil/ameaçador(a): "${txt.slice(0, 90)}"`);
  }
  if (/\b(amo voc[eê]|gosto de voc[eê]|me apaixonei|namora|beijar)\b/i.test(lower)) {
    found.push(`${actor} demonstrou afeto romântico: "${txt.slice(0, 90)}"`);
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
        let managedCharacterLmStudioUrl = "";
        const usesManagedCharacterLmStudio = !config.characterLlmConfigInitialized || config.characterLmstudioUrl === config.lmstudioUrl;
        if (charProvider === "lmstudio" && usesManagedCharacterLmStudio && config.lmstudioGpu && config.lmstudioGpu !== "app" && config.lmstudioGgufPath) {
          try {
            const started = await lmGpu.startOnGpu(config.lmstudioGpu, config.lmstudioGgufPath, 1235, addLog);
            if (started?.url) {
              managedCharacterLmStudioUrl = started.url;
              if (config.lmstudioUrl !== started.url) saveConfig({ lmstudioUrl: started.url });
            }
          } catch (e) {}
        }
        const charConfig = resolveCharacterLlmConfig(config, charProvider);
        if (managedCharacterLmStudioUrl) charConfig.lmstudioUrl = managedCharacterLmStudioUrl;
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
        const id = payload.id && String(payload.id).trim() ? String(payload.id).trim() : `gen_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
        const existingIdx = list.findIndex(c => c && c.id === id);
        const existing = existingIdx >= 0 ? list[existingIdx] : null;

        const name = payload.fullname !== undefined
          ? (String(payload.fullname || "").trim() || "Sobrevivente Sem Nome")
          : (existing?.fullname || "Sobrevivente Sem Nome");
        const hasIncomingDesc = payload.description !== undefined || payload.personality?.backstory !== undefined;
        const rawDesc = hasIncomingDesc
          ? String(payload.description ?? payload.personality?.backstory ?? "").trim()
          : String(existing?.personality?.backstory || "").trim();
        const parsedDesc = parseJsonObjectSafe(rawDesc);

        const rawAge = payload.age !== undefined
          ? payload.age
          : (parsedDesc?.age !== undefined ? parsedDesc.age : existing?.age);
        const age = Math.max(5, Math.min(90, Math.round(Number(rawAge) || 30)));

        const rawGender = payload.gender !== undefined
          ? payload.gender
          : (parsedDesc?.gender !== undefined ? parsedDesc.gender : existing?.gender);
        const gender = String(rawGender || "").toLowerCase().startsWith("f") ? "female" : "male";

        const rawProfession = payload.profession !== undefined
          ? payload.profession
          : (parsedDesc?.profession !== undefined ? parsedDesc.profession : existing?.profession);
        const profession = String(rawProfession || "Sobrevivente").trim();

        const trait = String(
          parsedDesc?.trait
          || parsedDesc?.personality?.trait
          || payload.personality?.trait
          || existing?.personality?.trait
          || ""
        ).trim() || "Sobrevivente pragmático";
        const values = String(
          parsedDesc?.values
          || parsedDesc?.psychology?.values
          || payload.psychology?.values
          || existing?.psychology?.values
          || ""
        ).trim() || "Valoriza lealdade e sobrevivência.";

        const spawnLocation = payload.spawnLocation !== undefined
          ? payload.spawnLocation
          : (existing?.spawnLocation ?? null);
        const desc = parsedDesc
          ? normalizeJsonBackstory(rawDesc, {
              fullname: name,
              gender,
              age,
              profession,
              spawnLocation,
              personality: { trait },
              psychology: { values }
            })
          : (rawDesc || "Sobrevivente criado no editor.");

        const existingNick = existing ? Character.sanitizeNickname(existing.nickname) : "";
        const nextNick = payload.nickname !== undefined ? Character.sanitizeNickname(payload.nickname) : existingNick;

        const characterObj = Character.create({
          id,
          uuid: payload.uuid || existing?.uuid,
          fullname: name,
          nickname: nextNick,
          age,
          gender,
          profession,
          professionId: payload.professionId !== undefined ? payload.professionId : existing?.professionId,
          traits: payload.traits !== undefined ? payload.traits : existing?.traits,
          skills: payload.skills !== undefined ? payload.skills : existing?.skills,
          visual: payload.visual !== undefined ? payload.visual : existing?.visual,
          startingInventory: payload.startingInventory !== undefined ? payload.startingInventory : existing?.startingInventory,
          personality: {
            trait,
            backstory: desc
          },
          psychology: {
            values
          },
          spawnLocation,
          relationships: payload.relationships !== undefined
            ? payload.relationships
            : (Array.isArray(existing?.relationships) ? existing.relationships : []),
          npcSocial: payload.npcSocial !== undefined
            ? payload.npcSocial
            : (existing?.npcSocial && typeof existing.npcSocial === "object" ? existing.npcSocial : {}),
          voice: payload.voice !== undefined
            ? payload.voice
            : (payload.kokoroVoice !== undefined
              ? payload.kokoroVoice
              : (existing?.voice || existing?.kokoroVoice || (gender === "female" ? "pf_dora" : "pm_alex"))),
          pitchFactor: payload.pitchFactor !== undefined ? payload.pitchFactor : existing?.pitchFactor,
          speed: payload.speed !== undefined ? payload.speed : existing?.speed,
          lang: payload.lang !== undefined ? payload.lang : existing?.lang,
          mode: payload.mode !== undefined ? payload.mode : (existing?.mode || "FACE_TO_FACE"),
          greeting: payload.greeting !== undefined ? payload.greeting : (existing?.greeting || ""),
          needs: payload.needs !== undefined ? payload.needs : existing?.needs,
          trust: payload.trust !== undefined ? payload.trust : existing?.trust,
          friendship: payload.friendship !== undefined ? payload.friendship : existing?.friendship,
          romance: payload.romance !== undefined ? payload.romance : existing?.romance,
          state: payload.state !== undefined ? payload.state : existing?.state,
          frequency: payload.frequency !== undefined ? payload.frequency : existing?.frequency,
          createdAt: payload.createdAt || existing?.createdAt || new Date().toISOString()
        });
        const saved = characterObj.toJSON();
        if (existingIdx >= 0) list[existingIdx] = saved;
        else list.unshift(saved);
        const bounded = list.slice(0, 100);
        saveGeneratedCharacters(bounded);
        addLog("IA", `NPC salvo na lista: ${saved.fullname} (${saved.kokoroVoice}, pitch ${saved.pitchFactor}x)`);
        res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: true, character: saved, characters: bounded }));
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
        if (payload.voice !== undefined) {
          const nextVoice = String(payload.voice || "pf_dora").trim().slice(0, 80);
          character.voice = nextVoice;
          character.kokoroVoice = nextVoice;
        }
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
        let managedCharacterLmStudioUrl = "";
        const usesManagedCharacterLmStudio = !config.characterLlmConfigInitialized || config.characterLmstudioUrl === config.lmstudioUrl;
        if (charProvider === "lmstudio" && usesManagedCharacterLmStudio && config.lmstudioGpu && config.lmstudioGpu !== "app" && config.lmstudioGgufPath) {
          try {
            const started = await lmGpu.startOnGpu(config.lmstudioGpu, config.lmstudioGgufPath, 1235, addLog);
            if (started?.url) {
              managedCharacterLmStudioUrl = started.url;
              if (config.lmstudioUrl !== started.url) saveConfig({ lmstudioUrl: started.url });
            }
          } catch (e) {}
        }
        const charConfig = resolveCharacterLlmConfig(config, charProvider);
        if (managedCharacterLmStudioUrl) charConfig.lmstudioUrl = managedCharacterLmStudioUrl;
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
    const isGroup = url.searchParams.get("group") === "1" || url.searchParams.get("scope") === "group";
    if (!characterId && !isGroup) {
      res.writeHead(400, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ ok: false, error: "characterId obrigatório." }));
      return true;
    }
    if (isGroup) {
      const groupMem = getGroupChatMemory();
      const charMem = characterId ? getCharacterMemory(characterId) : { facts: [] };
      const mergedFacts = [...new Set([...(groupMem.facts || []), ...(charMem.facts || [])])];
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ ok: true, scope: "group", characterId, history: groupMem.history, facts: mergedFacts, updatedAt: groupMem.updatedAt }));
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
        const isGroup = payload.scope === "group";
        if (isGroup) {
          updateGroupChatMemory(() => ({ history: [], facts: [] }));
          for (const c of loadGeneratedCharacters()) {
            if (c?.id) updateCharacterMemory(c.id, () => ({ history: [], facts: [] }));
          }
          addLog("IA", "Memória e histórico unificado do grupo limpos.");
        } else {
          updateCharacterMemory(characterId, () => ({ history: [], facts: [] }));
          addLog("IA", `Memória e histórico de conversa limpos para [${characterId}].`);
        }
        res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: true, history: [], facts: [] }));
      } catch (err) {
        res.writeHead(400, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: false, error: err.message }));
      }
    });
    return true;
  }

  if (url.pathname === "/api/characters/memory/message" && req.method === "POST") {
    let body = "";
    req.on("data", chunk => body += chunk);
    req.on("end", () => {
      try {
        const payload = body.trim() ? JSON.parse(body) : {};
        const result = mutateGroupChatMessage(payload);
        if (!result.ok) {
          res.writeHead(result.status || 400, { "Content-Type": "application/json; charset=utf-8" });
          res.end(JSON.stringify({ ok: false, error: result.error }));
          return true;
        }
        const actionLog = result.action === "edit"
          ? `Mensagem editada no histórico unificado${result.deletedCount ? ` (${result.deletedCount} posterior(es) removida(s))` : ""}.`
          : (result.action === "delete"
            ? "Mensagem removida do histórico unificado."
            : `Histórico truncado a partir da mensagem (${result.deletedCount} removida(s)).`);
        addLog("IA", actionLog);
        res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify(result));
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
        const senderCharacterId = String(payload.senderCharacterId || "").trim();
        const senderUuid = String(payload.senderUuid || "").trim();
        const wantsNpcSender = payload.senderType === "npc" || Boolean(senderCharacterId || senderUuid);
        let senderChar = null;
        if (wantsNpcSender) {
          senderChar = list.find(c =>
            (senderCharacterId && c.id === senderCharacterId)
            || (senderUuid && String(c.uuid || "").toLowerCase() === senderUuid.toLowerCase())
          ) || null;
          if (!senderChar) {
            res.writeHead(404, { "Content-Type": "application/json; charset=utf-8" });
            res.end(JSON.stringify({ ok: false, error: "NPC remetente não encontrado." }));
            return true;
          }
          if (senderChar.id === character.id) {
            res.writeHead(400, { "Content-Type": "application/json; charset=utf-8" });
            res.end(JSON.stringify({ ok: false, error: "Um NPC não pode enviar mensagem para si mesmo." }));
            return true;
          }
        }

        const isNpcSender = Boolean(senderChar);
        const msg = String(payload.message || "").trim() || "Oi, quem é você? Como sobreviveu até aqui?";
        const sttMs = Math.max(0, Math.round(Number(payload.sttMs) || 0));
        const storedMem = getCharacterMemory(character.id);
        const groupMem = getGroupChatMemory();
        const combinedFacts = [...new Set([...(groupMem.facts || []), ...(storedMem.facts || [])])];

        // Histórico unificado de todo o grupo enviado para a LLM lembrar de tudo que todos conversaram
        const hasManagedGroupHistory = Boolean(groupMem.updatedAt);
        let history = (hasManagedGroupHistory || (Array.isArray(groupMem.history) && groupMem.history.length > 0))
          ? (Array.isArray(groupMem.history) ? groupMem.history.slice(-24) : [])
          : (storedMem.history.length > 0
            ? storedMem.history.slice(-24)
            : (Array.isArray(payload.history) ? payload.history.slice(-24) : []));

        let basePair = null;
        if (isNpcSender) {
          basePair = ensureNpcPairRelationship(character, senderChar);
          if (!hasManagedGroupHistory && history.length === 0 && Array.isArray(basePair.a.history) && basePair.a.history.length > 0) {
            const pairTurns = [];
            for (const conv of basePair.a.history.slice(-3)) {
              for (const t of (Array.isArray(conv?.turns) ? conv.turns : [])) {
                pairTurns.push({
                  role: t.speakerUuid === character.uuid ? "model" : "user",
                  authorType: "npc",
                  authorId: t.speakerUuid === character.uuid ? character.id : senderChar.id,
                  authorName: t.speakerUuid === character.uuid ? character.fullname : senderChar.fullname,
                  targetName: t.speakerUuid === character.uuid ? senderChar.fullname : character.fullname,
                  text: t.text
                });
              }
            }
            history = pairTurns.slice(-24);
          }
        }

        const minParticipantAge = isNpcSender
          ? Math.min(Number(character.age) || 30, Number(senderChar.age) || 30)
          : Number(character.age) || 30;
        const rawTrust = payload.trust !== undefined ? payload.trust : (isNpcSender ? basePair.trust : character.trust);
        const rawFriend = payload.friendship !== undefined ? payload.friendship : (isNpcSender ? basePair.friendship : character.friendship);
        const rawRom = payload.romance !== undefined ? payload.romance : (isNpcSender ? basePair.romance : character.romance);
        const trustInfo = getTrustLevelInfo(rawTrust);
        const friendshipInfo = getFriendshipLevelInfo(rawFriend);
        const romanceInfo = getRomanceLevelInfo(rawRom, minParticipantAge);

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
        const senderLabel = isNpcSender ? senderChar.fullname : "Jogador";
        addLog("PZ", `[SIMULAÇÃO] ${senderLabel} -> "${character.fullname}" [Conf ${trustInfo.score.toFixed(2)} ${trustInfo.enumName} | Amiz ${friendshipInfo.score.toFixed(2)} ${friendshipInfo.enumName}]: "${msg}"`);
        const tLlmStart = Date.now();
        const runtimeWorldCtx = getRuntimeWorldContextForNpc(character.id);
        const replyOptions = isNpcSender
          ? {
            sender: {
              type: "npc",
              id: senderChar.id,
              uuid: senderChar.uuid,
              fullname: senderChar.fullname,
              nickname: senderChar.nickname || "",
              age: senderChar.age,
              profession: senderChar.profession,
              trait: senderChar.personality?.trait || ""
            }
          }
          : {};
        const aiRes = await generateCharacterChatReply(config, charWithStats, msg, history, combinedFacts, runtimeWorldCtx, replyOptions);
        const llmMs = Date.now() - tLlmStart;
        const deltas = aiRes.deltas || { trustDelta: 0, friendshipDelta: 0, romanceDelta: 0 };
        const newTrustInfo = getTrustLevelInfo(trustInfo.score + (deltas.trustDelta || 0));
        const newFriendshipInfo = getFriendshipLevelInfo(friendshipInfo.score + (deltas.friendshipDelta || 0));
        const newRomanceInfo = getRomanceLevelInfo(romanceInfo.score + (deltas.romanceDelta || 0), minParticipantAge);
        const nextNickname = aiRes.nickname ? Character.sanitizeNickname(aiRes.nickname) : "";
        const nicknameChanged = Boolean(nextNickname && nextNickname !== (character.nickname || ""));

        if (isNpcSender) {
          for (const rel of [basePair.a, basePair.b]) {
            rel.trust = trustInfo.score;
            rel.friendship = friendshipInfo.score;
            rel.romance = romanceInfo.score;
          }
          const updatedPair = applyPairDeltas(character, senderChar, deltas);
          const nowIso = new Date().toISOString();
          const summaryItem = {
            conversationId: `chat_${Date.now()}`,
            at: nowIso,
            topic: "chat direto",
            summary: `${senderChar.fullname} falou com ${character.fullname}: "${msg.slice(0, 80)}"`,
            turns: [
              { speakerUuid: String(senderChar.uuid), text: msg.slice(0, 220) },
              { speakerUuid: String(character.uuid), text: String(aiRes.reply || "").slice(0, 220) }
            ]
          };
          for (const rel of [basePair.a, basePair.b]) {
            rel.conversationCount = Math.max(0, Number(rel.conversationCount) || 0) + 1;
            rel.lastConversationAt = nowIso;
            rel.history = [...(Array.isArray(rel.history) ? rel.history : []), summaryItem].slice(-20);
          }
          if (nicknameChanged) {
            character.nickname = nextNickname;
            addLog("IA", `[APELIDO ${character.fullname} -> "${character.nickname}"]`);
          }
          saveGeneratedCharacters(list);
          if (deltas.trustDelta || deltas.friendshipDelta || deltas.romanceDelta) {
            addLog("SOCIAL", `[${senderChar.fullname} <-> ${character.fullname}] Conf ${deltas.trustDelta >= 0 ? "+" : ""}${deltas.trustDelta.toFixed(2)} -> ${updatedPair.trust.toFixed(2)} | Amiz ${deltas.friendshipDelta >= 0 ? "+" : ""}${deltas.friendshipDelta.toFixed(2)} -> ${updatedPair.friendship.toFixed(2)} | Rom ${deltas.romanceDelta >= 0 ? "+" : ""}${deltas.romanceDelta.toFixed(2)} -> ${updatedPair.romance.toFixed(2)}`);
          }
        } else if (deltas.trustDelta || deltas.friendshipDelta || deltas.romanceDelta || nicknameChanged) {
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
          const effectiveLang = String(config?.ttsLanguage || character.lang || "pt-br").toLowerCase();
          voiceRes = await speakElenaReply(config, aiRes.reply, {
            ...ctx,
            selectedLanguage: effectiveLang.startsWith("en") ? "EN" : (effectiveLang.startsWith("es") ? "ES" : "PT")
          }, addLog, {
            voice: character.voice || character.kokoroVoice,
            language: effectiveLang,
            pitchFactor: character.pitchFactor,
            speed: character.speed || 1.0
          }, character);
          ttsMs = Date.now() - tTtsStart;
          addLog("VOZ", `Síntese TTS (${character.fullname}): ${(ttsMs / 1000).toFixed(2)}s`);
        }

        const totalMs = sttMs + llmMs + ttsMs;
        const timings = { sttMs, llmMs, ttsMs, totalMs };
        const newFacts = extractQuickFacts(msg, combinedFacts, senderLabel);
        const nowIso = new Date().toISOString();
        const senderMeta = isNpcSender
          ? { senderType: "npc", senderId: senderChar.id, senderUuid: senderChar.uuid, senderName: senderChar.fullname }
          : { senderType: "player", senderId: "player", senderUuid: null, senderName: "Jogador (Player)" };

        const userTurnEntry = {
          msgId: crypto.randomUUID(),
          role: "user",
          text: msg,
          ts: nowIso,
          authorType: senderMeta.senderType,
          authorId: senderMeta.senderId,
          authorUuid: senderMeta.senderUuid || null,
          authorName: senderMeta.senderName,
          targetType: "npc",
          targetId: character.id,
          targetUuid: character.uuid || null,
          targetName: character.fullname,
          ...senderMeta,
          sttMs
        };
        const modelTurnEntry = {
          msgId: crypto.randomUUID(),
          role: "model",
          text: aiRes.reply,
          ts: nowIso,
          authorType: "npc",
          authorId: character.id,
          authorUuid: character.uuid || null,
          authorName: character.fullname,
          targetType: senderMeta.senderType,
          targetId: senderMeta.senderId,
          targetUuid: senderMeta.senderUuid || null,
          targetName: senderMeta.senderName,
          ...senderMeta,
          deltas,
          stats: { trust: newTrustInfo.score, friendship: newFriendshipInfo.score, romance: newRomanceInfo.score },
          timings,
          promptSent: String(aiRes.promptSent || "")
        };

        updateCharacterMemory(character.id, (cur) => {
          cur.history.push(userTurnEntry);
          cur.history.push(modelTurnEntry);
          for (const nf of newFacts) cur.facts.push(nf);
          return cur;
        });
        const savedGroupMem = updateGroupChatMemory((cur) => {
          cur.history.push(userTurnEntry);
          cur.history.push(modelTurnEntry);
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
          sender: senderMeta,
          trustLevel: newTrustInfo,
          friendshipLevel: newFriendshipInfo,
          romanceLevel: newRomanceInfo,
          deltas,
          stats: { trust: newTrustInfo.score, friendship: newFriendshipInfo.score, romance: newRomanceInfo.score },
          promptSent: aiRes.promptSent || "",
          memory: { history: savedGroupMem.history, facts: [...new Set([...(savedGroupMem.facts || []), ...newFacts])] },
          voice: voiceRes,
          timings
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
