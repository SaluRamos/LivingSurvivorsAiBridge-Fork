# Living Survivors AI — Bridge Server (Fork)

Servidor local para conectar o mod **Living Survivors AI** (Project Zomboid Build 42) a modelos de IA locais e em nuvem, com síntese de voz neural em tempo real, indexação de mapa Build 42 e gerador infinito de personagens.

Repositório: `SaluRamos/LivingSurvivorsAiBridge-Fork`

---

## Principais Recursos deste Fork

- **Suporte nativo ao LM Studio (Local)**:
  - Conecta em `http://127.0.0.1:1234` (API compatível com OpenAI rodando 100% na sua GPU local).
  - Seletor de **Placa de Vídeo (GPU)** e modelo `.gguf` na interface web (`lmstudio-gpu.js` / `llama-server` na porta `1235`).
- **Voz Neural Local com Kokoro-82M (`kokoro-tts/`)**:
  - 54 vozes neurais locais em `127.0.0.1:8880` (`kokoro_server.py` + `kokoro-onnx`), integradas ao pipeline de áudio presencial e filtro de Walkie-Talkie (`102.2 MHz`).
  - **Aba Testador de Vozes (Kokoro)** na interface web para testar todas as 54 vozes, perfis de personagens, idiomas, pitch, velocidade e frases customizadas.
- **Gerador de Personagens Infinitos (LLM)**:
  - Gera sobreviventes completos (nome, idade, profissão, traço, backstory, psicologia, aparência, mania, voz Kokoro e saudação) usando o provedor de IA ativo.
- **Indexação Oficial do Mapa Build 42 (`map-data.js`)**:
  - Lê `worldmap.xml`, `streets.xml` e `worldmap-annotations.lua` da instalação local do Project Zomboid para posicionar NPCs em residências reais das 12 cidades de Knox County e criar relações/histórias entre NPCs da mesma região.

---

## Como Instalar e Usar

### 1. Pré-requisitos
- **Node.js LTS** (https://nodejs.org/)
- **Project Zomboid Build 42**
- Opcional para IA 100% local: **LM Studio** (com um modelo GGUF carregado) ou **Ollama**
- Opcional para voz neural local: **Python 3.10+** em `kokoro-tts/.venv` com `kokoro-onnx` e os arquivos `kokoro-v1.0.onnx` e `voices-v1.0.bin` dentro de `kokoro-tts/models/`

### 2. Iniciar o Servidor
1. Execute **`iniciar_servidor.bat`**.
2. Abra **`http://localhost:3000`** no navegador.
3. Escolha o provedor de IA no dropdown (**LM Studio**, **Ollama**, **Google Gemini**, **Groq** ou **OpenAI**) e clique em **Salvar Configuração**.

---

## Privacidade e Segurança
- Chaves de API e configurações locais ficam salvas apenas em `config.json` (ignorado pelo `.gitignore`).
- Os modelos `.onnx`, `.bin`, `.gguf` e o ambiente Python `.venv` também são ignorados no Git.

## Retarget de animações Mixamo para o PZ

O comando abaixo converte uma animação FBX do Mixamo para o rig `Human` do Project Zomboid Build 42. Ele usa o `MaleBody.x` instalado como referência, transfere os canais do esqueleto Mixamo para `Bip01_*` e grava um `.x` em `LivingSurvivorsAI-Fork/42/media/anims_X/Bob/`.

```powershell
npm run retarget:mixamo -- "C:\Users\SaluC\Downloads\Hip Hop Dancing.fbx" Living_HipHopDance --dance --force
```

`--dance` atualiza o `m_AnimName` do `AnimSets/zombie/bumped/alife_dance.xml` para o nome do clip. `--force` permite substituir o `.x` de saída existente. O comando aceita `--source-clip "mixamo.com"`, `--pz-root` e `--mod-root` para instalações ou arquivos diferentes. Sem `--dance`, o comando cria somente o clip.

O conversor reconhece o rig humano padrão do Mixamo e retargeta braços, tronco, cabeça e pernas para o esqueleto humano do PZ. O mesh e os pesos de skinning do FBX são descartados. O modelo do PZ fornece o mesh e o rig usados no arquivo final.
