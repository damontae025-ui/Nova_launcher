import assert from 'node:assert/strict';
import test from 'node:test';
import type { GameProfile, InstalledMod } from '../types/launcher';
import {
  buildCurseForgeManifest,
  buildModlistHtml,
  buildModpackArchive,
  buildModpackFileName,
  buildModrinthIndex,
  escapeHtml,
  getModrinthLoaderDependencyKey,
  isAllowedModrinthCdnUrl,
  sanitizePackFileName,
} from './modpackUtils';
import { listZipEntryNames } from './worldBackupUtils';

const VALID_SHA1 = 'a'.repeat(40);
const VALID_SHA512 = 'b'.repeat(128);

function makeItem(overrides: Partial<InstalledMod> = {}): InstalledMod {
  return {
    projectId: 'AANobbMI',
    slug: 'sodium',
    title: 'Sodium',
    author: 'jellysquid3',
    description: 'Fastest rendering engine for Minecraft.',
    iconUrl: null,
    projectType: 'mod',
    versionId: 'mc1.21.4-0.6.5',
    versionNumber: '0.6.5',
    fileName: 'sodium-fabric-0.6.5+mc1.21.4.jar',
    downloadUrl: 'https://cdn.modrinth.com/data/AANobbMI/versions/1/sodium-fabric-0.6.5.jar',
    sha1: VALID_SHA1,
    sha512: VALID_SHA512,
    fileSize: 123456,
    mcVersion: '1.21.4',
    loader: 'fabric',
    enabled: true,
    installedAt: '2026-12-23T00:00:00.000Z',
    ...overrides,
  };
}

function makeProfile(overrides: Partial<GameProfile> = {}): GameProfile {
  return {
    id: 'profile-1',
    name: 'Nova Performance',
    description: 'High FPS Fabric pack',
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
      makeItem(),
      makeItem({
        projectId: 'disabled-mod',
        slug: 'old-mod',
        title: 'Disabled Mod',
        fileName: 'old-mod.jar',
        enabled: false,
      }),
    ],
    shaders: [
      makeItem({
        projectId: 'shader-1',
        slug: 'complementary-reimagined',
        title: 'Complementary Reimagined',
        projectType: 'shader',
        fileName: 'ComplementaryReimagined_r5.2.2.zip',
        downloadUrl: 'https://cdn.modrinth.com/data/HVnmMxH1/versions/2/Complementary.zip',
      }),
    ],
    resourcePacks: [
      makeItem({
        projectId: 'pack-1',
        slug: 'faithful-32x',
        title: 'Faithful 32x',
        projectType: 'resourcepack',
        fileName: 'Faithful-32x.zip',
        downloadUrl: 'https://cdn.modrinth.com/data/w0TnApzs/versions/3/Faithful-32x.zip',
      }),
    ],
    createdAt: '2026-12-23T00:00:00.000Z',
    lastPlayedAt: null,
    ...overrides,
  };
}

test('modpack security helpers validate filenames, Modrinth CDN URLs, and loader keys', () => {
  assert.equal(sanitizePackFileName('sodium-0.6.5.jar'), 'sodium-0.6.5.jar');
  assert.equal(sanitizePackFileName('../evil.jar'), null);
  assert.equal(sanitizePackFileName('mods/sub.jar'), null);
  assert.equal(sanitizePackFileName('C:\\evil.jar'), null);

  assert.equal(isAllowedModrinthCdnUrl('https://cdn.modrinth.com/data/abc/file.jar'), true);
  assert.equal(isAllowedModrinthCdnUrl('http://cdn.modrinth.com/data/abc/file.jar'), false);
  assert.equal(isAllowedModrinthCdnUrl('https://evil.example.com/file.jar'), false);

  assert.equal(getModrinthLoaderDependencyKey('fabric'), 'fabric-loader');
  assert.equal(getModrinthLoaderDependencyKey('quilt'), 'quilt-loader');
  assert.equal(getModrinthLoaderDependencyKey('neoforge'), 'neoforge');
  assert.equal(getModrinthLoaderDependencyKey('forge'), 'forge');
  assert.equal(getModrinthLoaderDependencyKey('vanilla'), null);

  assert.equal(buildModpackFileName('Nova Performance', '1.0.0', 'modrinth'), 'nova-performance-1.0.0.mrpack');
  assert.equal(
    buildModpackFileName('Nova Performance', '1.0.0', 'curseforge'),
    'nova-performance-1.0.0-curseforge.zip'
  );
});

test('buildModrinthIndex produces spec-compliant .mrpack metadata and skips unsafe or unhashed items', () => {
  const profile = makeProfile({
    mods: [
      makeItem(),
      makeItem({
        projectId: 'no-sha1',
        title: 'No SHA1 Mod',
        fileName: 'no-sha1.jar',
        sha1: null,
      }),
      makeItem({
        projectId: 'bad-url',
        title: 'External URL Mod',
        fileName: 'external.jar',
        downloadUrl: 'https://untrusted.example.org/mod.jar',
      }),
      makeItem({
        projectId: 'traversal',
        title: 'Traversal Mod',
        fileName: '../escape.jar',
      }),
    ],
  });

  const result = buildModrinthIndex(profile, {
    format: 'modrinth',
    versionId: '1.2.0',
    author: 'Tester',
    summary: 'Optimized pack',
    includeMods: true,
    includeShaders: true,
    includeResourcePacks: true,
    includeDisabled: false,
    includeOptionsOverride: true,
  });

  assert.equal(result.manifest.formatVersion, 1);
  assert.equal(result.manifest.game, 'minecraft');
  assert.equal(result.manifest.dependencies.minecraft, '1.21.4');
  assert.equal(result.manifest.dependencies['fabric-loader'], '0.16.9');
  assert.equal(result.manifest.files.length, 3);
  assert.deepEqual(
    result.manifest.files.map((f) => f.path),
    [
      'mods/sodium-fabric-0.6.5+mc1.21.4.jar',
      'shaderpacks/ComplementaryReimagined_r5.2.2.zip',
      'resourcepacks/Faithful-32x.zip',
    ]
  );
  assert.equal(result.manifest.files[0].env.server, 'required');
  assert.equal(result.manifest.files[1].env.server, 'unsupported');
  assert.equal(result.manifest.files[2].env.server, 'unsupported');
  assert.equal(result.skipped.length, 3);
});

test('buildCurseForgeManifest omits fake numeric IDs and escapes modlist HTML', () => {
  const profile = makeProfile({
    mods: [makeItem({ title: 'Sodium <script>alert(1)</script>', author: 'A&B' })],
  });

  const manifest = buildCurseForgeManifest(profile, {
    format: 'curseforge',
    versionId: '2.0.0',
    author: 'Nova User',
    summary: '',
    includeMods: true,
    includeShaders: false,
    includeResourcePacks: false,
    includeDisabled: false,
    includeOptionsOverride: false,
  });

  assert.equal(manifest.manifestType, 'minecraftModpack');
  assert.equal(manifest.manifestVersion, 1);
  assert.equal(manifest.minecraft.version, '1.21.4');
  assert.deepEqual(manifest.minecraft.modLoaders, [{ id: 'fabric-0.16.9', primary: true }]);
  assert.deepEqual(manifest.files, []);

  assert.equal(escapeHtml('<img src=x onerror=alert(1)>'), '&lt;img src=x onerror=alert(1)&gt;');
  const html = buildModlistHtml(profile, profile.mods);
  assert.ok(!html.includes('<script>'));
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.ok(html.includes('https://modrinth.com/mod/sodium'));
});

test('buildModpackArchive builds valid ZIP archives for both Modrinth and CurseForge formats', () => {
  const profile = makeProfile();

  const mrpack = buildModpackArchive(profile, {
    format: 'modrinth',
    versionId: '1.0.0',
    author: 'Tester',
    summary: 'High FPS',
    includeMods: true,
    includeShaders: true,
    includeResourcePacks: true,
    includeDisabled: false,
    includeOptionsOverride: true,
  });

  const mrEntries = listZipEntryNames(mrpack.archiveBytes);
  assert.equal(mrEntries.validHeader, true);
  assert.deepEqual(mrEntries.entries, ['modrinth.index.json', 'overrides/options.txt']);
  assert.equal(mrpack.includedMods, 1);
  assert.equal(mrpack.includedShaders, 1);
  assert.equal(mrpack.includedResourcePacks, 1);

  const cf = buildModpackArchive(profile, {
    format: 'curseforge',
    versionId: '1.0.0',
    author: 'Tester',
    summary: 'High FPS',
    includeMods: true,
    includeShaders: true,
    includeResourcePacks: true,
    includeDisabled: true,
    includeOptionsOverride: true,
  });

  const cfEntries = listZipEntryNames(cf.archiveBytes);
  assert.equal(cfEntries.validHeader, true);
  assert.deepEqual(cfEntries.entries, [
    'manifest.json',
    'modlist.html',
    'overrides/nova-modpack-sources.json',
    'overrides/options.txt',
  ]);
  assert.equal(cf.includedMods, 2);
});
