const fs = require("fs");
const path = require("path");
const { spawn, execFile } = require("child_process");

let managedServer = null;
let managedInfo = null;

function getLmStudioRoot() {
  const home = process.env.USERPROFILE || process.env.HOME || "";
  return path.join(home, ".lmstudio");
}

function findVulkanBackend() {
  const backendsDir = path.join(getLmStudioRoot(), "extensions", "backends");
  if (!fs.existsSync(backendsDir)) return null;

  const entries = fs.readdirSync(backendsDir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && d.name.startsWith("llama.cpp-win-x86_64-vulkan-avx2-"))
    .map((d) => d.name)
    .sort()
    .reverse();

  for (const name of entries) {
    const exe = path.join(backendsDir, name, "llama-server.exe");
    if (fs.existsSync(exe)) {
      const vendorDir = path.join(backendsDir, "vendor");
      let vendorPath = "";
      if (fs.existsSync(vendorDir)) {
        const vendors = fs.readdirSync(vendorDir, { withFileTypes: true })
          .filter((d) => d.isDirectory() && d.name.includes("vulkan"))
          .map((d) => path.join(vendorDir, d.name))
          .sort()
          .reverse();
        vendorPath = vendors.join(path.delimiter);
      }
      return {
        name,
        dir: path.join(backendsDir, name),
        exe,
        envPath: vendorPath ? `${vendorPath}${path.delimiter}${process.env.PATH || ""}` : (process.env.PATH || "")
      };
    }
  }
  return null;
}

function listDevices() {
  return new Promise((resolve) => {
    const backend = findVulkanBackend();
    if (!backend) {
      resolve({ ok: false, devices: [], error: "Backend Vulkan do LM Studio não encontrado." });
      return;
    }
    execFile(backend.exe, ["--list-devices"], {
      cwd: backend.dir,
      env: { ...process.env, PATH: backend.envPath },
      timeout: 8000
    }, (err, stdout, stderr) => {
      const text = `${stdout || ""}\n${stderr || ""}`;
      const devices = [];
      for (const line of text.split(/\r?\n/)) {
        const m = line.match(/^\s*([A-Za-z0-9_]+):\s+(.+?)\s*$/);
        if (m) {
          devices.push({ id: m[1], label: m[2] });
        }
      }
      if (devices.length === 0 && err) {
        resolve({ ok: false, devices: [], error: err.message });
        return;
      }
      resolve({ ok: true, backend: backend.name, devices });
    });
  });
}

function listLocalGgufModels() {
  const modelsDir = path.join(getLmStudioRoot(), "models");
  if (!fs.existsSync(modelsDir)) return [];

  const results = [];
  function walk(dir) {
    let items = [];
    try { items = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
    for (const item of items) {
      const full = path.join(dir, item.name);
      if (item.isDirectory()) {
        walk(full);
      } else if (item.isFile() && item.name.toLowerCase().endsWith(".gguf")) {
        const lower = item.name.toLowerCase();
        if (lower.includes("mmproj") || lower.includes("embed")) continue;
        try {
          const stat = fs.statSync(full);
          results.push({
            name: path.relative(modelsDir, full).replace(/\\/g, "/"),
            path: full,
            sizeGb: Math.round((stat.size / (1024 * 1024 * 1024)) * 100) / 100
          });
        } catch (e) {}
      }
    }
  }
  walk(modelsDir);
  results.sort((a, b) => a.name.localeCompare(b.name));
  return results;
}

function stopGpuServer() {
  if (managedServer && !managedServer.killed) {
    try { managedServer.kill(); } catch (e) {}
  }
  managedServer = null;
  managedInfo = null;
}

async function startOnGpu(deviceId, modelPath, port = 1235, onLog = null) {
  const backend = findVulkanBackend();
  if (!backend) throw new Error("Backend Vulkan do LM Studio não encontrado.");
  if (!modelPath || !fs.existsSync(modelPath)) {
    throw new Error("Arquivo .gguf selecionado não encontrado no disco.");
  }

  stopGpuServer();

  const args = [
    "-m", modelPath,
    "--device", deviceId,
    "-ngl", "99",
    "-c", "4096",
    "--host", "127.0.0.1",
    "--port", String(port)
  ];

  const child = spawn(backend.exe, args, {
    cwd: backend.dir,
    env: { ...process.env, PATH: backend.envPath },
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true
  });

  managedServer = child;
  managedInfo = { deviceId, modelPath, port };

  let lastErr = "";
  child.stderr.on("data", (d) => {
    const s = String(d || "").trim();
    if (s) lastErr = s.slice(-240);
  });
  child.on("exit", (code) => {
    if (managedServer === child) {
      managedServer = null;
      managedInfo = null;
    }
    if (onLog && code && code !== 0) {
      onLog("IA", `[LM Studio GPU] processo encerrado (code=${code})`);
    }
  });

  const url = `http://127.0.0.1:${port}/v1/models`;
  const deadline = Date.now() + 30000;
  while (Date.now() < deadline) {
    if (!managedServer || child.exitCode !== null) {
      throw new Error(`Falha ao iniciar servidor na GPU ${deviceId}: ${lastErr || "processo encerrou"}`);
    }
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(1500) });
      if (res.ok) {
        if (onLog) {
          onLog("IA", `LM Studio Vulkan iniciado na GPU [${deviceId}] porta ${port} (${path.basename(modelPath)})`);
        }
        return { ok: true, url: `http://127.0.0.1:${port}`, deviceId, modelPath };
      }
    } catch (e) {}
    await new Promise((r) => setTimeout(r, 500));
  }

  stopGpuServer();
  throw new Error(`Timeout aguardando carregamento do modelo na GPU ${deviceId}.`);
}

function getManagedInfo() {
  return managedServer ? managedInfo : null;
}

module.exports = {
  listDevices,
  listLocalGgufModels,
  startOnGpu,
  stopGpuServer,
  getManagedInfo
};
