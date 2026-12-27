import test from 'node:test';
import assert from 'node:assert/strict';
import {
  detectPngDimensions,
  extractDataUrlBase64,
  formatShortUuid,
  getSkinFaceCoordinates,
  isValidMinecraftTextureUrl,
  isValidSkinDimensions,
  normalizeSkinVariant,
  validateSkinBytes,
} from './skinUtils';

function makeFakePngHeader(width: number, height: number, totalLength = 64): Uint8Array {
  const bytes = new Uint8Array(totalLength);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  bytes.set([0x00, 0x00, 0x00, 0x0d], 8);
  bytes.set([0x49, 0x48, 0x44, 0x52], 12); // IHDR
  bytes[16] = (width >>> 24) & 0xff;
  bytes[17] = (width >>> 16) & 0xff;
  bytes[18] = (width >>> 8) & 0xff;
  bytes[19] = width & 0xff;
  bytes[20] = (height >>> 24) & 0xff;
  bytes[21] = (height >>> 16) & 0xff;
  bytes[22] = (height >>> 8) & 0xff;
  bytes[23] = height & 0xff;
  return bytes;
}

test('isValidMinecraftTextureUrl strictly allows official Mojang HTTPS texture URLs', () => {
  assert.equal(
    isValidMinecraftTextureUrl('https://textures.minecraft.net/texture/1a4af718455d4aab528e7a61f86fa25e6a369d1768dcb13f7df319a713eb810b'),
    true
  );
  assert.equal(
    isValidMinecraftTextureUrl('http://textures.minecraft.net/texture/1a4af718455d4aab528e7a61f86fa25e6a369d1768dcb13f7df319a713eb810b'),
    false
  );
  assert.equal(
    isValidMinecraftTextureUrl('https://evil.example.com/texture/1a4af718455d4aab528e7a61f86fa25e6a369d1768dcb13f7df319a713eb810b'),
    false
  );
  assert.equal(isValidMinecraftTextureUrl('https://textures.minecraft.net/texture/../../secret'), false);
  assert.equal(isValidMinecraftTextureUrl('javascript:alert(1)'), false);
});

test('detectPngDimensions and validateSkinBytes validate PNG signature, size, and 64x64/64x32 dimensions', () => {
  const valid64 = makeFakePngHeader(64, 64);
  assert.deepEqual(detectPngDimensions(valid64), { width: 64, height: 64 });
  assert.deepEqual(validateSkinBytes(valid64), {
    valid: true,
    width: 64,
    height: 64,
    legacyFormat: false,
  });

  const validLegacy = makeFakePngHeader(64, 32);
  assert.deepEqual(validateSkinBytes(validLegacy), {
    valid: true,
    width: 64,
    height: 32,
    legacyFormat: true,
  });

  const wrongDims = makeFakePngHeader(128, 128);
  assert.equal(validateSkinBytes(wrongDims).valid, false);
  assert.equal(isValidSkinDimensions(128, 128), false);

  const nonPng = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
  assert.equal(validateSkinBytes(nonPng).valid, false);

  const tooBig = makeFakePngHeader(64, 64, 130 * 1024);
  assert.equal(validateSkinBytes(tooBig).valid, false);
});

test('getSkinFaceCoordinates adapts arm widths for classic vs slim and disables modern overlays on legacy skins', () => {
  const classic = getSkinFaceCoordinates('classic', false);
  const slim = getSkinFaceCoordinates('slim', false);
  const legacy = getSkinFaceCoordinates('classic', true);

  assert.equal(classic.armWidth, 4);
  assert.equal(classic.rightArm.front[2], 4);
  assert.equal(slim.armWidth, 3);
  assert.equal(slim.rightArm.front[2], 3);
  assert.ok(classic.jacket !== null);
  assert.equal(legacy.jacket, null);
  assert.equal(legacy.leftSleeve, null);
});

test('skin helper formatters normalize variants, short UUIDs, and PNG data URLs', () => {
  assert.equal(normalizeSkinVariant('SLIM'), 'slim');
  assert.equal(normalizeSkinVariant('classic'), 'classic');
  assert.equal(normalizeSkinVariant('other'), 'classic');
  assert.equal(formatShortUuid('069a79f444e94726a5befca90e38aaf5'), '069a79f4-44e9…aaf5');
  assert.equal(extractDataUrlBase64('data:image/png;base64,iVBORw0KGgo='), 'iVBORw0KGgo=');
  assert.equal(extractDataUrlBase64('data:image/svg+xml;base64,PHN2Zz4='), null);
});
