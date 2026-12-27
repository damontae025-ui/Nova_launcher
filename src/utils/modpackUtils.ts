import type {
  GameProfile,
  InstalledMod,
  ModLoader,
  ModpackBuildResult,
  ModpackExportOptions,
  ModpackFormat,
  ModpackSkippedItem,
} from '../types/launcher';
import {
  buildOptionsTxtPreset,
  formatOptionsTxtResourcePacks,
  validatePackArchivePath,
} from './launcherLogic';
import { buildStoredZipArchive } from './worldBackupUtils';

const SHA1_REGEX = /^[a-f0-9]{40}$/i;
const SHA512_REGEX = /^[a-f0-9]{128}$/i;
const SLUG_REGEX = /^[a-zA-Z0-9._-]+$/;

export function sanitizeModpackSlug(raw: string): string {
  const slug = raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return slug || 'nova-modpack';
}

export function sanitizeVersionLabel(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9._+-]/g, '').slice(0, 32);
  return cleaned || '1.0.0';
}

export function sanitizePackFileName(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 180) return null;
  if (trimmed.includes('/') || trimmed.includes('\\') || trimmed.includes('\0') || trimmed.includes('..')) {
    return null;
  }
  if (/^[a-zA-Z]:/.test(trimmed)) return null;
  return trimmed;
}

export function buildModpackFileName(
  profileName: string,
  versionId: string,
  format: ModpackFormat
): string {
  const slug = sanitizeModpackSlug(profileName);
  const ver = sanitizeVersionLabel(versionId).replace(/\+/g, '-');
  return format === 'modrinth' ? `${slug}-${ver}.mrpack` : `${slug}-${ver}-curseforge.zip`;
}

export function isAllowedModrinthCdnUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    return parsed.hostname === 'cdn.modrinth.com' || parsed.hostname.endsWith('.modrinth.com');
  } catch {
    return false;
  }
}

export function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function getModrinthLoaderDependencyKey(loader: ModLoader): string | null {
  switch (loader) {
    case 'fabric':
      return 'fabric-loader';
    case 'quilt':
      return 'quilt-loader';
    case 'forge':
      return 'forge';
    case 'neoforge':
      return 'neoforge';
    case 'vanilla':
    default:
      return null;
  }
}

export function getCurseForgeLoaderId(loader: ModLoader, loaderVersion: string): string | null {
  const cleanVer = loaderVersion.trim();
  if (loader === 'vanilla' || !cleanVer) return null;
  return `${loader}-${cleanVer}`;
}

export function getModpackTargetDir(projectType: InstalledMod['projectType']): string {
  if (projectType === 'mod') return 'mods';
  if (projectType === 'shader') return 'shaderpacks';
  return 'resourcepacks';
}

export interface ModrinthIndexFileEntry {
  path: string;
  hashes: {
    sha1: string;
    sha512: string;
  };
  env: {
    client: 'required' | 'optional';
    server: 'required' | 'optional' | 'unsupported';
  };
  downloads: string[];
  fileSize: number;
}

export interface ModrinthIndexJson {
  formatVersion: 1;
  game: 'minecraft';
  versionId: string;
  name: string;
  summary: string;
  files: ModrinthIndexFileEntry[];
  dependencies: Record<string, string>;
}

export interface CurseForgeManifestJson {
  minecraft: {
    version: string;
    modLoaders: Array<{ id: string; primary: boolean }>;
  };
  manifestType: 'minecraftModpack';
  manifestVersion: 1;
  name: string;
  version: string;
  author: string;
  files: Array<{ projectID: number; fileID: number; required: boolean }>;
  overrides: 'overrides';
}

function collectSelectedItems(profile: GameProfile, options: ModpackExportOptions): InstalledMod[] {
  const selected: InstalledMod[] = [];
  if (options.includeMods) selected.push(...profile.mods);
  if (options.includeShaders) selected.push(...profile.shaders);
  if (options.includeResourcePacks) selected.push(...profile.resourcePacks);
  return options.includeDisabled ? selected : selected.filter((item) => item.enabled);
}

export function buildModrinthIndex(
  profile: GameProfile,
  options: ModpackExportOptions
): {
  manifest: ModrinthIndexJson;
  includedMods: number;
  includedShaders: number;
  includedResourcePacks: number;
  skipped: ModpackSkippedItem[];
} {
  const items = collectSelectedItems(profile, options);
  const files: ModrinthIndexFileEntry[] = [];
  const skipped: ModpackSkippedItem[] = [];
  const seenPaths = new Set<string>();

  let includedMods = 0;
  let includedShaders = 0;
  let includedResourcePacks = 0;

  for (const item of items) {
    const safeName = sanitizePackFileName(item.fileName);
    if (!safeName) {
      skipped.push({
        title: item.title,
        fileName: item.fileName,
        projectType: item.projectType,
        reason: 'Unsafe or invalid filename blocked.',
      });
      continue;
    }

    const relativePath = `${getModpackTargetDir(item.projectType)}/${safeName}`;
    if (!validatePackArchivePath(relativePath) || seenPaths.has(relativePath)) {
      skipped.push({
        title: item.title,
        fileName: item.fileName,
        projectType: item.projectType,
        reason: seenPaths.has(relativePath) ? 'Duplicate archive path.' : 'Unsafe archive path blocked.',
      });
      continue;
    }

    if (!isAllowedModrinthCdnUrl(item.downloadUrl)) {
      skipped.push({
        title: item.title,
        fileName: item.fileName,
        projectType: item.projectType,
        reason: 'Download URL is not a verified Modrinth HTTPS CDN link.',
      });
      continue;
    }

    const sha1 = (item.sha1 || '').trim().toLowerCase();
    const sha512 = (item.sha512 || '').trim().toLowerCase();
    if (!SHA1_REGEX.test(sha1) || !SHA512_REGEX.test(sha512)) {
      skipped.push({
        title: item.title,
        fileName: item.fileName,
        projectType: item.projectType,
        reason: !SHA1_REGEX.test(sha1)
          ? 'Missing verified SHA-1 hash required by Modrinth .mrpack spec.'
          : 'Missing verified SHA-512 hash required by Modrinth .mrpack spec.',
      });
      continue;
    }

    seenPaths.add(relativePath);
    files.push({
      path: relativePath,
      hashes: { sha1, sha512 },
      env: {
        client: item.enabled ? 'required' : 'optional',
        server: item.projectType === 'mod' ? 'required' : 'unsupported',
      },
      downloads: [item.downloadUrl],
      fileSize: Math.max(0, Math.round(item.fileSize || 0)),
    });

    if (item.projectType === 'mod') includedMods += 1;
    else if (item.projectType === 'shader') includedShaders += 1;
    else includedResourcePacks += 1;
  }

  const dependencies: Record<string, string> = {
    minecraft: profile.mcVersion,
  };
  const loaderKey = getModrinthLoaderDependencyKey(profile.loader);
  const loaderVer = profile.loaderVersion.trim();
  if (loaderKey && loaderVer) {
    dependencies[loaderKey] = loaderVer;
  }

  const manifest: ModrinthIndexJson = {
    formatVersion: 1,
    game: 'minecraft',
    versionId: sanitizeVersionLabel(options.versionId),
    name: profile.name.trim() || 'NOVA Modpack',
    summary: (options.summary.trim() || profile.description.trim() || '').slice(0, 500),
    files,
    dependencies,
  };

  return {
    manifest,
    includedMods,
    includedShaders,
    includedResourcePacks,
    skipped,
  };
}

export function buildCurseForgeManifest(
  profile: GameProfile,
  options: ModpackExportOptions
): CurseForgeManifestJson {
  const loaderId = getCurseForgeLoaderId(profile.loader, profile.loaderVersion);
  return {
    minecraft: {
      version: profile.mcVersion,
      modLoaders: loaderId ? [{ id: loaderId, primary: true }] : [],
    },
    manifestType: 'minecraftModpack',
    manifestVersion: 1,
    name: profile.name.trim() || 'NOVA Modpack',
    version: sanitizeVersionLabel(options.versionId),
    author: options.author.trim().slice(0, 64) || 'NOVA Launcher User',
    // Keep files empty rather than fabricating fake numeric CurseForge projectID/fileID values.
    files: [],
    overrides: 'overrides',
  };
}

export function buildModlistHtml(profile: GameProfile, items: InstalledMod[]): string {
  const rows = items
    .map((item) => {
      const segment =
        item.projectType === 'mod'
          ? 'mod'
          : item.projectType === 'shader'
          ? 'shader'
          : 'resourcepack';
      const safeSlug = SLUG_REGEX.test(item.slug) ? item.slug : '';
      const href = safeSlug ? `https://modrinth.com/${segment}/${encodeURIComponent(safeSlug)}` : '';
      const title = escapeHtml(item.title);
      const author = escapeHtml(item.author || 'Unknown');
      const version = escapeHtml(item.versionNumber || 'latest');
      const typeLabel = escapeHtml(
        item.projectType === 'resourcepack' ? 'Resource Pack' : item.projectType === 'shader' ? 'Shader' : 'Mod'
      );
      const linkHtml = href
        ? `<a href="${href}">${title}</a>`
        : title;
      return `  <li>[${typeLabel}] ${linkHtml} (${version}) by ${author}</li>`;
    })
    .join('\n');

  return [
    '<ul>',
    `  <!-- Exported from NOVA Launcher profile: ${escapeHtml(profile.name)} (${escapeHtml(profile.mcVersion)} / ${escapeHtml(profile.loader)}) -->`,
    rows || '  <li>No mods, shaders, or resource packs selected.</li>',
    '</ul>',
    '',
  ].join('\n');
}

export function buildProfileOptionsOverride(profile: GameProfile): string {
  const preset = buildOptionsTxtPreset(profile.fpsPreset);
  const lines = Object.entries(preset).map(([key, value]) => `${key}:${String(value)}`);
  if (profile.resourcePacks.length > 0) {
    lines.push(formatOptionsTxtResourcePacks(profile.resourcePacks));
  }
  return `${lines.join('\n')}\n`;
}

export function buildModpackArchive(
  profile: GameProfile,
  options: ModpackExportOptions
): Omit<ModpackBuildResult, 'sha256'> {
  const encoder = new TextEncoder();
  const entries: Array<{ path: string; data: Uint8Array }> = [];
  const overrideFiles: string[] = [];

  let manifestJson = '';
  let includedFiles = 0;
  let includedMods = 0;
  let includedShaders = 0;
  let includedResourcePacks = 0;
  let skipped: ModpackSkippedItem[] = [];

  if (options.format === 'modrinth') {
    const built = buildModrinthIndex(profile, options);
    manifestJson = JSON.stringify(built.manifest, null, 2);
    includedFiles = built.manifest.files.length;
    includedMods = built.includedMods;
    includedShaders = built.includedShaders;
    includedResourcePacks = built.includedResourcePacks;
    skipped = built.skipped;

    entries.push({
      path: 'modrinth.index.json',
      data: encoder.encode(manifestJson),
    });
  } else {
    const manifest = buildCurseForgeManifest(profile, options);
    const items = collectSelectedItems(profile, options);
    manifestJson = JSON.stringify(manifest, null, 2);

    const modItems = items.filter((i) => i.projectType === 'mod');
    const shaderItems = items.filter((i) => i.projectType === 'shader');
    const packItems = items.filter((i) => i.projectType === 'resourcepack');

    includedFiles = items.length;
    includedMods = modItems.length;
    includedShaders = shaderItems.length;
    includedResourcePacks = packItems.length;

    entries.push({
      path: 'manifest.json',
      data: encoder.encode(manifestJson),
    });
    entries.push({
      path: 'modlist.html',
      data: encoder.encode(buildModlistHtml(profile, items)),
    });

    const companionPayload = {
      exportedBy: 'NOVA Launcher',
      note: 'CurseForge manifest.json leaves numeric files[] empty because NOVA tracks Modrinth metadata rather than CurseForge projectID/fileID numbers. Use the verified Modrinth download links below or export as Modrinth (.mrpack) for one-click automatic downloads.',
      profile: {
        name: profile.name,
        mcVersion: profile.mcVersion,
        loader: profile.loader,
        loaderVersion: profile.loaderVersion,
        ramMb: profile.ramMb,
        gcPreset: profile.gcPreset,
        fpsPreset: profile.fpsPreset,
      },
      items: items.map((item) => ({
        title: item.title,
        slug: item.slug,
        projectId: item.projectId,
        versionId: item.versionId,
        versionNumber: item.versionNumber,
        projectType: item.projectType,
        targetPath: `${getModpackTargetDir(item.projectType)}/${item.fileName}`,
        downloadUrl: isAllowedModrinthCdnUrl(item.downloadUrl) ? item.downloadUrl : null,
        sha512: item.sha512,
        sha1: item.sha1 || null,
        fileSize: item.fileSize,
        enabled: item.enabled,
      })),
    };
    const companionPath = 'overrides/nova-modpack-sources.json';
    entries.push({
      path: companionPath,
      data: encoder.encode(JSON.stringify(companionPayload, null, 2)),
    });
    overrideFiles.push(companionPath);
  }

  if (options.includeOptionsOverride) {
    const optionsPath = 'overrides/options.txt';
    entries.push({
      path: optionsPath,
      data: encoder.encode(buildProfileOptionsOverride(profile)),
    });
    overrideFiles.push(optionsPath);
  }

  const archiveBytes = buildStoredZipArchive(entries);
  const fileName = buildModpackFileName(profile.name, options.versionId, options.format);
  const mimeType =
    options.format === 'modrinth' ? 'application/x-modrinth-modpack+zip' : 'application/zip';

  return {
    fileName,
    format: options.format,
    mimeType,
    archiveBytes,
    manifestJson,
    includedFiles,
    includedMods,
    includedShaders,
    includedResourcePacks,
    overrideFiles,
    skipped,
    entryPaths: entries.map((e) => e.path),
  };
}

export async function computeSha256Hex(bytes: Uint8Array): Promise<string> {
  const safeCopy = new Uint8Array(bytes.byteLength);
  safeCopy.set(bytes);
  const digest = await crypto.subtle.digest('SHA-256', safeCopy.buffer);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}
