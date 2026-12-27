import assert from 'node:assert/strict';
import test from 'node:test';
import type { GameProfile, InstalledMod } from '../types/launcher';
import {
  buildLaunchPlan,
  getDefaultGameDirHint,
  getLoaderMetaUrl,
  getMainClassForLoader,
  getRequiredJavaVersion,
  redactAccessTokenInLog,
  sanitizeProfileDirId,
} from './launchPlanUtils';

function makeMod(overrides: Partial<InstalledMod> = {}): InstalledMod {
  return {
    projectId: 'AANobbMI',
    slug: 'sodium',
    title: 'Sodium',
    author: 'jellysquid3',
    description: 'Fast rendering engine',
    iconUrl: null,
    projectType: 'mod',
    versionId: '0.6.5',
    versionNumber: '0.6.5',
    fileName: 'sodium-fabric-0.6.5.jar',
    downloadUrl: 'https://cdn.modrinth.com/data/AANobbMI/versions/1/sodium.jar',
    sha512: 'a'.repeat(128),
    sha1: 'b'.repeat(40),
    fileSize: 980000,
    mcVersion: '1.21.4',
    loader: 'fabric',
    enabled: true,
    installedAt: '2026-12-23T00:00:00.000Z',
    ...overrides,
  };
}

function makeProfile(overrides: Partial<GameProfile> = {}): GameProfile {
  return {
    id: 'Nova Performance/../evil',
    name: 'Nova Performance',
    description: 'High FPS',
    mcVersion: '1.21.4',
    loader: 'fabric',
    loaderVersion: '0.16.9',
    ramMb: 4096,
    gcPreset: 'g1gc-aikar',
    fpsPreset: 'extreme',
    resolution: { width: 1920, height: 1080, fullscreen: false },
    extraJvmArgs: '',
    artworkKey: 'hero',
    mods: [
      makeMod(),
      makeMod({ projectId: 'disabled', slug: 'old', title: 'Old Mod', enabled: false }),
    ],
    shaders: [
      makeMod({
        projectId: 'shader-1',
        slug: 'complementary',
        title: 'Complementary',
        projectType: 'shader',
        fileName: 'Complementary.zip',
      }),
    ],
    resourcePacks: [
      makeMod({
        projectId: 'pack-1',
        slug: 'faithful',
        title: 'Faithful 32x',
        projectType: 'resourcepack',
        fileName: 'Faithful.zip',
      }),
    ],
    createdAt: '2026-12-23T00:00:00.000Z',
    lastPlayedAt: null,
    ...overrides,
  };
}

test('getRequiredJavaVersion resolves Mojang Java version rules accurately', () => {
  assert.equal(getRequiredJavaVersion('26.4.1'), 21);
  assert.equal(getRequiredJavaVersion('1.21.4'), 21);
  assert.equal(getRequiredJavaVersion('1.20.6'), 21);
  assert.equal(getRequiredJavaVersion('1.20.4'), 17);
  assert.equal(getRequiredJavaVersion('1.18.2'), 17);
  assert.equal(getRequiredJavaVersion('1.17.1'), 16);
  assert.equal(getRequiredJavaVersion('1.16.5'), 8);
});

test('loader metadata URLs, main classes, and path sanitization are valid', () => {
  assert.equal(
    getLoaderMetaUrl('fabric', '1.21.4', '0.16.9'),
    'https://meta.fabricmc.net/v2/versions/loader/1.21.4/0.16.9/profile/json'
  );
  assert.equal(
    getLoaderMetaUrl('quilt', '1.21.4', ''),
    'https://meta.quiltmc.org/v3/versions/loader/1.21.4'
  );
  assert.equal(getLoaderMetaUrl('vanilla', '1.21.4', ''), null);
  assert.equal(getMainClassForLoader('fabric'), 'net.fabricmc.loader.impl.launch.knot.KnotClient');
  assert.equal(getMainClassForLoader('vanilla'), 'net.minecraft.client.main.Main');
  assert.equal(sanitizeProfileDirId('Nova Performance/../evil'), 'nova-performance-evil');
  assert.ok(getDefaultGameDirHint('p1', 'windows').includes('NOVA-Launcher\\profiles\\p1'));
});

test('buildLaunchPlan warns on vanilla+mods and shaders without Iris, and redacts tokens', () => {
  const fabricPlan = buildLaunchPlan(makeProfile(), 'linux');
  assert.equal(fabricPlan.requiredJavaMajor, 21);
  assert.equal(fabricPlan.enabledMods.length, 1);
  assert.equal(fabricPlan.disabledMods.length, 1);
  assert.equal(fabricPlan.enabledShaders.length, 1);
  assert.equal(fabricPlan.enabledResourcePacks.length, 1);
  assert.ok(fabricPlan.commandPreview.includes('--accessToken <KEYRING_TOKEN>'));
  assert.ok(fabricPlan.warnings.some((w) => w.includes('Iris or Oculus')));

  const vanillaPlan = buildLaunchPlan(makeProfile({ loader: 'vanilla', shaders: [] }), 'macos');
  assert.ok(vanillaPlan.warnings.some((w) => w.includes('Vanilla Minecraft does not load mods')));

  assert.equal(
    redactAccessTokenInLog('java --accessToken secret.jwt.here --userType msa'),
    'java --accessToken <REDACTED> --userType msa'
  );
  assert.equal(
    redactAccessTokenInLog('Authorization: Bearer eyJhbGci.1234.abcd'),
    'Authorization: Bearer <REDACTED>'
  );
});
