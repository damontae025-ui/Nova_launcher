import type { GameProfile, LaunchPlan, ModLoader, TargetOs } from '../types/launcher';
import { buildJvmArgs } from './launcherLogic';

/**
 * Determines the minimum Java major version required for a Minecraft release.
 * Follows Mojang's official requirements:
 * - MC 1.20.5+ and newer year-based releases (e.g. 26.x) => Java 21
 * - MC 1.18 - 1.20.4 => Java 17
 * - MC 1.17 => Java 16
 * - MC <= 1.16.5 => Java 8
 */
export function getRequiredJavaVersion(mcVersion: string): number {
  const clean = mcVersion.trim();
  const match = clean.match(/^(\d+)\.(\d+)(?:\.(\d+))?/);
  if (!match) return 21;

  const major = Number(match[1]);
  const minor = Number(match[2]);
  const patch = Number(match[3] || 0);

  if (major >= 2) return 21;
  if (major === 1 && minor >= 21) return 21;
  if (major === 1 && minor === 20 && patch >= 5) return 21;
  if (major === 1 && minor >= 18) return 17;
  if (major === 1 && minor === 17) return 16;
  return 8;
}

export function getLoaderMetaUrl(
  loader: ModLoader,
  mcVersion: string,
  loaderVersion: string
): string | null {
  const mc = encodeURIComponent(mcVersion.trim());
  const ver = loaderVersion.trim();
  if (loader === 'fabric') {
    return ver
      ? `https://meta.fabricmc.net/v2/versions/loader/${mc}/${encodeURIComponent(ver)}/profile/json`
      : `https://meta.fabricmc.net/v2/versions/loader/${mc}`;
  }
  if (loader === 'quilt') {
    return ver
      ? `https://meta.quiltmc.org/v3/versions/loader/${mc}/${encodeURIComponent(ver)}/profile/json`
      : `https://meta.quiltmc.org/v3/versions/loader/${mc}`;
  }
  return null;
}

export function getMainClassForLoader(loader: ModLoader): string {
  switch (loader) {
    case 'fabric':
      return 'net.fabricmc.loader.impl.launch.knot.KnotClient';
    case 'quilt':
      return 'org.quiltmc.loader.impl.launch.knot.KnotClient';
    case 'forge':
    case 'neoforge':
      return 'cpw.mods.bootstraplauncher.BootstrapLauncher';
    case 'vanilla':
    default:
      return 'net.minecraft.client.main.Main';
  }
}

export function sanitizeProfileDirId(id: string): string {
  const cleaned = id.toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64);
  return cleaned || 'default-profile';
}

export function getDefaultGameDirHint(profileId: string, targetOs: TargetOs): string {
  const safeId = sanitizeProfileDirId(profileId);
  if (targetOs === 'windows') {
    return `%APPDATA%\\NOVA-Launcher\\profiles\\${safeId}`;
  }
  if (targetOs === 'macos') {
    return `~/Library/Application Support/NOVA-Launcher/profiles/${safeId}`;
  }
  return `~/.local/share/NOVA-Launcher/profiles/${safeId}`;
}

export function redactAccessTokenInLog(line: string): string {
  return line
    .replace(/(--accessToken\s+)\S+/gi, '$1<REDACTED>')
    .replace(/(Bearer\s+)[A-Za-z0-9._-]+/gi, '$1<REDACTED>');
}

export function buildLaunchPlan(profile: GameProfile, targetOs: TargetOs): LaunchPlan {
  const requiredJavaMajor = getRequiredJavaVersion(profile.mcVersion);
  const loaderMetaUrl = getLoaderMetaUrl(profile.loader, profile.mcVersion, profile.loaderVersion);
  const gameDirHint = getDefaultGameDirHint(profile.id, targetOs);

  const enabledMods = profile.mods.filter((m) => m.enabled);
  const disabledMods = profile.mods.filter((m) => !m.enabled);
  const enabledShaders = profile.shaders.filter((s) => s.enabled);
  const enabledResourcePacks = profile.resourcePacks.filter((r) => r.enabled);

  const jvmArgs = buildJvmArgs({
    ramMb: profile.ramMb,
    gcPreset: profile.gcPreset,
    fpsPreset: profile.fpsPreset,
    targetOs,
    extraJvmArgs: profile.extraJvmArgs,
  });

  const warnings: string[] = [];
  if (profile.loader === 'vanilla' && enabledMods.length > 0) {
    warnings.push(
      `Vanilla Minecraft does not load mods (${enabledMods.length} enabled mod${enabledMods.length === 1 ? '' : 's'} will be ignored). Switch to Fabric, Quilt, Forge, or NeoForge.`
    );
  }
  if (profile.loader === 'forge' || profile.loader === 'neoforge') {
    warnings.push(
      `${profile.loader === 'neoforge' ? 'NeoForge' : 'Forge'} requires its official installer profile JSON on disk inside the shared versions folder (Fabric and Quilt resolve automatically).`
    );
  }
  if (enabledShaders.length > 0 && profile.loader !== 'vanilla') {
    const hasShaderMod = enabledMods.some((m) =>
      ['iris', 'oculus', 'optifine'].includes(m.slug.toLowerCase())
    );
    if (!hasShaderMod) {
      warnings.push(
        `Shaders are enabled (${enabledShaders.length}), but Iris or Oculus is not installed in this profile yet.`
      );
    }
  }

  const mainClass = getMainClassForLoader(profile.loader);
  const gameArgsPreview = [
    '--username',
    '<PLAYER>',
    '--version',
    profile.loader === 'vanilla'
      ? profile.mcVersion
      : `${profile.mcVersion}-${profile.loader}`,
    '--gameDir',
    gameDirHint,
    '--assetsDir',
    targetOs === 'windows' ? '%APPDATA%\\NOVA-Launcher\\shared\\assets' : '~/.local/share/NOVA-Launcher/shared/assets',
    '--uuid',
    '<UUID>',
    '--accessToken',
    '<KEYRING_TOKEN>',
    '--userType',
    'msa',
    '--width',
    String(profile.resolution.width),
    '--height',
    String(profile.resolution.height),
  ];

  const javaBin = targetOs === 'windows' ? 'java.exe' : 'java';
  const commandPreview = [
    javaBin,
    ...jvmArgs,
    `-Djava.library.path=${gameDirHint}${targetOs === 'windows' ? '\\natives' : '/natives'}`,
    '-cp',
    '<RESOLVED_CLASSPATH>',
    mainClass,
    ...gameArgsPreview,
  ].join(' ');

  return {
    requiredJavaMajor,
    loaderMetaUrl,
    gameDirHint,
    enabledMods,
    disabledMods,
    enabledShaders,
    enabledResourcePacks,
    jvmArgs,
    gameArgsPreview,
    commandPreview,
    warnings,
  };
}
