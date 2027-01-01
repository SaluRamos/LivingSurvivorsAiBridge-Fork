/**
 * Leitor de arquivos .pack do Project Zomboid (TexturePackDevice) com recorte
 * de sub-retângulos PNG em Node.js puro e fallback para arquivos PNG avulsos.
 */

const fs = require("fs");
const path = require("path");
const zlib = require("zlib");
const { findPzMediaDir } = require("../pz-animation-assets");

const PACK_FILES = Object.freeze([
  "UI2.pack",
  "UI.pack",
  "ApComUI.pack",
  "RadioIcons.pack",
  "IconsMoveables.pack"
]);

const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const V0_PAGE_DELIMITER = Buffer.from([0xEF, 0xBE, 0xAD, 0xDE]);
const MAX_DECODED_PAGE_CACHE = 8;

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
    }
    table[i] = c >>> 0;
  }
  return table;
})();

let cachedState = null;

/**
 * Calcula CRC32 IEEE 802.3 sobre um ou mais buffers.
 * @param {...Buffer} buffers
 * @returns {number}
 */
function crc32Buffers(...buffers) {
  let crc = 0xFFFFFFFF;
  for (const buf of buffers) {
    for (let i = 0; i < buf.length; i++) {
      crc = CRC32_TABLE[(crc ^ buf[i]) & 0xFF] ^ (crc >>> 8);
    }
  }
  return (crc ^ 0xFFFFFFFF) >>> 0;
}

function makePngChunk(type, data) {
  const typeBuf = Buffer.from(type, "ascii");
  const payload = data || Buffer.alloc(0);
  const chunk = Buffer.allocUnsafe(12 + payload.length);
  chunk.writeUInt32BE(payload.length, 0);
  typeBuf.copy(chunk, 4);
  if (payload.length > 0) payload.copy(chunk, 8);
  const crc = crc32Buffers(typeBuf, payload);
  chunk.writeUInt32BE(crc, 8 + payload.length);
  return chunk;
}

function paethPredictor(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

function getColorChannels(colorType) {
  switch (colorType) {
    case 0: return 1; // Grayscale
    case 2: return 3; // RGB
    case 3: return 1; // Palette
    case 4: return 2; // Grayscale + Alpha
    case 6: return 4; // RGBA
    default: throw new Error(`PNG colorType não suportado: ${colorType}`);
  }
}

function unfilterScanlines(inflated, width, height, channels, bitDepth) {
  const bitsPerPixel = channels * bitDepth;
  const scanlineBytes = Math.ceil((width * bitsPerPixel) / 8);
  const expectedMinLen = height * (1 + scanlineBytes);
  if (inflated.length < expectedMinLen) {
    throw new Error(`Dados IDAT PNG truncados (${inflated.length} < ${expectedMinLen})`);
  }

  const bpp = Math.max(1, Math.ceil(bitsPerPixel / 8));
  const output = Buffer.allocUnsafe(height * scanlineBytes);

  for (let row = 0; row < height; row++) {
    const srcStart = row * (1 + scanlineBytes);
    const filterType = inflated[srcStart];
    const dstStart = row * scanlineBytes;
    const prevStart = (row - 1) * scanlineBytes;

    for (let i = 0; i < scanlineBytes; i++) {
      const raw = inflated[srcStart + 1 + i];
      const a = i >= bpp ? output[dstStart + i - bpp] : 0;
      const b = row > 0 ? output[prevStart + i] : 0;
      const c = (row > 0 && i >= bpp) ? output[prevStart + i - bpp] : 0;

      let recon;
      switch (filterType) {
        case 0: recon = raw; break;
        case 1: recon = (raw + a) & 0xFF; break;
        case 2: recon = (raw + b) & 0xFF; break;
        case 3: recon = (raw + ((a + b) >> 1)) & 0xFF; break;
        case 4: recon = (raw + paethPredictor(a, b, c)) & 0xFF; break;
        default: throw new Error(`Filtro PNG desconhecido: ${filterType}`);
      }
      output[dstStart + i] = recon;
    }
  }

  return { rawRows: output, scanlineBytes };
}

function readSubByteSample(rowBuf, x, bitDepth) {
  const samplesPerByte = 8 / bitDepth;
  const byteIndex = Math.floor(x / samplesPerByte);
  const subIndex = x % samplesPerByte;
  const shift = 8 - bitDepth - (subIndex * bitDepth);
  const mask = (1 << bitDepth) - 1;
  return (rowBuf[byteIndex] >> shift) & mask;
}

function convertRawRowsToRgba(rawRows, scanlineBytes, ihdr, plte, trns) {
  const { width, height, bitDepth, colorType } = ihdr;
  const rgba = Buffer.allocUnsafe(width * height * 4);

  if (colorType === 6 && bitDepth === 8) {
    if (scanlineBytes === width * 4) {
      rawRows.copy(rgba, 0, 0, width * height * 4);
    } else {
      for (let y = 0; y < height; y++) {
        rawRows.copy(rgba, y * width * 4, y * scanlineBytes, y * scanlineBytes + width * 4);
      }
    }
    return rgba;
  }

  const bytesPerSample = bitDepth === 16 ? 2 : 1;

  for (let y = 0; y < height; y++) {
    const rowOff = y * scanlineBytes;
    const rowSlice = rawRows.subarray(rowOff, rowOff + scanlineBytes);
    let outOff = y * width * 4;

    if (colorType === 2) {
      const tr = trns && trns.length >= 6 ? trns.readUInt16BE(0) : -1;
      const tg = trns && trns.length >= 6 ? trns.readUInt16BE(2) : -1;
      const tb = trns && trns.length >= 6 ? trns.readUInt16BE(4) : -1;
      for (let x = 0; x < width; x++) {
        const pxOff = x * 3 * bytesPerSample;
        if (bytesPerSample === 2) {
          const r16 = rowSlice.readUInt16BE(pxOff);
          const g16 = rowSlice.readUInt16BE(pxOff + 2);
          const b16 = rowSlice.readUInt16BE(pxOff + 4);
          rgba[outOff++] = r16 >> 8;
          rgba[outOff++] = g16 >> 8;
          rgba[outOff++] = b16 >> 8;
          rgba[outOff++] = (r16 === tr && g16 === tg && b16 === tb) ? 0 : 255;
        } else {
          const r = rowSlice[pxOff];
          const g = rowSlice[pxOff + 1];
          const b = rowSlice[pxOff + 2];
          rgba[outOff++] = r;
          rgba[outOff++] = g;
          rgba[outOff++] = b;
          rgba[outOff++] = (r === tr && g === tg && b === tb) ? 0 : 255;
        }
      }
    } else if (colorType === 3) {
      if (!plte) throw new Error("PNG colorType 3 sem chunk PLTE.");
      for (let x = 0; x < width; x++) {
        const idx = bitDepth < 8 ? readSubByteSample(rowSlice, x, bitDepth) : rowSlice[x];
        const pOff = idx * 3;
        rgba[outOff++] = pOff + 2 < plte.length ? plte[pOff] : 0;
        rgba[outOff++] = pOff + 2 < plte.length ? plte[pOff + 1] : 0;
        rgba[outOff++] = pOff + 2 < plte.length ? plte[pOff + 2] : 0;
        rgba[outOff++] = (trns && idx < trns.length) ? trns[idx] : 255;
      }
    } else if (colorType === 4) {
      for (let x = 0; x < width; x++) {
        const pxOff = x * 2 * bytesPerSample;
        const gray = rowSlice[pxOff];
        const alpha = rowSlice[pxOff + bytesPerSample];
        rgba[outOff++] = gray;
        rgba[outOff++] = gray;
        rgba[outOff++] = gray;
        rgba[outOff++] = alpha;
      }
    } else if (colorType === 0) {
      const tGray = trns && trns.length >= 2 ? trns.readUInt16BE(0) : -1;
      const maxVal = (1 << bitDepth) - 1;
      for (let x = 0; x < width; x++) {
        let sample;
        let rawVal;
        if (bitDepth < 8) {
          rawVal = readSubByteSample(rowSlice, x, bitDepth);
          sample = Math.round((rawVal * 255) / maxVal);
        } else if (bitDepth === 16) {
          rawVal = rowSlice.readUInt16BE(x * 2);
          sample = rawVal >> 8;
        } else {
          rawVal = rowSlice[x];
          sample = rawVal;
        }
        rgba[outOff++] = sample;
        rgba[outOff++] = sample;
        rgba[outOff++] = sample;
        rgba[outOff++] = rawVal === tGray ? 0 : 255;
      }
    }
  }

  return rgba;
}

/**
 * Decodifica um Buffer PNG completo em pixels RGBA (4 bytes/pixel).
 * Suporta colorTypes 0, 2, 3 (+tRNS), 4 e 6 e filtros 0..4.
 * @param {Buffer} pngBuffer
 * @returns {{ width: number, height: number, rgba: Buffer }}
 */
function decodePngToRgba(pngBuffer) {
  if (!Buffer.isBuffer(pngBuffer) || pngBuffer.length < 24 || !pngBuffer.subarray(0, 8).equals(PNG_SIGNATURE)) {
    throw new Error("Assinatura PNG inválida.");
  }

  let offset = 8;
  let ihdr = null;
  let plte = null;
  let trns = null;
  const idatChunks = [];

  while (offset + 12 <= pngBuffer.length) {
    const length = pngBuffer.readUInt32BE(offset);
    const type = pngBuffer.subarray(offset + 4, offset + 8).toString("ascii");
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    if (dataEnd + 4 > pngBuffer.length) {
      throw new Error(`Chunk PNG ${type} truncado.`);
    }
    const chunkData = pngBuffer.subarray(dataStart, dataEnd);
    offset = dataEnd + 4;

    if (type === "IHDR") {
      ihdr = {
        width: chunkData.readUInt32BE(0),
        height: chunkData.readUInt32BE(4),
        bitDepth: chunkData[8],
        colorType: chunkData[9],
        compression: chunkData[10],
        filter: chunkData[11],
        interlace: chunkData[12]
      };
    } else if (type === "PLTE") {
      plte = chunkData;
    } else if (type === "tRNS") {
      trns = chunkData;
    } else if (type === "IDAT") {
      idatChunks.push(chunkData);
    } else if (type === "IEND") {
      break;
    }
  }

  if (!ihdr || ihdr.width <= 0 || ihdr.height <= 0) {
    throw new Error("PNG sem cabeçalho IHDR válido.");
  }
  if (ihdr.interlace !== 0) {
    throw new Error(`PNG entrelaçado não suportado (interlace=${ihdr.interlace}).`);
  }
  if (idatChunks.length === 0) {
    throw new Error("PNG sem dados IDAT.");
  }

  const channels = getColorChannels(ihdr.colorType);
  const inflated = zlib.inflateSync(Buffer.concat(idatChunks));
  const { rawRows, scanlineBytes } = unfilterScanlines(inflated, ihdr.width, ihdr.height, channels, ihdr.bitDepth);
  const rgba = convertRawRowsToRgba(rawRows, scanlineBytes, ihdr, plte, trns);

  return { width: ihdr.width, height: ihdr.height, rgba };
}

/**
 * Codifica um buffer RGBA em PNG válido (colorType 6, bitDepth 8).
 * @param {Buffer} rgba
 * @param {number} width
 * @param {number} height
 * @returns {Buffer}
 */
function encodeRgbaToPng(rgba, width, height) {
  const rowBytes = width * 4;
  const rawScanlines = Buffer.allocUnsafe(height * (1 + rowBytes));
  for (let y = 0; y < height; y++) {
    const dstOff = y * (1 + rowBytes);
    rawScanlines[dstOff] = 0; // filterType = 0 (None)
    rgba.copy(rawScanlines, dstOff + 1, y * rowBytes, (y + 1) * rowBytes);
  }

  const ihdrData = Buffer.allocUnsafe(13);
  ihdrData.writeUInt32BE(width, 0);
  ihdrData.writeUInt32BE(height, 4);
  ihdrData[8] = 8; // bitDepth
  ihdrData[9] = 6; // RGBA
  ihdrData[10] = 0; // compression
  ihdrData[11] = 0; // filter
  ihdrData[12] = 0; // interlace

  const compressed = zlib.deflateSync(rawScanlines);
  return Buffer.concat([
    PNG_SIGNATURE,
    makePngChunk("IHDR", ihdrData),
    makePngChunk("IDAT", compressed),
    makePngChunk("IEND", Buffer.alloc(0))
  ]);
}

function cropDecodedRgba(decoded, x, y, w, h) {
  const cropW = Math.max(1, Math.floor(w));
  const cropH = Math.max(1, Math.floor(h));
  const cropped = Buffer.alloc(cropW * cropH * 4);
  const srcStride = decoded.width * 4;
  const dstStride = cropW * 4;

  const startX = Math.max(0, Math.floor(x));
  const startY = Math.max(0, Math.floor(y));
  const copyW = Math.min(cropW - (startX - Math.floor(x)), decoded.width - startX);
  const copyH = Math.min(cropH - (startY - Math.floor(y)), decoded.height - startY);

  if (copyW > 0 && copyH > 0) {
    const dstXOff = (startX - Math.floor(x)) * 4;
    const dstYOff = startY - Math.floor(y);
    for (let row = 0; row < copyH; row++) {
      const srcOff = (startY + row) * srcStride + startX * 4;
      const dstOff = (dstYOff + row) * dstStride + dstXOff;
      decoded.rgba.copy(cropped, dstOff, srcOff, srcOff + copyW * 4);
    }
  }

  return encodeRgbaToPng(cropped, cropW, cropH);
}

/**
 * Recorta um sub-retângulo (x, y, w, h) de um Buffer PNG e re-codifica em PNG RGBA.
 * @param {Buffer} pngBuffer
 * @param {number} x
 * @param {number} y
 * @param {number} w
 * @param {number} h
 * @returns {Buffer}
 */
function cropPngSubRect(pngBuffer, x, y, w, h) {
  const decoded = decodePngToRgba(pngBuffer);
  return cropDecodedRgba(decoded, x, y, w, h);
}

/**
 * Faz o parse de um arquivo .pack no formato exato de TexturePackDevice.java.
 * @param {string} packPath
 * @returns {{ packPath: string, version: number, pages: Array, entries: Array }}
 */
function parsePackFile(packPath) {
  const buf = fs.readFileSync(packPath);
  let offset = 0;
  let version = 0;

  if (
    buf.length >= 8 &&
    buf[0] === 80 && buf[1] === 90 && buf[2] === 80 && buf[3] === 75 // "PZPK"
  ) {
    version = buf.readInt32LE(4);
    if (version < 1 || version > 1) {
      throw new Error(`Versão .pack inválida (${version}) em ${packPath}`);
    }
    offset = 8;
  }

  const pageCount = buf.readInt32LE(offset);
  offset += 4;

  const pages = [];
  const entries = [];

  for (let p = 0; p < pageCount; p++) {
    const pageNameLen = buf.readInt32LE(offset);
    offset += 4;
    const pageName = buf.subarray(offset, offset + pageNameLen).toString("ascii");
    offset += pageNameLen;

    const numEntries = buf.readInt32LE(offset);
    offset += 4;
    const bMask = buf.readInt32LE(offset);
    offset += 4;

    const pageInfo = {
      packPath,
      pageName,
      hasAlpha: bMask !== 0,
      pngStart: 0,
      pngLen: 0
    };

    const pageEntries = [];
    for (let e = 0; e < numEntries; e++) {
      const entryNameLen = buf.readInt32LE(offset);
      offset += 4;
      const entryName = buf.subarray(offset, offset + entryNameLen).toString("ascii");
      offset += entryNameLen;

      const x = buf.readInt32LE(offset);
      const y = buf.readInt32LE(offset + 4);
      const w = buf.readInt32LE(offset + 8);
      const h = buf.readInt32LE(offset + 12);
      const ox = buf.readInt32LE(offset + 16);
      const oy = buf.readInt32LE(offset + 20);
      const fx = buf.readInt32LE(offset + 24);
      const fy = buf.readInt32LE(offset + 28);
      offset += 32;

      const entry = { entryName, x, y, w, h, ox, oy, fx, fy, page: pageInfo };
      pageEntries.push(entry);
      entries.push(entry);
    }

    if (version === 0) {
      const pngStart = offset;
      const delimOffset = buf.indexOf(V0_PAGE_DELIMITER, pngStart);
      if (delimOffset === -1) {
        throw new Error(`Delimitador 0xDEADBEEF ausente na página "${pageName}" de ${packPath}`);
      }
      pageInfo.pngStart = pngStart;
      pageInfo.pngLen = delimOffset - pngStart;
      offset = delimOffset + 4;
    } else {
      const pngLen = buf.readInt32LE(offset);
      offset += 4;
      pageInfo.pngStart = offset;
      pageInfo.pngLen = pngLen;
      offset += pngLen;
    }

    pages.push({ ...pageInfo, entries: pageEntries });
  }

  return { packPath, version, pages, entries };
}

function indexLoosePngDir(directory, map) {
  let dirEntries;
  try {
    dirEntries = fs.readdirSync(directory, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of dirEntries) {
    if (!entry.isFile()) continue;
    if (path.extname(entry.name).toLowerCase() !== ".png") continue;
    const key = entry.name.toLowerCase();
    const baseKey = path.basename(entry.name, ".png").toLowerCase();
    const fullPath = path.join(directory, entry.name);
    if (!map.has(key)) map.set(key, fullPath);
    if (!map.has(baseKey)) map.set(baseKey, fullPath);
  }
}

function buildState(mediaDir) {
  const packsDir = path.join(mediaDir, "texturepacks");
  const packEntries = new Map();

  for (const packFile of PACK_FILES) {
    const fullPackPath = path.join(packsDir, packFile);
    if (!fs.existsSync(fullPackPath)) continue;
    const parsed = parsePackFile(fullPackPath);
    for (const entry of parsed.entries) {
      const key = entry.entryName.toLowerCase();
      if (!packEntries.has(key)) {
        packEntries.set(key, entry);
      }
    }
  }

  const loosePngMap = new Map();
  indexLoosePngDir(path.join(mediaDir, "ui", "Traits"), loosePngMap);
  indexLoosePngDir(path.join(mediaDir, "textures"), loosePngMap);
  indexLoosePngDir(path.join(mediaDir, "ui"), loosePngMap);
  indexLoosePngDir(path.join(mediaDir, "inventory"), loosePngMap);

  return {
    mediaDir,
    packEntries,
    loosePngMap,
    decodedPages: new Map(),
    croppedCache: new Map()
  };
}

function ensureState() {
  const mediaDir = findPzMediaDir();
  if (!mediaDir) return null;
  if (!cachedState || cachedState.mediaDir !== mediaDir) {
    cachedState = buildState(mediaDir);
  }
  return cachedState;
}

function getDecodedAtlasPage(state, page) {
  const cacheKey = `${page.packPath}::${page.pageName}`;
  if (state.decodedPages.has(cacheKey)) {
    const hit = state.decodedPages.get(cacheKey);
    // Refresh LRU order
    state.decodedPages.delete(cacheKey);
    state.decodedPages.set(cacheKey, hit);
    return hit;
  }

  const fd = fs.openSync(page.packPath, "r");
  const pagePngBuf = Buffer.allocUnsafe(page.pngLen);
  try {
    let totalRead = 0;
    while (totalRead < page.pngLen) {
      const n = fs.readSync(fd, pagePngBuf, totalRead, page.pngLen - totalRead, page.pngStart + totalRead);
      if (n <= 0) break;
      totalRead += n;
    }
  } finally {
    fs.closeSync(fd);
  }

  const decoded = decodePngToRgba(pagePngBuf);
  if (state.decodedPages.size >= MAX_DECODED_PAGE_CACHE) {
    const oldestKey = state.decodedPages.keys().next().value;
    state.decodedPages.delete(oldestKey);
  }
  state.decodedPages.set(cacheKey, decoded);
  return decoded;
}

function normalizeIconLookupKeys(rawName) {
  const cleaned = String(rawName || "").trim().replace(/\\/g, "/");
  if (!cleaned || cleaned.split("/").some((part) => part === "..")) return [];

  const keys = [];
  const pushKey = (k) => {
    const lower = String(k || "").trim().toLowerCase();
    if (lower && !keys.includes(lower)) keys.push(lower);
  };

  const withoutMediaPrefix = cleaned.replace(/^media\/(?:ui\/Traits|ui|textures|inventory)\//i, "");
  const withoutExt = withoutMediaPrefix.replace(/\.png$/i, "");
  const baseNoExt = path.posix.basename(withoutExt);

  pushKey(withoutExt);
  pushKey(withoutMediaPrefix);
  if (baseNoExt !== withoutExt) {
    pushKey(baseNoExt);
    pushKey(`${baseNoExt}.png`);
  }

  return keys;
}

function resolveIconDirect(state, rawName) {
  const keys = normalizeIconLookupKeys(rawName);
  if (keys.length === 0) return null;

  for (const key of keys) {
    if (state.croppedCache.has(key)) {
      return state.croppedCache.get(key);
    }
  }

  for (const key of keys) {
    const entry = state.packEntries.get(key);
    if (entry) {
      const decodedPage = getDecodedAtlasPage(state, entry.page);
      const croppedPng = cropDecodedRgba(decodedPage, entry.x, entry.y, entry.w, entry.h);
      state.croppedCache.set(entry.entryName.toLowerCase(), croppedPng);
      return croppedPng;
    }
  }

  for (const key of keys) {
    const loosePath = state.loosePngMap.get(key);
    if (loosePath && fs.existsSync(loosePath)) {
      const buf = fs.readFileSync(loosePath);
      state.croppedCache.set(key, buf);
      return buf;
    }
  }

  // Tentativa explícita de subcaminho relativo dentro de media/ui, media/textures ou media/inventory
  const relCleaned = String(rawName || "").trim().replace(/\\/g, "/").replace(/^media\//i, "");
  if (relCleaned && !path.isAbsolute(relCleaned) && !relCleaned.split("/").some((p) => p === "..")) {
    const relWithPng = relCleaned.toLowerCase().endsWith(".png") ? relCleaned : `${relCleaned}.png`;
    const candidates = [
      path.resolve(state.mediaDir, "ui", "Traits", relWithPng),
      path.resolve(state.mediaDir, "textures", relWithPng),
      path.resolve(state.mediaDir, "ui", relWithPng),
      path.resolve(state.mediaDir, "inventory", relWithPng),
      path.resolve(state.mediaDir, relWithPng)
    ];
    const mediaRootLower = path.resolve(state.mediaDir).toLowerCase() + path.sep;
    for (const candidate of candidates) {
      if (
        candidate.toLowerCase().startsWith(mediaRootLower) &&
        fs.existsSync(candidate) &&
        fs.statSync(candidate).isFile()
      ) {
        const buf = fs.readFileSync(candidate);
        state.croppedCache.set(keys[0], buf);
        return buf;
      }
    }
  }

  return null;
}

/**
 * Resolve e retorna o Buffer PNG de um ícone do PZ (de .pack ou arquivo avulso).
 * @param {string} name
 * @param {{ fallback?: boolean }} [options]
 * @returns {Buffer|null}
 */
function getIconPngBuffer(name, options = {}) {
  const state = ensureState();
  if (!state) return null;

  const direct = resolveIconDirect(state, name);
  if (direct) return direct;

  if (options.fallback) {
    const qMark = resolveIconDirect(state, "Question_On");
    if (qMark) return qMark;
    const diskFallback = path.join(state.mediaDir, "inventory", "Question_On.png");
    if (fs.existsSync(diskFallback)) {
      const buf = fs.readFileSync(diskFallback);
      state.croppedCache.set("question_on", buf);
      return buf;
    }
  }

  return null;
}

/**
 * Retorna informações de índice de um ícone em .pack ou disco sem extrair pixels.
 * @param {string} name
 * @returns {object|null}
 */
function findIconEntry(name) {
  const state = ensureState();
  if (!state) return null;
  for (const key of normalizeIconLookupKeys(name)) {
    const entry = state.packEntries.get(key);
    if (entry) {
      return {
        source: "pack",
        pack: path.basename(entry.page.packPath),
        page: entry.page.pageName,
        name: entry.entryName,
        x: entry.x,
        y: entry.y,
        w: entry.w,
        h: entry.h
      };
    }
    const loose = state.loosePngMap.get(key);
    if (loose) {
      return { source: "file", path: loose };
    }
  }
  return null;
}

function getPackIndexStats() {
  const state = ensureState();
  if (!state) return { ok: false, packEntries: 0, loosePngs: 0 };
  return {
    ok: true,
    packEntries: state.packEntries.size,
    loosePngs: state.loosePngMap.size,
    cachedIcons: state.croppedCache.size
  };
}

function resetCache() {
  cachedState = null;
}

module.exports = {
  PACK_FILES,
  crc32Buffers,
  decodePngToRgba,
  encodeRgbaToPng,
  cropPngSubRect,
  parsePackFile,
  getIconPngBuffer,
  findIconEntry,
  getPackIndexStats,
  resetCache
};
