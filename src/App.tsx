import { useCallback, useEffect, useMemo, useState } from 'react';
import { Menu, UserCircle2 } from 'lucide-react';
import { AuthModal } from './components/AuthModal';
import { NovaLogo } from './components/NovaLogo';
import { PreFlightModal } from './components/PreFlightModal';
import { ProfileModal } from './components/ProfileModal';
import { Sidebar } from './components/Sidebar';
import { ModpackExportModal } from './components/ModpackExportModal';
import { WorldBackupModal } from './components/WorldBackupModal';
import { ArchitectureView } from './components/views/ArchitectureView';
import { DownloadsView } from './components/views/DownloadsView';
import { ModrinthView } from './components/views/ModrinthView';
import { PerformanceView } from './components/views/PerformanceView';
import { PlayView } from './components/views/PlayView';
import { ProfilesView } from './components/views/ProfilesView';
import { ResourcePacksView } from './components/views/ResourcePacksView';
import { ServersView } from './components/views/ServersView';
import { SkinsView } from './components/views/SkinsView';
import { SkinThumbnail } from './components/SkinThumbnail';
import { INITIAL_PROFILES, INITIAL_SERVERS } from './data/defaults';
import {
  fetchLoaderVersions,
  fetchMojangManifest,
  fetchRuntimeCapabilities,
  getMojangTextureProxyUrl,
  signOutMicrosoftServer,
} from './services/api';
import { isValidMinecraftTextureUrl } from './utils/skinUtils';
import { tauriBridge } from './services/tauriBridge';
import type {
  DownloadTask,
  GameProfile,
  InstalledMod,
  LoaderVersionEntry,
  MicrosoftAccount,
  MojangVersionEntry,
  NavTab,
  RuntimeCapabilities,
  ServerEntry,
  TargetOs,
  WorldBackupRecord,
} from './types/launcher';
import {
  buildDuplicateProfileName,
  evaluateLaunchPreFlight,
  reorderPackList,
} from './utils/launcherLogic';
import { listAllBackupRecords } from './utils/worldBackupVault';

const STORAGE_KEYS = {
  profiles: 'nova_launcher_profiles_v1',
  activeProfileId: 'nova_launcher_active_profile_v1',
  servers: 'nova_launcher_servers_v1',
  downloads: 'nova_launcher_downloads_v1',
};

function loadJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

const VIEW_TITLES: Record<NavTab, string> = {
  play: 'Play',
  profiles: 'Profiles',
  mods: 'Mods',
  visuals: 'Shaders',
  resourcepacks: 'Resource Packs',
  skins: 'Skins',
  performance: 'Performance',
  servers: 'Servers',
  downloads: 'Downloads',
  architecture: 'Desktop Build',
};

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('play');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [profiles, setProfiles] = useState<GameProfile[]>(() => {
    const loaded = loadJson<GameProfile[]>(STORAGE_KEYS.profiles, INITIAL_PROFILES);
    return Array.isArray(loaded) && loaded.length > 0 ? loaded : INITIAL_PROFILES;
  });

  const [activeProfileId, setActiveProfileId] = useState<string>(() => {
    return loadJson<string>(STORAGE_KEYS.activeProfileId, INITIAL_PROFILES[0].id);
  });

  const [servers, setServers] = useState<ServerEntry[]>(() => {
    const loaded = loadJson<ServerEntry[]>(STORAGE_KEYS.servers, INITIAL_SERVERS);
    return Array.isArray(loaded) && loaded.length > 0 ? loaded : INITIAL_SERVERS;
  });

  const [downloads, setDownloads] = useState<DownloadTask[]>(() => {
    const loaded = loadJson<DownloadTask[]>(STORAGE_KEYS.downloads, []);
    return Array.isArray(loaded) ? loaded : [];
  });

  const [targetOs, setTargetOs] = useState<TargetOs>('linux');
  const [runtime, setRuntime] = useState<RuntimeCapabilities | null>(null);
  const [account, setAccount] = useState<MicrosoftAccount | null>(null);
  const [sessionToken, setSessionToken] = useState<string | null>(null); // Opaque token in memory only

  const [versions, setVersions] = useState<MojangVersionEntry[]>([]);
  const [versionsLoading, setVersionsLoading] = useState(true);
  const [versionsError, setVersionsError] = useState<string | null>(null);

  const [loaderVersions, setLoaderVersions] = useState<LoaderVersionEntry[]>([]);
  const [loaderLoading, setLoaderLoading] = useState(false);

  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [preFlightOpen, setPreFlightOpen] = useState(false);
  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [editingProfile, setEditingProfile] = useState<GameProfile | null>(null);
  const [worldBackups, setWorldBackups] = useState<WorldBackupRecord[]>([]);
  const [backupProfileId, setBackupProfileId] = useState<string | null>(null);
  const [exportModpackProfileId, setExportModpackProfileId] = useState<string | null>(null);

  useEffect(() => {
    void listAllBackupRecords()
      .then(setWorldBackups)
      .catch(() => setWorldBackups([]));
  }, []);

  // Persist user data safely in localStorage
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.profiles, JSON.stringify(profiles));
    } catch {
      // Ignore quota errors
    }
  }, [profiles]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.activeProfileId, JSON.stringify(activeProfileId));
    } catch {
      // Ignore quota errors
    }
  }, [activeProfileId]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.servers, JSON.stringify(servers));
    } catch {
      // Ignore quota errors
    }
  }, [servers]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.downloads, JSON.stringify(downloads));
    } catch {
      // Ignore quota errors
    }
  }, [downloads]);

  const activeProfile = useMemo(
    () => profiles.find((p) => p.id === activeProfileId) || profiles[0],
    [profiles, activeProfileId]
  );

  const refreshRuntime = useCallback(async () => {
    try {
      const cap = await fetchRuntimeCapabilities();
      setRuntime(cap);
      return cap;
    } catch {
      setRuntime(null);
      return null;
    }
  }, []);

  const handleAuthenticated = useCallback((verified: MicrosoftAccount, token: string | null) => {
    setAccount(verified);
    setSessionToken(token);
  }, []);

  const handleSignOut = useCallback(async () => {
    try {
      if (tauriBridge.available()) {
        await tauriBridge.logoutAccount();
      } else {
        await signOutMicrosoftServer(sessionToken);
      }
    } finally {
      setAccount(null);
      setSessionToken(null);
    }
  }, [sessionToken]);

  // Detect runtime OS for sensible JVM defaults
  useEffect(() => {
    const ua = navigator.userAgent.toLowerCase();
    if (ua.includes('win')) setTargetOs('windows');
    else if (ua.includes('mac')) setTargetOs('macos');
    else setTargetOs('linux');

    void refreshRuntime();
  }, [refreshRuntime]);

  const loadVersions = useCallback(async () => {
    setVersionsLoading(true);
    setVersionsError(null);
    try {
      const data = await fetchMojangManifest();
      setVersions(data.manifest?.versions || []);
    } catch (err) {
      setVersionsError(err instanceof Error ? err.message : 'Unable to fetch Mojang manifest.');
    } finally {
      setVersionsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadVersions();
  }, [loadVersions]);

  // Resolve real loader versions whenever active profile version or loader changes
  useEffect(() => {
    let cancelled = false;
    if (!activeProfile || activeProfile.loader === 'vanilla') {
      setLoaderVersions([]);
      return;
    }

    setLoaderLoading(true);
    fetchLoaderVersions(activeProfile.loader, activeProfile.mcVersion)
      .then((res) => {
        if (!cancelled) {
          setLoaderVersions(res.versions || []);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setLoaderVersions([]);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoaderLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [activeProfile?.loader, activeProfile?.mcVersion]);

  const updateActiveProfile = useCallback(
    (patch: Partial<GameProfile>) => {
      setProfiles((prev) =>
        prev.map((p) => (p.id === activeProfile.id ? { ...p, ...patch } : p))
      );
    },
    [activeProfile.id]
  );

  const handleSaveProfile = (data: {
    name: string;
    description: string;
    mcVersion: string;
    loader: GameProfile['loader'];
    ramMb: number;
    gcPreset: GameProfile['gcPreset'];
    fpsPreset: GameProfile['fpsPreset'];
    artworkKey: GameProfile['artworkKey'];
  }) => {
    if (editingProfile) {
      setProfiles((prev) =>
        prev.map((p) =>
          p.id === editingProfile.id ? { ...p, ...data, loaderVersion: '' } : p
        )
      );
    } else {
      const newProfile: GameProfile = {
        id: `profile-${Date.now()}`,
        name: data.name,
        description: data.description,
        mcVersion: data.mcVersion,
        loader: data.loader,
        loaderVersion: '',
        ramMb: data.ramMb,
        gcPreset: data.gcPreset,
        fpsPreset: data.fpsPreset,
        resolution: { width: 1920, height: 1080, fullscreen: false },
        extraJvmArgs: '',
        artworkKey: data.artworkKey,
        mods: [],
        shaders: [],
        resourcePacks: [],
        createdAt: new Date().toISOString(),
        lastPlayedAt: null,
      };
      setProfiles((prev) => [newProfile, ...prev]);
      setActiveProfileId(newProfile.id);
    }
    setEditingProfile(null);
  };

  const handleDuplicateProfile = (profile: GameProfile) => {
    const newName = buildDuplicateProfileName(
      profile.name,
      profiles.map((p) => p.name)
    );
    const copy: GameProfile = {
      ...profile,
      id: `profile-${Date.now()}`,
      name: newName,
      createdAt: new Date().toISOString(),
      lastPlayedAt: null,
    };
    setProfiles((prev) => [copy, ...prev]);
  };

  const handleDeleteProfile = (id: string) => {
    if (profiles.length <= 1) return;
    setProfiles((prev) => {
      const remaining = prev.filter((p) => p.id !== id);
      if (activeProfileId === id && remaining.length > 0) {
        setActiveProfileId(remaining[0].id);
      }
      return remaining;
    });
  };

  const handleInstallItem = useCallback(
    (item: InstalledMod) => {
      setProfiles((prev) =>
        prev.map((p) => {
          if (p.id !== activeProfile.id) return p;
          const listKey =
            item.projectType === 'mod'
              ? 'mods'
              : item.projectType === 'shader'
              ? 'shaders'
              : 'resourcePacks';
          const existing = p[listKey].filter((x) => x.projectId !== item.projectId);
          return { ...p, [listKey]: [item, ...existing] };
        })
      );

      const newTask: DownloadTask = {
        id: `dl-${item.projectId}-${Date.now()}`,
        title: item.title,
        fileName: item.fileName,
        sourceUrl: item.downloadUrl,
        sha512: item.sha512,
        sizeBytes: item.fileSize,
        category: item.projectType,
        profileName: activeProfile.name,
        status: 'verified-metadata',
        detail: 'Official Modrinth file URL and SHA-512 hash resolved.',
        createdAt: new Date().toISOString(),
      };
      setDownloads((prev) => [newTask, ...prev.filter((d) => d.fileName !== item.fileName)].slice(0, 50));
    },
    [activeProfile.id, activeProfile.name]
  );

  const handleRemoveItem = useCallback(
    (projectType: 'mod' | 'shader' | 'resourcepack', projectId: string) => {
      setProfiles((prev) =>
        prev.map((p) => {
          if (p.id !== activeProfile.id) return p;
          const listKey =
            projectType === 'mod'
              ? 'mods'
              : projectType === 'shader'
              ? 'shaders'
              : 'resourcePacks';
          return { ...p, [listKey]: p[listKey].filter((x) => x.projectId !== projectId) };
        })
      );
    },
    [activeProfile.id]
  );

  const handleToggleItem = useCallback(
    (projectType: 'mod' | 'shader' | 'resourcepack', projectId: string) => {
      setProfiles((prev) =>
        prev.map((p) => {
          if (p.id !== activeProfile.id) return p;
          const listKey =
            projectType === 'mod'
              ? 'mods'
              : projectType === 'shader'
              ? 'shaders'
              : 'resourcePacks';
          return {
            ...p,
            [listKey]: p[listKey].map((x) =>
              x.projectId === projectId ? { ...x, enabled: !x.enabled } : x
            ),
          };
        })
      );
    },
    [activeProfile.id]
  );

  const handleUpdateItem = useCallback(
    (updated: InstalledMod) => {
      setProfiles((prev) =>
        prev.map((p) => {
          if (p.id !== activeProfile.id) return p;
          const listKey =
            updated.projectType === 'mod'
              ? 'mods'
              : updated.projectType === 'shader'
              ? 'shaders'
              : 'resourcePacks';
          return {
            ...p,
            [listKey]: p[listKey].map((x) => (x.projectId === updated.projectId ? updated : x)),
          };
        })
      );
    },
    [activeProfile.id]
  );

  const handleReorderResourcePacks = useCallback(
    (fromIndex: number, toIndex: number) => {
      setProfiles((prev) =>
        prev.map((p) => {
          if (p.id !== activeProfile.id) return p;
          return {
            ...p,
            resourcePacks: reorderPackList(p.resourcePacks, fromIndex, toIndex),
          };
        })
      );
    },
    [activeProfile.id]
  );

  const backupCountsByProfile = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const b of worldBackups) {
      counts[b.profileId] = (counts[b.profileId] || 0) + 1;
    }
    return counts;
  }, [worldBackups]);

  const activeProfileBackups = useMemo(
    () => worldBackups.filter((b) => b.profileId === activeProfile.id),
    [worldBackups, activeProfile.id]
  );

  const activeBackupBytes = useMemo(
    () => activeProfileBackups.reduce((sum, b) => sum + b.sizeBytes, 0),
    [activeProfileBackups]
  );

  const backupTargetProfile = useMemo(
    () => (backupProfileId ? profiles.find((p) => p.id === backupProfileId) || null : null),
    [profiles, backupProfileId]
  );

  const exportModpackTargetProfile = useMemo(
    () =>
      exportModpackProfileId
        ? profiles.find((p) => p.id === exportModpackProfileId) || null
        : null,
    [profiles, exportModpackProfileId]
  );

  const handleUpdateProfileItems = useCallback(
    (
      profileId: string,
      patch: Partial<Pick<GameProfile, 'mods' | 'shaders' | 'resourcePacks'>>
    ) => {
      setProfiles((prev) =>
        prev.map((p) => (p.id === profileId ? { ...p, ...patch } : p))
      );
    },
    []
  );

  const resolvedActiveLoaderVersion = useMemo(
    () =>
      activeProfile.loader === 'vanilla'
        ? ''
        : activeProfile.loaderVersion || loaderVersions[0]?.version || '',
    [activeProfile.loader, activeProfile.loaderVersion, loaderVersions]
  );

  const activeProfileWithResolvedLoader = useMemo(
    () =>
      resolvedActiveLoaderVersion && !activeProfile.loaderVersion
        ? { ...activeProfile, loaderVersion: resolvedActiveLoaderVersion }
        : activeProfile,
    [activeProfile, resolvedActiveLoaderVersion]
  );

  const preFlight = useMemo(
    () =>
      evaluateLaunchPreFlight({
        profile: activeProfile,
        account,
        runtime,
        manifestLoaded: versions.length > 0,
        loaderResolved: activeProfile.loader === 'vanilla' || loaderVersions.length > 0,
        resolvedLoaderVersion: resolvedActiveLoaderVersion,
      }),
    [activeProfile, account, runtime, versions.length, loaderVersions.length, resolvedActiveLoaderVersion]
  );

  return (
    <div className="flex h-screen w-full overflow-hidden bg-[#07060b] text-[#f5f3fa]">
      <Sidebar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        account={account}
        onOpenAuth={() => setAuthModalOpen(true)}
        pendingDownloadCount={downloads.length}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Clean single-row Top Bar */}
        <header className="flex h-16 shrink-0 items-center justify-between gap-4 border-b border-violet-500/12 bg-[#0b0912]/90 px-4 backdrop-blur-xs sm:px-7">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="rounded-lg p-2 text-[#a59ab8] hover:bg-white/5 hover:text-white lg:hidden cursor-pointer"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="lg:hidden">
              <NovaLogo compact />
            </div>
            <span className="truncate font-display text-base font-semibold text-[#f5f3fa]">
              {VIEW_TITLES[activeTab]}
            </span>
          </div>

          <button
            type="button"
            onClick={() => setAuthModalOpen(true)}
            className="inline-flex shrink-0 items-center gap-2 rounded-lg border border-violet-500/20 bg-[#120f1c] px-3.5 py-2 text-xs font-medium text-[#e9e3f5] hover:border-violet-400/45 whitespace-nowrap cursor-pointer"
          >
            {account?.skinUrl && isValidMinecraftTextureUrl(account.skinUrl) ? (
              <SkinThumbnail
                skinSource={
                  tauriBridge.available()
                    ? account.skinUrl
                    : getMojangTextureProxyUrl(account.skinUrl)
                }
                variant={account.skinVariant || 'classic'}
                size={18}
                headOnly
                className="rounded-sm"
              />
            ) : (
              <UserCircle2 className="h-4 w-4 text-violet-300" />
            )}
            <span>{account ? account.gamertag : 'Microsoft Sign-In'}</span>
          </button>
        </header>

        {/* Scrollable Workspace Viewport */}
        <main className="flex-1 overflow-y-auto px-4 py-6 sm:px-7 sm:py-7">
          <div className="mx-auto max-w-6xl">
            {activeTab === 'play' && (
              <PlayView
                profiles={profiles}
                activeProfile={activeProfile}
                onSelectProfile={setActiveProfileId}
                onUpdateActiveProfile={updateActiveProfile}
                versions={versions}
                versionsLoading={versionsLoading}
                versionsError={versionsError}
                onRetryVersions={() => void loadVersions()}
                loaderVersions={loaderVersions}
                loaderLoading={loaderLoading}
                onLaunchClick={() => setPreFlightOpen(true)}
                onOpenNewProfile={() => {
                  setEditingProfile(null);
                  setProfileModalOpen(true);
                }}
                onNavigateTab={setActiveTab}
                onOpenBackups={() => setBackupProfileId(activeProfile.id)}
                onExportModpack={() => setExportModpackProfileId(activeProfile.id)}
                activeBackupCount={activeProfileBackups.length}
                activeBackupBytes={activeBackupBytes}
                isDesktopRuntime={runtime?.mode === 'tauri-desktop'}
              />
            )}

            {activeTab === 'profiles' && (
              <ProfilesView
                profiles={profiles}
                activeProfileId={activeProfile.id}
                backupCountsByProfile={backupCountsByProfile}
                onSelectProfile={setActiveProfileId}
                onCreateProfile={() => {
                  setEditingProfile(null);
                  setProfileModalOpen(true);
                }}
                onEditProfile={(profile) => {
                  setEditingProfile(profile);
                  setProfileModalOpen(true);
                }}
                onDuplicateProfile={handleDuplicateProfile}
                onDeleteProfile={handleDeleteProfile}
                onLaunchProfile={(id) => {
                  setActiveProfileId(id);
                  setPreFlightOpen(true);
                }}
                onOpenBackups={(profile) => setBackupProfileId(profile.id)}
                onExportModpack={(profile) => setExportModpackProfileId(profile.id)}
              />
            )}

            {activeTab === 'mods' && (
              <ModrinthView
                mode="mods"
                activeProfile={activeProfile}
                onInstallItem={handleInstallItem}
                onRemoveItem={handleRemoveItem}
                onToggleItem={handleToggleItem}
                onUpdateItem={handleUpdateItem}
              />
            )}

            {activeTab === 'visuals' && (
              <ModrinthView
                mode="visuals"
                activeProfile={activeProfile}
                onInstallItem={handleInstallItem}
                onRemoveItem={handleRemoveItem}
                onToggleItem={handleToggleItem}
                onUpdateItem={handleUpdateItem}
              />
            )}

            {activeTab === 'resourcepacks' && (
              <ResourcePacksView
                activeProfile={activeProfile}
                onInstallPack={handleInstallItem}
                onRemovePack={(projectId) => handleRemoveItem('resourcepack', projectId)}
                onTogglePack={(projectId) => handleToggleItem('resourcepack', projectId)}
                onReorderPacks={handleReorderResourcePacks}
                onUpdatePack={handleUpdateItem}
              />
            )}

            {activeTab === 'skins' && (
              <SkinsView
                account={account}
                sessionToken={sessionToken}
                onAccountUpdated={setAccount}
                onOpenAuth={() => setAuthModalOpen(true)}
              />
            )}

            {activeTab === 'performance' && (
              <PerformanceView
                activeProfile={activeProfile}
                targetOs={targetOs}
                onChangeTargetOs={setTargetOs}
                onUpdateProfile={updateActiveProfile}
                onInstallMod={handleInstallItem}
              />
            )}

            {activeTab === 'servers' && (
              <ServersView
                servers={servers}
                onAddServer={(srv) => setServers((prev) => [srv, ...prev])}
                onRemoveServer={(id) => setServers((prev) => prev.filter((s) => s.id !== id))}
              />
            )}

            {activeTab === 'downloads' && (
              <DownloadsView
                tasks={downloads}
                onClearTasks={() => setDownloads([])}
                onRemoveTask={(id) => setDownloads((prev) => prev.filter((d) => d.id !== id))}
              />
            )}

            {activeTab === 'architecture' && <ArchitectureView />}
          </div>
        </main>
      </div>

      <AuthModal
        open={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        account={account}
        runtime={runtime}
        onAuthenticated={handleAuthenticated}
        onSignOut={() => void handleSignOut()}
        onRefreshRuntime={refreshRuntime}
        onOpenSkins={() => {
          setAuthModalOpen(false);
          setActiveTab('skins');
        }}
      />

      <PreFlightModal
        open={preFlightOpen}
        onClose={() => setPreFlightOpen(false)}
        profile={activeProfileWithResolvedLoader}
        checks={preFlight.checks}
        canLaunch={preFlight.canLaunch}
        targetOs={targetOs}
        onOpenAuth={() => setAuthModalOpen(true)}
        onOpenArchitecture={() => setActiveTab('architecture')}
        onExportModpack={() => setExportModpackProfileId(activeProfile.id)}
      />

      <ProfileModal
        open={profileModalOpen}
        onClose={() => {
          setProfileModalOpen(false);
          setEditingProfile(null);
        }}
        editingProfile={editingProfile}
        existingNames={profiles.map((p) => p.name)}
        versions={versions}
        onSave={handleSaveProfile}
      />

      <WorldBackupModal
        open={Boolean(backupTargetProfile)}
        onClose={() => setBackupProfileId(null)}
        profile={backupTargetProfile}
        backups={worldBackups}
        isDesktopRuntime={runtime?.mode === 'tauri-desktop'}
        onBackupCreated={(record) => setWorldBackups((prev) => [record, ...prev])}
        onBackupUpdated={(updated) =>
          setWorldBackups((prev) => prev.map((b) => (b.id === updated.id ? updated : b)))
        }
        onBackupDeleted={(id) => setWorldBackups((prev) => prev.filter((b) => b.id !== id))}
      />

      <ModpackExportModal
        open={Boolean(exportModpackTargetProfile)}
        onClose={() => setExportModpackProfileId(null)}
        profile={
          exportModpackTargetProfile && exportModpackTargetProfile.id === activeProfile.id
            ? activeProfileWithResolvedLoader
            : exportModpackTargetProfile
        }
        defaultAuthor={account?.gamertag || 'NOVA Player'}
        onUpdateProfileItems={handleUpdateProfileItems}
      />
    </div>
  );
}
