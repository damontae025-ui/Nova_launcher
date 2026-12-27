import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildBackupFileName,
  buildStoredZipArchive,
  crc32,
  formatBackupAge,
  formatShortSha256,
  inspectWorldArchiveEntries,
  listZipEntryNames,
  sanitizeWorldName,
  validateBackupFileName,
} from './worldBackupUtils';

test('sanitizeWorldName and validateBackupFileName prevent traversal and invalid names', () => {
  assert.equal(sanitizeWorldName('../../My:World?'), 'My World');
  assert.equal(sanitizeWorldName('   '), 'Minecraft World');
  assert.equal(validateBackupFileName('survival-2026-12-23_1348.zip'), true);
  assert.equal(validateBackupFileName('../evil.zip'), false);
  assert.equal(validateBackupFileName('sub/world.zip'), false);
  assert.equal(validateBackupFileName('world.jar'), false);

  const built = buildBackupFileName('Citadel Survival!', new Date('2026-12-23T13:48:00Z'));
  assert.equal(built, 'citadel-survival-2026-12-23_1348.zip');
  assert.equal(validateBackupFileName(built), true);
});

test('inspectWorldArchiveEntries recognizes nested and root saves and blocks Zip-Slip', () => {
  const nested = inspectWorldArchiveEntries([
    'Emerald Base/level.dat',
    'Emerald Base/region/r.0.0.mca',
    'Emerald Base/region/r.-1.0.mca',
    'Emerald Base/DIM-1/region/r.0.0.mca',
    'Emerald Base/DIM1/region/r.0.0.mca',
    'Emerald Base/datapacks/custom.zip',
    'Emerald Base/playerdata/abc.dat',
  ]);
  assert.equal(nested.valid, true);
  assert.equal(nested.inferredWorldName, 'Emerald Base');
  assert.equal(nested.regionCount, 2);
  assert.equal(nested.hasNether, true);
  assert.equal(nested.hasEnd, true);
  assert.equal(nested.hasDatapacks, true);
  assert.equal(nested.hasPlayerdata, true);

  const traversal = inspectWorldArchiveEntries(['level.dat', '../../evil.sh']);
  assert.equal(traversal.valid, false);
  assert.equal(traversal.unsafePaths.length, 1);

  const missingLevelDat = inspectWorldArchiveEntries(['region/r.0.0.mca']);
  assert.equal(missingLevelDat.valid, false);
});

test('buildStoredZipArchive round-trips cleanly with listZipEntryNames and inspectWorldArchiveEntries', () => {
  const enc = new TextEncoder();
  assert.equal(crc32(enc.encode('123456789')), 0xcbf43926);

  const zipBytes = buildStoredZipArchive([
    { path: 'NovaWorld/level.dat', data: enc.encode('FAKE_LEVEL_DAT_CONTENT') },
    { path: 'NovaWorld/region/r.0.0.mca', data: new Uint8Array([1, 2, 3, 4]) },
    { path: '../blocked.txt', data: enc.encode('nope') },
  ]);

  const listing = listZipEntryNames(zipBytes);
  assert.equal(listing.validHeader, true);
  assert.deepEqual(listing.entries, ['NovaWorld/level.dat', 'NovaWorld/region/r.0.0.mca']);

  const inspection = inspectWorldArchiveEntries(listing.entries);
  assert.equal(inspection.valid, true);
  assert.equal(inspection.inferredWorldName, 'NovaWorld');
  assert.equal(inspection.regionCount, 1);
});

test('formatBackupAge and formatShortSha256 return concise display labels', () => {
  const now = Date.parse('2026-12-23T14:00:00Z');
  assert.equal(formatBackupAge('2026-12-23T13:59:45Z', now), 'Just now');
  assert.equal(formatBackupAge('2026-12-23T13:45:00Z', now), '15m ago');
  assert.equal(formatBackupAge('2026-12-23T11:00:00Z', now), '3h ago');
  assert.equal(formatBackupAge('2026-12-20T14:00:00Z', now), '3d ago');
  assert.equal(
    formatShortSha256('abcdef1234567890abcdef1234567890abcdef1234567890abcdef1234567890'),
    'abcdef12…567890'
  );
});
