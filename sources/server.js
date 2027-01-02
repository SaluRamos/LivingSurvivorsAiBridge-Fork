/**
 * Living Survivors AI - server.js (Build 42)
 * Ponto de entrada enxuto: serve o painel web (public/), delega rotas (routes/)
 * e inicializa o IPC com o jogo (ipc-bridge.js) e servidores TTS locais (tts-servers.js).
 */

const http = require("http");
const fs = require("fs");
const path = require("path");
const { audioIO } = require("./audio-io");
const lmGpu = require("./lmstudio-gpu");
const { getConfig, addLog, loadGeneratedCharacters } = require("./config-store");
const { getCandidateIpcDirs, isGameActive, syncRelationshipEnumsToIpc, syncNpcRosterToIpc, startIpcPolling } = require("./ipc-bridge");
const { startKokoroServerIfInstalled, startChatterboxServerIfSelected, startChatterboxMultilingualIfSelected, startNeuTtsMiniServerIfSelected, startZonos3MiniServerIfSelected } = require("./tts-servers");
const { startWhisperServerIfSelected, startCohereSttServerIfSelected } = require("./stt-server");
const { resolveStaticAssetPath } = require("./static-assets");

const handleSystemRoutes = require("./routes/system");
const handleProviderRoutes = require("./routes/providers");
const handleMapRoutes = require("./routes/map");
const handleCharacterRoutes = require("./routes/characters");
const handleAnimationViewerRoutes = require("./routes/animation-viewer");
const handleNpcSocialRoutes = require("./routes/npc-social");
const handlePzAssetsRoutes = require("./routes/pz-assets");
const handleVisionRoutes = require("./routes/vision-test");

// Proteção global anti-crash: mantém o servidor online mesmo em erros transitórios
process.on("uncaughtException", (err) => {
  addLog("ERRO", `[RECUPERADO] Exceção não tratada capturada (servidor mantido online): ${err?.message || err}`);
});
process.on("unhandledRejection", (reason) => {
  addLog("ERRO", `[RECUPERADO] Promise rejeitada capturada (servidor mantido online): ${reason?.message || reason}`);
});

const ROOT_DIR = path.join(__dirname, "..");
const PUBLIC_DIR = path.join(ROOT_DIR, "resources", "public");
const STATIC_FILES = {
  "/vision-test.js": { file: "vision-test.js", type: "application/javascript; charset=utf-8" },
  "/": { file: "index.html", type: "text/html; charset=utf-8" },
  "/index.html": { file: "index.html", type: "text/html; charset=utf-8" },
  "/styles.css": { file: "styles.css", type: "text/css; charset=utf-8" },
  "/npc-studio.css": { file: "npc-studio.css", type: "text/css; charset=utf-8" },
  "/stt-live.js": { file: "stt-live.js", type: "application/javascript; charset=utf-8" },
  "/animation-viewer.js": { file: "animation-viewer.js", type: "application/javascript; charset=utf-8" },
  "/npc-studio-3d.js": { file: "npc-studio-3d.js", type: "application/javascript; charset=utf-8" },
  "/npc-studio.js": { file: "npc-studio.js", type: "application/javascript; charset=utf-8" },
  "/api-docs.css": { file: "api-docs.css", type: "text/css; charset=utf-8" },
  "/api-docs.js": { file: "api-docs.js", type: "application/javascript; charset=utf-8" },
  "/pz-xp-multipliers.js": { file: "pz-xp-multipliers.js", type: "application/javascript; charset=utf-8" },
  "/vendor/XLoader.js": { file: "vendor/XLoader.js", type: "application/javascript; charset=utf-8" },
  "/vendor/THREE-LICENSE.txt": { file: "vendor/THREE-LICENSE.txt", type: "text/plain; charset=utf-8" },
  "/app.js": { file: "app.js", type: "application/javascript; charset=utf-8" }
};

const VENDOR_FILES = {
  "/vendor/three.js": { file: require.resolve("three/build/three.js"), type: "application/javascript; charset=utf-8" },
  "/vendor/OrbitControls.js": { file: require.resolve("three/examples/js/controls/OrbitControls.js"), type: "application/javascript; charset=utf-8" }
};

const routeHandlers = [
  handleVisionRoutes,
  handleSystemRoutes,
  handleProviderRoutes,
  handleMapRoutes,
  handleCharacterRoutes,
  handleAnimationViewerRoutes,
  handleNpcSocialRoutes,
  handlePzAssetsRoutes
];

const server = http.createServer(async (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");

  if (req.method === "OPTIONS") {
    res.writeHead(204);
    res.end();
    return;
  }

  const url = new URL(req.url, `http://${req.headers.host}`);

  try {
    for (const handle of routeHandlers) {
      if (await handle(req, res, url)) return;
    }
  } catch (err) {
    addLog("ERRO", `Erro interno na rota ${req.method} ${url.pathname}: ${err?.message || err}`);
    if (!res.headersSent) {
      res.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ ok: false, error: err?.message || "Erro interno no servidor." }));
    }
    return;
  }

  const asset = STATIC_FILES[url.pathname] || VENDOR_FILES[url.pathname];
  if (asset && req.method === "GET") {
    const filePath = resolveStaticAssetPath(PUBLIC_DIR, asset.file);
    if (fs.existsSync(filePath)) {
      res.writeHead(200, { "Content-Type": asset.type });
      res.end(fs.readFileSync(filePath));
      return;
    }
  }

  res.writeHead(404);
  res.end("Not Found");
});

const config = getConfig();
const PORT = config.port || 3000;

server.on("error", (err) => {
  if (err && err.code === "EADDRINUSE") {
    addLog("AVISO", `Porta ${PORT} já está em uso! Outra janela do Bridge Server provavelmente já está rodando em http://localhost:${PORT}.`);
  } else {
    addLog("ERRO", `Erro no servidor HTTP: ${err?.message || err}`);
  }
});

server.listen(PORT, async () => {
  const watched = getCandidateIpcDirs(true);
  addLog("CONFIG", `Servidor intermediario Living Survivors iniciado na porta ${PORT}!`);
  addLog("CONFIG", `Painel de controle: http://localhost:${PORT}`);
  addLog("CONFIG", `Canais IPC monitorados (${watched.length}): ${watched.join(" | ")}`);

  startIpcPolling();
  try {
    const syncedEnums = syncRelationshipEnumsToIpc();
    addLog("CONFIG", `Enums de relacionamento sincronizados em ${syncedEnums} canal(is) IPC (living_relationship_enums.json).`);
  } catch (e) {}
  try {
    const synced = syncNpcRosterToIpc(loadGeneratedCharacters());
    addLog("CONFIG", `Roster de NPCs sincronizado com o jogo (${synced} NPCs em living_npc_roster.json).`);
  } catch (e) {}
  await startKokoroServerIfInstalled();
  await startChatterboxServerIfSelected();
  await startChatterboxMultilingualIfSelected();
  await startNeuTtsMiniServerIfSelected();
  await startZonos3MiniServerIfSelected();
  await startWhisperServerIfSelected();
  await startCohereSttServerIfSelected();

  const cur = getConfig();
  const usesManagedCharacterLmStudio = cur.characterProvider === "lmstudio" && (
    !cur.characterLlmConfigInitialized || cur.characterLmstudioUrl === cur.lmstudioUrl
  );
  const usesLmStudio = cur.provider === "lmstudio" || usesManagedCharacterLmStudio;
  if (usesLmStudio && cur.lmstudioGpu && cur.lmstudioGpu !== "app" && cur.lmstudioGgufPath) {
    lmGpu.startOnGpu(cur.lmstudioGpu, cur.lmstudioGgufPath, 1235, addLog).catch((e) => {
      addLog("AVISO", `GPU dedicada (${cur.lmstudioGpu}) não iniciou automaticamente: ${e.message}`);
    });
  }

  try {
    const st = await audioIO.getStatus();
    addLog("VOZ", `Motor de Voz e Rádio pronto! Microfones detectados no Windows: ${st.micDevices} (${st.micSummary || "Padrão"})`);
  } catch (e) {
    addLog("AVISO", `Áudio inicializado em modo contingência: ${e.message}`);
  }
});
