import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

const INCLUDED_ROOT_ITEMS = [
  'package.json',
  'package-lock.json',
  'tsconfig.json',
  'vite.config.ts',
  'index.html',
  'metadata.json',
  'server.ts',
  '.env.example',
  '.gitignore',
  'src',
  'public',
  'src-tauri',
  'docs',
  'scripts',
  '.github',
  'dist',
];

const EXCLUDED_DIRS = new Set(['node_modules', 'target', '.git', '.playwright-cli', 'release-out', 'gen']);
const EXCLUDED_FILES = new Set(['.env', '.env.local', '.env.production', '.DS_Store']);

const CRC32_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i += 1) {
  let c = i;
  for (let k = 0; k < 8; k += 1) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC32_TABLE[i] = c >>> 0;
}

function crc32(bytes) {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function collectFiles(absPath, relPrefix, out) {
  const stat = fs.statSync(absPath);
  if (stat.isFile()) {
    const base = path.basename(absPath);
    if (EXCLUDED_FILES.has(base)) return;
    if (base.startsWith('.env.') && base !== '.env.example') return;
    // Skip large user-uploaded temporary screenshots under public/assets/aistudio
    if (relPrefix.startsWith('public/assets/aistudio/')) return;
    out.push({ path: `nova-launcher/${relPrefix}`, data: fs.readFileSync(absPath) });
    return;
  }
  if (!stat.isDirectory()) return;
  for (const name of fs.readdirSync(absPath).sort()) {
    if (EXCLUDED_DIRS.has(name)) continue;
    collectFiles(path.join(absPath, name), relPrefix ? `${relPrefix}/${name}` : name, out);
  }
}

export function buildPortableZipBytes() {
  const entries = [];
  for (const item of INCLUDED_ROOT_ITEMS) {
    const full = path.join(ROOT, item);
    if (fs.existsSync(full)) {
      collectFiles(full, item, entries);
    }
  }

  const encoder = new TextEncoder();
  const localParts = [];
  const centralParts = [];
  let localOffset = 0;

  for (const file of entries) {
    const cleanPath = file.path.replace(/\\/g, '/').replace(/^\/+/, '');
    if (cleanPath.includes('..')) continue;
    const data = new Uint8Array(file.data.buffer, file.data.byteOffset, file.data.byteLength);
    const nameBytes = encoder.encode(cleanPath);
    const crc = crc32(data);
    const size = data.byteLength;

    const localHeader = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(localHeader.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true);
    lv.setUint16(8, 0, true);
    lv.setUint16(10, 0, true);
    lv.setUint16(12, 0x5421, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, size, true);
    lv.setUint32(22, size, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    localHeader.set(nameBytes, 30);
    localParts.push(localHeader, data);

    const centralHeader = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(centralHeader.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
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
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, centralParts.length, true);
  ev.setUint16(10, centralParts.length, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, localOffset, true);

  const total = localOffset + cdSize + eocd.byteLength;
  const output = new Uint8Array(total);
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
  return { output, fileCount: entries.length };
}

if (process.argv[1] === __filename) {
  const outDir = path.join(ROOT, 'release-out');
  fs.mkdirSync(outDir, { recursive: true });
  const { output, fileCount } = buildPortableZipBytes();
  const outPath = path.join(outDir, 'nova-launcher-portable.zip');
  fs.writeFileSync(outPath, output);
  console.log(`Created ${outPath} (${fileCount} files, ${(output.byteLength / 1024 / 1024).toFixed(2)} MB)`);
}
