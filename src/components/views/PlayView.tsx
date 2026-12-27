import { Archive, ArrowRight, Package, Play, Plus, RefreshCw } from 'lucide-react';
import { ARTWORK_PATHS } from '../../data/defaults';
import type {
  GameProfile,
  LoaderVersionEntry,
  ModLoader,
  MojangVersionEntry,
  NavTab,
} from '../../types/launcher';
import { filterMinecraftVersions, formatBytes, formatRamLabel, LOADER_LABELS } from '../../utils/launcherLogic';

interface PlayViewProps {
  profiles: GameProfile[];
  activeProfile: GameProfile;
  onSelectProfile: (id: string) => void;
  onUpdateActiveProfile: (patch: Partial<GameProfile>) => void;
  versions: MojangVersionEntry[];
  versionsLoading: boolean;
  versionsError: string | null;
  onRetryVersions: () => void;
  loaderVersions: LoaderVersionEntry[];
  loaderLoading: boolean;
  onLaunchClick: () => void;
  onOpenNewProfile: () => void;
  onNavigateTab: (tab: NavTab) => void;
  onOpenBackups: () => void;
  onExportModpack: () => void;
  activeBackupCount: number;
  activeBackupBytes: number;
  isDesktopRuntime: boolean;
}

const LOADER_OPTIONS: ModLoader[] = ['vanilla', 'fabric', 'forge', 'neoforge', 'quilt'];

export function PlayView({
  profiles,
  activeProfile,
  onSelectProfile,
  onUpdateActiveProfile,
  versions,
  versionsLoading,
  versionsError,
  onRetryVersions,
  loaderVersions,
  loaderLoading,
  onLaunchClick,
  onOpenNewProfile,
  onNavigateTab,
  onOpenBackups,
  onExportModpack,
  activeBackupCount,
  activeBackupBytes,
  isDesktopRuntime,
}: PlayViewProps) {
  const releaseVersions = filterMinecraftVersions(versions, { includeSnapshots: false, limit: 60 });
  const versionList =
    releaseVersions.length > 0
      ? releaseVersions
      : [{ id: activeProfile.mcVersion, type: 'release' as const, url: '', time: '', releaseTime: '' }];

  const totalContent =
    activeProfile.mods.length + activeProfile.shaders.length + activeProfile.resourcePacks.length;

  return (
    <div className="nova-enter space-y-6">
      {/* Hero Launch Stage */}
      <section className="relative overflow-hidden rounded-2xl border border-violet-500/20 bg-[#0d0a15]">
        <img
          src={ARTWORK_PATHS[activeProfile.artworkKey]}
          alt={`${activeProfile.name} backdrop`}
          referrerPolicy="no-referrer"
          className="absolute inset-0 h-full w-full object-cover object-center opacity-75"
        />
        <div
          className="absolute inset-0 bg-gradient-to-t from-[#07060b] via-[#07060b]/70 to-[#07060b]/25"
          aria-hidden="true"
        />
        <div
          className="absolute inset-0 bg-gradient-to-r from-[#07060b]/90 via-[#07060b]/45 to-transparent"
          aria-hidden="true"
        />

        <div className="relative flex min-h-[340px] flex-col justify-end p-6 sm:p-8">
          <div className="max-w-2xl">
            <div className="text-xs font-medium text-violet-300/90">
              <span>{LOADER_LABELS[activeProfile.loader]}</span>
              <span className="mx-2 text-violet-400/50" aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">{activeProfile.mcVersion}</span>
              <span className="mx-2 text-violet-400/50" aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">{formatRamLabel(activeProfile.ramMb)} RAM</span>
              <span className="mx-2 text-violet-400/50" aria-hidden="true">·</span>
              <span>{isDesktopRuntime ? 'Desktop Runtime' : 'Web Preview'}</span>
            </div>

            <h1 className="mt-2.5 text-3xl font-bold tracking-tight text-white sm:text-4xl [text-wrap:balance]">
              {activeProfile.name}
            </h1>
            <p className="mt-2 max-w-xl text-sm leading-relaxed text-[#d7d0e5]/90 sm:text-[15px]">
              {activeProfile.description}
            </p>
          </div>

          <div className="mt-7 flex flex-col gap-4 border-t border-white/10 pt-5 lg:flex-row lg:items-end lg:justify-between">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 lg:max-w-2xl lg:flex-1">
              <div>
                <label htmlFor="hero-version-select" className="block text-xs text-[#a59ab8]">
                  Version
                </label>
                <select
                  id="hero-version-select"
                  value={activeProfile.mcVersion}
                  onChange={(e) => onUpdateActiveProfile({ mcVersion: e.target.value, loaderVersion: '' })}
                  className="mt-1 w-full rounded-lg border border-violet-500/25 bg-[#0b0912]/90 px-3 py-2 font-mono text-sm text-white backdrop-blur-xs focus:border-violet-400 focus:outline-none"
                >
                  {versionList.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.id}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="hero-loader-select" className="block text-xs text-[#a59ab8]">
                  Mod loader
                </label>
                <select
                  id="hero-loader-select"
                  value={activeProfile.loader}
                  onChange={(e) =>
                    onUpdateActiveProfile({ loader: e.target.value as ModLoader, loaderVersion: '' })
                  }
                  className="mt-1 w-full rounded-lg border border-violet-500/25 bg-[#0b0912]/90 px-3 py-2 text-sm text-white backdrop-blur-xs focus:border-violet-400 focus:outline-none"
                >
                  {LOADER_OPTIONS.map((l) => (
                    <option key={l} value={l}>
                      {LOADER_LABELS[l]}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="hero-loader-build" className="block text-xs text-[#a59ab8]">
                  Loader build
                </label>
                <select
                  id="hero-loader-build"
                  disabled={activeProfile.loader === 'vanilla' || loaderLoading}
                  value={activeProfile.loaderVersion || loaderVersions[0]?.version || ''}
                  onChange={(e) => onUpdateActiveProfile({ loaderVersion: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-violet-500/25 bg-[#0b0912]/90 px-3 py-2 font-mono text-sm text-white backdrop-blur-xs focus:border-violet-400 focus:outline-none disabled:opacity-60"
                >
                  {activeProfile.loader === 'vanilla' ? (
                    <option value="">Built-in</option>
                  ) : loaderLoading ? (
                    <option value="">Resolving...</option>
                  ) : loaderVersions.length > 0 ? (
                    loaderVersions.map((lv) => (
                      <option key={lv.version} value={lv.version}>
                        {lv.version}
                        {lv.stable ? '' : ' (beta)'}
                      </option>
                    ))
                  ) : (
                    <option value="">Unavailable for {activeProfile.mcVersion}</option>
                  )}
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={onOpenBackups}
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-violet-500/30 bg-[#120f1c]/85 px-4 py-2.5 text-sm font-medium text-[#e9e3f5] backdrop-blur-xs hover:border-violet-400/55 whitespace-nowrap cursor-pointer"
              >
                <Archive className="h-4 w-4 text-violet-300" />
                <span>Backups{activeBackupCount > 0 ? ` (${activeBackupCount})` : ''}</span>
              </button>
              <button
                type="button"
                onClick={onExportModpack}
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-violet-500/30 bg-[#120f1c]/85 px-4 py-2.5 text-sm font-medium text-[#e9e3f5] backdrop-blur-xs hover:border-violet-400/55 whitespace-nowrap cursor-pointer"
              >
                <Package className="h-4 w-4 text-violet-300" />
                <span>Export Pack</span>
              </button>
              <button
                type="button"
                onClick={onLaunchClick}
                className="nova-btn-primary inline-flex min-h-[44px] w-full items-center justify-center gap-2.5 rounded-xl px-8 py-2.5 text-sm font-semibold text-white whitespace-nowrap sm:w-auto cursor-pointer"
              >
                <Play className="h-4 w-4 fill-current" />
                Launch Game
              </button>
            </div>
          </div>
        </div>
      </section>

      {versionsError && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/25 bg-amber-950/20 px-4 py-3 text-sm text-amber-200">
          <span>Live Mojang version sync warning: {versionsError}</span>
          <button
            type="button"
            onClick={onRetryVersions}
            className="inline-flex items-center gap-1.5 font-medium text-amber-100 underline underline-offset-2 cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Retry
          </button>
        </div>
      )}

      {/* 4-Column Flat Instance Summary Strip */}
      <section className="grid grid-cols-2 divide-y divide-violet-500/12 rounded-xl border border-violet-500/14 bg-[#120f1c] sm:grid-cols-4 sm:divide-x sm:divide-y-0">
        <div className="p-4 sm:p-5">
          <div className="text-xs text-[#a59ab8]">Mojang Catalog</div>
          <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-[#f5f3fa]">
            {versionsLoading ? '...' : versions.length > 0 ? versions.length : 'Offline'}
          </div>
          <div className="mt-0.5 text-xs text-[#766b8b]">
            {releaseVersions[0]?.id ? `Latest ${releaseVersions[0].id}` : 'Live manifest sync'}
          </div>
        </div>

        <div className="p-4 sm:p-5">
          <div className="text-xs text-[#a59ab8]">Installed Content</div>
          <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-[#f5f3fa]">
            {totalContent}
          </div>
          <div className="mt-0.5 text-xs text-[#766b8b]">
            {activeProfile.mods.length} mods · {activeProfile.shaders.length} shaders · {activeProfile.resourcePacks.length} packs
          </div>
        </div>

        <div className="p-4 sm:p-5">
          <div className="text-xs text-[#a59ab8]">Allocated Memory</div>
          <div className="mt-1 font-display text-xl font-semibold tracking-tight tabular-nums text-[#f5f3fa]">
            {formatRamLabel(activeProfile.ramMb)}
          </div>
          <div className="mt-0.5 text-xs text-[#766b8b] capitalize">
            {activeProfile.fpsPreset} FPS preset
          </div>
        </div>

        <div className="p-4 sm:p-5">
          <div className="text-xs text-[#a59ab8]">Active Loader</div>
          <div className="mt-1 text-xl font-semibold text-[#f5f3fa]">
            {LOADER_LABELS[activeProfile.loader]}
          </div>
          <div className="mt-0.5 truncate font-mono text-xs text-[#766b8b]">
            {activeProfile.loader === 'vanilla'
              ? 'Unmodified client'
              : activeProfile.loaderVersion || loaderVersions[0]?.version || 'Resolving build'}
          </div>
        </div>
      </section>

      {/* Profiles Quick Switcher */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-[#f5f3fa]">Game Profiles</h2>
            <p className="text-xs text-[#a59ab8]">
              Switch between isolated versions, mod loaders, and performance configurations.
            </p>
          </div>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => onNavigateTab('profiles')}
              className="inline-flex items-center gap-1 text-xs font-medium text-[#a59ab8] hover:text-white whitespace-nowrap cursor-pointer"
            >
              Manage all
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={onOpenNewProfile}
              className="inline-flex items-center gap-1.5 rounded-lg border border-violet-500/25 bg-[#181426] px-3 py-1.5 text-xs font-medium text-[#f5f3fa] hover:border-violet-400/50 whitespace-nowrap cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              New Profile
            </button>
          </div>
        </div>

        <div className="grid gap-4 md:grid-cols-3">
          {profiles.slice(0, 3).map((profile) => {
            const isSelected = profile.id === activeProfile.id;
            return (
              <button
                key={profile.id}
                type="button"
                onClick={() => onSelectProfile(profile.id)}
                className={`group overflow-hidden rounded-xl border text-left transition-all duration-150 cursor-pointer focus-visible:outline-2 focus-visible:outline-violet-400 ${
                  isSelected
                    ? 'border-violet-400/65 bg-[#171226] shadow-[0_0_24px_-10px_rgba(168,85,247,0.65)]'
                    : 'border-violet-500/14 bg-[#120f1c] hover:border-violet-500/35 hover:bg-[#161224]'
                }`}
              >
                <div className="relative h-32 w-full overflow-hidden">
                  <img
                    src={ARTWORK_PATHS[profile.artworkKey]}
                    alt={profile.name}
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                  />
                  <div
                    className="absolute inset-0 bg-gradient-to-t from-[#120f1c] via-transparent to-transparent"
                    aria-hidden="true"
                  />
                </div>
                <div className="p-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-display text-base font-semibold text-[#f5f3fa]">
                      {profile.name}
                    </span>
                    {isSelected && (
                      <span className="text-xs font-medium text-violet-300 whitespace-nowrap">
                        Active
                      </span>
                    )}
                  </div>
                  <div className="mt-1 text-xs text-[#a59ab8]">
                    <span className="font-mono tabular-nums">{profile.mcVersion}</span>
                    <span className="mx-1.5 text-[#5c516f]" aria-hidden="true">·</span>
                    <span>{LOADER_LABELS[profile.loader]}</span>
                    <span className="mx-1.5 text-[#5c516f]" aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">{formatRamLabel(profile.ramMb)}</span>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Quick Action Strip to Key Modules */}
      <section className="grid gap-4 border-t border-violet-500/12 pt-5 sm:grid-cols-2 lg:grid-cols-4">
        <button
          type="button"
          onClick={onOpenBackups}
          className="nova-panel-hover rounded-xl p-4 text-left cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <span className="font-display text-sm font-semibold text-[#f5f3fa]">World Backups</span>
            <Archive className="h-4 w-4 text-violet-300" />
          </div>
          <p className="mt-1 text-xs text-[#a59ab8]">
            {activeBackupCount > 0
              ? `${activeBackupCount} archived (${formatBytes(activeBackupBytes)}). Restore or export anytime.`
              : 'Archive, restore, and export singleplayer saves with SHA-256 checks.'}
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab('mods')}
          className="nova-panel-hover rounded-xl p-4 text-left cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <span className="font-display text-sm font-semibold text-[#f5f3fa]">Browse Modrinth Mods</span>
            <ArrowRight className="h-4 w-4 text-violet-300" />
          </div>
          <p className="mt-1 text-xs text-[#a59ab8]">
            Search live Fabric, Forge, NeoForge, and Quilt mods filtered for {activeProfile.mcVersion}.
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab('performance')}
          className="nova-panel-hover rounded-xl p-4 text-left cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <span className="font-display text-sm font-semibold text-[#f5f3fa]">Extreme FPS Tuning</span>
            <ArrowRight className="h-4 w-4 text-violet-300" />
          </div>
          <p className="mt-1 text-xs text-[#a59ab8]">
            Tune heap RAM, garbage collection flags, and recommended rendering optimizations.
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab('servers')}
          className="nova-panel-hover rounded-xl p-4 text-left cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <span className="font-display text-sm font-semibold text-[#f5f3fa]">Live Server Browser</span>
            <ArrowRight className="h-4 w-4 text-violet-300" />
          </div>
          <p className="mt-1 text-xs text-[#a59ab8]">
            Query real player counts, server versions, MOTDs, and connection status.
          </p>
        </button>
      </section>
    </div>
  );
}
