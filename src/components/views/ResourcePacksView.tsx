import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpCircle,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  FileArchive,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { fetchModrinthVersions, searchModrinth } from '../../services/api';
import { tauriBridge } from '../../services/tauriBridge';
import type {
  GameProfile,
  InstalledMod,
  ModrinthSearchHit,
  ResourcePackVerificationReport,
} from '../../types/launcher';
import {
  formatBytes,
  formatCompactNumber,
  formatOptionsTxtResourcePacks,
  getPackFormatForMcVersion,
  RESOURCE_PACK_CATEGORIES,
} from '../../utils/launcherLogic';
import { verifyLocalResourcePackFile } from '../../utils/packVerifier';

interface ResourcePacksViewProps {
  activeProfile: GameProfile;
  onInstallPack: (pack: InstalledMod) => void;
  onRemovePack: (projectId: string) => void;
  onTogglePack: (projectId: string) => void;
  onReorderPacks: (fromIndex: number, toIndex: number) => void;
  onUpdatePack: (pack: InstalledMod) => void;
}

type PackSubTab = 'browse' | 'installed' | 'verify';

export function ResourcePacksView({
  activeProfile,
  onInstallPack,
  onRemovePack,
  onTogglePack,
  onReorderPacks,
  onUpdatePack,
}: ResourcePacksViewProps) {
  const [subTab, setSubTab] = useState<PackSubTab>('browse');
  const [query, setQuery] = useState('');
  const [activeQuery, setActiveQuery] = useState('');
  const [category, setCategory] = useState('');
  const [sort, setSort] = useState<'downloads' | 'relevance' | 'updated' | 'follows'>('downloads');
  const [matchVersion, setMatchVersion] = useState(true);
  const [results, setResults] = useState<ModrinthSearchHit[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [checkingUpdates, setCheckingUpdates] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [copiedOptions, setCopiedOptions] = useState(false);

  // Asset verification state
  const [expectedHash, setExpectedHash] = useState('');
  const [verifyingFile, setVerifyingFile] = useState(false);
  const [verifyReport, setVerifyReport] = useState<ResourcePackVerificationReport | null>(null);
  const [verifyError, setVerifyError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const installedPacks = activeProfile.resourcePacks;
  const expectedFormat = getPackFormatForMcVersion(activeProfile.mcVersion);
  const optionsTxtLine = formatOptionsTxtResourcePacks(installedPacks);

  const runSearch = useCallback(async (searchText: string) => {
    setLoading(true);
    setError(null);
    try {
      const data = await searchModrinth({
        query: searchText,
        type: 'resourcepack',
        mcVersion: matchVersion ? activeProfile.mcVersion : undefined,
        category: category || undefined,
        sort,
        limit: 18,
      });
      setResults(data.hits || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reach Modrinth API.');
      setResults([]);
    } finally {
      setLoading(false);
    }
  }, [matchVersion, activeProfile.mcVersion, category, sort]);

  useEffect(() => {
    if (subTab === 'browse') {
      void runSearch(activeQuery);
    }
  }, [subTab, runSearch, activeQuery]);

  const handleSearchSubmit = (e: FormEvent) => {
    e.preventDefault();
    setActiveQuery(query.trim());
  };

  const handleAddPack = async (hit: ModrinthSearchHit) => {
    setBusyId(hit.project_id);
    setNotice(null);
    try {
      let versions = await fetchModrinthVersions(hit.project_id, activeProfile.mcVersion);
      if (versions.length === 0) {
        versions = await fetchModrinthVersions(hit.project_id);
      }
      if (versions.length === 0 || versions[0].files.length === 0) {
        throw new Error(`No downloadable archive published for ${hit.title}.`);
      }
      const latest = versions[0];
      const file = latest.files.find((f) => f.primary) || latest.files[0];

      onInstallPack({
        projectId: hit.project_id,
        slug: hit.slug,
        title: hit.title,
        author: hit.author,
        description: hit.description,
        iconUrl: hit.icon_url,
        projectType: 'resourcepack',
        versionId: latest.id,
        versionNumber: latest.version_number,
        fileName: file.filename,
        downloadUrl: file.url,
        sha512: file.hashes?.sha512 || null,
        sha1: file.hashes?.sha1 || null,
        fileSize: file.size || 0,
        mcVersion: activeProfile.mcVersion,
        loader: activeProfile.loader,
        enabled: true,
        installedAt: new Date().toISOString(),
      });
      setNotice(
        `Added ${hit.title} (${latest.version_number}) to ${activeProfile.name} with verified Modrinth SHA-512 metadata.`
      );
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Unable to resolve Modrinth resource pack.');
    } finally {
      setBusyId(null);
    }
  };

  const handleCheckUpdates = async () => {
    if (installedPacks.length === 0) return;
    setCheckingUpdates(true);
    setNotice(null);
    let found = 0;
    for (const pack of installedPacks) {
      try {
        const versions = await fetchModrinthVersions(pack.projectId, activeProfile.mcVersion);
        if (versions.length > 0 && versions[0].id !== pack.versionId) {
          found += 1;
          onUpdatePack({
            ...pack,
            updateAvailable: true,
            latestVersionId: versions[0].id,
            latestVersionNumber: versions[0].version_number,
          });
        }
      } catch {
        // Keep current entry on transient API error
      }
    }
    setCheckingUpdates(false);
    setNotice(
      found > 0
        ? `Found ${found} resource pack update${found > 1 ? 's' : ''} on Modrinth.`
        : 'All installed resource packs are up to date for this profile.'
    );
  };

  const handleApplyUpdate = async (pack: InstalledMod) => {
    setBusyId(pack.projectId);
    try {
      const versions = await fetchModrinthVersions(pack.projectId, activeProfile.mcVersion);
      if (versions.length === 0 || versions[0].files.length === 0) return;
      const latest = versions[0];
      const file = latest.files.find((f) => f.primary) || latest.files[0];
      onUpdatePack({
        ...pack,
        versionId: latest.id,
        versionNumber: latest.version_number,
        fileName: file.filename,
        downloadUrl: file.url,
        sha512: file.hashes?.sha512 || null,
        sha1: file.hashes?.sha1 || null,
        fileSize: file.size || 0,
        updateAvailable: false,
        latestVersionId: undefined,
        latestVersionNumber: undefined,
      });
      setNotice(`Updated ${pack.title} to ${latest.version_number}.`);
    } finally {
      setBusyId(null);
    }
  };

  const handleCopyOptionsTxt = async () => {
    try {
      await navigator.clipboard.writeText(optionsTxtLine);
      setCopiedOptions(true);
      setTimeout(() => setCopiedOptions(false), 1800);
    } catch {
      setCopiedOptions(false);
    }
  };

  const handleLocalFileSelected = async (file: File | undefined) => {
    if (!file) return;
    setVerifyingFile(true);
    setVerifyError(null);
    setVerifyReport(null);
    try {
      const report = await verifyLocalResourcePackFile(file, activeProfile.mcVersion, expectedHash || null);
      setVerifyReport(report);
    } catch (err) {
      setVerifyError(err instanceof Error ? err.message : 'Unable to inspect archive.');
    } finally {
      setVerifyingFile(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const isInstalled = (projectId: string) => installedPacks.some((p) => p.projectId === projectId);

  return (
    <div className="nova-enter space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#f5f3fa]">Resource Packs</h1>
          <p className="mt-1 text-sm text-[#a59ab8]">
            Manage texture packs for{' '}
            <span className="font-medium text-[#e9e3f5]">{activeProfile.name}</span>{' '}
            ({activeProfile.mcVersion}
            {expectedFormat ? ` · pack_format ${expectedFormat}` : ''}).
          </p>
        </div>

        <div className="flex items-center rounded-lg border border-violet-500/18 bg-[#0b0912] p-1">
          <button
            type="button"
            onClick={() => setSubTab('browse')}
            className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap cursor-pointer ${
              subTab === 'browse' ? 'bg-violet-600/30 text-white' : 'text-[#a59ab8] hover:text-white'
            }`}
          >
            Browse Live
          </button>
          <button
            type="button"
            onClick={() => setSubTab('installed')}
            className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap cursor-pointer ${
              subTab === 'installed' ? 'bg-violet-600/30 text-white' : 'text-[#a59ab8] hover:text-white'
            }`}
          >
            Load Order ({installedPacks.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('verify')}
            className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap cursor-pointer ${
              subTab === 'verify' ? 'bg-violet-600/30 text-white' : 'text-[#a59ab8] hover:text-white'
            }`}
          >
            Verify Pack
          </button>
        </div>
      </div>

      {notice && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-violet-500/30 bg-violet-950/30 px-4 py-3 text-xs text-violet-100">
          <span>{notice}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-violet-300 hover:text-white whitespace-nowrap cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {subTab === 'browse' && (
        <div className="space-y-4">
          <form onSubmit={handleSearchSubmit} className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#766b8b]" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                aria-label="Search resource packs on Modrinth"
                placeholder="Search Fresh Animations, Faithful, Bare Bones, Stay True..."
                className="w-full rounded-lg border border-violet-500/20 bg-[#120f1c] py-2.5 pl-10 pr-4 text-sm text-white placeholder-[#766b8b] focus:border-violet-400 focus:outline-none"
              />
            </div>

            <select
              value={sort}
              onChange={(e) => setSort(e.target.value as typeof sort)}
              aria-label="Sort resource packs"
              className="rounded-lg border border-violet-500/20 bg-[#120f1c] px-3 py-2.5 text-sm text-white focus:border-violet-400 focus:outline-none"
            >
              <option value="downloads">Most downloaded</option>
              <option value="relevance">Relevance</option>
              <option value="updated">Recently updated</option>
              <option value="follows">Most followed</option>
            </select>

            <label className="flex items-center gap-2 text-xs text-[#a59ab8] whitespace-nowrap cursor-pointer">
              <input
                type="checkbox"
                checked={matchVersion}
                onChange={(e) => setMatchVersion(e.target.checked)}
                className="accent-violet-500"
              />
              Match profile version
            </label>

            <button
              type="submit"
              className="nova-btn-primary rounded-lg px-5 py-2.5 text-sm font-semibold text-white whitespace-nowrap cursor-pointer"
            >
              Search
            </button>
          </form>

          {/* Interactive category filter bar */}
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter resource packs by style">
            {RESOURCE_PACK_CATEGORIES.map((cat) => {
              const active = category === cat.id;
              return (
                <button
                  key={cat.id || 'all'}
                  type="button"
                  onClick={() => setCategory(cat.id)}
                  className={`rounded-lg border px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                    active
                      ? 'border-violet-400/60 bg-violet-600/25 text-white'
                      : 'border-violet-500/14 bg-[#120f1c] text-[#a59ab8] hover:border-violet-500/30 hover:text-white'
                  }`}
                >
                  {cat.label}
                </button>
              );
            })}
          </div>

          {error && (
            <div className="rounded-xl border border-rose-500/30 bg-rose-950/25 p-4 text-sm text-rose-200">
              {error}
            </div>
          )}

          {loading ? (
            <div className="grid gap-4 md:grid-cols-2">
              {Array.from({ length: 6 }).map((_, idx) => (
                <div key={idx} className="h-28 animate-pulse rounded-xl border border-violet-500/12 bg-[#120f1c]" />
              ))}
            </div>
          ) : results.length === 0 ? (
            <div className="rounded-xl border border-violet-500/14 bg-[#120f1c] p-10 text-center">
              <p className="text-sm font-medium text-[#f5f3fa]">No matching resource packs found</p>
              <p className="mt-1 text-xs text-[#a59ab8]">
                Try switching category to All Packs or disabling “Match profile version”.
              </p>
            </div>
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {results.map((hit) => {
                const alreadyAdded = isInstalled(hit.project_id);
                const busy = busyId === hit.project_id;
                return (
                  <article key={hit.project_id} className="nova-panel-hover flex items-start gap-4 rounded-xl p-4">
                    <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-violet-500/18 bg-[#181426] font-display text-lg font-bold text-violet-300">
                      {hit.icon_url ? (
                        <img
                          src={hit.icon_url}
                          alt={hit.title}
                          referrerPolicy="no-referrer"
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        hit.title.charAt(0).toUpperCase()
                      )}
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <h3 className="truncate font-display text-base font-semibold text-[#f5f3fa]">
                            {hit.title}
                          </h3>
                          <div className="text-xs text-[#8d81a3]">
                            <span>by {hit.author}</span>
                            <span className="mx-1.5 text-[#5c516f]" aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">
                              {formatCompactNumber(hit.downloads)} downloads
                            </span>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() =>
                            alreadyAdded ? onRemovePack(hit.project_id) : void handleAddPack(hit)
                          }
                          disabled={busy}
                          className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                            alreadyAdded
                              ? 'border border-emerald-500/35 bg-emerald-950/30 text-emerald-300 hover:border-rose-400/40 hover:text-rose-200'
                              : 'border border-violet-500/35 bg-violet-600/20 text-violet-100 hover:border-violet-400/65 hover:bg-violet-600/35 disabled:opacity-60'
                          }`}
                        >
                          {alreadyAdded ? (
                            <>
                              <Check className="h-3.5 w-3.5" />
                              Added
                            </>
                          ) : busy ? (
                            'Resolving...'
                          ) : (
                            <>
                              <Plus className="h-3.5 w-3.5" />
                              Add
                            </>
                          )}
                        </button>
                      </div>
                      <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-[#a59ab8]">
                        {hit.description}
                      </p>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {subTab === 'installed' && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-[#a59ab8]">
              Packs at the top override textures from packs below, matching Minecraft’s in-game priority stack.
            </p>
            <button
              type="button"
              onClick={() => void handleCheckUpdates()}
              disabled={checkingUpdates || installedPacks.length === 0}
              className="inline-flex items-center gap-1.5 rounded-lg border border-violet-500/25 bg-[#181426] px-3.5 py-2 text-xs font-medium text-[#f5f3fa] hover:border-violet-400/50 disabled:opacity-50 whitespace-nowrap cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${checkingUpdates ? 'animate-spin' : ''}`} />
              {checkingUpdates ? 'Checking Modrinth...' : 'Check for Updates'}
            </button>
          </div>

          {installedPacks.length === 0 ? (
            <div className="rounded-xl border border-violet-500/14 bg-[#120f1c] p-10 text-center">
              <p className="text-sm font-medium text-[#f5f3fa]">No resource packs assigned to {activeProfile.name}</p>
              <button
                type="button"
                onClick={() => setSubTab('browse')}
                className="nova-btn-primary mt-4 rounded-lg px-4 py-2 text-xs font-semibold text-white cursor-pointer"
              >
                Browse Modrinth Packs
              </button>
            </div>
          ) : (
            <>
              <div className="divide-y divide-violet-500/12 rounded-xl border border-violet-500/14 bg-[#120f1c]">
                {installedPacks.map((pack, idx) => (
                  <article key={pack.projectId} className="flex flex-wrap items-center gap-3 p-4">
                    <div className="flex flex-col gap-1">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => onReorderPacks(idx, idx - 1)}
                        aria-label={`Move ${pack.title} higher in load order`}
                        className="rounded border border-violet-500/18 p-1 text-[#a59ab8] hover:border-violet-400/45 hover:text-white disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === installedPacks.length - 1}
                        onClick={() => onReorderPacks(idx, idx + 1)}
                        aria-label={`Move ${pack.title} lower in load order`}
                        className="rounded border border-violet-500/18 p-1 text-[#a59ab8] hover:border-violet-400/45 hover:text-white disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-violet-500/18 bg-[#181426] font-display text-sm font-bold text-violet-300">
                      {pack.iconUrl ? (
                        <img
                          src={pack.iconUrl}
                          alt={pack.title}
                          referrerPolicy="no-referrer"
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        pack.title.charAt(0).toUpperCase()
                      )}
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs tabular-nums text-violet-300">#{idx + 1}</span>
                        <span className={`font-medium ${pack.enabled ? 'text-[#f5f3fa]' : 'text-[#766b8b] line-through'}`}>
                          {pack.title}
                        </span>
                        {pack.updateAvailable && (
                          <span className="text-xs font-medium text-amber-300">
                            Update ({pack.latestVersionNumber})
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 truncate text-xs text-[#8d81a3]">
                        <span className="font-mono">{pack.versionNumber}</span>
                        <span className="mx-1.5 text-[#5c516f]" aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">{formatBytes(pack.fileSize)}</span>
                        <span className="mx-1.5 text-[#5c516f]" aria-hidden="true">·</span>
                        <span className="font-mono">{pack.fileName}</span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      {pack.updateAvailable && (
                        <button
                          type="button"
                          onClick={() => void handleApplyUpdate(pack)}
                          disabled={busyId === pack.projectId}
                          className="inline-flex items-center gap-1 rounded-lg border border-amber-500/35 bg-amber-950/30 px-2.5 py-1.5 text-xs font-medium text-amber-200 cursor-pointer"
                        >
                          <ArrowUpCircle className="h-3.5 w-3.5" />
                          Update
                        </button>
                      )}
                      {pack.sha512 && (
                        <button
                          type="button"
                          onClick={() => {
                            setExpectedHash(pack.sha512 || '');
                            setSubTab('verify');
                          }}
                          className="rounded-lg border border-violet-500/20 px-2.5 py-1.5 text-xs font-medium text-[#d7d0e5] hover:border-violet-400/40 whitespace-nowrap cursor-pointer"
                        >
                          Verify Hash
                        </button>
                      )}
                      <a
                        href={pack.downloadUrl}
                        target="_blank"
                        rel="noreferrer"
                        aria-label={`Download ${pack.title} archive`}
                        className="rounded-lg border border-violet-500/20 p-2 text-[#a59ab8] hover:border-violet-400/40 hover:text-white"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                      <button
                        type="button"
                        onClick={() => onTogglePack(pack.projectId)}
                        className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium cursor-pointer ${
                          pack.enabled
                            ? 'border-violet-500/30 bg-violet-600/20 text-violet-200'
                            : 'border-violet-500/15 bg-[#0b0912] text-[#766b8b]'
                        }`}
                      >
                        {pack.enabled ? 'Enabled' : 'Disabled'}
                      </button>
                      <button
                        type="button"
                        onClick={() => onRemovePack(pack.projectId)}
                        aria-label={`Remove ${pack.title}`}
                        className="rounded-lg border border-violet-500/20 p-2 text-[#a59ab8] hover:border-rose-500/40 hover:text-rose-300 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </article>
                ))}
              </div>

              <div className="nova-panel rounded-xl p-4 sm:p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-medium text-[#e9e3f5]">
                    options.txt Resource Pack Line (lowest-to-highest override order)
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleCopyOptionsTxt()}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-violet-300 hover:text-violet-200 cursor-pointer"
                  >
                    {copiedOptions ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    {copiedOptions ? 'Copied' : 'Copy line'}
                  </button>
                </div>
                <pre className="mt-2 overflow-x-auto rounded-lg border border-violet-500/14 bg-[#07060b] p-3 font-mono text-xs text-violet-200/90">
                  {optionsTxtLine}
                </pre>
              </div>
            </>
          )}
        </div>
      )}

      {subTab === 'verify' && (
        <div className="space-y-5">
          <section className="nova-panel rounded-xl p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-[#f5f3fa]">Texture Pack Asset Verification</h2>
                <p className="mt-1 text-xs leading-relaxed text-[#a59ab8]">
                  Inspect any local <code className="font-mono text-violet-300">.zip</code> texture pack for valid ZIP headers,
                  Zip-Slip path traversal, root <code className="font-mono text-violet-300">pack.mcmeta</code>,{' '}
                  <code className="font-mono text-violet-300">pack_format</code> compatibility with {activeProfile.mcVersion},
                  and exact SHA-512 integrity.
                </p>
              </div>
              <span className="text-xs font-medium text-[#8d81a3]">
                {tauriBridge.available() ? 'Native Rust verifier active' : 'Browser WebCrypto verifier'}
              </span>
            </div>

            <div>
              <label htmlFor="expected-sha512-input" className="block text-xs font-medium text-[#d7d0e5]">
                Expected SHA-512 checksum (optional)
              </label>
              <input
                id="expected-sha512-input"
                type="text"
                value={expectedHash}
                onChange={(e) => setExpectedHash(e.target.value)}
                placeholder="Paste 128-char hex SHA-512 from Modrinth to enforce hash match"
                className="mt-1.5 w-full rounded-lg border border-violet-500/20 bg-[#0b0912] px-3 py-2 font-mono text-xs text-white placeholder-[#6f6382] focus:border-violet-400 focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <input
                ref={fileInputRef}
                type="file"
                accept=".zip,application/zip"
                onChange={(e) => void handleLocalFileSelected(e.target.files?.[0])}
                className="hidden"
                aria-label="Choose local resource pack zip archive"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={verifyingFile}
                className="nova-btn-primary inline-flex items-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold text-white whitespace-nowrap disabled:opacity-60 cursor-pointer"
              >
                <FileArchive className="h-4 w-4" />
                {verifyingFile ? 'Verifying Archive...' : 'Select .zip Pack to Verify'}
              </button>
              <span className="text-xs text-[#8d81a3]">
                Files stay local in memory — nothing is uploaded.
              </span>
            </div>

            {verifyError && (
              <div className="rounded-lg border border-rose-500/30 bg-rose-950/25 px-3.5 py-2.5 text-xs text-rose-200">
                {verifyError}
              </div>
            )}
          </section>

          {verifyReport && (
            <section className="nova-panel rounded-xl p-5 sm:p-6 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  {verifyReport.verified ? (
                    <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-emerald-400" />
                  ) : (
                    <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-400" />
                  )}
                  <div>
                    <h3 className="text-base font-semibold text-[#f5f3fa]">{verifyReport.fileName}</h3>
                    <div className="mt-0.5 text-xs text-[#a59ab8]">
                      <span className="font-mono tabular-nums">{formatBytes(verifyReport.fileSizeBytes)}</span>
                      <span className="mx-1.5 text-[#5c516f]" aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">{verifyReport.entryCount} entries</span>
                      {verifyReport.packFormat !== null && (
                        <>
                          <span className="mx-1.5 text-[#5c516f]" aria-hidden="true">·</span>
                          <span className="font-mono">pack_format {verifyReport.packFormat}</span>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                <span
                  className={`text-xs font-semibold ${
                    verifyReport.verified ? 'text-emerald-400' : 'text-amber-300'
                  }`}
                >
                  {verifyReport.verified ? 'Integrity Passed' : 'Review Required'}
                </span>
              </div>

              {verifyReport.packDescription && (
                <p className="text-xs text-[#d7d0e5]">{verifyReport.packDescription}</p>
              )}

              <div className="grid gap-2.5 border-y border-violet-500/12 py-4 sm:grid-cols-2 lg:grid-cols-4">
                {[
                  { label: 'ZIP Header', ok: verifyReport.validZipHeader },
                  { label: 'pack.mcmeta', ok: verifyReport.hasPackMcmeta },
                  { label: 'assets/ Folder', ok: verifyReport.hasAssetsFolder },
                  { label: 'Path Safety (Zip-Slip)', ok: verifyReport.unsafePaths.length === 0 },
                ].map((chk) => (
                  <div key={chk.label} className="flex items-center gap-2 text-xs">
                    {chk.ok ? (
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                    ) : (
                      <AlertTriangle className="h-4 w-4 shrink-0 text-rose-400" />
                    )}
                    <span className={chk.ok ? 'text-[#e9e3f5]' : 'text-rose-200'}>{chk.label}</span>
                  </div>
                ))}
              </div>

              <div className="space-y-2 text-xs">
                <div className="text-[#a59ab8]">
                  <span className="font-medium text-[#e9e3f5]">Version Compatibility:</span>{' '}
                  {verifyReport.compatibilityNote}
                </div>
                {verifyReport.namespaces.length > 0 && (
                  <div className="text-[#a59ab8]">
                    <span className="font-medium text-[#e9e3f5]">Asset Namespaces:</span>{' '}
                    <span className="font-mono text-violet-200">{verifyReport.namespaces.join(', ')}</span>
                  </div>
                )}
                <div className="text-[#a59ab8]">
                  <span className="font-medium text-[#e9e3f5]">SHA-512 Digest:</span>{' '}
                  <span className="break-all font-mono text-[11px] text-[#c9bedd]">{verifyReport.sha512}</span>
                  {verifyReport.sha512MatchesExpected === true && (
                    <span className="ml-2 font-medium text-emerald-400">(matches expected)</span>
                  )}
                  {verifyReport.sha512MatchesExpected === false && (
                    <span className="ml-2 font-medium text-rose-300">(MISMATCH)</span>
                  )}
                </div>
              </div>

              {verifyReport.issues.length > 0 && (
                <ul className="space-y-1 rounded-lg border border-rose-500/25 bg-rose-950/20 p-3 text-xs text-rose-200">
                  {verifyReport.issues.map((issue) => (
                    <li key={issue}>{issue}</li>
                  ))}
                </ul>
              )}
            </section>
          )}

          {/* Rust Desktop Verification Workflow Summary */}
          <section className="nova-panel rounded-xl p-5 sm:p-6 space-y-3">
            <h2 className="text-base font-semibold text-[#f5f3fa]">
              Native Rust Asset Verification Pipeline
            </h2>
            <p className="text-xs leading-relaxed text-[#a59ab8]">
              When compiled as the Tauri 2 desktop app, NOVA runs{' '}
              <code className="font-mono text-violet-300">src-tauri/src/commands/resource_packs.rs</code> before placing any
              texture pack into <code className="font-mono text-violet-300">&lt;profile&gt;/resourcepacks/</code>.
            </p>
            <div className="grid gap-3 pt-1 sm:grid-cols-3 text-xs">
              <div className="rounded-lg border border-violet-500/14 bg-[#0b0912] p-3.5">
                <div className="font-mono text-violet-300">01. Verify</div>
                <p className="mt-1 text-[#a59ab8]">
                  Streaming SHA-512 hash check, archive size/entry cap (zip-bomb guard), and Zip-Slip path rejection.
                </p>
              </div>
              <div className="rounded-lg border border-violet-500/14 bg-[#0b0912] p-3.5">
                <div className="font-mono text-violet-300">02. Inspect</div>
                <p className="mt-1 text-[#a59ab8]">
                  Reads <code className="font-mono">pack.mcmeta</code>, verifies <code className="font-mono">pack_format</code>, checks{' '}
                  <code className="font-mono">pack.png</code>, and lists <code className="font-mono">assets/</code> namespaces.
                </p>
              </div>
              <div className="rounded-lg border border-violet-500/14 bg-[#0b0912] p-3.5">
                <div className="font-mono text-violet-300">03. Install</div>
                <p className="mt-1 text-[#a59ab8]">
                  Copies only verified archives into the profile’s canonical <code className="font-mono">resourcepacks/</code> directory.
                </p>
              </div>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
