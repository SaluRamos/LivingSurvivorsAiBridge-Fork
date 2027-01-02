const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { spawn } = require("child_process");

const directory = path.join(__dirname, "..", "resources", "vision-models");
const repository = "https://huggingface.co/alisharjeell/dive-vision-0.8b-gguf/resolve/08b515f82767d32fde8d02672fb1822b109b6902";
const files = [
  ["dive-vision-0.8b-Q4_K_M.gguf", "8c5473ac40cb8e18301ec347b6fadd922fba990cfc8057bc2a7e62ae0fa75c56"],
  ["dive-vision-0.8b.mmproj-Q8_0.gguf", "833083ec46616f7ea99d37dde723c4ccfbb01912623f450ec91c9d37a7c15281"]
];

async function hashFile(file) {
  const hash = crypto.createHash("sha256");
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk);
  return hash.digest("hex");
}

async function download(name, expected) {
  const target = path.join(directory, name);
  if (fs.existsSync(target) && await hashFile(target) === expected) {
    console.log("Verificado " + name);
    return;
  }
  const partial = target + ".part";
  console.log("Baixando " + name);
  await new Promise((resolve, reject) => {
    const proc = spawn(process.platform === "win32" ? "curl.exe" : "curl",
      ["-L", "--fail", "--retry", "3", "-o", partial, repository + "/" + name], { stdio: "inherit" });
    proc.once("error", reject);
    proc.once("exit", code => code === 0 ? resolve() : reject(new Error("curl encerrou com código " + code)));
  });
  if (await hashFile(partial) !== expected) throw new Error("SHA-256 inválido para " + name);
  fs.renameSync(partial, target);
}

async function main() {
  fs.mkdirSync(directory, { recursive: true });
  for (const [name, hash] of files) await download(name, hash);
  console.log("Modelo pronto. Instale llama.cpp com suporte a qwen3_5 e multimodal e disponibilize llama-server no PATH ou em LLAMA_SERVER_PATH.");
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
