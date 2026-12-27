import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDuplicateProfileName,
  buildJvmArgs,
  buildOptionsTxtPreset,
  clampRamMb,
  evaluateLaunchPreFlight,
  evaluatePackFormatCompatibility,
  filterMinecraftVersions,
  formatBytes,
  formatCompactNumber,
  formatMicrosoftAuthError,
  formatOptionsTxtResourcePacks,
  formatRamLabel,
  getPackFormatForMcVersion,
  isValidMicrosoftClientId,
  recommendRamMb,
  reorderPackList,
  validatePackArchivePath,
  validateProfileName,
  validateServerAddress,
} from './launcherLogic';
import type { GameProfile, MojangVersionEntry, RuntimeCapabilities } from '../types/launcher';

test('clampRamMb enforces bounds and 256MB alignment', () => {
  assert.equal(clampRamMb(500), 1024);
  assert.equal(clampRamMb(4100), 4096);
  assert.equal(clampRamMb(20000), 16384);
  assert.equal(clampRamMb(6000, 8192), 5888);
  assert.equal(formatRamLabel(4096), '4 GB');
  assert.equal(formatRamLabel(4608), '4.5 GB');
});

test('recommendRamMb scales with loader and mod count', () => {
  assert.equal(recommendRamMb('vanilla', 0), 2048);
  assert.equal(recommendRamMb('fabric', 4), 3072);
  assert.equal(recommendRamMb('forge', 5), 4096);
  assert.equal(recommendRamMb('fabric', 42), 6144);
  assert.equal(recommendRamMb('neoforge', 110), 8192);
});

test('buildJvmArgs includes macOS thread flag and strips unsafe shell chars from custom args', () => {
  const macArgs = buildJvmArgs({
    ramMb: 6144,
    gcPreset: 'g1gc-aikar',
    fpsPreset: 'extreme',
    targetOs: 'macos',
    extraJvmArgs: '-Dfoo=bar ;rm -rf / -XX:+UnlockDiagnosticVMOptions',
  });
  assert.ok(macArgs.includes('-XstartOnFirstThread'));
  assert.ok(macArgs.includes('-Xms6144M'));
  assert.ok(macArgs.includes('-Xmx6144M'));
  assert.ok(macArgs.includes('-XX:+UseG1GC'));
  assert.ok(macArgs.includes('-Dfoo=bar'));
  assert.ok(!macArgs.some((a) => a.includes(';')));
  assert.ok(!macArgs.includes('rm'));
});

test('buildJvmArgs supports ZGC generational flags', () => {
  const zgcArgs = buildJvmArgs({
    ramMb: 8192,
    gcPreset: 'zgc-generational',
    fpsPreset: 'balanced',
    targetOs: 'linux',
  });
  assert.ok(zgcArgs.includes('-XX:+UseZGC'));
  assert.ok(zgcArgs.includes('-XX:+ZGenerational'));
  assert.ok(!zgcArgs.includes('-XstartOnFirstThread'));
});

test('buildOptionsTxtPreset reduces expensive settings on extreme preset', () => {
  const extreme = buildOptionsTxtPreset('extreme');
  const balanced = buildOptionsTxtPreset('balanced');
  assert.equal(extreme.clouds, false);
  assert.equal(extreme.enableVsync, false);
  assert.ok(Number(extreme.renderDistance) < Number(balanced.renderDistance));
});

test('filterMinecraftVersions separates releases and snapshots cleanly', () => {
  const list: MojangVersionEntry[] = [
    { id: '1.21.4', type: 'release', url: '', time: '', releaseTime: '' },
    { id: '25w02a', type: 'snapshot', url: '', time: '', releaseTime: '' },
    { id: '1.20.1', type: 'release', url: '', time: '', releaseTime: '' },
    { id: 'b1.7.3', type: 'old_beta', url: '', time: '', releaseTime: '' },
  ];
  assert.deepEqual(
    filterMinecraftVersions(list, { includeSnapshots: false }).map((v) => v.id),
    ['1.21.4', '1.20.1']
  );
  assert.deepEqual(
    filterMinecraftVersions(list, { includeSnapshots: true, query: '25w' }).map((v) => v.id),
    ['25w02a']
  );
});

test('validateProfileName and buildDuplicateProfileName prevent collisions', () => {
  assert.ok(validateProfileName('A', ['Nova']) !== null);
  assert.ok(validateProfileName('nova', ['Nova']) !== null);
  assert.equal(validateProfileName('Nova', ['Nova'], 'Nova'), null);
  assert.equal(buildDuplicateProfileName('Survival', ['Survival']), 'Survival (Copy)');
  assert.equal(buildDuplicateProfileName('Survival', ['Survival', 'Survival (Copy)']), 'Survival (Copy 2)');
});

test('validateServerAddress validates hostnames and port ranges', () => {
  assert.equal(validateServerAddress('mc.hypixel.net').valid, true);
  assert.equal(validateServerAddress('play.example.org:25565').valid, true);
  assert.equal(validateServerAddress('play.example.org:99999').valid, false);
  assert.equal(validateServerAddress('bad..host').valid, false);
  assert.equal(validateServerAddress('https://example.com').valid, false);
});

test('evaluateLaunchPreFlight never allows unauthenticated or browser-preview launch', () => {
  const profile: GameProfile = {
    id: 'p1',
    name: 'Test',
    description: '',
    mcVersion: '1.21.4',
    loader: 'fabric',
    loaderVersion: '0.16.10',
    ramMb: 4096,
    gcPreset: 'g1gc-aikar',
    fpsPreset: 'competitive',
    resolution: { width: 1280, height: 720, fullscreen: false },
    extraJvmArgs: '',
    artworkKey: 'hero',
    mods: [],
    shaders: [],
    resourcePacks: [],
    createdAt: '',
    lastPlayedAt: null,
  };
  const webRuntime: RuntimeCapabilities = {
    mode: 'web-preview',
    platform: 'linux',
    hasMicrosoftClientId: false,
    capabilities: {
      liveMojangManifest: true,
      liveLoaderMetadata: true,
      liveModrinthCatalog: true,
      liveServerStatus: true,
      microsoftDeviceCodeAuth: false,
      nativeFileDownloads: false,
      nativeJavaProcessLaunch: false,
      osKeychainTokenStorage: false,
    },
  };

  const blockedResult = evaluateLaunchPreFlight({
    profile,
    account: null,
    runtime: webRuntime,
    manifestLoaded: true,
    loaderResolved: true,
  });
  assert.equal(blockedResult.canLaunch, false);
  assert.equal(blockedResult.checks.find((c) => c.id === 'microsoft-auth')?.status, 'blocked');
  assert.equal(blockedResult.checks.find((c) => c.id === 'native-runtime')?.status, 'blocked');

  const readyResult = evaluateLaunchPreFlight({
    profile,
    account: {
      gamertag: 'RealOwner',
      uuid: '00000000-0000-0000-0000-000000000000',
      skinUrl: null,
      ownsMinecraftJava: true,
      expiresAt: '2027-01-01T00:00:00Z',
    },
    runtime: { ...webRuntime, mode: 'tauri-desktop' },
    manifestLoaded: true,
    loaderResolved: true,
  });
  assert.equal(readyResult.canLaunch, true);
});

test('number and byte formatters produce clean compact output', () => {
  assert.equal(formatCompactNumber(1450), '1.5K');
  assert.equal(formatCompactNumber(23400000), '23.4M');
  assert.equal(formatBytes(2048), '2 KB');
  assert.equal(formatBytes(5 * 1024 * 1024), '5.0 MB');
});

test('resource pack format mapping and compatibility work across MC versions', () => {
  assert.equal(getPackFormatForMcVersion('1.21.4'), 46);
  assert.equal(getPackFormatForMcVersion('1.21.1'), 34);
  assert.equal(getPackFormatForMcVersion('1.20.1'), 15);
  assert.equal(evaluatePackFormatCompatibility(46, '1.21.4').compatibility, 'compatible');
  assert.equal(evaluatePackFormatCompatibility(34, '1.21.4').compatibility, 'older');
  assert.equal(evaluatePackFormatCompatibility(55, '1.21.4').compatibility, 'newer');
  assert.equal(evaluatePackFormatCompatibility(null, '1.21.4').compatibility, 'unknown');
});

test('validatePackArchivePath blocks zip-slip traversal paths', () => {
  assert.equal(validatePackArchivePath('pack.mcmeta'), true);
  assert.equal(validatePackArchivePath('assets/minecraft/textures/block/stone.png'), true);
  assert.equal(validatePackArchivePath('../evil.jar'), false);
  assert.equal(validatePackArchivePath('assets/../../evil'), false);
  assert.equal(validatePackArchivePath('/etc/passwd'), false);
  assert.equal(validatePackArchivePath('C:\\Windows\\System32\\cmd.exe'), false);
  assert.equal(validatePackArchivePath('bad\0name'), false);
});

test('reorderPackList and formatOptionsTxtResourcePacks preserve Minecraft override order', () => {
  const packs = [
    { fileName: 'TopOverride.zip', enabled: true },
    { fileName: 'DisabledPack.zip', enabled: false },
    { fileName: 'BasePack.zip', enabled: true },
  ];
  assert.equal(
    formatOptionsTxtResourcePacks(packs),
    'resourcePacks:["vanilla","file/BasePack.zip","file/TopOverride.zip"]'
  );
  const reordered = reorderPackList(packs, 2, 0);
  assert.deepEqual(reordered.map((p) => p.fileName), ['BasePack.zip', 'TopOverride.zip', 'DisabledPack.zip']);
  assert.deepEqual(reorderPackList(packs, -1, 0), packs);
});

test('isValidMicrosoftClientId accepts only UUID Application (client) IDs', () => {
  assert.equal(isValidMicrosoftClientId('12345678-1234-1234-1234-123456789abc'), true);
  assert.equal(isValidMicrosoftClientId('  12345678-1234-1234-1234-123456789ABC  '), true);
  assert.equal(isValidMicrosoftClientId(''), false);
  assert.equal(isValidMicrosoftClientId('   '), false);
  assert.equal(isValidMicrosoftClientId('MICROSOFT_CLIENT_ID'), false);
  assert.equal(isValidMicrosoftClientId('MY_CLIENT_ID'), false);
  assert.equal(isValidMicrosoftClientId(undefined), false);
  assert.equal(isValidMicrosoftClientId('12345678-1234-1234-1234'), false);
});

test('formatMicrosoftAuthError translates AADSTS codes and strips trace IDs', () => {
  const notFound = formatMicrosoftAuthError(
    "AADSTS700016: Application with identifier 'foo' was not found. Trace ID: abc Correlation ID: def Timestamp: 2026-01-01"
  );
  assert.ok(notFound.includes('Application (client) ID UUID'));
  assert.ok(!notFound.includes('Trace ID'));
  assert.ok(!notFound.includes('Correlation ID'));

  const publicFlow = formatMicrosoftAuthError('AADSTS7000218: The request body must contain client_secret');
  assert.ok(publicFlow.includes('Allow public client flows'));

  const personal = formatMicrosoftAuthError('AADSTS50194: Application is not configured as a multi-tenant application.');
  assert.ok(personal.includes('Personal Microsoft accounts only'));

  const unknown = formatMicrosoftAuthError('Some brief error. Trace ID: 111-222 Correlation ID: 333-444');
  assert.equal(unknown, 'Some brief error.');
});

