const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  }
  CRC_TABLE[i] = c >>> 0;
}

const SLICE_SIZE = 1024 * 1024; // 1MB chunks for incremental CRC32
const UTF8_FLAG = 0x0800;

async function computeBlobCrc32(blob) {
  let crc = 0xffffffff;
  const total = blob.size;
  for (let offset = 0; offset < total; offset += SLICE_SIZE) {
    const buf = await blob.slice(offset, Math.min(offset + SLICE_SIZE, total)).arrayBuffer();
    const bytes = new Uint8Array(buf);
    for (let i = 0; i < bytes.length; i++) {
      crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function getDosDateTime(date = new Date()) {
  const year = Math.max(1980, date.getFullYear());
  const dosTime =
    ((date.getHours() & 0x1f) << 11) |
    ((date.getMinutes() & 0x3f) << 5) |
    ((date.getSeconds() >> 1) & 0x1f);
  const dosDate =
    (((year - 1980) & 0x7f) << 9) |
    (((date.getMonth() + 1) & 0x0f) << 5) |
    (date.getDate() & 0x1f);
  return { dosTime, dosDate };
}

function sanitizeName(name) {
  return String(name || 'file')
    .replace(/\\/g, '/')
    .replace(/^\/+/, '')
    .replace(/\.\.\//g, '') || 'file';
}

function deduplicateName(name, used) {
  if (!used.has(name)) {
    used.add(name);
    return name;
  }
  const dot = name.lastIndexOf('.');
  const base = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 ? name.slice(dot) : '';
  let idx = 1;
  let candidate = `${base} (${idx})${ext}`;
  while (used.has(candidate)) {
    idx++;
    candidate = `${base} (${idx})${ext}`;
  }
  used.add(candidate);
  return candidate;
}

/**
 * Pure store-only ZIP builder with UTF-8 filename flag (0x0800).
 * @param {Array<{name: string, blob: Blob}>} entries
 * @returns {Promise<Blob>}
 */
export async function createZipBlob(entries) {
  const encoder = new TextEncoder();
  const { dosTime, dosDate } = getDosDateTime();
  const usedNames = new Set();

  const localParts = [];
  const centralParts = [];
  let offset = 0;
  let centralSize = 0;

  for (const entry of entries) {
    const safeName = deduplicateName(sanitizeName(entry.name), usedNames);
    const nameBytes = encoder.encode(safeName);
    const blob = entry.blob instanceof Blob ? entry.blob : new Blob([entry.blob]);
    const size = blob.size;
    const crc = await computeBlobCrc32(blob);

    // Local File Header (30 bytes + filename)
    const lfh = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(lfh.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);          // version needed
    lv.setUint16(6, UTF8_FLAG, true);   // UTF-8 filename flag
    lv.setUint16(8, 0, true);           // store (no compression)
    lv.setUint16(10, dosTime, true);
    lv.setUint16(12, dosDate, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, size, true);
    lv.setUint32(22, size, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);          // extra field length
    lfh.set(nameBytes, 30);

    localParts.push(lfh, blob);

    // Central Directory Header (46 bytes + filename)
    const cdh = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(cdh.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);          // version made by
    cv.setUint16(6, 20, true);          // version needed
    cv.setUint16(8, UTF8_FLAG, true);   // UTF-8 flag
    cv.setUint16(10, 0, true);          // store
    cv.setUint16(12, dosTime, true);
    cv.setUint16(14, dosDate, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, size, true);
    cv.setUint32(24, size, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);          // extra len
    cv.setUint16(32, 0, true);          // comment len
    cv.setUint16(34, 0, true);          // disk start
    cv.setUint16(36, 0, true);          // internal attrs
    cv.setUint32(38, 0, true);          // external attrs
    cv.setUint32(42, offset, true);     // local header offset
    cdh.set(nameBytes, 46);

    centralParts.push(cdh);
    offset += lfh.length + size;
    centralSize += cdh.length;
  }

  // End of Central Directory (22 bytes)
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  return new Blob([...localParts, ...centralParts, eocd], { type: 'application/zip' });
}
