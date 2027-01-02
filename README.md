# Living Survivors AI — Bridge Server (Fork)

Servidor intermediário local em **Node.js** que conecta o mod [**Living Survivors AI (Fork)**](https://github.com/SaluRamos/LivingSurvivorsAi) (**Project Zomboid Build 42**) a modelos de linguagem (**LLMs** locais ou em nuvem), transcrição de voz (**STT**), síntese de voz neural (**TTS**), criação de personagens em **3D** e indexação real do mapa do jogo.

- **Repositório do Bridge:** [`SaluRamos/LivingSurvivorsAiBridge-Fork`](https://github.com/SaluRamos/LivingSurvivorsAiBridge-Fork)
- **Repositório do Mod (Build 42):** [`SaluRamos/LivingSurvivorsAi`](https://github.com/SaluRamos/LivingSurvivorsAi)

---

## Principais Funcionalidades

### 1. Painel Web de Controle (`http://localhost:3000`)
- **Console em tempo real:** exibe logs de IPC, LLM, TTS, STT e status de conexão com o Project Zomboid, com botão para copiar o histórico e reiniciar o servidor.
- **Configurações:** seleção independente de LLM para **Conversa** e para **Geração de Personagens**, escolha do motor **TTS**, idioma de voz, motor **STT** e modo de supressão de ruído.
- **NPC's (Estúdio 3D em 4 etapas):** criação manual ou assistida por IA com prévia 3D em Three.js, personalização de aparência (pele, cabelo, barba e roupas do catálogo Build 42), 35 habilidades/perks, voz e posicionamento em ruas e residências reais de Knox County.
- **Transcriber:** teste em tempo real do microfone e do motor STT com medidor de nível, comparação de áudio com e sem supressão de ruído e área editável de transcrição.
- **Testar TTS:** reprodução de frases de validação (pontuação/números, dicção/fonética e conversação) usando o motor, idioma e voz selecionados.
- **Vision Test:** teste local de visão computacional com `Dive-Vision 0.8B` (via `llama-server`).
- **Animações 3D:** visualizador DirectX (`.x`) dos rigs e clips de animação da instalação local do Project Zomboid.
- **Documentação API:** referência interativa dos endpoints HTTP do Bridge e dos arquivos IPC (`living_*.json`).

### 2. Provedores de LLM (Locais e em Nuvem)
- **Locais:**
  - **LM Studio** (`http://127.0.0.1:1234`), com suporte a seleção dedicada de **GPU** e arquivo `.gguf` (`llama-server` na porta `1235`).
  - **Ollama** (`http://127.0.0.1:11434`).
- **Nuvem:** **Google Gemini**, **Groq Cloud** e **OpenAI**.
- **Modo estrito (sem fallback silencioso):** falhas no provedor selecionado retornam erro explícito nos logs e na API, sem alternar silenciosamente para outro provedor.
- **Provedor separado para criação:** é possível usar uma LLM rápida/econômica para gerar fichas de sobreviventes e outra para os diálogos em partida.

### 3. Sistema de Relacionamento, Memória e Ações Validadas
- **Três status independentes:** **Confiança** (20 níveis, corte `>= 0.55` para obedecer ordens), **Amizade** (20 níveis) e **Romance** (10 níveis, bloqueado e oculto em `0.00` para personagens com `age < 18`), com deltas da LLM limitados a `[-0.10, +0.10]` por turno.
- **Memória persistente:** histórico recente (até 40 mensagens) e fatos de longo prazo (até 20 fatos) salvos em `resources/character-memories.json`.
- **Ações de jogo seguras:** catálogo validado pelo Bridge (`FOLLOW`, `CUT_TREES`, `GATHER`, `LOOT_HOUSE`, `FISH`, `EAT`, `DRINK`, `TREAT_INJURIES`, `IDLE`, etc.) respeitando os switches configurados no mod.
- **Conversas autônomas NPC–NPC:** pares de NPCs próximos no jogo podem conversar entre si com geração via LLM, atualização de relacionamento próprio e síntese de voz.

### 4. Motores de Voz TTS (24 kHz)
Todos os motores locais rodam em ambientes Python `.venv/` isolados por motor (criados automaticamente na primeira seleção):
- **Kokoro-82M (`127.0.0.1:8880`):** leve, streaming nativo 24 kHz, 54 vozes em 9 idiomas (inclui `pt-br`).
- **Chatterbox Turbo (`127.0.0.1:8881`):** 350M otimizado para GPU CUDA (inglês), com tags paralinguísticas nativas (`[laugh]`, `[chuckle]`, `[sigh]`, `[gasp]`, `[cough]`, `[pause]`) e 54 presets `.wav` em `chatterbox-tts/voices/`.
- **Chatterbox Multilingual 500M (`127.0.0.1:8884`):** modelo V3 em 23 idiomas (inclui `pt-br`) com clonagem de voz via presets `.wav`.
- **NeuTTS Mini 1 (`127.0.0.1:8883`):** leve em CPU (~80 MB), 9 idiomas (inclui `pt-br` com `beatriz`/`rafael`); requer token do Hugging Face após aceitar os termos de `neuphonic/neutts-mini-1`.
- **Zyphra ZONOS3-Mini (`127.0.0.1:8885`):** 100M parâmetros ativos (MoE 800M), 43 idiomas, 27 vozes nativas (inclui `Leonor`/`Thiago` em português) e clonagem zero-shot via presets `.wav`.
- **Windows SAPI:** fallback explícito quando selecionado manualmente (offline básico do Windows).

### 5. Transcrição de Voz (STT) e Captura de Áudio
- **Motores locais:** **Whisper (`faster-whisper`)** em `127.0.0.1:8000` e **Cohere Transcribe 2 Nano (450M)** em `127.0.0.1:8001` (execução 100% local via Hugging Face, sem chave Cohere).
- **Motores em nuvem:** **Google Gemini**, **Groq Whisper Large v3 Turbo** e **OpenAI Whisper**.
- **Áudio e isolamento de voz:** captura nativa no Windows (`winmm.dll` 16 kHz 16-bit mono) com supressão espectral de ruído por DSP (`voice-isolation.js`), pausa automática durante reprodução TTS, suporte a **Push-to-Talk (`X`)** no mod e detecção de silêncio (VAD 3s).

### 6. Mapa Build 42, Telemetria e Ferramentas
- **Indexação oficial do mapa (`sources/map-data.js`):** lê `worldmap.xml`, `streets.xml` e `worldmap-annotations.lua` da instalação local do Project Zomboid para mapear as 12 cidades de Knox County, ruas numeradas e residências (`resources/pz-map-*.json`).
- **Telemetria 3D em texto:** o Bridge enriquece os dados espaciais enviados pelo Lua sem realizar capturas de tela automáticas.
- **Retarget de animações Mixamo (`npm run retarget:mixamo`):** converte arquivos `.fbx` do Mixamo para o esqueleto `Human` do Build 42 em formato `.x` dentro do mod.

---

## Como Instalar e Usar

### 1. Pré-requisitos
- **Windows 10/11** (a captura/reprodução de áudio nativa e os ambientes `.venv\Scripts\python.exe` são voltados para Windows).
- **Node.js LTS** (https://nodejs.org/).
- **Project Zomboid Build 42** instalado localmente (caminho padrão esperado para leitura de mapa/assets: `G:\Steam\steamapps\common\ProjectZomboid`).
- **Python 3.12+** (ou 3.13 / 3.14; recomendável ter o launcher `py` no Windows) caso utilize motores **TTS** ou **STT** locais.
- *(Opcional)* **GPU NVIDIA** com driver atualizado (`nvidia-smi` acessível no terminal) — os scripts `*-setup.js` instalam automaticamente PyTorch CUDA (`cu128`) ou ONNX Runtime CUDA quando uma GPU NVIDIA é detectada.
- *(Opcional)* **LM Studio** ou **Ollama** para LLMs locais, ou uma chave de API do **Google Gemini**, **Groq** ou **OpenAI**.

### 2. Instalação do Bridge
Clone o repositório e instale as dependências Node.js (`three` para visualização 3D e ferramentas):

```powershell
git clone https://github.com/SaluRamos/LivingSurvivorsAiBridge-Fork.git
cd LivingSurvivorsAiBridge-Fork
npm install
```

*(Opcional)* Caso queira usar um arquivo inicial de configuração antes de abrir o painel, copie `resources/config.example.json` para `resources/config.json`. Caso contrário, o servidor criará o arquivo automaticamente ao salvar pelo painel web.

*(Opcional — Vision Test)* Para baixar o modelo `Dive-Vision 0.8B` (requer `llama-server` do `llama.cpp` com suporte multimodal no `PATH` ou em `LLAMA_SERVER_PATH`):

```powershell
npm run setup:vision
```

### 3. Iniciar o Servidor
1. Execute **`iniciar_servidor.bat`** (duplo clique) ou rode `npm start` (`npm run dev` para reiniciar automaticamente ao editar `sources/`).
2. O painel abrirá em **`http://localhost:3000`**.
3. Na aba **Configurações**:
   - Escolha o **Idioma das vozes (TTS)**.
   - Selecione o provedor de **LLM — Conversa** (e opcionalmente um provedor próprio para **Geração de personagens**), preenchendo a chave de API ou URL local.
   - Selecione o motor **TTS** e o motor **STT** desejados.
   - Clique em **Salvar todas as configurações**.
4. Na aba **NPC's**, crie ou edite seus sobreviventes. Eles serão sincronizados automaticamente para `living_npc_roster.json` nas pastas IPC do Project Zomboid (`%USERPROFILE%\Zomboid\Lua` e `%USERPROFILE%\Zomboid\mod_storage\`).
5. Inicie o **Project Zomboid Build 42** com o mod [**Living Survivors AI (Fork)**](https://github.com/SaluRamos/LivingSurvivorsAi) ativado.

> **Observação:** Na primeira vez que você iniciar um motor local de TTS (Kokoro, Chatterbox, NeuTTS Mini, ZONOS3-Mini) ou STT (Whisper, Cohere), o Bridge criará o respectivo ambiente `.venv/` e baixará os pacotes e pesos necessários automaticamente. Acompanhe o progresso na aba **Console**.

---

## Ferramentas e Testes

### Retarget de animações Mixamo para o PZ
Converte uma animação `.fbx` do Mixamo para o rig `Human` do Project Zomboid Build 42 (usando o `MaleBody.x` instalado como referência) e grava o `.x` em `LivingSurvivorsAI-Fork/42/media/anims_X/Bob/`:

```powershell
npm run retarget:mixamo -- "C:\Caminho\Para\Animacao.fbx" Living_MinhaAnimacao --dance-set ALifeDance --force
```

Principais opções:
- `--dance-set <BumpType>`: cria/atualiza o AnimSet correspondente em `42/media/AnimSets/zombie/bumped/` ligado ao `m_AnimName` do clip.
- `--append-input "<outro.fbx>"`: anexa trechos adicionais de `.fbx` em sequência no mesmo clip `.x` (pode ser repetido).
- `--source-clip`, `--pz-root`, `--mod-root`, `--output`, `--fps`, `--force`.

### Testes automatizados
Executa a suíte de testes do Bridge (incluindo verificação de sintaxe Lua dos arquivos do fork quando `luac` está disponível):

```powershell
npm test
```

---

## Privacidade e Segurança
- Chaves de API e configurações pessoais ficam salvas apenas localmente em `resources/config.json` (ignorado pelo `.gitignore`).
- Dados de NPCs gerados (`resources/generated-survivors.json`), memórias (`resources/character-memories.json`), índices de mapa (`resources/pz-map-*.json`), ambientes Python (`*-tts/.venv/`, `whisper-stt/.venv/`, `cohere-stt/.venv/`) e pesos de modelos (`.onnx`, `.bin`, `.gguf`) também são ignorados no Git.
- O Bridge não realiza capturas de tela automáticas do jogo; a percepção de mundo recebida do mod é exclusivamente textual (telemetria 3D).
