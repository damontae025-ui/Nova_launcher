import type { ResourcePackVerificationReport } from '../types/launcher';
import {
  evaluatePackFormatCompatibility,
  validatePackArchivePath,
} from './launcherLogic';

const MAX_LOCAL_PACK_BYTES = 150 * 1024 * 1024; // 150 MB guard for browser memory
const MAX_ZIP_ENTRIES = 15_000;

function toHex(buffer: ArrayBuffer): string {
  return [...new Uint8Array(buffer)]
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function computeSha512Hex(bytes: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-512', bytes);
  return toHex(digest);
}

function findEocdOffset(view: DataView, byteLength: number): number {
  const minOffset = Math.max(0, byteLength - 65_557);
  for (let i = byteLength - 22; i >= minOffset; i -= 1) {
    if (view.getUint32(i, true) === 0x06054b50) {
      return i;
    }
  }
  return -1;
}

async function extractEntryBytes(
  rawBytes: Uint8Array,
  view: DataView,
  localHeaderOffset: number,
  compressionMethod: number,
  compressedSize: number
): Promise<Uint8Array | null> {
  if (localHeaderOffset < 0 || localHeaderOffset + 30 > rawBytes.byteLength) return null;
  if (view.getUint32(localHeaderOffset, true) !== 0x04034b50) return null;

  const fileNameLength = view.getUint16(localHeaderOffset + 26, true);
  const extraLength = view.getUint16(localHeaderOffset + 28, true);
  const dataStart = localHeaderOffset + 30 + fileNameLength + extraLength;
  const dataEnd = dataStart + compressedSize;
  if (dataEnd > rawBytes.byteLength) return null;

  const slice = rawBytes.slice(dataStart, dataEnd);
  if (compressionMethod === 0) {
    return slice;
  }
  if (compressionMethod === 8 && typeof DecompressionStream !== 'undefined') {
    const stream = new Blob([slice]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    const decompressed = await new Response(stream).arrayBuffer();
    return new Uint8Array(decompressed);
  }
  return null;
}

function cleanPackDescription(raw: unknown): string | null {
  if (typeof raw === 'string') return raw.replace(/§[0-9a-fk-or]/gi, '').trim().slice(0, 240);
  if (raw && typeof raw === 'object' && 'text' in raw && typeof (raw as { text: unknown }).text === 'string') {
    return String((raw as { text: string }).text).trim().slice(0, 240);
  }
  return null;
}

/**
 * Verifies a local Minecraft resource pack `.zip` directly in the browser:
 * - Computes real SHA-512 hash using WebCrypto
 * - Validates ZIP magic bytes and Central Directory bounds
 * - Screens every entry path against Zip-Slip traversal
 * - Extracts and parses `pack.mcmeta` (`pack_format`, description) when stored or deflated
 * - Detects `pack.png` and `assets/<namespace>/` structure
 */
export async function verifyLocalResourcePackFile(
  file: File,
  mcVersion: string,
  expectedSha512?: string | null
): Promise<ResourcePackVerificationReport> {
  const issues: string[] = [];
  const unsafePaths: string[] = [];
  const namespaces = new Set<string>();
  const checkedAt = new Date().toISOString();

  if (file.size > MAX_LOCAL_PACK_BYTES) {
    return {
      fileName: file.name,
      fileSizeBytes: file.size,
      sha512: '',
      sha512MatchesExpected: null,
      validZipHeader: false,
      hasPackMcmeta: false,
      hasPackIcon: false,
      hasAssetsFolder: false,
      packFormat: null,
      expectedPackFormat: null,
      packDescription: null,
      compatibility: 'unknown',
      compatibilityNote: 'Skipped deep inspection in browser preview.',
      entryCount: 0,
      namespaces: [],
      unsafePaths: [],
      issues: ['Archive exceeds the 150 MB browser preview limit. Use the Tauri 2 Rust verifier for large packs.'],
      verified: false,
      checkedAt,
    };
  }

  const buffer = await file.arrayBuffer();
  const rawBytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  const sha512 = await computeSha512Hex(buffer);
  const normalizedExpected = expectedSha512?.trim().toLowerCase() || '';
  const sha512MatchesExpected = normalizedExpected ? sha512 === normalizedExpected : null;

  if (sha512MatchesExpected === false) {
    issues.push('SHA-512 checksum does not match the expected hash.');
  }

  const validZipHeader =
    rawBytes.byteLength >= 4 &&
    rawBytes[0] === 0x50 &&
    rawBytes[1] === 0x4b &&
    (rawBytes[2] === 0x03 || rawBytes[2] === 0x05);

  if (!validZipHeader) {
    issues.push('File does not start with a valid ZIP archive header.');
    return {
      fileName: file.name,
      fileSizeBytes: file.size,
      sha512,
      sha512MatchesExpected,
      validZipHeader: false,
      hasPackMcmeta: false,
      hasPackIcon: false,
      hasAssetsFolder: false,
      packFormat: null,
      expectedPackFormat: null,
      packDescription: null,
      compatibility: 'unknown',
      compatibilityNote: 'Invalid archive header.',
      entryCount: 0,
      namespaces: [],
      unsafePaths: [],
      issues,
      verified: false,
      checkedAt,
    };
  }

  const eocdOffset = findEocdOffset(view, rawBytes.byteLength);
  if (eocdOffset < 0) {
    issues.push('ZIP central directory footer could not be located (corrupted or truncated archive).');
    return {
      fileName: file.name,
      fileSizeBytes: file.size,
      sha512,
      sha512MatchesExpected,
      validZipHeader: true,
      hasPackMcmeta: false,
      hasPackIcon: false,
      hasAssetsFolder: false,
      packFormat: null,
      expectedPackFormat: null,
      packDescription: null,
      compatibility: 'unknown',
      compatibilityNote: 'Archive appears corrupted.',
      entryCount: 0,
      namespaces: [],
      unsafePaths: [],
      issues,
      verified: false,
      checkedAt,
    };
  }

  const totalEntries = view.getUint16(eocdOffset + 10, true);
  const cdOffset = view.getUint32(eocdOffset + 16, true);
  if (totalEntries > MAX_ZIP_ENTRIES) {
    issues.push(`Archive contains ${totalEntries} entries (limit is ${MAX_ZIP_ENTRIES}).`);
  }

  const decoder = new TextDecoder('utf-8', { fatal: false });
  let offset = cdOffset;
  let scanned = 0;
  let hasPackMcmeta = false;
  let hasPackIcon = false;
  let hasAssetsFolder = false;
  let packMcmetaMeta: { localOffset: number; method: number; compressedSize: number } | null = null;

  while (scanned < Math.min(totalEntries, MAX_ZIP_ENTRIES) && offset + 46 <= rawBytes.byteLength) {
    if (view.getUint32(offset, true) !== 0x02014b50) break;

    const method = view.getUint16(offset + 10, true);
    const compressedSize = view.getUint32(offset + 20, true);
    const nameLen = view.getUint16(offset + 28, true);
    const extraLen = view.getUint16(offset + 30, true);
    const commentLen = view.getUint16(offset + 32, true);
    const localHeaderOffset = view.getUint32(offset + 42, true);

    const nameStart = offset + 46;
    const nameEnd = nameStart + nameLen;
    if (nameEnd > rawBytes.byteLength) break;

    const entryName = decoder.decode(rawBytes.subarray(nameStart, nameEnd));
    if (!validatePackArchivePath(entryName)) {
      if (unsafePaths.length < 10) unsafePaths.push(entryName);
    }

    const normalizedName = entryName.replace(/\\/g, '/');
    if (normalizedName === 'pack.mcmeta') {
      hasPackMcmeta = true;
      packMcmetaMeta = { localOffset: localHeaderOffset, method, compressedSize };
    } else if (normalizedName === 'pack.png') {
      hasPackIcon = true;
    } else if (normalizedName.startsWith('assets/')) {
      hasAssetsFolder = true;
      const parts = normalizedName.split('/');
      if (parts.length >= 2 && parts[1]) {
        namespaces.add(parts[1]);
      }
    }

    offset = nameEnd + extraLen + commentLen;
    scanned += 1;
  }

  if (unsafePaths.length > 0) {
    issues.push(`Detected ${unsafePaths.length} unsafe archive path(s) attempting directory traversal.`);
  }
  if (!hasPackMcmeta) {
    issues.push('Missing root pack.mcmeta manifest (pack may be nested inside an extra subfolder).');
  }
  if (!hasAssetsFolder) {
    issues.push('Missing root assets/ directory required for Minecraft textures or sounds.');
  }

  let packFormat: number | null = null;
  let packDescription: string | null = null;

  if (packMcmetaMeta) {
    try {
      const contentBytes = await extractEntryBytes(
        rawBytes,
        view,
        packMcmetaMeta.localOffset,
        packMcmetaMeta.method,
        packMcmetaMeta.compressedSize
      );
      if (contentBytes) {
        const text = decoder.decode(contentBytes).replace(/^\uFEFF/, '');
        const parsed = JSON.parse(text) as {
          pack?: { pack_format?: unknown; description?: unknown };
        };
        if (typeof parsed?.pack?.pack_format === 'number') {
          packFormat = parsed.pack.pack_format;
        } else {
          issues.push('pack.mcmeta is missing a numeric pack.pack_format field.');
        }
        packDescription = cleanPackDescription(parsed?.pack?.description);
      }
    } catch {
      issues.push('pack.mcmeta could not be parsed as valid JSON.');
    }
  }

  const compat = evaluatePackFormatCompatibility(packFormat, mcVersion);
  const verified =
    validZipHeader &&
    hasPackMcmeta &&
    hasAssetsFolder &&
    unsafePaths.length === 0 &&
    sha512MatchesExpected !== false &&
    issues.length === 0;

  return {
    fileName: file.name,
    fileSizeBytes: file.size,
    sha512,
    sha512MatchesExpected,
    validZipHeader,
    hasPackMcmeta,
    hasPackIcon,
    hasAssetsFolder,
    packFormat,
    expectedPackFormat: compat.expectedFormat,
    packDescription,
    compatibility: compat.compatibility,
    compatibilityNote: compat.note,
    entryCount: scanned,
    namespaces: [...namespaces].slice(0, 12),
    unsafePaths,
    issues,
    verified,
    checkedAt,
  };
}
