import type { WorldArchiveInspection } from '../types/launcher';
import { validatePackArchivePath } from './launcherLogic';

const MAX_ZIP_SCAN_ENTRIES = 30_000;

export function sanitizeWorldName(raw: string): string {
  const cleaned = raw
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, ' ')
    .replace(/\.\.+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 48);
  return cleaned || 'Minecraft World';
}

export function validateBackupFileName(fileName: string): boolean {
  if (!fileName || fileName.length > 140) return false;
  if (fileName.includes('\0') || fileName.includes('/') || fileName.includes('\\')) return false;
  if (fileName.includes('..')) return false;
  if (/^[a-zA-Z]:/.test(fileName)) return false;
  return /^[a-zA-Z0-9._-]+\.zip$/i.test(fileName);
}

export function buildBackupFileName(worldName: string, date = new Date()): string {
  const slug = sanitizeWorldName(worldName)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'world';
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}_${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}`;
  return `${slug}-${stamp}.zip`;
}

export function formatShortSha256(hash: string): string {
  const clean = hash.trim().toLowerCase();
  if (clean.length < 16) return clean;
  return `${clean.slice(0, 8)}…${clean.slice(-6)}`;
}

export function formatBackupAge(isoString: string, nowMs = Date.now()): string {
  const then = Date.parse(isoString);
  if (!Number.isFinite(then)) return 'Unknown';
  const diffSec = Math.max(0, Math.floor((nowMs - then) / 1000));
  if (diffSec < 45) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 30) return `${diffDay}d ago`;
  return new Date(then).toLocaleDateString();
}

export function inspectWorldArchiveEntries(
  entries: string[],
  fallbackName = 'Minecraft World'
): WorldArchiveInspection {
  const unsafePaths: string[] = [];
  const issues: string[] = [];
  const normalizedEntries: string[] = [];

  for (const raw of entries.slice(0, MAX_ZIP_SCAN_ENTRIES)) {
    if (!validatePackArchivePath(raw)) {
      if (unsafePaths.length < 10) unsafePaths.push(raw);
      continue;
    }
    const norm = raw.replace(/\\/g, '/').replace(/^\.\//, '');
    if (norm && !norm.endsWith('/')) {
      normalizedEntries.push(norm);
    }
  }

  // Locate level.dat at root or nested inside a single top-level world directory
  let prefix = '';
  let hasLevelDat = false;
  let inferredWorldName = sanitizeWorldName(fallbackName.replace(/\.zip$/i, ''));

  const levelDatEntry = normalizedEntries.find(
    (e) => e === 'level.dat' || /^[^/]+\/level\.dat$/.test(e)
  );
  if (levelDatEntry) {
    hasLevelDat = true;
    if (levelDatEntry.includes('/')) {
      const rootFolder = levelDatEntry.split('/')[0];
      prefix = `${rootFolder}/`;
      inferredWorldName = sanitizeWorldName(rootFolder);
    }
  }

  let regionCount = 0;
  let hasNether = false;
  let hasEnd = false;
  let hasDatapacks = false;
  let hasPlayerdata = false;

  for (const entry of normalizedEntries) {
    const rel = prefix && entry.startsWith(prefix) ? entry.slice(prefix.length) : entry;
    if (/^region\/[^/]+\.mca$/i.test(rel)) regionCount += 1;
    if (rel.startsWith('DIM-1/')) hasNether = true;
    if (rel.startsWith('DIM1/')) hasEnd = true;
    if (rel.startsWith('datapacks/')) hasDatapacks = true;
    if (rel.startsWith('playerdata/')) hasPlayerdata = true;
  }

  if (unsafePaths.length > 0) {
    issues.push(`Blocked ${unsafePaths.length} unsafe archive path(s) attempting directory traversal.`);
  }
  if (!hasLevelDat) {
    issues.push('Missing level.dat. Select a valid Minecraft singleplayer world save or archive.');
  }
  if (entries.length > MAX_ZIP_SCAN_ENTRIES) {
    issues.push(`Archive contains more than ${MAX_ZIP_SCAN_ENTRIES} entries.`);
  }

  return {
    inferredWorldName,
    hasLevelDat,
    regionCount,
    hasNether,
    hasEnd,
    hasDatapacks,
    hasPlayerdata,
    entryCount: normalizedEntries.length,
    unsafePaths,
    valid: hasLevelDat && unsafePaths.length === 0 && entries.length <= MAX_ZIP_SCAN_ENTRIES,
    issues,
  };
}

// Precomputed IEEE 802.3 CRC-32 lookup table for pure-TS ZIP creation
const CRC32_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i += 1) {
  let c = i;
  for (let k = 0; k < 8; k += 1) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC32_TABLE[i] = c >>> 0;
}

export function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export function buildStoredZipArchive(
  files: Array<{ path: string; data: Uint8Array }>
): Uint8Array {
  const encoder = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let localOffset = 0;

  for (const file of files) {
    const cleanPath = file.path.replace(/\\/g, '/').replace(/^\/+/, '');
    if (!validatePackArchivePath(cleanPath)) continue;

    const nameBytes = encoder.encode(cleanPath);
    const crc = crc32(file.data);
    const size = file.data.byteLength;

    // Local File Header (30 bytes + name)
    const localHeader = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(localHeader.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true); // version needed
    lv.setUint16(6, 0x0800, true); // UTF-8 flag
    lv.setUint16(8, 0, true); // method: stored
    lv.setUint16(10, 0, true); // time
    lv.setUint16(12, 0x5421, true); // date
    lv.setUint32(14, crc, true);
    lv.setUint32(18, size, true);
    lv.setUint32(22, size, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    localHeader.set(nameBytes, 30);

    localParts.push(localHeader, file.data);

    // Central Directory Header (46 bytes + name)
    const centralHeader = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(centralHeader.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true); // UTF-8 flag
    cv.setUint16(10, 0, true); // stored
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0x5421, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, size, true);
    cv.setUint32(24, size, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, localOffset, true);
    centralHeader.set(nameBytes, 46);

    centralParts.push(centralHeader);
    localOffset += localHeader.byteLength + size;
  }

  let cdSize = 0;
  for (const part of centralParts) cdSize += part.byteLength;

  // End of Central Directory Record (22 bytes)
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, centralParts.length, true);
  ev.setUint16(10, centralParts.length, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, localOffset, true);
  ev.setUint16(20, 0, true);

  const totalLength = localOffset + cdSize + eocd.byteLength;
  const output = new Uint8Array(totalLength);
  let cursor = 0;
  for (const part of localParts) {
    output.set(part, cursor);
    cursor += part.byteLength;
  }
  for (const part of centralParts) {
    output.set(part, cursor);
    cursor += part.byteLength;
  }
  output.set(eocd, cursor);
  return output;
}

export function listZipEntryNames(bytes: Uint8Array): { validHeader: boolean; entries: string[]; error?: string } {
  const validHeader =
    bytes.byteLength >= 22 &&
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    (bytes[2] === 0x03 || bytes[2] === 0x05);

  if (!validHeader) {
    return { validHeader: false, entries: [], error: 'File is not a valid ZIP archive.' };
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const minOffset = Math.max(0, bytes.byteLength - 65_557);
  let eocdOffset = -1;
  for (let i = bytes.byteLength - 22; i >= minOffset; i -= 1) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) {
    return { validHeader: true, entries: [], error: 'Corrupted or incomplete ZIP central directory.' };
  }

  const totalEntries = view.getUint16(eocdOffset + 10, true);
  const cdOffset = view.getUint32(eocdOffset + 16, true);
  const decoder = new TextDecoder('utf-8', { fatal: false });
  const entries: string[] = [];

  let offset = cdOffset;
  let scanned = 0;
  while (scanned < Math.min(totalEntries, MAX_ZIP_SCAN_ENTRIES) && offset + 46 <= bytes.byteLength) {
    if (view.getUint32(offset, true) !== 0x02014b50) break;
    const nameLen = view.getUint16(offset + 28, true);
    const extraLen = view.getUint16(offset + 30, true);
    const commentLen = view.getUint16(offset + 32, true);
    const nameStart = offset + 46;
    const nameEnd = nameStart + nameLen;
    if (nameEnd > bytes.byteLength) break;
    entries.push(decoder.decode(bytes.subarray(nameStart, nameEnd)));
    offset = nameEnd + extraLen + commentLen;
    scanned += 1;
  }

  return { validHeader: true, entries };
}
