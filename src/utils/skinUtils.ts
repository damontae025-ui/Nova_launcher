import type { SkinVariant } from '../types/launcher';

export const MAX_SKIN_FILE_BYTES = 128 * 1024;
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const MOJANG_TEXTURE_URL_RE = /^https:\/\/textures\.minecraft\.net\/texture\/[a-f0-9]{16,128}$/i;

export function isValidMinecraftTextureUrl(raw: string | null | undefined): boolean {
  if (typeof raw !== 'string') return false;
  return MOJANG_TEXTURE_URL_RE.test(raw.trim());
}

export function isValidSkinDimensions(width: number, height: number): boolean {
  return width === 64 && (height === 64 || height === 32);
}

export function detectPngDimensions(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.length < 24) return null;
  for (let i = 0; i < PNG_SIGNATURE.length; i += 1) {
    if (bytes[i] !== PNG_SIGNATURE[i]) return null;
  }
  // Bytes 12..16 must be ASCII "IHDR"
  if (bytes[12] !== 0x49 || bytes[13] !== 0x48 || bytes[14] !== 0x44 || bytes[15] !== 0x52) {
    return null;
  }
  const width =
    ((bytes[16] << 24) >>> 0) + (bytes[17] << 16) + (bytes[18] << 8) + bytes[19];
  const height =
    ((bytes[20] << 24) >>> 0) + (bytes[21] << 16) + (bytes[22] << 8) + bytes[23];
  return { width, height };
}

export function validateSkinBytes(bytes: Uint8Array): {
  valid: boolean;
  width?: number;
  height?: number;
  legacyFormat?: boolean;
  error?: string;
} {
  if (bytes.length === 0) {
    return { valid: false, error: 'Skin file is empty.' };
  }
  if (bytes.length > MAX_SKIN_FILE_BYTES) {
    return { valid: false, error: 'Skin PNG must be 128 KB or smaller.' };
  }
  const dims = detectPngDimensions(bytes);
  if (!dims) {
    return { valid: false, error: 'File must be a valid PNG image.' };
  }
  if (!isValidSkinDimensions(dims.width, dims.height)) {
    return {
      valid: false,
      width: dims.width,
      height: dims.height,
      error: `Invalid skin dimensions (${dims.width}×${dims.height}). Minecraft skins must be 64×64 or 64×32.`,
    };
  }
  return {
    valid: true,
    width: dims.width,
    height: dims.height,
    legacyFormat: dims.height === 32,
  };
}

export function normalizeSkinVariant(value: unknown): SkinVariant {
  return String(value || '').toLowerCase() === 'slim' ? 'slim' : 'classic';
}

export function formatShortUuid(uuid: string): string {
  const clean = uuid.replace(/-/g, '').trim();
  if (clean.length < 12) return uuid;
  return `${clean.slice(0, 8)}-${clean.slice(8, 12)}…${clean.slice(-4)}`;
}

export function extractDataUrlBase64(dataUrl: string): string | null {
  const match = dataUrl.trim().match(/^data:image\/png;base64,([A-Za-z0-9+/=]+)$/);
  return match ? match[1] : null;
}

export function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

export function base64ToBytes(b64: string): Uint8Array {
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(b64, 'base64'));
  }
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export type UvRect = readonly [number, number, number, number];
export interface BoxUv {
  front: UvRect;
  back: UvRect;
  left: UvRect;
  right: UvRect;
  top: UvRect;
  bottom: UvRect;
}

export function getSkinFaceCoordinates(variant: SkinVariant, isLegacy: boolean): {
  armWidth: number;
  head: BoxUv;
  hat: BoxUv;
  torso: BoxUv;
  jacket: BoxUv | null;
  rightArm: BoxUv;
  rightSleeve: BoxUv | null;
  leftArm: BoxUv;
  leftSleeve: BoxUv | null;
  rightLeg: BoxUv;
  rightPant: BoxUv | null;
  leftLeg: BoxUv;
  leftPant: BoxUv | null;
} {
  const armW = variant === 'slim' ? 3 : 4;
  return {
    armWidth: armW,
    head: {
      front: [8, 8, 8, 8],
      back: [24, 8, 8, 8],
      left: [16, 8, 8, 8],
      right: [0, 8, 8, 8],
      top: [8, 0, 8, 8],
      bottom: [16, 0, 8, 8],
    },
    hat: {
      front: [40, 8, 8, 8],
      back: [56, 8, 8, 8],
      left: [48, 8, 8, 8],
      right: [32, 8, 8, 8],
      top: [40, 0, 8, 8],
      bottom: [48, 0, 8, 8],
    },
    torso: {
      front: [20, 20, 8, 12],
      back: [32, 20, 8, 12],
      left: [28, 20, 4, 12],
      right: [16, 20, 4, 12],
      top: [20, 16, 8, 4],
      bottom: [28, 16, 8, 4],
    },
    jacket: isLegacy
      ? null
      : {
          front: [20, 36, 8, 12],
          back: [32, 36, 8, 12],
          left: [28, 36, 4, 12],
          right: [16, 36, 4, 12],
          top: [20, 32, 8, 4],
          bottom: [28, 32, 8, 4],
        },
    rightArm: {
      front: [44, 20, armW, 12],
      back: [44 + armW + 4, 20, armW, 12],
      left: [44 + armW, 20, 4, 12],
      right: [40, 20, 4, 12],
      top: [44, 16, armW, 4],
      bottom: [44 + armW, 16, armW, 4],
    },
    rightSleeve: isLegacy
      ? null
      : {
          front: [44, 36, armW, 12],
          back: [44 + armW + 4, 36, armW, 12],
          left: [44 + armW, 36, 4, 12],
          right: [40, 36, 4, 12],
          top: [44, 32, armW, 4],
          bottom: [44 + armW, 32, armW, 4],
        },
    leftArm: isLegacy
      ? {
          front: [44, 20, armW, 12],
          back: [44 + armW + 4, 20, armW, 12],
          left: [40, 20, 4, 12],
          right: [44 + armW, 20, 4, 12],
          top: [44, 16, armW, 4],
          bottom: [44 + armW, 16, armW, 4],
        }
      : {
          front: [36, 52, armW, 12],
          back: [36 + armW + 4, 52, armW, 12],
          left: [36 + armW, 52, 4, 12],
          right: [32, 52, 4, 12],
          top: [36, 48, armW, 4],
          bottom: [36 + armW, 48, armW, 4],
        },
    leftSleeve: isLegacy
      ? null
      : {
          front: [52, 52, armW, 12],
          back: [52 + armW + 4, 52, armW, 12],
          left: [52 + armW, 52, 4, 12],
          right: [48, 52, 4, 12],
          top: [52, 48, armW, 4],
          bottom: [52 + armW, 48, armW, 4],
        },
    rightLeg: {
      front: [4, 20, 4, 12],
      back: [12, 20, 4, 12],
      left: [8, 20, 4, 12],
      right: [0, 20, 4, 12],
      top: [4, 16, 4, 4],
      bottom: [8, 16, 4, 4],
    },
    rightPant: isLegacy
      ? null
      : {
          front: [4, 36, 4, 12],
          back: [12, 36, 4, 12],
          left: [8, 36, 4, 12],
          right: [0, 36, 4, 12],
          top: [4, 32, 4, 4],
          bottom: [8, 32, 4, 4],
        },
    leftLeg: isLegacy
      ? {
          front: [4, 20, 4, 12],
          back: [12, 20, 4, 12],
          left: [0, 20, 4, 12],
          right: [8, 20, 4, 12],
          top: [4, 16, 4, 4],
          bottom: [8, 16, 4, 4],
        }
      : {
          front: [20, 52, 4, 12],
          back: [28, 52, 4, 12],
          left: [24, 52, 4, 12],
          right: [16, 52, 4, 12],
          top: [20, 48, 4, 4],
          bottom: [24, 48, 4, 4],
        },
    leftPant: isLegacy
      ? null
      : {
          front: [4, 52, 4, 12],
          back: [12, 52, 4, 12],
          left: [8, 52, 4, 12],
          right: [0, 52, 4, 12],
          top: [4, 48, 4, 4],
          bottom: [8, 48, 4, 4],
        },
  } as const;
}
