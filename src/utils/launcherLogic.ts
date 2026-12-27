import type {
  GameProfile,
  GcPreset,
  FpsPreset,
  MicrosoftAccount,
  ModLoader,
  MojangVersionEntry,
  PreFlightCheckItem,
  RuntimeCapabilities,
  TargetOs,
} from '../types/launcher';

export const MIN_RAM_MB = 1024;
export const MAX_RAM_MB = 16384;

export function clampRamMb(ramMb: number, systemMaxMb = MAX_RAM_MB): number {
  const safeMax = Math.max(MIN_RAM_MB, Math.min(systemMaxMb, MAX_RAM_MB));
  if (!Number.isFinite(ramMb)) return 4096;
  const rounded = Math.round(ramMb / 256) * 256;
  return Math.max(MIN_RAM_MB, Math.min(rounded, safeMax));
}

export function formatRamLabel(ramMb: number): string {
  const gb = ramMb / 1024;
  return Number.isInteger(gb) ? `${gb} GB` : `${gb.toFixed(1)} GB`;
}

export function formatCompactNumber(value: number): string {
  if (!Number.isFinite(value) || value < 0) return '0';
  if (value >= 1_000_000) return `${(Math.round((value / 1_000_000) * 10) / 10).toFixed(1)}M`;
  if (value >= 1_000) return `${(Math.round((value / 1_000) * 10) / 10).toFixed(1)}K`;
  return String(Math.round(value));
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${Math.round(bytes)} B`;
}

export function recommendRamMb(loader: ModLoader, modCount: number): number {
  if (loader === 'vanilla' && modCount === 0) return 2048;
  if (modCount >= 80) return 8192;
  if (modCount >= 35) return 6144;
  if (modCount >= 10) return 4096;
  return loader === 'forge' || loader === 'neoforge' ? 4096 : 3072;
}

export function buildJvmArgs(options: {
  ramMb: number;
  gcPreset: GcPreset;
  fpsPreset: FpsPreset;
  targetOs: TargetOs;
  extraJvmArgs?: string;
}): string[] {
  const ram = clampRamMb(options.ramMb);
  const initialRam = options.gcPreset === 'g1gc-aikar' ? ram : Math.min(ram, Math.max(1024, Math.floor(ram / 2)));

  const args: string[] = [`-Xms${initialRam}M`, `-Xmx${ram}M`];

  if (options.targetOs === 'macos') {
    args.push('-XstartOnFirstThread');
  }

  if (options.gcPreset === 'g1gc-aikar') {
    const highHeap = ram >= 12288;
    args.push(
      '-XX:+UseG1GC',
      '-XX:+ParallelRefProcEnabled',
      '-XX:MaxGCPauseMillis=200',
      '-XX:+UnlockExperimentalVMOptions',
      '-XX:+DisableExplicitGC',
      '-XX:+AlwaysPreTouch',
      highHeap ? '-XX:G1NewSizePercent=40' : '-XX:G1NewSizePercent=30',
      highHeap ? '-XX:G1MaxNewSizePercent=50' : '-XX:G1MaxNewSizePercent=40',
      highHeap ? '-XX:G1HeapRegionSize=16M' : '-XX:G1HeapRegionSize=8M',
      highHeap ? '-XX:G1ReservePercent=15' : '-XX:G1ReservePercent=20',
      '-XX:G1HeapWastePercent=5',
      '-XX:G1MixedGCCountTarget=4',
      highHeap ? '-XX:InitiatingHeapOccupancyPercent=20' : '-XX:InitiatingHeapOccupancyPercent=15',
      '-XX:G1MixedGCLiveThresholdPercent=90',
      '-XX:G1RSetUpdatingPauseTimePercent=5',
      '-XX:SurvivorRatio=32',
      '-XX:+PerfDisableSharedMem',
      '-XX:MaxTenuringThreshold=1'
    );
  } else if (options.gcPreset === 'zgc-generational') {
    args.push(
      '-XX:+UseZGC',
      '-XX:+ZGenerational',
      '-XX:+AlwaysPreTouch',
      '-XX:+DisableExplicitGC',
      '-XX:+UnlockExperimentalVMOptions'
    );
  } else if (options.gcPreset === 'shenandoah') {
    args.push(
      '-XX:+UseShenandoahGC',
      '-XX:ShenandoahGCHeuristics=adaptive',
      '-XX:+AlwaysPreTouch',
      '-XX:+DisableExplicitGC'
    );
  }

  if (options.fpsPreset === 'extreme') {
    args.push(
      '-Dfml.ignoreInvalidMinecraftCertificates=true',
      '-Dorg.lwjgl.opengl.Display.enableOSXFullscreenModeAPI=true',
      '-XX:+UseStringDeduplication'
    );
  }

  if (options.extraJvmArgs && options.extraJvmArgs.trim().length > 0) {
    const customTokens = options.extraJvmArgs
      .trim()
      .split(/\s+/)
      .filter((t) => t.startsWith('-') && !/[;&|`$<>]/.test(t));
    args.push(...customTokens);
  }

  return args;
}

export function buildOptionsTxtPreset(fpsPreset: FpsPreset): Record<string, string | number | boolean> {
  if (fpsPreset === 'extreme') {
    return {
      graphicsMode: 0, // Fast
      renderDistance: 8,
      simulationDistance: 6,
      entityDistanceScaling: 0.75,
      particles: 2, // Minimal
      biomeBlendRadius: 0,
      smoothLighting: false,
      clouds: false,
      fancyLeaves: false,
      mipmapLevels: 0,
      entityShadows: false,
      enableVsync: false,
      maxFps: 260,
    };
  }
  if (fpsPreset === 'competitive') {
    return {
      graphicsMode: 0, // Fast
      renderDistance: 12,
      simulationDistance: 8,
      entityDistanceScaling: 1.0,
      particles: 1, // Decreased
      biomeBlendRadius: 1,
      smoothLighting: true,
      clouds: false,
      fancyLeaves: false,
      mipmapLevels: 2,
      entityShadows: false,
      enableVsync: false,
      maxFps: 240,
    };
  }
  return {
    graphicsMode: 1, // Fancy
    renderDistance: 16,
    simulationDistance: 12,
    entityDistanceScaling: 1.0,
    particles: 0, // All
    biomeBlendRadius: 2,
    smoothLighting: true,
    clouds: true,
    fancyLeaves: true,
    mipmapLevels: 4,
    entityShadows: true,
    enableVsync: true,
    maxFps: 120,
  };
}

export function filterMinecraftVersions(
  versions: MojangVersionEntry[],
  options: { includeSnapshots: boolean; query?: string; limit?: number }
): MojangVersionEntry[] {
  const q = (options.query || '').trim().toLowerCase();
  const filtered = versions.filter((v) => {
    const typeOk = options.includeSnapshots
      ? v.type === 'release' || v.type === 'snapshot'
      : v.type === 'release';
    if (!typeOk) return false;
    if (!q) return true;
    return v.id.toLowerCase().includes(q);
  });
  return options.limit ? filtered.slice(0, options.limit) : filtered;
}

export function validateProfileName(name: string, existingNames: string[], currentName?: string): string | null {
  const trimmed = name.trim();
  if (trimmed.length < 2) return 'Profile name must be at least 2 characters.';
  if (trimmed.length > 40) return 'Profile name must be 40 characters or fewer.';
  const conflict = existingNames.some(
    (existing) =>
      existing.toLowerCase() === trimmed.toLowerCase() &&
      (!currentName || existing.toLowerCase() !== currentName.toLowerCase())
  );
  if (conflict) return 'A profile with this name already exists.';
  return null;
}

export function validateServerAddress(raw: string): { valid: boolean; normalized: string; error?: string } {
  const normalized = raw.trim().toLowerCase();
  if (!normalized) return { valid: false, normalized, error: 'Enter a server hostname or IP.' };
  const pattern = /^[a-z0-9.-]+(:\d{1,5})?$/;
  if (!pattern.test(normalized) || normalized.includes('..') || normalized.startsWith('.') || normalized.endsWith('.')) {
    return { valid: false, normalized, error: 'Use a valid hostname like mc.hypixel.net or host:25565.' };
  }
  const portPart = normalized.split(':')[1];
  if (portPart) {
    const port = Number(portPart);
    if (port < 1 || port > 65535) {
      return { valid: false, normalized, error: 'Port must be between 1 and 65535.' };
    }
  }
  return { valid: true, normalized };
}

export function evaluateLaunchPreFlight(input: {
  profile: GameProfile;
  account: MicrosoftAccount | null;
  runtime: RuntimeCapabilities | null;
  manifestLoaded: boolean;
  loaderResolved: boolean;
  resolvedLoaderVersion?: string;
}): { canLaunch: boolean; checks: PreFlightCheckItem[] } {
  const isTauri = input.runtime?.mode === 'tauri-desktop';
  const ownsGame = Boolean(input.account && input.account.ownsMinecraftJava);
  const loaderLabel = LOADER_LABELS[input.profile.loader];
  const loaderBuild = (input.profile.loaderVersion || input.resolvedLoaderVersion || '').trim();

  const checks: PreFlightCheckItem[] = [
    {
      id: 'microsoft-auth',
      label: 'Official Microsoft & Minecraft Ownership',
      status: ownsGame ? 'ready' : 'blocked',
      detail: ownsGame
        ? `Authenticated as ${input.account?.gamertag} with verified Minecraft Java entitlement.`
        : 'Sign in with your Microsoft account to verify Minecraft: Java Edition ownership.',
    },
    {
      id: 'version-manifest',
      label: `Mojang Version Manifest (${input.profile.mcVersion})`,
      status: input.manifestLoaded ? 'ready' : 'action-required',
      detail: input.manifestLoaded
        ? 'Verified live from piston-meta.mojang.com.'
        : 'Waiting for live version manifest sync.',
    },
    {
      id: 'loader-metadata',
      label: `Mod Loader (${loaderLabel})`,
      status: input.profile.loader === 'vanilla' || input.loaderResolved ? 'ready' : 'action-required',
      detail:
        input.profile.loader === 'vanilla'
          ? 'Vanilla Java Edition requires no loader installation.'
          : input.loaderResolved
          ? loaderBuild
            ? `Resolved ${loaderLabel} build ${loaderBuild} from official metadata.`
            : `Resolved latest ${loaderLabel} build from official metadata.`
          : 'Loader version metadata is still resolving for this Minecraft version.',
    },
    {
      id: 'jvm-config',
      label: `Memory & JVM Arguments (${formatRamLabel(input.profile.ramMb)})`,
      status: 'ready',
      detail: `Using ${input.profile.gcPreset} with ${input.profile.fpsPreset} FPS preset. Ready to copy or export.`,
    },
    {
      id: 'native-runtime',
      label: 'Native Java Execution & Game Downloads',
      status: isTauri ? 'ready' : 'blocked',
      detail: isTauri
        ? 'Running inside Tauri 2 desktop runtime with native filesystem and Java process access.'
        : 'Browsers cannot start Java directly on your PC. Export .mrpack to launch in Modrinth App / Prism right now, or build the NOVA desktop app to launch directly.',
    },
  ];

  const canLaunch = checks.every((c) => c.status === 'ready');
  return { canLaunch, checks };
}

export function buildDuplicateProfileName(baseName: string, existingNames: string[]): string {
  const cleanBase = baseName.replace(/\s*\(Copy(?:\s+\d+)?\)$/i, '').trim();
  const candidate = `${cleanBase} (Copy)`;
  if (!existingNames.some((n) => n.toLowerCase() === candidate.toLowerCase())) {
    return candidate;
  }
  let counter = 2;
  while (counter < 100) {
    const next = `${cleanBase} (Copy ${counter})`;
    if (!existingNames.some((n) => n.toLowerCase() === next.toLowerCase())) {
      return next;
    }
    counter += 1;
  }
  return `${cleanBase} (${Date.now().toString().slice(-4)})`;
}

export const RECOMMENDED_PERF_MOD_SLUGS: Array<{
  slug: string;
  title: string;
  role: string;
  loaders: ModLoader[];
}> = [
  { slug: 'sodium', title: 'Sodium', role: 'Modern rendering engine replacement', loaders: ['fabric', 'quilt', 'neoforge'] },
  { slug: 'lithium', title: 'Lithium', role: 'General server & physics tick optimizations', loaders: ['fabric', 'quilt', 'neoforge'] },
  { slug: 'immediatelyfast', title: 'ImmediatelyFast', role: 'Faster HUD, text, and entity rendering', loaders: ['fabric', 'quilt', 'forge', 'neoforge'] },
  { slug: 'ferrite-core', title: 'FerriteCore', role: 'Reduces memory usage by up to 40%', loaders: ['fabric', 'quilt', 'forge', 'neoforge'] },
  { slug: 'entityculling', title: 'Entity Culling', role: 'Skips rendering hidden entities behind walls', loaders: ['fabric', 'quilt', 'forge', 'neoforge'] },
  { slug: 'modernfix', title: 'ModernFix', role: 'Faster startup & reduced RAM footprint', loaders: ['fabric', 'forge', 'neoforge'] },
];

export const LOADER_LABELS: Record<ModLoader, string> = {
  vanilla: 'Vanilla',
  fabric: 'Fabric',
  forge: 'Forge',
  neoforge: 'NeoForge',
  quilt: 'Quilt',
};

export const GC_LABELS: Record<GcPreset, { name: string; summary: string }> = {
  'g1gc-aikar': {
    name: "Aikar's G1GC",
    summary: 'Battle-tested low-pause GC tuned for modded Minecraft.',
  },
  'zgc-generational': {
    name: 'Generational ZGC',
    summary: 'Ultra-low latency pauses on Java 21+ with 6 GB+ RAM.',
  },
  shenandoah: {
    name: 'Shenandoah GC',
    summary: 'Concurrent low-pause collector for consistent frame times.',
  },
  default: {
    name: 'JVM Default',
    summary: 'Minimal flags using only heap bounds (-Xms / -Xmx).',
  },
};

export function getPackFormatForMcVersion(mcVersion: string): number | null {
  const match = mcVersion.trim().match(/^1\.(\d+)(?:\.(\d+))?/);
  if (!match) return null;
  const minor = Number(match[1]);
  const patch = Number(match[2] || 0);

  if (minor === 21) {
    if (patch >= 5) return 55;
    if (patch === 4) return 46;
    if (patch >= 2) return 42;
    return 34;
  }
  if (minor === 20) {
    if (patch >= 5) return 32;
    if (patch >= 3) return 22;
    if (patch === 2) return 18;
    return 15;
  }
  if (minor === 19) {
    if (patch >= 4) return 13;
    if (patch === 3) return 12;
    return 9;
  }
  if (minor === 18) return 8;
  if (minor === 17) return 7;
  if (minor === 16) return patch >= 2 ? 6 : 5;
  if (minor === 15) return 5;
  if (minor >= 13) return 4;
  if (minor >= 11) return 3;
  if (minor >= 9) return 2;
  if (minor >= 6) return 1;
  return null;
}

export function evaluatePackFormatCompatibility(
  packFormat: number | null,
  mcVersion: string
): {
  expectedFormat: number | null;
  compatibility: 'compatible' | 'older' | 'newer' | 'unknown';
  note: string;
} {
  const expectedFormat = getPackFormatForMcVersion(mcVersion);
  if (packFormat === null || expectedFormat === null) {
    return {
      expectedFormat,
      compatibility: 'unknown',
      note: 'Unable to determine exact pack_format compatibility for this version.',
    };
  }
  if (packFormat === expectedFormat) {
    return {
      expectedFormat,
      compatibility: 'compatible',
      note: `Exact match for Minecraft ${mcVersion} (pack_format ${expectedFormat}).`,
    };
  }
  if (packFormat < expectedFormat) {
    return {
      expectedFormat,
      compatibility: 'older',
      note: `Built for an older release (format ${packFormat} vs ${expectedFormat} for ${mcVersion}). Some textures or GUI layouts may miss updates.`,
    };
  }
  return {
    expectedFormat,
    compatibility: 'newer',
    note: `Built for a newer release (format ${packFormat} vs ${expectedFormat} for ${mcVersion}). Minecraft will warn before loading.`,
  };
}

export function validatePackArchivePath(entryName: string): boolean {
  if (!entryName || entryName.includes('\0')) return false;
  if (entryName.startsWith('/') || entryName.startsWith('\\')) return false;
  if (/^[a-zA-Z]:/.test(entryName)) return false;
  const normalized = entryName.replace(/\\/g, '/');
  const segments = normalized.split('/');
  return !segments.some((s) => s === '..');
}

export function reorderPackList<T>(list: T[], fromIndex: number, toIndex: number): T[] {
  if (
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= list.length ||
    toIndex >= list.length ||
    fromIndex === toIndex
  ) {
    return list;
  }
  const copy = [...list];
  const [moved] = copy.splice(fromIndex, 1);
  copy.splice(toIndex, 0, moved);
  return copy;
}

export function formatOptionsTxtResourcePacks(packs: Array<{ fileName: string; enabled: boolean }>): string {
  // Minecraft stores resourcePacks in lowest-to-highest override order in options.txt.
  const enabledBottomUp = [...packs]
    .filter((p) => p.enabled)
    .reverse()
    .map((p) => `file/${p.fileName}`);
  const entries = ['vanilla', ...enabledBottomUp];
  return `resourcePacks:${JSON.stringify(entries)}`;
}

export const RESOURCE_PACK_CATEGORIES: Array<{ id: string; label: string }> = [
  { id: '', label: 'All Packs' },
  { id: '16x', label: '16x' },
  { id: '32x', label: '32x' },
  { id: '64x', label: '64x' },
  { id: 'simplistic', label: 'Simplistic' },
  { id: 'realistic', label: 'Realistic' },
  { id: 'gui', label: 'GUI' },
  { id: 'combat', label: 'PvP' },
  { id: 'themed', label: 'Themed' },
];

const MICROSOFT_CLIENT_ID_UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidMicrosoftClientId(value: string | undefined | null): boolean {
  if (typeof value !== 'string') return false;
  return MICROSOFT_CLIENT_ID_UUID_RE.test(value.trim());
}

export function formatMicrosoftAuthError(
  rawMessage: string | undefined | null,
  fallback = 'Microsoft sign-in could not be completed. Please try again.'
): string {
  if (typeof rawMessage !== 'string' || !rawMessage.trim()) return fallback;
  const text = rawMessage.trim();

  if (/AADSTS700016/i.test(text) || /application with identifier .* was not found/i.test(text)) {
    return 'Microsoft could not find that Client ID. Check that MICROSOFT_CLIENT_ID is your exact Entra ID Application (client) ID UUID and supports personal Microsoft accounts.';
  }
  if (/AADSTS7000218/i.test(text) || /AADSTS70002/i.test(text) || /must send a 'client_assertion' or 'client_secret'/i.test(text)) {
    return 'Public client sign-in is disabled for this Entra ID app. Open Authentication in Azure Portal and turn on "Allow public client flows".';
  }
  if (/AADSTS50194/i.test(text) || /not configured as a multi-tenant application/i.test(text)) {
    return 'This Entra ID app is not configured for personal Microsoft accounts. Select "Personal Microsoft accounts only" in your app registration.';
  }
  if (/AADSTS900144/i.test(text)) {
    return 'A required sign-in field was missing from the Microsoft request. Verify your app registration settings and try again.';
  }
  if (/invalid_client/i.test(text)) {
    return 'Microsoft rejected the configured Client ID. Verify MICROSOFT_CLIENT_ID matches your Entra ID Application (client) ID.';
  }
  if (/authorization_declined/i.test(text)) {
    return 'Sign-in was declined on Microsoft.';
  }
  if (/expired_token/i.test(text)) {
    return 'That code expired. Request a fresh code to try again.';
  }

  // Strip verbose Azure diagnostic suffixes (Trace ID, Correlation ID, Timestamp)
  const cleaned = text
    .replace(/\s*Trace ID:[\s\S]*$/i, '')
    .replace(/\s*Correlation ID:[\s\S]*$/i, '')
    .replace(/\s*Timestamp:[\s\S]*$/i, '')
    .trim();

  return cleaned || fallback;
}

