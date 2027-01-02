const fs = require("fs");
const path = require("path");
const net = require("net");
const { spawn } = require("child_process");
const { performance } = require("perf_hooks");

const MODEL_DIR = path.join(__dirname, "..", "resources", "vision-models");
const MODEL = "dive-vision-0.8b-Q4_K_M.gguf";
const PROJECTOR = "dive-vision-0.8b.mmproj-Q8_0.gguf";
let child = null;
let starting = null;
let baseUrl = null;
let mediaMarker = null;
let busy = false;

function modelFilesPresent() {
  return [MODEL, PROJECTOR].every(name => fs.existsSync(path.join(MODEL_DIR, name)));
}

function getStatus() {
  return { ok: true, model: "Dive-Vision 0.8B Q4_K_M", filesReady: modelFilesPresent(),
    state: starting ? "starting" : baseUrl ? "ready" : "stopped", busy };
}

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const port = server.address().port;
      server.close(error => error ? reject(error) : resolve(port));
    });
  });
}

async function launch() {
  if (!modelFilesPresent()) throw new Error("Arquivos do modelo ausentes. Execute npm run setup:vision na raiz do Bridge.");
  const port = await freePort();
  const url = `http://127.0.0.1:${port}`;
  const args = ["-m", path.join(MODEL_DIR, MODEL), "--mmproj", path.join(MODEL_DIR, PROJECTOR),
    "--image-min-tokens", "64", "--image-max-tokens", "768", "--host", "127.0.0.1", "--port", String(port),
    "--ctx-size", "6144", "--parallel", "1", "-ngl", "99", "--no-webui"];
  const proc = spawn(process.env.LLAMA_SERVER_PATH || "llama-server", args, { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
  child = proc;
  let diagnostic = "";
  let failure = null;
  const capture = data => { diagnostic = (diagnostic + String(data)).slice(-4000); };
  proc.stdout.on("data", capture);
  proc.stderr.on("data", capture);
  proc.on("error", error => { failure = error; });
  proc.on("exit", (code, signal) => {
    failure = new Error(`llama-server encerrou (code=${code}, signal=${signal}). ${diagnostic}`);
    if (child === proc) { child = null; baseUrl = null; mediaMarker = null; }
  });
  const deadline = Date.now() + 180000;
  try {
    while (Date.now() < deadline) {
      if (failure) throw failure;
      let response;
      try {
        response = await fetch(`${url}/health`, { signal: AbortSignal.timeout(1500) });
      } catch (_) {}
      if (response?.ok && !failure) {
        const propsResponse = await fetch(url + "/props", { signal: AbortSignal.timeout(3000) });
        const props = await propsResponse.json();
        if (propsResponse.ok && props.modalities?.vision && typeof props.media_marker === "string" && props.media_marker && !failure) {
          mediaMarker = props.media_marker;
          baseUrl = url;
          return url;
        }
        throw new Error("Servidor sem suporte multimodal ou marcador visual. Atualize o llama.cpp.");
      }
      await new Promise(resolve => setTimeout(resolve, 300));
    }
    throw new Error(`Tempo esgotado ao carregar llama-server. ${diagnostic}`);
  } catch (error) {
    if (child === proc) { child = null; baseUrl = null; mediaMarker = null; }
    try { proc.kill(); } catch (_) {}
    throw error;
  }
}

async function ensureReady() {
  if (baseUrl) return baseUrl;
  if (!starting) starting = launch().finally(() => { starting = null; });
  return starting;
}

function validateInput(data) {
  const match = typeof data?.image === "string" && data.image.match(/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/);
  if (!match || match[2].length > 13981016 || match[2].length % 4 !== 0) throw new Error("Envie uma imagem PNG, JPEG ou WebP de até 10 MB.");
  const bytes = Buffer.from(match[2], "base64");
  const valid = match[1] === "png" ? bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10])) :
    match[1] === "jpeg" ? bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255 :
      bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP";
  if (!valid || bytes.length > 10 * 1024 * 1024) throw new Error("Formato de imagem inválido ou tamanho acima de 10 MB.");
  const prompt = String(data.prompt || "Descreva os elementos visíveis da imagem.").trim();
  if (!prompt || prompt.length > 4000) throw new Error("A pergunta deve ter de 1 a 4000 caracteres.");
  return { image: match[2], prompt };
}

async function runVisionTest(data) {
  const input = validateInput(data);
  if (busy) { const error = new Error("Já existe uma inferência em andamento."); error.status = 409; throw error; }
  busy = true;
  try {
    const url = await ensureReady();
    const system = "You are BUA Dive's fast local visual observer. Describe the live desktop screen in ONE concise factual line (<=35 words, no markdown, no reasoning): VIEW: <active page/app/view> | VISIBLE: <key visual controls, overlays, modals, canvases, or badges> | STATE: <ready|loading|popup|blocked>.";
    const prompt = "<|im_start|>system\n" + system + "<|im_end|>\n<|im_start|>user\n" +
      mediaMarker + "\nWIN: \"Imagem enviada\"\nGOAL: " + JSON.stringify(input.prompt) +
      "<|im_end|>\n<|im_start|>assistant\n<think>\n\n</think>\n";
    const body = JSON.stringify({ prompt: { prompt_string: prompt, multimodal_data: [input.image] },
      n_predict: 64, temperature: 0, cache_prompt: false, stop: ["<|im_end|>", "\n\n"] });
    const start = performance.now();
    const response = await fetch(`${url}/completion`, { method: "POST", headers: { "Content-Type": "application/json" }, body, signal: AbortSignal.timeout(180000) });
    const result = await response.json();
    const elapsedMs = performance.now() - start;
    if (!response.ok) throw new Error(result.error?.message || `llama-server retornou HTTP ${response.status}.`);
    const answer = result.content;
    if (typeof answer !== "string") throw new Error("Resposta de inferência inválida.");
    return { ok: true, answer: answer.trim(), elapsedMs, model: "Dive-Vision 0.8B Q4_K_M" };
  } finally { busy = false; }
}

process.once("exit", () => { try { child?.kill(); } catch (_) {} });
module.exports = { getStatus, ensureReady, validateInput, runVisionTest };
