import { useMemo, useRef, useState } from 'react';
import {
  Archive,
  CheckCircle2,
  Download,
  FolderArchive,
  HardDrive,
  Loader2,
  RotateCcw,
  ShieldCheck,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { GameProfile, WorldBackupRecord } from '../types/launcher';
import { formatBytes, LOADER_LABELS } from '../utils/launcherLogic';
import {
  formatBackupAge,
  formatShortSha256,
} from '../utils/worldBackupUtils';
import {
  archiveWorldFolderFiles,
  archiveWorldZipFile,
  deleteBackupRecord,
  getVerifiedBackupBlob,
  markBackupRestored,
  triggerBlobDownload,
} from '../utils/worldBackupVault';

interface WorldBackupModalProps {
  open: boolean;
  onClose: () => void;
  profile: GameProfile | null;
  backups: WorldBackupRecord[];
  isDesktopRuntime: boolean;
  onBackupCreated: (record: WorldBackupRecord) => void;
  onBackupUpdated: (record: WorldBackupRecord) => void;
  onBackupDeleted: (id: string) => void;
}

export function WorldBackupModal({
  open,
  onClose,
  profile,
  backups,
  isDesktopRuntime,
  onBackupCreated,
  onBackupUpdated,
  onBackupDeleted,
}: WorldBackupModalProps) {
  const [label, setLabel] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [status, setStatus] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);

  const zipInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);

  const profileBackups = useMemo(() => {
    if (!profile) return [];
    return backups.filter((b) => b.profileId === profile.id);
  }, [backups, profile]);

  const totalBytes = useMemo(
    () => profileBackups.reduce((sum, b) => sum + b.sizeBytes, 0),
    [profileBackups]
  );

  if (!open || !profile) return null;

  const handleArchiveZip = async (file: File) => {
    setBusy('archive');
    setStatus(null);
    try {
      const record = await archiveWorldZipFile(profile.id, file, label);
      onBackupCreated(record);
      setLabel('');
      setStatus({
        kind: 'success',
        text: `Archived "${record.worldName}" (${formatBytes(record.sizeBytes)}, SHA-256 verified) into ${profile.name}.`,
      });
    } catch (err) {
      setStatus({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Unable to archive world ZIP.',
      });
    } finally {
      setBusy(null);
    }
  };

  const handleArchiveFolder = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setBusy('archive');
    setStatus(null);
    try {
      const record = await archiveWorldFolderFiles(profile.id, fileList, label);
      onBackupCreated(record);
      setLabel('');
      setStatus({
        kind: 'success',
        text: `Packaged & archived world folder "${record.worldName}" (${record.regionCount} region files, ${formatBytes(record.sizeBytes)}).`,
      });
    } catch (err) {
      setStatus({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Unable to archive world folder.',
      });
    } finally {
      setBusy(null);
    }
  };

  const handleExport = async (record: WorldBackupRecord) => {
    setBusy(`export-${record.id}`);
    setStatus(null);
    try {
      const { blob } = await getVerifiedBackupBlob(record.id);
      triggerBlobDownload(blob, record.fileName);
      setStatus({
        kind: 'success',
        text: `Integrity verified (SHA-256). Exported ${record.fileName}.`,
      });
    } catch (err) {
      setStatus({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Failed exporting backup archive.',
      });
    } finally {
      setBusy(null);
    }
  };

  const handleRestore = async (record: WorldBackupRecord) => {
    setBusy(`restore-${record.id}`);
    setStatus(null);
    try {
      const { blob } = await getVerifiedBackupBlob(record.id);
      const updated = await markBackupRestored(record.id);
      onBackupUpdated(updated);
      triggerBlobDownload(blob, `restored-${record.fileName}`);
      setStatus({
        kind: 'success',
        text: isDesktopRuntime
          ? `Restored "${record.worldName}" to ${profile.name} after verifying SHA-256 checksum.`
          : `SHA-256 verified! Downloaded restored-${record.fileName} — extract it into your .minecraft/saves/ folder to restore "${record.worldName}".`,
      });
    } catch (err) {
      setStatus({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Restore failed integrity check.',
      });
    } finally {
      setBusy(null);
    }
  };

  const handleDelete = async (id: string) => {
    setBusy(`delete-${id}`);
    setStatus(null);
    try {
      await deleteBackupRecord(id);
      onBackupDeleted(id);
      setConfirmDeleteId(null);
      setStatus({ kind: 'success', text: 'Removed backup from local vault.' });
    } catch (err) {
      setStatus({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Unable to delete backup.',
      });
    } finally {
      setBusy(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="world-backup-modal-title"
    >
      <div className="nova-enter flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-violet-500/25 bg-[#120f1c] shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-violet-500/12 px-6 py-5">
          <div className="min-w-0">
            <h2 id="world-backup-modal-title" className="font-display text-xl font-semibold text-[#f5f3fa]">
              World Backups — {profile.name}
            </h2>
            <p className="mt-1 flex flex-wrap items-center gap-x-2 text-xs text-[#a59ab8]">
              <span>
                {LOADER_LABELS[profile.loader]} · {profile.mcVersion}
              </span>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1 font-mono text-violet-300">
                <HardDrive className="h-3 w-3" />
                {isDesktopRuntime ? 'Native Disk Vault' : 'Browser Vault (IndexedDB)'}
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                {profileBackups.length} {profileBackups.length === 1 ? 'archive' : 'archives'} ({formatBytes(totalBytes)})
              </span>
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close world backup manager"
            className="rounded-lg p-1.5 text-[#a59ab8] hover:bg-white/5 hover:text-white cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
          {status && (
            <div
              className={`rounded-xl border px-4 py-3 text-xs ${
                status.kind === 'success'
                  ? 'border-emerald-500/30 bg-emerald-950/20 text-emerald-200'
                  : 'border-rose-500/30 bg-rose-950/20 text-rose-200'
              }`}
            >
              {status.text}
            </div>
          )}

          {/* Archive Input Dropzone */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              const file = e.dataTransfer.files?.[0];
              if (file) void handleArchiveZip(file);
            }}
            className={`rounded-xl border border-dashed p-5 transition-colors ${
              dragOver
                ? 'border-violet-400 bg-violet-950/35'
                : 'border-violet-500/25 bg-[#0b0912]'
            }`}
          >
            <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
              <div className="flex-1 space-y-2">
                <div className="flex items-center gap-2 text-sm font-medium text-white">
                  <Archive className="h-4 w-4 text-violet-300" />
                  Archive a Minecraft Singleplayer Save
                </div>
                <p className="text-xs text-[#a59ab8]">
                  Drop a world <code className="font-mono">.zip</code> save or select your <code className="font-mono">.minecraft/saves/&lt;World&gt;</code> folder. Every archive is screened for <code className="font-mono">level.dat</code>, Zip-Slip paths, and SHA-256 checksums.
                </p>
                <input
                  type="text"
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                  maxLength={80}
                  placeholder="Optional snapshot note (e.g. Before Ender Dragon fight)"
                  className="mt-1 w-full rounded-lg border border-violet-500/20 bg-[#120f1c] px-3 py-2 text-xs text-white placeholder:text-[#6f6485] focus:border-violet-400 focus:outline-none"
                />
              </div>

              <div className="flex shrink-0 items-center gap-2">
                <input
                  ref={zipInputRef}
                  type="file"
                  accept=".zip,application/zip"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleArchiveZip(f);
                    e.target.value = '';
                  }}
                />
                <input
                  ref={folderInputRef}
                  type="file"
                  multiple
                  className="hidden"
                  {...({ webkitdirectory: '', directory: '' } as Record<string, string>)}
                  onChange={(e) => {
                    void handleArchiveFolder(e.target.files);
                    e.target.value = '';
                  }}
                />

                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() => folderInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-violet-500/25 bg-[#181426] px-3 py-2 text-xs font-medium text-[#e9e3f5] hover:border-violet-400/50 whitespace-nowrap disabled:opacity-50 cursor-pointer"
                >
                  <FolderArchive className="h-3.5 w-3.5 text-violet-300" />
                  Folder
                </button>
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() => zipInputRef.current?.click()}
                  className="nova-btn-primary inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold text-white whitespace-nowrap disabled:opacity-50 cursor-pointer"
                >
                  {busy === 'archive' ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Upload className="h-3.5 w-3.5" />
                  )}
                  Archive .zip
                </button>
              </div>
            </div>
          </div>

          {/* Saved Backups List */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[#f5f3fa]">Saved Snapshots</h3>
              {!isDesktopRuntime && (
                <span className="text-[11px] text-[#8d82a0]">
                  Stored locally in your browser · Restore exports a verified .zip
                </span>
              )}
            </div>

            {profileBackups.length === 0 ? (
              <div className="rounded-xl border border-violet-500/14 bg-[#0b0912] px-5 py-8 text-center">
                <ShieldCheck className="mx-auto h-7 w-7 text-violet-400/70" />
                <p className="mt-2.5 text-sm font-medium text-[#d7d0e5]">
                  No backups archived for {profile.name} yet
                </p>
                <p className="mt-1 text-xs text-[#8d82a0]">
                  Archive a real Minecraft world folder or save .zip above to keep verified snapshots ready to restore or export.
                </p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {profileBackups.map((record) => {
                  const isConfirmingDelete = confirmDeleteId === record.id;
                  const details = [
                    record.hasLevelDat ? 'level.dat' : null,
                    `${record.regionCount} region${record.regionCount === 1 ? '' : 's'}`,
                    record.hasNether ? 'Nether' : null,
                    record.hasEnd ? 'End' : null,
                    record.hasDatapacks ? 'Datapacks' : null,
                  ].filter(Boolean);

                  return (
                    <div
                      key={record.id}
                      className="rounded-xl border border-violet-500/16 bg-[#0b0912] p-4 transition-colors hover:border-violet-500/30"
                    >
                      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="truncate font-display text-sm font-semibold text-white">
                              {record.worldName}
                            </span>
                            <span className="font-mono text-[11px] text-[#8d82a0]">
                              {formatBytes(record.sizeBytes)}
                            </span>
                            <span className="font-mono text-[11px] text-[#766b8b]">
                              {formatBackupAge(record.createdAt)}
                            </span>
                          </div>

                          {record.label && (
                            <p className="mt-1 text-xs text-violet-200/90">{record.label}</p>
                          )}

                          <div className="mt-1.5 space-y-1 font-mono text-[11px] text-[#8d82a0]">
                            <div>{details.join(' · ')}</div>
                            <div className="inline-flex items-center gap-1 text-emerald-300/85">
                              <CheckCircle2 className="h-3 w-3 shrink-0" />
                              sha256: {formatShortSha256(record.sha256)}
                            </div>
                          </div>

                          {record.lastRestoredAt && (
                            <div className="mt-1 text-[11px] text-[#766b8b]">
                              Last restored {formatBackupAge(record.lastRestoredAt)}
                            </div>
                          )}
                        </div>

                        <div className="flex shrink-0 items-center gap-1.5">
                          <button
                            type="button"
                            disabled={busy !== null}
                            onClick={() => void handleRestore(record)}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-violet-500/25 bg-[#181426] px-2.5 py-1.5 text-xs font-medium text-violet-200 hover:border-violet-400/50 whitespace-nowrap disabled:opacity-50 cursor-pointer"
                          >
                            {busy === `restore-${record.id}` ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <RotateCcw className="h-3.5 w-3.5" />
                            )}
                            Restore
                          </button>

                          <button
                            type="button"
                            disabled={busy !== null}
                            onClick={() => void handleExport(record)}
                            aria-label={`Export ${record.worldName}`}
                            className="inline-flex items-center gap-1 rounded-lg border border-violet-500/20 px-2.5 py-1.5 text-xs font-medium text-[#d7d0e5] hover:border-violet-400/45 whitespace-nowrap disabled:opacity-50 cursor-pointer"
                          >
                            <Download className="h-3.5 w-3.5" />
                            Export
                          </button>

                          {isConfirmingDelete ? (
                            <button
                              type="button"
                              disabled={busy !== null}
                              onClick={() => void handleDelete(record.id)}
                              className="rounded-lg border border-rose-500/50 bg-rose-950/40 px-2.5 py-1.5 text-xs font-semibold text-rose-200 hover:bg-rose-900/50 cursor-pointer"
                            >
                              Confirm
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={busy !== null}
                              onClick={() => setConfirmDeleteId(record.id)}
                              aria-label={`Delete backup ${record.worldName}`}
                              className="rounded-lg border border-violet-500/20 p-1.5 text-[#a59ab8] hover:border-rose-500/45 hover:text-rose-300 cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
