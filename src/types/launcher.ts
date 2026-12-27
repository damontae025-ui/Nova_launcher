export type ModLoader = 'vanilla' | 'fabric' | 'forge' | 'neoforge' | 'quilt';

export type GcPreset = 'g1gc-aikar' | 'zgc-generational' | 'shenandoah' | 'default';

export type FpsPreset = 'balanced' | 'competitive' | 'extreme';

export type TargetOs = 'linux' | 'windows' | 'macos';

export type NavTab =
  | 'play'
  | 'profiles'
  | 'mods'
  | 'visuals'
  | 'resourcepacks'
  | 'skins'
  | 'performance'
  | 'servers'
  | 'downloads'
  | 'architecture';

export interface MojangVersionEntry {
  id: string;
  type: 'release' | 'snapshot' | 'old_beta' | 'old_alpha';
  url: string;
  time: string;
  releaseTime: string;
  sha1?: string;
}

export interface MojangManifest {
  latest: {
    release: string;
    snapshot: string;
  };
  versions: MojangVersionEntry[];
}

export interface LoaderVersionEntry {
  version: string;
  stable: boolean;
}

export interface InstalledMod {
  projectId: string;
  slug: string;
  title: string;
  author: string;
  description: string;
  iconUrl: string | null;
  projectType: 'mod' | 'shader' | 'resourcepack';
  versionId: string;
  versionNumber: string;
  fileName: string;
  downloadUrl: string;
  sha512: string | null;
  sha1?: string | null;
  fileSize: number;
  mcVersion: string;
  loader: ModLoader;
  enabled: boolean;
  installedAt: string;
  latestVersionNumber?: string;
  latestVersionId?: string;
  updateAvailable?: boolean;
}

export interface GameProfile {
  id: string;
  name: string;
  description: string;
  mcVersion: string;
  loader: ModLoader;
  loaderVersion: string;
  ramMb: number;
  gcPreset: GcPreset;
  fpsPreset: FpsPreset;
  resolution: {
    width: number;
    height: number;
    fullscreen: boolean;
  };
  extraJvmArgs: string;
  artworkKey: 'hero' | 'survival' | 'shaders' | 'speed';
  mods: InstalledMod[];
  shaders: InstalledMod[];
  resourcePacks: InstalledMod[];
  createdAt: string;
  lastPlayedAt: string | null;
}

export interface ModrinthSearchHit {
  project_id: string;
  slug: string;
  title: string;
  description: string;
  author: string;
  icon_url: string | null;
  downloads: number;
  follows: number;
  categories: string[];
  versions: string[];
  date_modified: string;
  latest_version: string;
  project_type: string;
  client_side?: string;
  server_side?: string;
}

export interface ModrinthVersionFile {
  hashes?: {
    sha512?: string;
    sha1?: string;
  };
  url: string;
  filename: string;
  primary: boolean;
  size: number;
}

export interface ModrinthVersion {
  id: string;
  project_id: string;
  name: string;
  version_number: string;
  game_versions: string[];
  loaders: string[];
  date_published: string;
  files: ModrinthVersionFile[];
}

export interface ServerEntry {
  id: string;
  name: string;
  address: string;
  region: string;
  description: string;
}

export interface ServerStatusResult {
  online: boolean;
  host: string;
  port: number;
  version?: {
    name_clean?: string;
    protocol?: number;
  };
  players?: {
    online: number;
    max: number;
  };
  motd?: {
    clean?: string;
  };
  icon?: string;
  roundTripMs?: number;
  checkedAt: string;
  error?: string;
}

export interface DownloadTask {
  id: string;
  title: string;
  fileName: string;
  sourceUrl: string;
  sha512: string | null;
  sizeBytes: number;
  category: 'mod' | 'shader' | 'resourcepack' | 'version' | 'loader';
  profileName: string;
  status: 'queued-desktop-required' | 'verified-metadata' | 'error';
  detail: string;
  createdAt: string;
}

export interface RuntimeCapabilities {
  mode: 'tauri-desktop' | 'web-preview';
  platform: string;
  hasMicrosoftClientId: boolean;
  microsoftClientIdIssue?: 'missing' | 'invalid-format' | null;
  capabilities: {
    liveMojangManifest: boolean;
    liveLoaderMetadata: boolean;
    liveModrinthCatalog: boolean;
    liveServerStatus: boolean;
    microsoftDeviceCodeAuth: boolean;
    nativeFileDownloads: boolean;
    nativeJavaProcessLaunch: boolean;
    osKeychainTokenStorage: boolean;
  };
}

export type SkinVariant = 'classic' | 'slim';

export interface MojangSkinEntry {
  id: string;
  state: 'ACTIVE' | 'INACTIVE';
  url: string;
  variant: SkinVariant;
  alias?: string;
}

export interface MojangCapeEntry {
  id: string;
  state: 'ACTIVE' | 'INACTIVE';
  url: string;
  alias: string;
}

export interface SavedSkinEntry {
  id: string;
  name: string;
  variant: SkinVariant;
  dataUrl: string;
  source: 'preset' | 'uploaded' | 'mojang';
  addedAt: string;
}

export interface MicrosoftAccount {
  gamertag: string;
  uuid: string;
  skinUrl: string | null;
  skinVariant?: SkinVariant;
  skins?: MojangSkinEntry[];
  capes?: MojangCapeEntry[];
  ownsMinecraftJava: boolean;
  expiresAt: string;
}

export interface PreFlightCheckItem {
  id: string;
  label: string;
  status: 'ready' | 'action-required' | 'blocked';
  detail: string;
}

export interface ResourcePackVerificationReport {
  fileName: string;
  fileSizeBytes: number;
  sha512: string;
  sha512MatchesExpected: boolean | null;
  validZipHeader: boolean;
  hasPackMcmeta: boolean;
  hasPackIcon: boolean;
  hasAssetsFolder: boolean;
  packFormat: number | null;
  expectedPackFormat: number | null;
  packDescription: string | null;
  compatibility: 'compatible' | 'older' | 'newer' | 'unknown';
  compatibilityNote: string;
  entryCount: number;
  namespaces: string[];
  unsafePaths: string[];
  issues: string[];
  verified: boolean;
  checkedAt: string;
}

export interface LocalWorldSummary {
  worldName: string;
  sizeBytes: number;
  regionCount: number;
  hasLevelDat: boolean;
  lastModified: string;
}

export interface WorldArchiveInspection {
  inferredWorldName: string;
  hasLevelDat: boolean;
  regionCount: number;
  hasNether: boolean;
  hasEnd: boolean;
  hasDatapacks: boolean;
  hasPlayerdata: boolean;
  entryCount: number;
  unsafePaths: string[];
  valid: boolean;
  issues: string[];
}

export interface WorldBackupRecord {
  id: string;
  profileId: string;
  worldName: string;
  label: string;
  fileName: string;
  sizeBytes: number;
  sha256: string;
  entryCount: number;
  regionCount: number;
  hasLevelDat: boolean;
  hasNether: boolean;
  hasEnd: boolean;
  hasDatapacks: boolean;
  source: 'browser-zip' | 'browser-folder' | 'desktop-disk';
  createdAt: string;
  lastRestoredAt: string | null;
}

export type ModpackFormat = 'modrinth' | 'curseforge';

export interface ModpackExportOptions {
  format: ModpackFormat;
  versionId: string;
  author: string;
  summary: string;
  includeMods: boolean;
  includeShaders: boolean;
  includeResourcePacks: boolean;
  includeDisabled: boolean;
  includeOptionsOverride: boolean;
}

export interface ModpackSkippedItem {
  title: string;
  fileName: string;
  projectType: 'mod' | 'shader' | 'resourcepack';
  reason: string;
}

export interface ModpackBuildResult {
  fileName: string;
  format: ModpackFormat;
  mimeType: string;
  archiveBytes: Uint8Array;
  sha256: string;
  manifestJson: string;
  includedFiles: number;
  includedMods: number;
  includedShaders: number;
  includedResourcePacks: number;
  overrideFiles: string[];
  skipped: ModpackSkippedItem[];
  entryPaths: string[];
}

export interface LaunchProgressEvent {
  stage: 'auth' | 'java' | 'mods' | 'mojang' | 'loader' | 'config' | 'spawning' | 'running' | 'error';
  message: string;
  progress: number; // 0..100
  detail?: string;
}

export interface LaunchGameResult {
  pid: number;
  gameDir: string;
  javaPath: string;
  mcVersion: string;
  loader: ModLoader;
  loaderVersion: string;
  loadedMods: number;
  loadedShaders: number;
  loadedResourcePacks: number;
}

export interface LaunchPlan {
  requiredJavaMajor: number;
  loaderMetaUrl: string | null;
  gameDirHint: string;
  enabledMods: InstalledMod[];
  disabledMods: InstalledMod[];
  enabledShaders: InstalledMod[];
  enabledResourcePacks: InstalledMod[];
  jvmArgs: string[];
  gameArgsPreview: string[];
  commandPreview: string;
  warnings: string[];
}


