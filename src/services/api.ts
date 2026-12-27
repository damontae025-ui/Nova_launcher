import type {
  LoaderVersionEntry,
  MicrosoftAccount,
  ModLoader,
  ModrinthSearchHit,
  ModrinthVersion,
  MojangManifest,
  RuntimeCapabilities,
  ServerStatusResult,
  SkinVariant,
} from '../types/launcher';

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export async function fetchRuntimeCapabilities(): Promise<RuntimeCapabilities> {
  if (isTauriRuntime()) {
    return {
      mode: 'tauri-desktop',
      platform: navigator.platform || 'desktop',
      hasMicrosoftClientId: true,
      capabilities: {
        liveMojangManifest: true,
        liveLoaderMetadata: true,
        liveModrinthCatalog: true,
        liveServerStatus: true,
        microsoftDeviceCodeAuth: true,
        nativeFileDownloads: true,
        nativeJavaProcessLaunch: true,
        osKeychainTokenStorage: true,
      },
    };
  }

  const res = await fetch('/api/runtime');
  if (!res.ok) throw new Error('Unable to inspect runtime capabilities.');
  return res.json();
}

export async function fetchMojangManifest(): Promise<{ source: string; manifest: MojangManifest }> {
  const res = await fetch('/api/versions');
  const data = await res.json();
  if (!res.ok) throw new Error(data?.error || 'Failed to load Mojang version manifest.');
  return data;
}

export async function fetchLoaderVersions(
  loader: ModLoader,
  mcVersion: string
): Promise<{ loader: string; mcVersion: string; versions: LoaderVersionEntry[] }> {
  const res = await fetch(`/api/loaders/${encodeURIComponent(loader)}/${encodeURIComponent(mcVersion)}`);
  const data = await res.json();
  if (!res.ok) throw new Error(data?.error || `Failed to load ${loader} versions.`);
  return data;
}

export async function searchModrinth(params: {
  query: string;
  type: 'mod' | 'shader' | 'resourcepack';
  mcVersion?: string;
  loader?: ModLoader;
  sort?: 'relevance' | 'downloads' | 'follows' | 'newest' | 'updated';
  category?: string;
  limit?: number;
}): Promise<{ total_hits: number; hits: ModrinthSearchHit[] }> {
  const qs = new URLSearchParams({
    q: params.query,
    type: params.type,
    sort: params.sort || 'downloads',
    limit: String(params.limit || 20),
  });
  if (params.mcVersion) qs.set('version', params.mcVersion);
  if (params.loader && params.type === 'mod') qs.set('loader', params.loader);
  if (params.category) qs.set('category', params.category);

  const res = await fetch(`/api/modrinth/search?${qs.toString()}`);
  const data = await res.json();
  if (!res.ok) throw new Error(data?.error || 'Failed to search Modrinth.');
  return data.results;
}

export async function fetchModrinthVersions(
  projectId: string,
  mcVersion?: string,
  loader?: ModLoader
): Promise<ModrinthVersion[]> {
  const qs = new URLSearchParams();
  if (mcVersion) qs.set('version', mcVersion);
  if (loader) qs.set('loader', loader);
  const query = qs.toString();
  const res = await fetch(`/api/modrinth/project/${encodeURIComponent(projectId)}/versions${query ? `?${query}` : ''}`);
  const data = await res.json();
  if (!res.ok) throw new Error(data?.error || 'Failed to fetch Modrinth versions.');
  return data.versions || [];
}

export async function fetchServerStatus(address: string): Promise<ServerStatusResult> {
  const started = performance.now();
  const res = await fetch(`/api/servers/status?address=${encodeURIComponent(address)}`);
  const data = await res.json();
  const roundTripMs = Math.round(performance.now() - started);

  if (!res.ok) {
    return {
      online: false,
      host: address,
      port: 25565,
      checkedAt: new Date().toISOString(),
      error: data?.error || 'Unable to query server.',
    };
  }

  const s = data.status || {};
  return {
    online: Boolean(s.online),
    host: s.host || address,
    port: Number(s.port || 25565),
    version: s.version,
    players: s.players,
    motd: s.motd,
    icon: typeof s.icon === 'string' && s.icon.startsWith('data:image/') ? s.icon : undefined,
    roundTripMs,
    checkedAt: new Date().toISOString(),
  };
}

export interface DeviceCodeResponse {
  configured: boolean;
  error?: string;
  deviceCode?: {
    user_code: string;
    device_code: string;
    verification_uri: string;
    expires_in: number;
    interval: number;
    message: string;
  };
}

export async function requestMicrosoftDeviceCode(): Promise<DeviceCodeResponse> {
  const res = await fetch('/api/auth/device-code', { method: 'POST' });
  const data = await res.json();
  return data;
}

export interface AuthPollResponse {
  status: 'pending' | 'slow_down' | 'authenticated' | 'expired' | 'unconfigured' | 'error';
  sessionToken?: string;
  account?: MicrosoftAccount;
  error?: string;
}

export async function pollMicrosoftSignIn(deviceCode: string): Promise<AuthPollResponse> {
  const res = await fetch('/api/auth/poll', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ deviceCode }),
  });
  return res.json();
}

export async function signOutMicrosoftServer(sessionToken: string | null): Promise<void> {
  if (!sessionToken) return;
  await fetch('/api/auth/sign-out', {
    method: 'POST',
    headers: { Authorization: `Bearer ${sessionToken}` },
  });
}

export function getMojangTextureProxyUrl(url: string): string {
  return `/api/skins/texture?url=${encodeURIComponent(url)}`;
}

export async function fetchMojangSkinProfile(sessionToken: string): Promise<MicrosoftAccount> {
  const res = await fetch('/api/skins/profile', {
    headers: { Authorization: `Bearer ${sessionToken}` },
  });
  const data = await res.json();
  if (!res.ok || !data?.account) {
    throw new Error(data?.error || 'Failed to sync Mojang profile.');
  }
  return data.account;
}

export async function uploadMojangSkin(
  sessionToken: string,
  imageBase64: string,
  variant: SkinVariant
): Promise<MicrosoftAccount> {
  const res = await fetch('/api/skins/upload', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${sessionToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ imageBase64, variant }),
  });
  const data = await res.json();
  if (!res.ok || !data?.account) {
    throw new Error(data?.error || 'Failed to apply skin on Mojang.');
  }
  return data.account;
}

export async function resetMojangSkin(sessionToken: string): Promise<MicrosoftAccount> {
  const res = await fetch('/api/skins/reset', {
    method: 'POST',
    headers: { Authorization: `Bearer ${sessionToken}` },
  });
  const data = await res.json();
  if (!res.ok || !data?.account) {
    throw new Error(data?.error || 'Failed to reset Mojang skin.');
  }
  return data.account;
}

export async function setMojangActiveCape(
  sessionToken: string,
  capeId: string | null
): Promise<MicrosoftAccount> {
  const res = await fetch('/api/skins/cape', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${sessionToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ capeId }),
  });
  const data = await res.json();
  if (!res.ok || !data?.account) {
    throw new Error(data?.error || 'Failed to update cape on Mojang.');
  }
  return data.account;
}
