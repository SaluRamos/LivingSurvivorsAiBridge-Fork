(function () {
  const API = "/api/animation-viewer";
  const GROUP_LABELS = {
    Bob: "Humano",
    Kate: "Humano",
    Zombie: "Zumbi",
    Chicken: "Galinha",
    Cow: "Bovino",
    Deer: "Cervo",
    DeerDead: "Cervo morto",
    Mannequin_Scarecrow: "Manequim espantalho",
    Mannequin_Skeleton: "Manequim esqueleto",
    Mouse: "Camundongo",
    Pig: "Porco",
    Rabbit: "Coelho",
    Raccoon: "Guaxinim",
    Rat: "Rato",
    Sheep: "Ovelha",
    Turkey: "Peru",
    Turkey_Poult: "Peru jovem"
  };
  const state = {
    catalog: [],
    catalogReady: false,
    catalogLoading: false,
    renderer: null,
    scene: null,
    camera: null,
    controls: null,
    clock: null,
    mixer: null,
    model: null,
    modelKey: "",
    action: null,
    currentAnimation: null,
    clipCache: new Map(),
    loadToken: 0,
    renderStarted: false,
    uiBound: false
  };

  function element(id) {
    return document.getElementById(id);
  }

  function setStatus(message, kind) {
    const status = element("animationViewerStatus");
    if (!status) return;
    status.textContent = message || "";
    status.className = kind ? `is-${kind}` : "";
  }

  function friendlyGroup(group) {
    return GROUP_LABELS[group] || group;
  }

  function bindUi() {
    if (state.uiBound) return;
    state.uiBound = true;
    element("animationViewerSearch")?.addEventListener("input", filterList);
    element("animationViewerGroup")?.addEventListener("change", filterList);
    element("animationViewerList")?.addEventListener("click", (event) => {
      const button = event.target.closest("button[data-animation-id]");
      if (button) playAnimation(button.dataset.animationId);
    });
    element("animationViewerGender")?.addEventListener("change", () => {
      if (state.currentAnimation?.animationMesh === "Human") {
        playAnimation(state.currentAnimation.id);
      }
    });
    element("animationViewerSpeed")?.addEventListener("input", updateSpeed);
    element("animationViewerLoop")?.addEventListener("change", updateLoopMode);
    element("animationViewerPlayback")?.addEventListener("click", togglePlayback);
    element("animationViewerReset")?.addEventListener("click", resetPose);
  }

  function initializeRenderer() {
    if (state.renderer) {
      resizeRenderer();
      return true;
    }
    const viewport = element("animationViewerViewport");
    if (!viewport || !window.THREE || !THREE.XLoader) {
      setStatus("O carregador 3D local não inicializou.", "error");
      return false;
    }
    try {
      state.scene = new THREE.Scene();
      state.camera = new THREE.PerspectiveCamera(34, 1, 0.01, 100);
      state.camera.up.set(0, 0, 1);
      state.camera.position.set(0.12, -3.4, 1.15);
      state.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" });
      state.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      state.renderer.outputEncoding = THREE.sRGBEncoding;
      state.renderer.setClearColor(0x0a111a, 0);
      state.renderer.domElement.setAttribute("aria-label", "Prévia 3D do modelo e da animação do Project Zomboid");
      viewport.insertBefore(state.renderer.domElement, element("animationViewerPlaceholder"));

      state.scene.add(new THREE.HemisphereLight(0xd7eaff, 0x263142, 1.45));
      const keyLight = new THREE.DirectionalLight(0xffedcf, 2.15);
      keyLight.position.set(3.5, -2, 5);
      state.scene.add(keyLight);
      const rimLight = new THREE.DirectionalLight(0x70b7ff, 1.0);
      rimLight.position.set(-3, 2.4, 2.4);
      state.scene.add(rimLight);

      const grid = new THREE.GridHelper(4, 24, 0x467086, 0x284353);
      grid.rotation.x = Math.PI / 2;
      grid.position.z = 0.002;
      if (Array.isArray(grid.material)) {
        grid.material.forEach((material) => { material.transparent = true; material.opacity = 0.42; material.depthWrite = false; });
      } else {
        grid.material.transparent = true;
        grid.material.opacity = 0.42;
        grid.material.depthWrite = false;
      }
      state.scene.add(grid);

      state.controls = new THREE.OrbitControls(state.camera, state.renderer.domElement);
      state.controls.enableDamping = true;
      state.controls.dampingFactor = 0.075;
      state.controls.minDistance = 0.65;
      state.controls.maxDistance = 14;
      state.controls.maxPolarAngle = Math.PI * 0.94;
      state.controls.target.set(0, 0, 0.9);
      state.controls.update();
      state.clock = new THREE.Clock();
      window.addEventListener("resize", resizeRenderer);
      if (window.ResizeObserver) {
        const observer = new ResizeObserver(resizeRenderer);
        observer.observe(viewport);
      }
      resizeRenderer();
      startRenderLoop();
      return true;
    } catch (error) {
      setStatus(`Não foi possível abrir o WebGL: ${error.message}`, "error");
      return false;
    }
  }

  function resizeRenderer() {
    if (!state.renderer || !state.camera) return;
    const viewport = element("animationViewerViewport");
    if (!viewport) return;
    const width = Math.max(1, viewport.clientWidth);
    const height = Math.max(1, viewport.clientHeight);
    state.renderer.setSize(width, height, false);
    state.camera.aspect = width / height;
    state.camera.updateProjectionMatrix();
  }

  function startRenderLoop() {
    if (state.renderStarted) return;
    state.renderStarted = true;
    const renderFrame = () => {
      if (state.mixer && state.clock) state.mixer.update(Math.min(state.clock.getDelta(), 0.1));
      if (state.controls) state.controls.update();
      if (state.renderer && state.scene && state.camera) state.renderer.render(state.scene, state.camera);
      requestAnimationFrame(renderFrame);
    };
    requestAnimationFrame(renderFrame);
  }

  async function open() {
    bindUi();
    initializeRenderer();
    if (!state.catalogReady && !state.catalogLoading) await loadCatalog();
    resizeRenderer();
  }

  async function loadCatalog() {
    state.catalogLoading = true;
    setStatus("Indexando os modelos e clips locais...", "");
    try {
      const response = await fetch(`${API}/catalog`, { cache: "no-store" });
      const data = await response.json();
      if (!response.ok || !data.ok) throw new Error(data.error || `HTTP ${response.status}`);
      state.catalog = Array.isArray(data.animations) ? data.animations : [];
      state.catalogReady = true;
      populateGroups(data.groups || {});
      renderList();
      element("animationViewerTotal").textContent = `${data.count || state.catalog.length} no total`;
      setStatus(`${state.catalog.length} clips lidos da instalação local do PZ.`, "success");
    } catch (error) {
      setStatus(error.message || "Falha ao carregar o catálogo local.", "error");
      element("animationViewerCount").textContent = "Catálogo indisponível";
      element("animationViewerList").textContent = error.message || "Não foi possível indexar os clips do PZ.";
    } finally {
      state.catalogLoading = false;
    }
  }

  function populateGroups(groupCounts) {
    const select = element("animationViewerGroup");
    if (!select) return;
    select.replaceChildren(new Option("Todos os grupos", ""));
    Object.keys(groupCounts).sort((a, b) => friendlyGroup(a).localeCompare(friendlyGroup(b), "pt-BR")).forEach((group) => {
      const option = new Option(`${friendlyGroup(group)} (${groupCounts[group]})`, group);
      select.appendChild(option);
    });
  }

  function renderList() {
    const list = element("animationViewerList");
    if (!list) return;
    const fragment = document.createDocumentFragment();
    for (const animation of state.catalog) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "animation-list-button";
      button.dataset.animationId = animation.id;
      button.dataset.animationName = animation.name.toLowerCase();
      button.dataset.animationGroup = animation.group;
      button.dataset.animationMesh = animation.animationMesh.toLowerCase();
      const title = document.createElement("span");
      title.className = "animation-list-button-name";
      title.textContent = animation.name;
      const group = document.createElement("span");
      group.className = "animation-list-button-group";
      group.textContent = animation.group === "Animações do mod"
        ? animation.group
        : `${friendlyGroup(animation.group)} · ${animation.group}`;
      button.append(title, group);
      fragment.appendChild(button);
    }
    list.replaceChildren(fragment);
    filterList();
  }

  function filterList() {
    const list = element("animationViewerList");
    if (!list) return;
    const query = String(element("animationViewerSearch")?.value || "").trim().toLowerCase();
    const group = element("animationViewerGroup")?.value || "";
    let visible = 0;
    for (const button of list.querySelectorAll("button[data-animation-id]")) {
      const matchesQuery = !query || button.dataset.animationName.includes(query) || button.dataset.animationGroup.toLowerCase().includes(query) || button.dataset.animationMesh.includes(query);
      const matchesGroup = !group || button.dataset.animationGroup === group;
      button.hidden = !(matchesQuery && matchesGroup);
      if (!button.hidden) visible++;
    }
    element("animationViewerCount").textContent = `${visible} animações exibidas`;
      list.scrollTop = 0;
  }

  function createLoader() {
    const loader = new THREE.XLoader();
    loader.resourcePath = `${API}/texture/`;
    return loader;
  }

  function loadXAsset(url) {
    return new Promise((resolve, reject) => {
      const loader = createLoader();
      loader.load([url, { putPos: true, putRot: true, putScl: true }], resolve, undefined, reject);
    });
  }

  function getModelMesh(animation) {
    if (animation.animationMesh === "Human" && element("animationViewerGender")?.value === "female") return "Skinned/FemaleBody";
    return animation.mesh;
  }

  function prepareModel(model) {
    model.skeleton.pose();
    model.updateMatrixWorld(true);
    const initialBox = new THREE.Box3().setFromObject(model);
    const initialSize = initialBox.getSize(new THREE.Vector3());
    const modelHeight = Math.max(initialSize.y, 0.01);
    model.scale.multiplyScalar(1.8 / modelHeight);
    model.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(model);
    const center = box.getCenter(new THREE.Vector3());
    model.position.x -= center.x;
    model.position.y -= center.y;
    model.position.z -= box.min.z;
    model.updateMatrixWorld(true);
    model.traverse((object) => {
      if (!object.isMesh) return;
      object.frustumCulled = false;
      object.castShadow = true;
      object.receiveShadow = true;
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      materials.filter(Boolean).forEach((material) => {
        if (material.map) material.map.encoding = THREE.sRGBEncoding;
        material.needsUpdate = true;
      });
    });
    return model;
  }

  function frameModel() {
    if (!state.controls || !state.camera) return;
    const target = new THREE.Vector3(0, 0, 0.9);
    const verticalFov = THREE.MathUtils.degToRad(state.camera.fov);
    const modelHeight = 1.8;
    const distance = modelHeight / (2 * Math.tan(verticalFov / 2)) * 1.55;
    const direction = new THREE.Vector3(0.12, -1, 0.14).normalize();
    state.controls.target.copy(target);
    state.camera.position.copy(target).addScaledVector(direction, distance);
    state.controls.update();
  }

  function disposeModel(model) {
    if (!model) return;
    model.traverse((object) => {
      if (object.geometry?.dispose) object.geometry.dispose();
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      for (const material of materials) {
        if (!material) continue;
        if (material.map) material.map.dispose();
        if (material.normalMap) material.normalMap.dispose();
        material.dispose?.();
      }
    });
    state.scene?.remove(model);
  }

  async function ensureModel(animation, token) {
    const mesh = getModelMesh(animation);
    const gender = element("animationViewerGender")?.value || "male";
    const modelKey = `${mesh}|${animation.animationMesh === "Human" ? gender : "any"}`;
    if (state.model && state.modelKey === modelKey) return state.model;
    const modelUrl = `${API}/model?mesh=${encodeURIComponent(mesh)}&gender=${encodeURIComponent(gender)}`;
    const result = await loadXAsset(modelUrl);
    if (token !== state.loadToken) return null;
    const model = result.models && result.models[0];
    if (!model || !model.skeleton || model.skeleton.bones.length === 0) {
      throw new Error(`O modelo ${mesh} não trouxe um rig animável.`);
    }
    prepareModel(model);
    disposeModel(state.model);
    state.model = model;
    state.modelKey = modelKey;
    state.scene.add(model);
    frameModel();
    element("animationViewerPlaceholder").style.display = "none";
    return model;
  }

  async function getAnimationClip(animation) {
    const preview = animation.source === "preview";
    if (!preview && state.clipCache.has(animation.id)) return state.clipCache.get(animation.id);
    const url = `${API}/clip?id=${encodeURIComponent(animation.id)}` + (preview ? `&t=${Date.now()}` : "");
    const loaded = await loadXAsset(url);
    if (!loaded.animations || loaded.animations.length === 0) throw new Error("O arquivo não contém um clip de animação.");
    const clip = loaded.animations[0];
    state.clipCache.set(animation.id, clip);
    return clip;
  }

  async function playAnimation(id) {
    const animation = state.catalog.find((item) => item.id === id);
    if (!animation) return;
    const token = ++state.loadToken;
    state.currentAnimation = animation;
    document.querySelectorAll(".animation-list-button.is-active").forEach((button) => button.classList.remove("is-active"));
    const selectedButton = element("animationViewerList")?.querySelector(`button[data-animation-id="${CSS.escape(animation.id)}"]`);
    selectedButton?.classList.add("is-active");
    element("animationViewerCurrentName").textContent = animation.name;
    element("animationViewerCurrentRig").textContent = `${friendlyGroup(animation.group)} · rig ${animation.animationMesh}`;
    element("animationViewerPlayback").disabled = true;
    element("animationViewerReset").disabled = true;
    const genderControl = element("animationViewerGender");
    genderControl.disabled = animation.animationMesh !== "Human";
    setStatus("Carregando modelo, rig e clip...", "");

    try {
      const [model, clip] = await Promise.all([ensureModel(animation, token), getAnimationClip(animation)]);
      if (token !== state.loadToken || !model) return;
      if (state.mixer) {
        state.mixer.stopAllAction();
        state.mixer.uncacheRoot(model);
      }
      model.skeleton.pose();
      model.geometry.animations = [];
      const clipLoader = createLoader();
      clipLoader.assignAnimation(model, clip);
      const threeClip = model.geometry.animations[model.geometry.animations.length - 1];
      model.geometry.animations = [];
      if (!threeClip || threeClip.tracks.length === 0) throw new Error("O clip não possui tracks compatíveis com este rig.");

      state.mixer = new THREE.AnimationMixer(model);
      state.mixer.addEventListener("finished", () => {
        const playbackButton = element("animationViewerPlayback");
        if (playbackButton) playbackButton.textContent = "Reproduzir";
      });
      state.action = state.mixer.clipAction(threeClip);
      state.action.reset();
      state.action.setLoop(element("animationViewerLoop").checked ? THREE.LoopRepeat : THREE.LoopOnce, element("animationViewerLoop").checked ? Infinity : 1);
      state.action.clampWhenFinished = true;
      state.action.timeScale = Number(element("animationViewerSpeed").value) || 1;
      state.action.play();
      state.mixer.update(0.001);
      element("animationViewerPlayback").disabled = false;
      element("animationViewerPlayback").textContent = "Pausar";
      element("animationViewerReset").disabled = false;
      setStatus(`Reproduzindo ${threeClip.duration.toFixed(2)} s · ${threeClip.tracks.length} tracks.`, "success");
    } catch (error) {
      if (token !== state.loadToken) return;
      setStatus(error.message || "Falha ao reproduzir esta animação.", "error");
      element("animationViewerPlayback").disabled = true;
      element("animationViewerReset").disabled = !state.model;
    }
  }

  function togglePlayback() {
    if (!state.action) return;
    state.action.paused = !state.action.paused;
    element("animationViewerPlayback").textContent = state.action.paused ? "Continuar" : "Pausar";
  }

  function resetPose() {
    if (!state.model) return;
    if (state.mixer) state.mixer.stopAllAction();
    state.action = null;
    state.mixer = null;
    state.model.skeleton.pose();
    state.model.updateMatrixWorld(true);
    frameModel();
    element("animationViewerPlayback").disabled = true;
    element("animationViewerPlayback").textContent = "Reproduzir";
    element("animationViewerReset").disabled = false;
    setStatus("Pose inicial restaurada.", "");
  }

  function updateSpeed() {
    const speed = Number(element("animationViewerSpeed")?.value || 1);
    element("animationViewerSpeedLabel").textContent = `${speed.toFixed(2)}×`;
    if (state.action) state.action.timeScale = speed;
  }

  function updateLoopMode() {
    if (!state.action) return;
    const repeat = element("animationViewerLoop").checked;
    state.action.setLoop(repeat ? THREE.LoopRepeat : THREE.LoopOnce, repeat ? Infinity : 1);
    state.action.clampWhenFinished = !repeat;
  }

  window.PzAnimationViewer = { open, playAnimation, resetPose };
})();
