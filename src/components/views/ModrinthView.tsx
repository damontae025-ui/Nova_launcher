import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  ArrowUpCircle,
  Check,
  ExternalLink,
  Plus,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react';
import { fetchModrinthVersions, searchModrinth } from '../../services/api';
import type { GameProfile, InstalledMod, ModrinthSearchHit } from '../../types/launcher';
import { formatBytes, formatCompactNumber, LOADER_LABELS } from '../../utils/launcherLogic';

interface ModrinthViewProps {
  mode: 'mods' | 'visuals';
  activeProfile: GameProfile;
  onInstallItem: (item: InstalledMod) => void;
  onRemoveItem: (projectType: 'mod' | 'shader' | 'resourcepack', projectId: string) => void;
  onToggleItem: (projectType: 'mod' | 'shader' | 'resourcepack', projectId: string) => void;
  onUpdateItem: (item: InstalledMod) => void;
}

export function ModrinthView({
  mode,
  activeProfile,
  onInstallItem,
  onRemoveItem,
  onToggleItem,
  onUpdateItem,
}: ModrinthViewProps) {
  const [projectType, setProjectType] = useState<'mod' | 'shader' | 'resourcepack'>(
    mode === 'mods' ? 'mod' : 'shader'
  );
  const [subTab, setSubTab] = useState<'discover' | 'installed'>('discover');
  const [query, setQuery] = useState('');
  const [activeQuery, setActiveQuery] = useState('');
  const [sort, setSort] = useState<'downloads' | 'relevance' | 'updated' | 'follows'>('downloads');
  const [results, setResults] = useState<ModrinthSearchHit[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [installingId, setInstallingId] = useState<string | null>(null);
  const [checkingUpdates, setCheckingUpdates] = useState(false);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [filterByProfile, setFilterByProfile] = useState(true);

  useEffect(() => {
    setProjectType(mode === 'mods' ? 'mod' : 'shader');
    setSubTab('discover');
    setQuery('');
    setActiveQuery('');
    setActionNotice(null);
  }, [mode]);

  const installedList =
    projectType === 'mod'
      ? activeProfile.mods
      : projectType === 'shader'
      ? activeProfile.shaders
      : activeProfile.resourcePacks;

  const runSearch = useCallback(async (searchText: string) => {
    setLoading(true);
    setError(null);
    try {
      const data = await searchModrinth({
        query: searchText,
        type: projectType,
        mcVersion: filterByProfile ? activeProfile.mcVersion : undefined,
        loader: filterByProfile && projectType === 'mod' ? activeProfile.loader : undefined,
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
  }, [projectType, filterByProfile, activeProfile.mcVersion, activeProfile.loader, sort]);

  useEffect(() => {
    if (subTab === 'discover') {
      void runSearch(activeQuery);
    }
  }, [subTab, runSearch, activeQuery]);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    setActiveQuery(query.trim());
  };

  const handleInstall = async (hit: ModrinthSearchHit) => {
    setInstallingId(hit.project_id);
    setActionNotice(null);
    try {
      let versions = await fetchModrinthVersions(
        hit.project_id,
        activeProfile.mcVersion,
        projectType === 'mod' ? activeProfile.loader : undefined
      );
      if (versions.length === 0) {
        versions = await fetchModrinthVersions(hit.project_id);
      }
      if (versions.length === 0 || versions[0].files.length === 0) {
        throw new Error(`No downloadable file published for ${hit.title}.`);
      }

      const selectedVersion = versions[0];
      const primaryFile = selectedVersion.files.find((f) => f.primary) || selectedVersion.files[0];

      const installed: InstalledMod = {
        projectId: hit.project_id,
        slug: hit.slug,
        title: hit.title,
        author: hit.author,
        description: hit.description,
        iconUrl: hit.icon_url,
        projectType,
        versionId: selectedVersion.id,
        versionNumber: selectedVersion.version_number,
        fileName: primaryFile.filename,
        downloadUrl: primaryFile.url,
        sha512: primaryFile.hashes?.sha512 || null,
        sha1: primaryFile.hashes?.sha1 || null,
        fileSize: primaryFile.size || 0,
        mcVersion: activeProfile.mcVersion,
        loader: activeProfile.loader,
        enabled: true,
        installedAt: new Date().toISOString(),
      };

      onInstallItem(installed);
      setActionNotice(
        `Added ${hit.title} (${selectedVersion.version_number}) to ${activeProfile.name}. Download metadata queued with SHA-512 hash.`
      );
    } catch (err) {
      setActionNotice(err instanceof Error ? err.message : 'Unable to resolve Modrinth version.');
    } finally {
      setInstallingId(null);
    }
  };

  const handleCheckUpdates = async () => {
    if (installedList.length === 0) return;
    setCheckingUpdates(true);
    setActionNotice(null);
    let updatesFound = 0;

    for (const mod of installedList) {
      try {
        const versions = await fetchModrinthVersions(
          mod.projectId,
          activeProfile.mcVersion,
          mod.projectType === 'mod' ? activeProfile.loader : undefined
        );
        if (versions.length > 0 && versions[0].id !== mod.versionId) {
          updatesFound += 1;
          onUpdateItem({
            ...mod,
            updateAvailable: true,
            latestVersionId: versions[0].id,
            latestVersionNumber: versions[0].version_number,
          });
        }
      } catch {
        // Keep existing state on transient API failure
      }
    }

    setCheckingUpdates(false);
    setActionNotice(
      updatesFound > 0
        ? `Found ${updatesFound} newer release${updatesFound > 1 ? 's' : ''} on Modrinth.`
        : 'All installed items are up to date for this profile.'
    );
  };

  const handleApplyUpdate = async (mod: InstalledMod) => {
    setInstallingId(mod.projectId);
    try {
      const versions = await fetchModrinthVersions(
        mod.projectId,
        activeProfile.mcVersion,
        mod.projectType === 'mod' ? activeProfile.loader : undefined
      );
      if (versions.length === 0 || versions[0].files.length === 0) return;
      const latest = versions[0];
      const file = latest.files.find((f) => f.primary) || latest.files[0];
      onUpdateItem({
        ...mod,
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
      setActionNotice(`Updated ${mod.title} metadata to ${latest.version_number}.`);
    } finally {
      setInstallingId(null);
    }
  };

  const isInstalled = (projectId: string) => installedList.some((m) => m.projectId === projectId);

  return (
    <div className="nova-enter space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#f5f3fa]">
            {mode === 'mods' ? 'Mod Manager' : 'Shader Manager'}
          </h1>
          <p className="mt-1 text-sm text-[#a59ab8]">
            Live Modrinth v2 catalog synced for{' '}
            <span className="font-medium text-[#e9e3f5]">{activeProfile.name}</span>{' '}
            ({activeProfile.mcVersion} · {LOADER_LABELS[activeProfile.loader]}).
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center rounded-lg border border-violet-500/18 bg-[#0b0912] p-1">
            <button
              type="button"
              onClick={() => setSubTab('discover')}
              className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap cursor-pointer ${
                subTab === 'discover'
                  ? 'bg-violet-600/30 text-white'
                  : 'text-[#a59ab8] hover:text-white'
              }`}
            >
              Browse Live
            </button>
            <button
              type="button"
              onClick={() => setSubTab('installed')}
              className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap cursor-pointer ${
                subTab === 'installed'
                  ? 'bg-violet-600/30 text-white'
                  : 'text-[#a59ab8] hover:text-white'
              }`}
            >
              Installed ({installedList.length})
            </button>
          </div>
        </div>
      </div>

      {actionNotice && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-violet-500/30 bg-violet-950/30 px-4 py-3 text-xs text-violet-100">
          <span>{actionNotice}</span>
          <button
            type="button"
            onClick={() => setActionNotice(null)}
            className="text-violet-300 hover:text-white whitespace-nowrap cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {subTab === 'discover' ? (
        <div className="space-y-5">
          <form onSubmit={handleSubmit} className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#766b8b]" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                aria-label={`Search ${projectType}s on Modrinth`}
                placeholder={
                  projectType === 'mod'
                    ? 'Search Sodium, Lithium, Create, Iris...'
                    : projectType === 'shader'
                    ? 'Search Complementary, BSL, Photon...'
                    : 'Search Fresh Animations, Faithful, Bare Bones...'
                }
                className="w-full rounded-lg border border-violet-500/20 bg-[#120f1c] py-2.5 pl-10 pr-4 text-sm text-white placeholder-[#766b8b] focus:border-violet-400 focus:outline-none"
              />
            </div>

            <select
              value={sort}
              onChange={(e) => setSort(e.target.value as typeof sort)}
              aria-label="Sort results"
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
                checked={filterByProfile}
                onChange={(e) => setFilterByProfile(e.target.checked)}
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
              <p className="text-sm font-medium text-[#f5f3fa]">No matching items found on Modrinth</p>
              <p className="mt-1 text-xs text-[#a59ab8]">
                Try turning off “Match profile version” or searching a broader term.
              </p>
            </div>
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {results.map((hit) => {
                const alreadyAdded = isInstalled(hit.project_id);
                const busy = installingId === hit.project_id;
                return (
                  <article
                    key={hit.project_id}
                    className="nova-panel-hover flex items-start gap-4 rounded-xl p-4"
                  >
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
                            alreadyAdded
                              ? onRemoveItem(projectType, hit.project_id)
                              : void handleInstall(hit)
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
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-[#a59ab8]">
              Toggling or removing updates this profile immediately. Actual JAR extraction runs in the Tauri 2 desktop app.
            </p>
            <button
              type="button"
              onClick={() => void handleCheckUpdates()}
              disabled={checkingUpdates || installedList.length === 0}
              className="inline-flex items-center gap-1.5 rounded-lg border border-violet-500/25 bg-[#181426] px-3.5 py-2 text-xs font-medium text-[#f5f3fa] hover:border-violet-400/50 disabled:opacity-50 whitespace-nowrap cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${checkingUpdates ? 'animate-spin' : ''}`} />
              {checkingUpdates ? 'Checking Modrinth...' : 'Check for Updates'}
            </button>
          </div>

          {installedList.length === 0 ? (
            <div className="rounded-xl border border-violet-500/14 bg-[#120f1c] p-10 text-center">
              <p className="text-sm font-medium text-[#f5f3fa]">
                No {projectType === 'mod' ? 'mods' : projectType === 'shader' ? 'shaders' : 'resource packs'} added yet
              </p>
              <button
                type="button"
                onClick={() => setSubTab('discover')}
                className="nova-btn-primary mt-4 rounded-lg px-4 py-2 text-xs font-semibold text-white cursor-pointer"
              >
                Browse Live Catalog
              </button>
            </div>
          ) : (
            <div className="divide-y divide-violet-500/12 rounded-xl border border-violet-500/14 bg-[#120f1c]">
              {installedList.map((item) => (
                <div key={item.projectId} className="flex flex-wrap items-center gap-4 p-4">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-violet-500/18 bg-[#181426] font-display text-sm font-bold text-violet-300">
                    {item.iconUrl ? (
                      <img
                        src={item.iconUrl}
                        alt={item.title}
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      item.title.charAt(0).toUpperCase()
                    )}
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`font-medium ${item.enabled ? 'text-[#f5f3fa]' : 'text-[#766b8b] line-through'}`}>
                        {item.title}
                      </span>
                      {item.updateAvailable && (
                        <span className="text-xs font-medium text-amber-300">
                          Update available ({item.latestVersionNumber})
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 truncate text-xs text-[#8d81a3]">
                      <span className="font-mono">{item.versionNumber}</span>
                      <span className="mx-1.5 text-[#5c516f]" aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">{formatBytes(item.fileSize)}</span>
                      <span className="mx-1.5 text-[#5c516f]" aria-hidden="true">·</span>
                      <span className="truncate font-mono">{item.fileName}</span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    {item.updateAvailable && (
                      <button
                        type="button"
                        onClick={() => void handleApplyUpdate(item)}
                        disabled={installingId === item.projectId}
                        className="inline-flex items-center gap-1 rounded-lg border border-amber-500/35 bg-amber-950/30 px-2.5 py-1.5 text-xs font-medium text-amber-200 hover:border-amber-400 cursor-pointer"
                      >
                        <ArrowUpCircle className="h-3.5 w-3.5" />
                        Update
                      </button>
                    )}

                    <a
                      href={item.downloadUrl}
                      target="_blank"
                      rel="noreferrer"
                      aria-label={`Open official download for ${item.title}`}
                      className="rounded-lg border border-violet-500/20 p-2 text-[#a59ab8] hover:border-violet-400/40 hover:text-white"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>

                    <button
                      type="button"
                      onClick={() => onToggleItem(projectType, item.projectId)}
                      className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium cursor-pointer ${
                        item.enabled
                          ? 'border-violet-500/30 bg-violet-600/20 text-violet-200'
                          : 'border-violet-500/15 bg-[#0b0912] text-[#766b8b]'
                      }`}
                    >
                      {item.enabled ? 'Enabled' : 'Disabled'}
                    </button>

                    <button
                      type="button"
                      onClick={() => onRemoveItem(projectType, item.projectId)}
                      aria-label={`Remove ${item.title}`}
                      className="rounded-lg border border-violet-500/20 p-2 text-[#a59ab8] hover:border-rose-500/40 hover:text-rose-300 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
