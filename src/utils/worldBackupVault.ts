import type { WorldBackupRecord } from '../types/launcher';
import {
  buildBackupFileName,
  buildStoredZipArchive,
  inspectWorldArchiveEntries,
  listZipEntryNames,
  sanitizeWorldName,
} from './worldBackupUtils';

const DB_NAME = 'nova_launcher_world_backups_v1';
const DB_VERSION = 1;
const STORE_NAME = 'backups';
const MAX_BROWSER_BACKUP_BYTES = 250 * 1024 * 1024; // 250 MB guard for browser memory

interface StoredBackupEntry {
  record: WorldBackupRecord;
  blob: Blob;
}

function openVaultDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'record.id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Unable to open browser backup vault.'));
  });
}

async function computeSha256Hex(buffer: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', buffer);
  return [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function listAllBackupRecords(): Promise<WorldBackupRecord[]> {
  if (typeof indexedDB === 'undefined') return [];
  const db = await openVaultDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const req = store.getAll();
    req.onsuccess = () => {
      const rows = (req.result || []) as StoredBackupEntry[];
      const records = rows
        .map((r) => r.record)
        .filter(Boolean)
        .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
      resolve(records);
    };
    req.onerror = () => reject(req.error || new Error('Failed reading backup vault.'));
    tx.oncomplete = () => db.close();
  });
}

async function putBackupEntry(entry: StoredBackupEntry): Promise<void> {
  const db = await openVaultDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(entry);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error || new Error('Failed saving backup to browser vault.'));
    };
  });
}

export async function archiveWorldZipFile(
  profileId: string,
  file: File,
  label = ''
): Promise<WorldBackupRecord> {
  if (file.size === 0) throw new Error('Selected archive is empty.');
  if (file.size > MAX_BROWSER_BACKUP_BYTES) {
    throw new Error('Archive exceeds the 250 MB browser preview limit. Use the Tauri 2 desktop app for huge worlds.');
  }

  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  const listing = listZipEntryNames(bytes);
  if (!listing.validHeader || listing.error) {
    throw new Error(listing.error || 'Selected file is not a valid ZIP archive.');
  }

  const inspection = inspectWorldArchiveEntries(listing.entries, file.name);
  if (!inspection.valid) {
    throw new Error(inspection.issues[0] || 'Archive does not contain a valid Minecraft world save.');
  }

  const sha256 = await computeSha256Hex(buffer);
  const fileName = buildBackupFileName(inspection.inferredWorldName);
  const record: WorldBackupRecord = {
    id: `wb-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    profileId,
    worldName: inspection.inferredWorldName,
    label: label.trim().slice(0, 80),
    fileName,
    sizeBytes: bytes.byteLength,
    sha256,
    entryCount: inspection.entryCount,
    regionCount: inspection.regionCount,
    hasLevelDat: inspection.hasLevelDat,
    hasNether: inspection.hasNether,
    hasEnd: inspection.hasEnd,
    hasDatapacks: inspection.hasDatapacks,
    source: 'browser-zip',
    createdAt: new Date().toISOString(),
    lastRestoredAt: null,
  };

  await putBackupEntry({
    record,
    blob: new Blob([bytes], { type: 'application/zip' }),
  });

  return record;
}

export async function archiveWorldFolderFiles(
  profileId: string,
  fileList: FileList | File[],
  label = ''
): Promise<WorldBackupRecord> {
  const files = Array.from(fileList);
  if (files.length === 0) throw new Error('Selected folder is empty.');

  let totalBytes = 0;
  for (const f of files) totalBytes += f.size;
  if (totalBytes > MAX_BROWSER_BACKUP_BYTES) {
    throw new Error('World folder exceeds the 250 MB browser preview limit. Use the Tauri 2 desktop app for huge worlds.');
  }

  const entries: Array<{ path: string; data: Uint8Array }> = [];
  const entryNames: string[] = [];
  for (const f of files) {
    const rel = ((f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name).replace(/\\/g, '/');
    const data = new Uint8Array(await f.arrayBuffer());
    entries.push({ path: rel, data });
    entryNames.push(rel);
  }

  const fallbackRoot = sanitizeWorldName(entryNames[0]?.split('/')[0] || 'World Save');
  const inspection = inspectWorldArchiveEntries(entryNames, fallbackRoot);
  if (!inspection.valid) {
    throw new Error(inspection.issues[0] || 'Selected folder does not contain a Minecraft level.dat file.');
  }

  const zipBytes = buildStoredZipArchive(entries);
  const sha256 = await computeSha256Hex(zipBytes.buffer as ArrayBuffer);
  const fileName = buildBackupFileName(inspection.inferredWorldName);

  const record: WorldBackupRecord = {
    id: `wb-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    profileId,
    worldName: inspection.inferredWorldName,
    label: label.trim().slice(0, 80),
    fileName,
    sizeBytes: zipBytes.byteLength,
    sha256,
    entryCount: inspection.entryCount,
    regionCount: inspection.regionCount,
    hasLevelDat: inspection.hasLevelDat,
    hasNether: inspection.hasNether,
    hasEnd: inspection.hasEnd,
    hasDatapacks: inspection.hasDatapacks,
    source: 'browser-folder',
    createdAt: new Date().toISOString(),
    lastRestoredAt: null,
  };

  await putBackupEntry({
    record,
    blob: new Blob([zipBytes as BlobPart], { type: 'application/zip' }),
  });

  return record;
}

export async function getVerifiedBackupBlob(
  id: string
): Promise<{ record: WorldBackupRecord; blob: Blob }> {
  const db = await openVaultDb();
  const entry = await new Promise<StoredBackupEntry | undefined>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).get(id);
    req.onsuccess = () => resolve(req.result as StoredBackupEntry | undefined);
    req.onerror = () => reject(req.error || new Error('Failed reading backup archive.'));
    tx.oncomplete = () => db.close();
  });

  if (!entry) throw new Error('Backup archive was not found in the browser vault.');

  const buffer = await entry.blob.arrayBuffer();
  const actualSha256 = await computeSha256Hex(buffer);
  if (actualSha256 !== entry.record.sha256) {
    throw new Error('Integrity check failed: stored backup SHA-256 checksum does not match.');
  }

  return entry;
}

export async function markBackupRestored(id: string): Promise<WorldBackupRecord> {
  const entry = await getVerifiedBackupBlob(id);
  const updated: WorldBackupRecord = {
    ...entry.record,
    lastRestoredAt: new Date().toISOString(),
  };
  await putBackupEntry({ record: updated, blob: entry.blob });
  return updated;
}

export async function deleteBackupRecord(id: string): Promise<void> {
  const db = await openVaultDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(id);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error || new Error('Failed deleting backup from browser vault.'));
    };
  });
}

export function triggerBlobDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}
