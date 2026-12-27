import { Archive, Copy, Package, Pencil, Play, Plus, Trash2 } from 'lucide-react';
import { ARTWORK_PATHS } from '../../data/defaults';
import type { GameProfile } from '../../types/launcher';
import { formatRamLabel, LOADER_LABELS } from '../../utils/launcherLogic';

interface ProfilesViewProps {
  profiles: GameProfile[];
  activeProfileId: string;
  backupCountsByProfile: Record<string, number>;
  onSelectProfile: (id: string) => void;
  onCreateProfile: () => void;
  onEditProfile: (profile: GameProfile) => void;
  onDuplicateProfile: (profile: GameProfile) => void;
  onDeleteProfile: (id: string) => void;
  onLaunchProfile: (id: string) => void;
  onOpenBackups: (profile: GameProfile) => void;
  onExportModpack: (profile: GameProfile) => void;
}

export function ProfilesView({
  profiles,
  activeProfileId,
  backupCountsByProfile,
  onSelectProfile,
  onCreateProfile,
  onEditProfile,
  onDuplicateProfile,
  onDeleteProfile,
  onLaunchProfile,
  onOpenBackups,
  onExportModpack,
}: ProfilesViewProps) {
  return (
    <div className="nova-enter space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#f5f3fa]">Game Profiles</h1>
          <p className="mt-1 text-sm text-[#a59ab8]">
            Each profile keeps its own Minecraft version, loader, RAM budget, mods, shaders, and resource packs.
          </p>
        </div>
        <button
          type="button"
          onClick={onCreateProfile}
          className="nova-btn-primary inline-flex items-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold text-white whitespace-nowrap cursor-pointer"
        >
          <Plus className="h-4 w-4" />
          Create Profile
        </button>
      </div>

      <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
        {profiles.map((profile) => {
          const isActive = profile.id === activeProfileId;
          return (
            <article
              key={profile.id}
              className={`flex flex-col overflow-hidden rounded-xl border transition-colors ${
                isActive
                  ? 'border-violet-400/60 bg-[#151123]'
                  : 'border-violet-500/15 bg-[#120f1c] hover:border-violet-500/35'
              }`}
            >
              <div className="relative h-36 w-full overflow-hidden">
                <img
                  src={ARTWORK_PATHS[profile.artworkKey]}
                  alt={profile.name}
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover"
                />
                <div
                  className="absolute inset-0 bg-gradient-to-t from-[#120f1c] via-[#120f1c]/20 to-transparent"
                  aria-hidden="true"
                />
              </div>

              <div className="flex flex-1 flex-col p-5">
                <div className="flex items-start justify-between gap-2">
                  <h2 className="truncate text-lg font-semibold text-[#f5f3fa]">{profile.name}</h2>
                  {isActive && (
                    <span className="shrink-0 text-xs font-medium text-violet-300">Active</span>
                  )}
                </div>

                <div className="mt-1 text-xs text-[#a59ab8]">
                  <span className="font-mono tabular-nums">{profile.mcVersion}</span>
                  <span className="mx-1.5 text-[#5c516f]" aria-hidden="true">·</span>
                  <span>{LOADER_LABELS[profile.loader]}</span>
                  <span className="mx-1.5 text-[#5c516f]" aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">{formatRamLabel(profile.ramMb)}</span>
                </div>

                <p className="mt-2.5 line-clamp-2 flex-1 text-xs leading-relaxed text-[#8d81a3]">
                  {profile.description}
                </p>

                <div className="mt-4 flex items-center justify-between border-t border-violet-500/12 pt-3 text-xs text-[#a59ab8]">
                  <span className="font-mono tabular-nums">
                    {profile.mods.length} mods · {profile.shaders.length} shaders · {profile.resourcePacks.length} packs · {backupCountsByProfile[profile.id] || 0} backup{(backupCountsByProfile[profile.id] || 0) === 1 ? '' : 's'}
                  </span>
                </div>

                <div className="mt-4 space-y-2">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onLaunchProfile(profile.id)}
                      className="nova-btn-primary inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold text-white whitespace-nowrap cursor-pointer"
                    >
                      <Play className="h-3.5 w-3.5 fill-current" />
                      {isActive ? 'Launch' : 'Select & Launch'}
                    </button>
                    {!isActive && (
                      <button
                        type="button"
                        onClick={() => onSelectProfile(profile.id)}
                        className="rounded-lg border border-violet-500/20 px-3 py-2 text-xs font-medium text-[#d7d0e5] hover:border-violet-400/40 whitespace-nowrap cursor-pointer"
                      >
                        Use
                      </button>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onOpenBackups(profile)}
                      aria-label={`Backups for ${profile.name}`}
                      className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-violet-500/20 px-2 py-2 text-xs font-medium text-[#d7d0e5] hover:border-violet-400/45 whitespace-nowrap cursor-pointer"
                    >
                      <Archive className="h-3.5 w-3.5 shrink-0 text-violet-300" />
                      Backups
                      {(backupCountsByProfile[profile.id] || 0) > 0 && (
                        <span className="font-mono text-[11px] tabular-nums text-violet-300">
                          ({backupCountsByProfile[profile.id]})
                        </span>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => onExportModpack(profile)}
                      aria-label={`Export modpack for ${profile.name}`}
                      className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-violet-500/20 px-2 py-2 text-xs font-medium text-[#d7d0e5] hover:border-violet-400/45 whitespace-nowrap cursor-pointer"
                    >
                      <Package className="h-3.5 w-3.5 shrink-0 text-violet-300" />
                      Export
                    </button>
                    <button
                      type="button"
                      onClick={() => onEditProfile(profile)}
                      aria-label={`Edit ${profile.name}`}
                      className="rounded-lg border border-violet-500/20 p-2 text-[#a59ab8] hover:border-violet-400/40 hover:text-white cursor-pointer"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDuplicateProfile(profile)}
                      aria-label={`Duplicate ${profile.name}`}
                      className="rounded-lg border border-violet-500/20 p-2 text-[#a59ab8] hover:border-violet-400/40 hover:text-white cursor-pointer"
                    >
                      <Copy className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteProfile(profile.id)}
                      disabled={profiles.length <= 1}
                      aria-label={`Delete ${profile.name}`}
                      className="rounded-lg border border-violet-500/20 p-2 text-[#a59ab8] hover:border-rose-500/50 hover:text-rose-300 disabled:opacity-35 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
