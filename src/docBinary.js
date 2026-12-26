// ============================================================
// 纯 JS 零依赖老版 Word (.doc / OLE2 CFB) 离线正文提取器
// 支持：标准 OLE2 Compound File Binary + Word 97-2003 FIB / Piece Table (Clx/Pcdt)
//       + 非标 WPS / 损坏流 UTF-16LE 与 GB18030 中文段落安全兜底
// ============================================================

const CFB_MAGIC = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
const ENDOFCHAIN = 0xfffffffe;
const FREESECT = 0xffffffff;
const MAXREGSECT = 0xfffffffa;

function toU8(input) {
  if (input instanceof Uint8Array) return input;
  if (input instanceof ArrayBuffer) return new Uint8Array(input);
  if (ArrayBuffer.isView(input)) return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  return new Uint8Array(0);
}

function u16le(b, o) {
  if (o < 0 || o + 2 > b.length) return 0;
  return b[o] | (b[o + 1] << 8);
}

function u32le(b, o) {
  if (o < 0 || o + 4 > b.length) return 0;
  return (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
}

function isCfb(bytes) {
  if (bytes.length < 512) return false;
  for (let i = 0; i < 8; i++) {
    if (bytes[i] !== CFB_MAGIC[i]) return false;
  }
  return true;
}

function decodeUtf16Le(bytes, start, byteLen) {
  const end = Math.min(bytes.length, start + byteLen);
  if (start < 0 || start >= end) return '';
  const slice = bytes.subarray(start, end - ((end - start) & 1));
  try {
    return new TextDecoder('utf-16le', { fatal: false }).decode(slice);
  } catch {
    let s = '';
    for (let i = 0; i + 1 < slice.length; i += 2) {
      s += String.fromCharCode(slice[i] | (slice[i + 1] << 8));
    }
    return s;
  }
}

function decodeCp1252(bytes, start, byteLen) {
  const end = Math.min(bytes.length, start + byteLen);
  if (start < 0 || start >= end) return '';
  const slice = bytes.subarray(start, end);
  try {
    return new TextDecoder('windows-1252', { fatal: false }).decode(slice);
  } catch {
    let s = '';
    for (let i = 0; i < slice.length; i++) s += String.fromCharCode(slice[i]);
    return s;
  }
}

function cleanWordText(raw) {
  if (!raw) return '';
  // 去除 Word 域代码指令段 (\x13...\x14 保留 \x14...\x15 可见结果)，再清控制字符
  let out = '';
  let fieldDepth = 0;
  let inFieldCode = false;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    const code = ch.charCodeAt(0);
    if (code === 0x13) {
      fieldDepth += 1;
      inFieldCode = true;
      continue;
    }
    if (code === 0x14) {
      if (fieldDepth > 0) inFieldCode = false;
      continue;
    }
    if (code === 0x15) {
      if (fieldDepth > 0) fieldDepth -= 1;
      inFieldCode = fieldDepth > 0;
      continue;
    }
    if (inFieldCode) continue;
    if (code === 0x0d || code === 0x0b || code === 0x0c) {
      out += '\n';
    } else if (code === 0x07) {
      out += '\t';
    } else if (code === 0x09 || code === 0x0a || code >= 0x20) {
      if (code !== 0xfffd && code !== 0xfeff && code !== 0xffff) out += ch;
    }
  }
  return out
    .replace(/\t+/g, ' ')
    .replace(/[ \u00a0\u3000]{2,}/g, ' ')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * 解析标准 OLE2 Compound File Binary 容器，返回各流 Map<streamName, Uint8Array>
 */
export function parseCfbStreams(input) {
  const bytes = toU8(input);
  if (!isCfb(bytes)) return null;

  const sectorShift = u16le(bytes, 0x1e) || 9;
  const miniSectorShift = u16le(bytes, 0x20) || 6;
  const sectorSize = 1 << sectorShift;
  const miniSectorSize = 1 << miniSectorShift;
  if (sectorSize !== 512 && sectorSize !== 4096) return null;

  const firstDirSector = u32le(bytes, 0x30);
  const miniCutoff = u32le(bytes, 0x38) || 4096;
  const firstMiniFatSector = u32le(bytes, 0x3c);
  const firstDifatSector = u32le(bytes, 0x44);
  const numDifatSectors = u32le(bytes, 0x48);

  const sectorOffset = (sid) => (sid + 1) * sectorSize;

  // 1) 收集 FAT 扇区编号（Header 中前 109 个 DIFAT + 额外 DIFAT 链）
  const fatSectorIds = [];
  for (let i = 0; i < 109; i++) {
    const sid = u32le(bytes, 0x4c + i * 4);
    if (sid <= MAXREGSECT) fatSectorIds.push(sid);
  }
  let difatSid = firstDifatSector;
  let difatGuard = 0;
  while (difatSid <= MAXREGSECT && difatGuard < Math.max(numDifatSectors, 64)) {
    const off = sectorOffset(difatSid);
    if (off + sectorSize > bytes.length) break;
    const perSec = sectorSize / 4 - 1;
    for (let i = 0; i < perSec; i++) {
      const sid = u32le(bytes, off + i * 4);
      if (sid <= MAXREGSECT) fatSectorIds.push(sid);
    }
    difatSid = u32le(bytes, off + perSec * 4);
    difatGuard += 1;
  }

  // 2) 构建完整 FAT 表
  const fat = [];
  for (const sid of fatSectorIds) {
    const off = sectorOffset(sid);
    if (off + sectorSize > bytes.length) continue;
    for (let i = 0; i < sectorSize; i += 4) {
      fat.push(u32le(bytes, off + i));
    }
  }

  const readRegularChain = (startSid, maxBytes = Infinity) => {
    const chunks = [];
    let total = 0;
    let sid = startSid;
    const visited = new Set();
    while (sid <= MAXREGSECT && !visited.has(sid) && total < maxBytes) {
      visited.add(sid);
      const off = sectorOffset(sid);
      if (off >= bytes.length) break;
      const take = Math.min(sectorSize, bytes.length - off, maxBytes - total);
      chunks.push(bytes.subarray(off, off + take));
      total += take;
      sid = sid < fat.length ? fat[sid] : ENDOFCHAIN;
    }
    const merged = new Uint8Array(total);
    let pos = 0;
    for (const c of chunks) { merged.set(c, pos); pos += c.length; }
    return merged;
  };

  // 3) 读取目录流
  const dirBytes = readRegularChain(firstDirSector, 4 * 1024 * 1024);
  const entries = [];
  for (let off = 0; off + 128 <= dirBytes.length; off += 128) {
    const nameByteLen = u16le(dirBytes, off + 0x40);
    const objType = dirBytes[off + 0x42];
    if (objType === 0 || nameByteLen < 2 || nameByteLen > 64) continue;
    const name = decodeUtf16Le(dirBytes, off, Math.max(0, nameByteLen - 2));
    const startSector = u32le(dirBytes, off + 0x74);
    const streamSize = u32le(dirBytes, off + 0x78);
    entries.push({ name, objType, startSector, streamSize });
  }

  // 4) 构建 MiniStream 与 MiniFAT
  const root = entries.find((e) => e.objType === 5);
  const miniStream = root && root.startSector <= MAXREGSECT
    ? readRegularChain(root.startSector, root.streamSize || 4 * 1024 * 1024)
    : new Uint8Array(0);
  const miniFatBytes = firstMiniFatSector <= MAXREGSECT
    ? readRegularChain(firstMiniFatSector, 1024 * 1024)
    : new Uint8Array(0);
  const miniFat = [];
  for (let i = 0; i + 4 <= miniFatBytes.length; i += 4) {
    miniFat.push(u32le(miniFatBytes, i));
  }

  const readMiniChain = (startSid, byteLen) => {
    const chunks = [];
    let total = 0;
    let sid = startSid;
    const visited = new Set();
    while (sid <= MAXREGSECT && !visited.has(sid) && total < byteLen) {
      visited.add(sid);
      const off = sid * miniSectorSize;
      if (off >= miniStream.length) break;
      const take = Math.min(miniSectorSize, miniStream.length - off, byteLen - total);
      chunks.push(miniStream.subarray(off, off + take));
      total += take;
      sid = sid < miniFat.length ? miniFat[sid] : ENDOFCHAIN;
    }
    const merged = new Uint8Array(total);
    let pos = 0;
    for (const c of chunks) { merged.set(c, pos); pos += c.length; }
    return merged;
  };

  const streams = new Map();
  for (const e of entries) {
    if (e.objType !== 2 || !e.name) continue;
    const size = Math.min(e.streamSize, 32 * 1024 * 1024);
    const data = size === 0 || e.startSector === FREESECT || e.startSector === ENDOFCHAIN
      ? new Uint8Array(0)
      : (size < miniCutoff && miniStream.length > 0
          ? readMiniChain(e.startSector, size)
          : readRegularChain(e.startSector, size));
    streams.set(e.name, data);
  }
  return streams;
}

function extractViaWordPieceTable(wordDoc, tableStream) {
  if (!wordDoc || wordDoc.length < 0x01aa || !tableStream || tableStream.length < 16) return '';

  // 定位 FibRgFcLcb97 中的 fcClx / lcbClx（Word 97-2003 标准位于 0x01A2 / 0x01A6，同时动态步进验证）
  let fcClx = u32le(wordDoc, 0x01a2);
  let lcbClx = u32le(wordDoc, 0x01a6);
  if (!(lcbClx >= 12 && fcClx + lcbClx <= tableStream.length)) {
    let off = 32;
    const csw = u16le(wordDoc, off);
    off += 2 + csw * 2;
    const cslw = u16le(wordDoc, off);
    off += 2 + cslw * 4;
    const cbRgFcLcb = u16le(wordDoc, off);
    off += 2;
    if (cbRgFcLcb > 33 && off + 34 * 8 <= wordDoc.length) {
      fcClx = u32le(wordDoc, off + 33 * 8);
      lcbClx = u32le(wordDoc, off + 33 * 8 + 4);
    }
  }
  if (!(lcbClx >= 12 && fcClx + lcbClx <= tableStream.length)) return '';

  const clx = tableStream.subarray(fcClx, fcClx + lcbClx);
  let pos = 0;
  // 跳过前导 Grpprl (0x01)
  while (pos < clx.length && clx[pos] === 0x01) {
    const cb = u16le(clx, pos + 1);
    pos += 3 + cb;
  }
  if (pos + 5 > clx.length || clx[pos] !== 0x02) return '';
  const plcLen = u32le(clx, pos + 1);
  pos += 5;
  if (plcLen < 16 || pos + plcLen > clx.length) return '';

  const pieceCount = Math.floor((plcLen - 4) / 12);
  if (pieceCount <= 0 || pieceCount > 200000) return '';

  const cpBase = pos;
  const pcdBase = pos + (pieceCount + 1) * 4;
  let rawText = '';

  for (let i = 0; i < pieceCount; i++) {
    const cpStart = u32le(clx, cpBase + i * 4);
    const cpEnd = u32le(clx, cpBase + (i + 1) * 4);
    const charCount = cpEnd > cpStart ? cpEnd - cpStart : 0;
    if (!charCount || charCount > 2_000_000) continue;
    const fcRaw = u32le(clx, pcdBase + i * 8 + 2);
    const compressed = (fcRaw & 0x40000000) !== 0;
    const fc = fcRaw & 0x3fffffff;
    if (compressed) {
      const byteStart = fc >>> 1;
      rawText += decodeCp1252(wordDoc, byteStart, charCount);
    } else {
      rawText += decodeUtf16Le(wordDoc, fc, charCount * 2);
    }
  }
  return cleanWordText(rawText);
}

const cjkLen = (s) => (String(s || '').match(/[\u4e00-\u9fa5]/g) || []).length;

function isPlausibleDocChar(code) {
  if (code >= 0x4e00 && code <= 0x9fff) return true; // CJK Unified
  if (code >= 0x3000 && code <= 0x303f) return true; // CJK punctuation
  if (code >= 0xff01 && code <= 0xff5e) return true; // Fullwidth ASCII
  if (code >= 0x20 && code <= 0x7e) return true;     // Printable ASCII
  if (code === 0x09 || code === 0x0a || code === 0x0d || code === 0x2014 || code === 0x2018 || code === 0x2019 || code === 0x201c || code === 0x201d || code === 0x00b7) return true;
  return false;
}

function scanUtf16Fallback(bytes) {
  const bestRuns = [];
  for (const align of [0, 1]) {
    let cur = '';
    const flush = () => {
      const cleaned = cleanWordText(cur);
      if (cleaned.length >= 6 && cjkLen(cleaned) >= 3) bestRuns.push(cleaned);
      cur = '';
    };
    for (let i = align; i + 1 < bytes.length; i += 2) {
      const code = bytes[i] | (bytes[i + 1] << 8);
      if (isPlausibleDocChar(code)) {
        cur += String.fromCharCode(code);
      } else {
        flush();
      }
    }
    flush();
  }
  return Array.from(new Set(bestRuns)).join('\n');
}

function scanGb18030Fallback(bytes) {
  try {
    const decoded = new TextDecoder('gb18030', { fatal: false }).decode(bytes);
    const runs = decoded.match(/[\u4e00-\u9fa5\u3000-\u303f\uff01-\uff5e0-9A-Za-z\-—·：:，,。、；;（）()《》【】\[\]\s]{6,}/g) || [];
    const filtered = runs
      .map((r) => cleanWordText(r))
      .filter((r) => r.length >= 6 && cjkLen(r) >= 4 && cjkLen(r) / r.replace(/\s/g, '').length >= 0.25);
    return Array.from(new Set(filtered)).join('\n');
  } catch {
    return '';
  }
}

/**
 * 纯 JS 离线提取 .doc 正文文本（OLE2 Piece Table 优先，自动回退 UTF-16LE / GB18030 段落扫描）
 */
export function extractDocBinary(input) {
  const bytes = toU8(input);
  if (!bytes.length) return { ok: false, text: '', method: 'empty' };

  // 1) 标准 OLE2 Compound File Binary 解析
  if (isCfb(bytes)) {
    const streams = parseCfbStreams(bytes);
    if (streams) {
      const wordDoc = streams.get('WordDocument');
      if (wordDoc && wordDoc.length >= 32) {
        const flagsA = u16le(wordDoc, 0x0a);
        const primaryTblName = (flagsA & 0x0200) !== 0 ? '1Table' : '0Table';
        const secondaryTblName = primaryTblName === '1Table' ? '0Table' : '1Table';
        const tbl = streams.get(primaryTblName) || streams.get(secondaryTblName);
        const pieceText = extractViaWordPieceTable(wordDoc, tbl);
        if (pieceText && (cjkLen(pieceText) >= 4 || pieceText.length >= 16)) {
          return { ok: true, text: pieceText, method: 'cfb-piecetable' };
        }
        // 非标 WPS .doc：在 WordDocument 流内做 UTF-16LE + GB18030 扫描兜底
        const u16 = scanUtf16Fallback(wordDoc);
        const gb = scanGb18030Fallback(wordDoc);
        const best = cjkLen(u16) >= cjkLen(gb) ? { text: u16, method: 'utf16-fallback' } : { text: gb, method: 'gb18030-fallback' };
        if (best.text && cjkLen(best.text) >= 4) {
          return { ok: true, text: best.text, method: best.method };
        }
      }
    }
  }

  // 2) 非标准二进制 / WPS 纯流兜底
  const u16 = scanUtf16Fallback(bytes);
  const gb = scanGb18030Fallback(bytes);
  const best = cjkLen(u16) >= cjkLen(gb) ? { text: u16, method: 'utf16-fallback' } : { text: gb, method: 'gb18030-fallback' };
  if (best.text && cjkLen(best.text) >= 4) {
    return { ok: true, text: best.text, method: best.method };
  }

  return { ok: false, text: '', method: 'none' };
}
