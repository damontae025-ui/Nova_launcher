import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  FileArchive,
  Loader2,
  Package,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import { fetchModrinthVersions } from '../services/api';
import { tauriBridge } from '../services/tauriBridge';
import type {
  GameProfile,
  InstalledMod,
  ModpackExportOptions,
  ModpackFormat,
} from '../types/launcher';
import { LOADER_LABELS } from '../utils/launcherLogic';
import { buildModpackArchive, computeSha256Hex } from '../utils/modpackUtils';
import { formatShortSha256 } from '../utils/worldBackupUtils';
import { triggerBlobDownload } from '../utils/worldBackupVault';

interface ModpackExportModalProps {
  open: boolean;
  onClose: () => void;
  profile: GameProfile | null;
  defaultAuthor?: string;
  onUpdateProfileItems?: (
    profileId: string,
    patch: Partial<Pick<GameProfile, 'mods' | 'shaders' | 'resourcePacks'>>
  ) => void;
}

export function ModpackExportModal({
  open,
  onClose,
  profile,
  defaultAuthor,
  onUpdateProfileItems,
}: ModpackExportModalProps) {
  const [format, setFormat] = useState<ModpackFormat>('modrinth');
  const [versionId, setVersionId] = useState('1.0.0');
  const [author, setAuthor] = useState(defaultAuthor || 'NOVA Player');
  const [summary, setSummary] = useState('');
  const [includeMods, setIncludeMods] = useState(true);
  const [includeShaders, setIncludeShaders] = useState(true);
  const [includeResourcePacks, setIncludeResourcePacks] = useState(true);
  const [includeDisabled, setIncludeDisabled] = useState(false);
  const [includeOptionsOverride, setIncludeOptionsOverride] = useState(true);
  const [showManifest, setShowManifest] = useState(false);
  const [busy, setBusy] = useState<'enrich' | 'export' | null>(null);
  const [copiedJson, setCopiedJson] = useState(false);
  const [status, setStatus] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    if (!open || !profile) return;
    setSummary(profile.description || '');
    setAuthor(defaultAuthor || 'NOVA Player');
    setStatus(null);
    setShowManifest(false);
    setCopiedJson(false);
  }, [open, profile?.id, defaultAuthor]);

  const options: ModpackExportOptions = useMemo(
    () => ({
      format,
      versionId,
      author,
      summary,
      includeMods,
      includeShaders,
      includeResourcePacks,
      includeDisabled,
      includeOptionsOverride,
    }),
    [
      format,
      versionId,
      author,
      summary,
      includeMods,
      includeShaders,
      includeResourcePacks,
      includeDisabled,
      includeOptionsOverride,
    ]
  );

  const preview = useMemo(() => {
    if (!profile) return null;
    return buildModpackArchive(profile, options);
  }, [profile, options]);

  const missingSha1Count = useMemo(() => {
    if (!profile) return 0;
    const pool = [
      ...(includeMods ? profile.mods : []),
      ...(includeShaders ? profile.shaders : []),
      ...(includeResourcePacks ? profile.resourcePacks : []),
    ].filter((i) => includeDisabled || i.enabled);
    return pool.filter((item) => !item.sha1 || !/^[a-f0-9]{40}$/i.test(item.sha1)).length;
  }, [profile, includeMods, includeShaders, includeResourcePacks, includeDisabled]);

  if (!open || !profile || !preview) return null;

  const resolveMissingHashes = async (targetProfile: GameProfile): Promise<GameProfile> => {
    const enrichList = async (items: InstalledMod[], isMod: boolean): Promise<InstalledMod[]> => {
      const updated: InstalledMod[] = [];
      for (const item of items) {
        if (item.sha1 && /^[a-f0-9]{40}$/i.test(item.sha1)) {
          updated.push(item);
          continue;
        }
        try {
          const versions = await fetchModrinthVersions(
            item.projectId,
            targetProfile.mcVersion,
            isMod ? targetProfile.loader : undefined
          );
          const matchedVersion =
            versions.find((v) => v.id === item.versionId) || versions[0];
          const matchedFile =
            matchedVersion?.files.find((f) => f.filename === item.fileName) ||
            matchedVersion?.files.find((f) => f.primary) ||
            matchedVersion?.files[0];

          if (matchedFile) {
            updated.push({
              ...item,
              sha1: matchedFile.hashes?.sha1 || item.sha1 || null,
              sha512: matchedFile.hashes?.sha512 || item.sha512,
              downloadUrl: matchedFile.url || item.downloadUrl,
              fileSize: matchedFile.size || item.fileSize,
            });
            continue;
          }
        } catch {
          // Keep existing item metadata if Modrinth lookup fails
        }
        updated.push(item);
      }
      return updated;
    };

    const nextMods = includeMods ? await enrichList(targetProfile.mods, true) : targetProfile.mods;
    const nextShaders = includeShaders
      ? await enrichList(targetProfile.shaders, false)
      : targetProfile.shaders;
    const nextPacks = includeResourcePacks
      ? await enrichList(targetProfile.resourcePacks, false)
      : targetProfile.resourcePacks;

    onUpdateProfileItems?.(targetProfile.id, {
      mods: nextMods,
      shaders: nextShaders,
      resourcePacks: nextPacks,
    });

    return {
      ...targetProfile,
      mods: nextMods,
      shaders: nextShaders,
      resourcePacks: nextPacks,
    };
  };

  const handleEnrichHashes = async () => {
    setBusy('enrich');
    setStatus(null);
    try {
      const enriched = await resolveMissingHashes(profile);
      const after = buildModpackArchive(enriched, options);
      setStatus({
        kind: 'success',
        text: `Verified Modrinth hashes: ${after.includedFiles} item${after.includedFiles === 1 ? '' : 's'} ready for ${format === 'modrinth' ? '.mrpack' : 'CurseForge .zip'} export.`,
      });
    } catch (err) {
      setStatus({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Unable to reach Modrinth to fetch SHA-1 hashes.',
      });
    } finally {
      setBusy(null);
    }
  };

  const handleExport = async () => {
    setBusy('export');
    setStatus(null);
    try {
      let workingProfile = profile;
      if (format === 'modrinth' && missingSha1Count > 0) {
        workingProfile = await resolveMissingHashes(profile);
      }

      const built = buildModpackArchive(workingProfile, options);
      const sha256 = await computeSha256Hex(built.archiveBytes);

      if (tauriBridge.available()) {
        const savedPath = await tauriBridge.exportModpackArchive(
          built.fileName,
          built.archiveBytes
        );
        setStatus({
          kind: 'success',
          text: `Saved ${built.fileName} (${built.includedFiles} item${built.includedFiles === 1 ? '' : 's'}, sha256: ${formatShortSha256(sha256)}) to ${savedPath}.`,
        });
      } else {
        const safeCopy = new Uint8Array(built.archiveBytes.byteLength);
        safeCopy.set(built.archiveBytes);
        const blob = new Blob([safeCopy.buffer], { type: built.mimeType });
        triggerBlobDownload(blob, built.fileName);
        setStatus({
          kind: 'success',
          text: `Exported ${built.fileName} (${built.includedFiles} item${built.includedFiles === 1 ? '' : 's'}, ${built.overrideFiles.length} override${built.overrideFiles.length === 1 ? '' : 's'}, sha256: ${formatShortSha256(sha256)}).`,
        });
      }
    } catch (err) {
      setStatus({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Failed building modpack archive.',
      });
    } finally {
      setBusy(null);
    }
  };

  const handleCopyManifest = async () => {
    try {
      await navigator.clipboard.writeText(preview.manifestJson);
      setCopiedJson(true);
      setTimeout(() => setCopiedJson(false), 1800);
    } catch {
      // Ignore clipboard failures in restricted frames
    }
  };

  const totalSelectedInProfile =
    (includeMods ? profile.mods.length : 0) +
    (includeShaders ? profile.shaders.length : 0) +
    (includeResourcePacks ? profile.resourcePacks.length : 0);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="modpack-export-modal-title"
    >
      <div className="nova-enter flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-violet-500/25 bg-[#120f1c] shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-violet-500/12 px-6 py-5">
          <div className="min-w-0">
            <h2
              id="modpack-export-modal-title"
              className="font-display text-xl font-semibold text-[#f5f3fa]"
            >
              Export Modpack — {profile.name}
            </h2>
            <p className="mt-1 text-xs text-[#a59ab8]">
              {LOADER_LABELS[profile.loader]} · {profile.mcVersion}
              {profile.loaderVersion ? ` (${profile.loaderVersion})` : ''} ·{' '}
              <span className="font-mono tabular-nums">
                {profile.mods.length} mods · {profile.shaders.length} shaders · {profile.resourcePacks.length} packs
              </span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modpack exporter"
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

          {/* Format Picker */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => {
                setFormat('modrinth');
                setStatus(null);
              }}
              className={`rounded-xl border p-4 text-left transition-colors cursor-pointer ${
                format === 'modrinth'
                  ? 'border-violet-400/70 bg-violet-950/30'
                  : 'border-violet-500/18 bg-[#0b0912] hover:border-violet-500/35'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-display text-sm font-semibold text-white">
                  Modrinth (.mrpack)
                </span>
                <span className="font-mono text-[11px] text-violet-300">Recommended</span>
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-[#a59ab8]">
                Standard <code className="font-mono">modrinth.index.json</code> format with SHA-1/SHA-512 hashes. Auto-downloads on Modrinth App, Prism, and ATLauncher.
              </p>
            </button>

            <button
              type="button"
              onClick={() => {
                setFormat('curseforge');
                setStatus(null);
              }}
              className={`rounded-xl border p-4 text-left transition-colors cursor-pointer ${
                format === 'curseforge'
                  ? 'border-violet-400/70 bg-violet-950/30'
                  : 'border-violet-500/18 bg-[#0b0912] hover:border-violet-500/35'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-display text-sm font-semibold text-white">
                  CurseForge (.zip)
                </span>
                <span className="font-mono text-[11px] text-[#8d82a0]">manifest v1</span>
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-[#a59ab8]">
                Standard <code className="font-mono">manifest.json</code> + <code className="font-mono">modlist.html</code> + Modrinth source links without fake CurseForge project IDs.
              </p>
            </button>
          </div>

          {format === 'curseforge' && (
            <div className="flex items-start gap-2.5 rounded-xl border border-amber-500/25 bg-amber-950/20 px-4 py-3 text-xs text-amber-200/95">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
              <span>
                Because NOVA Launcher tracks Modrinth metadata rather than CurseForge numeric IDs,{' '}
                <code className="font-mono">manifest.json</code> leaves <code className="font-mono">files[]</code> empty and attaches verified links in{' '}
                <code className="font-mono">modlist.html</code> and{' '}
                <code className="font-mono">overrides/nova-modpack-sources.json</code>.
              </span>
            </div>
          )}

          {/* Metadata Fields */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="modpack-version" className="block text-xs text-[#a59ab8]">
                Pack version
              </label>
              <input
                id="modpack-version"
                type="text"
                value={versionId}
                onChange={(e) => setVersionId(e.target.value)}
                maxLength={32}
                placeholder="1.0.0"
                className="mt-1 w-full rounded-lg border border-violet-500/20 bg-[#0b0912] px-3 py-2 font-mono text-xs text-white focus:border-violet-400 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="modpack-author" className="block text-xs text-[#a59ab8]">
                Author
              </label>
              <input
                id="modpack-author"
                type="text"
                value={author}
                onChange={(e) => setAuthor(e.target.value)}
                maxLength={64}
                placeholder="NOVA Player"
                className="mt-1 w-full rounded-lg border border-violet-500/20 bg-[#0b0912] px-3 py-2 text-xs text-white focus:border-violet-400 focus:outline-none"
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="modpack-summary" className="block text-xs text-[#a59ab8]">
                Summary
              </label>
              <input
                id="modpack-summary"
                type="text"
                value={summary}
                onChange={(e) => setSummary(e.target.value)}
                maxLength={240}
                placeholder="Short description shown when importing the modpack"
                className="mt-1 w-full rounded-lg border border-violet-500/20 bg-[#0b0912] px-3 py-2 text-xs text-white placeholder:text-[#6f6485] focus:border-violet-400 focus:outline-none"
              />
            </div>
          </div>

          {/* Inclusion Options */}
          <div className="rounded-xl border border-violet-500/16 bg-[#0b0912] p-4">
            <div className="text-xs font-semibold text-[#f5f3fa]">Archive Contents</div>
            <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <label className="flex items-center gap-2.5 text-xs text-[#d7d0e5] cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeMods}
                  onChange={(e) => setIncludeMods(e.target.checked)}
                  className="h-4 w-4 accent-violet-500"
                />
                <span>
                  Mods <span className="font-mono text-[#8d82a0]">({profile.mods.length})</span>
                </span>
              </label>
              <label className="flex items-center gap-2.5 text-xs text-[#d7d0e5] cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeShaders}
                  onChange={(e) => setIncludeShaders(e.target.checked)}
                  className="h-4 w-4 accent-violet-500"
                />
                <span>
                  Shaders <span className="font-mono text-[#8d82a0]">({profile.shaders.length})</span>
                </span>
              </label>
              <label className="flex items-center gap-2.5 text-xs text-[#d7d0e5] cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeResourcePacks}
                  onChange={(e) => setIncludeResourcePacks(e.target.checked)}
                  className="h-4 w-4 accent-violet-500"
                />
                <span>
                  Resource packs{' '}
                  <span className="font-mono text-[#8d82a0]">({profile.resourcePacks.length})</span>
                </span>
              </label>
              <label className="flex items-center gap-2.5 text-xs text-[#d7d0e5] cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeOptionsOverride}
                  onChange={(e) => setIncludeOptionsOverride(e.target.checked)}
                  className="h-4 w-4 accent-violet-500"
                />
                <span>Include FPS options.txt override</span>
              </label>
              <label className="flex items-center gap-2.5 text-xs text-[#d7d0e5] sm:col-span-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeDisabled}
                  onChange={(e) => setIncludeDisabled(e.target.checked)}
                  className="h-4 w-4 accent-violet-500"
                />
                <span>
                  {format === 'modrinth'
                    ? 'Include disabled items (marked optional in Modrinth .mrpack)'
                    : 'Include disabled items in modlist & source list'}
                </span>
              </label>
            </div>
          </div>

          {/* Missing SHA-1 helper */}
          {format === 'modrinth' && missingSha1Count > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-violet-500/25 bg-violet-950/20 px-4 py-3 text-xs text-violet-200">
              <span>
                {missingSha1Count} installed item{missingSha1Count === 1 ? ' is' : 's are'} missing a SHA-1 hash required by <code className="font-mono">.mrpack</code>. NOVA will fetch them live from Modrinth before exporting.
              </span>
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => void handleEnrichHashes()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-violet-400/35 bg-[#1a142d] px-3 py-1.5 text-xs font-medium text-white hover:border-violet-400 disabled:opacity-50 cursor-pointer"
              >
                {busy === 'enrich' ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="h-3.5 w-3.5" />
                )}
                Verify hashes now
              </button>
            </div>
          )}

          {/* Archive Preview */}
          <div className="rounded-xl border border-violet-500/16 bg-[#0b0912] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#f5f3fa]">
                <FileArchive className="h-4 w-4 text-violet-300" />
                <span className="font-mono">{preview.fileName}</span>
              </div>
              <span className="inline-flex items-center gap-1 font-mono text-[11px] text-emerald-300/90">
                <ShieldCheck className="h-3.5 w-3.5" />
                {preview.includedFiles} item{preview.includedFiles === 1 ? '' : 's'} · {preview.entryPaths.length} archive entries
              </span>
            </div>

            <div className="flex flex-wrap gap-x-4 gap-y-1 font-mono text-[11px] text-[#8d82a0]">
              {preview.entryPaths.map((path) => (
                <span key={path}>{path}</span>
              ))}
            </div>

            {preview.skipped.length > 0 && (
              <div className="rounded-lg border border-amber-500/25 bg-amber-950/15 px-3 py-2 text-[11px] text-amber-200">
                <div className="font-medium">
                  {preview.skipped.length} item{preview.skipped.length === 1 ? '' : 's'} currently skipped:
                </div>
                <ul className="mt-1 space-y-0.5 text-amber-200/85">
                  {preview.skipped.slice(0, 5).map((s) => (
                    <li key={`${s.projectType}-${s.fileName}`}>
                      {s.title} — {s.reason}
                    </li>
                  ))}
                  {preview.skipped.length > 5 && (
                    <li>…and {preview.skipped.length - 5} more</li>
                  )}
                </ul>
              </div>
            )}

            {totalSelectedInProfile === 0 && (
              <p className="text-[11px] text-[#8d82a0]">
                No mods, shaders, or resource packs are installed yet. Exporting now creates a valid loader-configured starter modpack with your profile settings.
              </p>
            )}

            {/* Manifest JSON Toggle */}
            <div className="border-t border-violet-500/12 pt-2.5">
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setShowManifest((v) => !v)}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-violet-300 hover:text-white cursor-pointer"
                >
                  {showManifest ? (
                    <ChevronDown className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronRight className="h-3.5 w-3.5" />
                  )}
                  Preview {format === 'modrinth' ? 'modrinth.index.json' : 'manifest.json'}
                </button>
                {showManifest && (
                  <button
                    type="button"
                    onClick={() => void handleCopyManifest()}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-[#a59ab8] hover:text-white cursor-pointer"
                  >
                    {copiedJson ? (
                      <>
                        <CheckCircle2 className="h-3 w-3 text-emerald-300" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3" />
                        Copy JSON
                      </>
                    )}
                  </button>
                )}
              </div>
              {showManifest && (
                <pre className="mt-2 max-h-48 overflow-auto rounded-lg border border-violet-500/15 bg-[#07060b] p-3 font-mono text-[11px] leading-relaxed text-[#d7d0e5]">
                  {preview.manifestJson}
                </pre>
              )}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-violet-500/12 px-6 py-4">
          <div className="flex items-center gap-2 text-xs text-[#8d82a0]">
            <Package className="h-4 w-4 text-violet-300" />
            <span>
              {format === 'modrinth' ? 'Modrinth .mrpack v1' : 'CurseForge manifest v1'}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-violet-500/20 px-4 py-2 text-xs font-medium text-[#d7d0e5] hover:border-violet-400/45 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => void handleExport()}
              className="nova-btn-primary inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold text-white whitespace-nowrap disabled:opacity-50 cursor-pointer"
            >
              {busy === 'export' ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Download className="h-3.5 w-3.5" />
              )}
              {format === 'modrinth' ? 'Export .mrpack' : 'Export .zip'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
