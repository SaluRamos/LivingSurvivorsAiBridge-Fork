(() => {
  const element = id => document.getElementById(id);
  const image = element("visionImage");
  const preview = element("visionPreview");
  const start = element("visionStart");
  const run = element("visionRun");
  const status = element("visionStatus");
  let dataUrl = "";
  let working = false;
  let ready = false;
  let readVersion = 0;

  function updateButtons() {
    start.disabled = working || ready;
    run.disabled = working || !dataUrl;
  }
  function showStatus(text) { status.textContent = text; }
  async function request(url, method = "GET", body) {
    const response = await fetch(url, { method, headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined });
    const result = await response.json();
    if (!response.ok || !result.ok) throw new Error(result.error || "Falha na requisição.");
    return result;
  }
  async function open() {
    try {
      const result = await request("/api/vision/status");
      ready = result.state === "ready";
      showStatus(!result.filesReady ? "Modelo ausente. Execute npm run setup:vision no Bridge." :
        ready ? "Modelo inicializado." : result.state === "starting" ? "Modelo inicializando." : "Modelo disponível para inicialização.");
    } catch (error) { showStatus(error.message); }
    updateButtons();
  }
  image.addEventListener("change", () => {
    const version = ++readVersion;
    dataUrl = "";
    preview.hidden = true;
    preview.removeAttribute("src");
    const file = image.files[0];
    if (!file) { updateButtons(); return; }
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type) || file.size > 10 * 1024 * 1024) {
      showStatus("Selecione uma imagem PNG, JPEG ou WebP de até 10 MB.");
      updateButtons();
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (version !== readVersion) return;
      dataUrl = String(reader.result);
      preview.src = dataUrl;
      preview.hidden = false;
      updateButtons();
    };
    reader.onerror = () => { if (version === readVersion) showStatus("Não foi possível ler a imagem."); };
    reader.readAsDataURL(file);
    updateButtons();
  });
  start.addEventListener("click", async () => {
    working = true;
    updateButtons();
    showStatus("Inicializando modelo...");
    try {
      await request("/api/vision/start", "POST");
      ready = true;
      showStatus("Modelo inicializado.");
    } catch (error) { showStatus(error.message); }
    finally { working = false; updateButtons(); }
  });
  run.addEventListener("click", async () => {
    working = true;
    updateButtons();
    showStatus(ready ? "Executando inferência..." : "Inicializando modelo e executando inferência...");
    element("visionAnswer").textContent = "Aguardando resposta...";
    element("visionTime").textContent = "Tempo de inferência: —";
    try {
      const result = await request("/api/vision/test", "POST", { image: dataUrl, prompt: element("visionPrompt").value });
      ready = true;
      element("visionAnswer").textContent = result.answer || "(Resposta vazia)";
      element("visionTime").textContent = "Tempo de inferência: " + (result.elapsedMs / 1000).toFixed(3) + " s";
      showStatus("Teste concluído.");
    } catch (error) {
      element("visionAnswer").textContent = error.message;
      showStatus("Falha no teste.");
      ready = false;
    } finally { working = false; updateButtons(); }
  });
  window.VisionTest = { open };
})();
