import type { SavedSkinEntry, SkinVariant } from '../types/launcher';

interface SkinPalette {
  id: string;
  name: string;
  variant: SkinVariant;
  skin: string;
  skinShade: string;
  hair: string;
  hairShade: string;
  eye: string;
  eyeWhite: string;
  shirt: string;
  shirtShade: string;
  accent: string;
  accentGlow: string;
  pants: string;
  pantsShade: string;
  boots: string;
  overlayStyle: 'hood' | 'scarf' | 'visor' | 'goggles' | 'knight' | 'robe';
}

const STARTER_PALETTES: SkinPalette[] = [
  {
    id: 'preset-nova-amethyst',
    name: 'Nova Amethyst',
    variant: 'classic',
    skin: '#d9b59c',
    skinShade: '#be957b',
    hair: '#1e162e',
    hairShade: '#120d1f',
    eye: '#c084fc',
    eyeWhite: '#f5f3fa',
    shirt: '#261e3a',
    shirtShade: '#1a1429',
    accent: '#9333ea',
    accentGlow: '#d8b4fe',
    pants: '#171324',
    pantsShade: '#0f0c18',
    boots: '#3b2459',
    overlayStyle: 'hood',
  },
  {
    id: 'preset-void-ranger',
    name: 'Void Ranger',
    variant: 'slim',
    skin: '#cfa588',
    skinShade: '#b4876a',
    hair: '#2f2442',
    hairShade: '#1d162b',
    eye: '#818cf8',
    eyeWhite: '#eef2ff',
    shirt: '#1c192b',
    shirtShade: '#12101d',
    accent: '#6366f1',
    accentGlow: '#a5b4fc',
    pants: '#181826',
    pantsShade: '#0f0f1a',
    boots: '#2d2647',
    overlayStyle: 'scarf',
  },
  {
    id: 'preset-ender-warden',
    name: 'Ender Warden',
    variant: 'classic',
    skin: '#241f30',
    skinShade: '#191524',
    hair: '#171321',
    hairShade: '#0f0c17',
    eye: '#e879f9',
    eyeWhite: '#fae8ff',
    shirt: '#2a223b',
    shirtShade: '#1d172b',
    accent: '#a21caf',
    accentGlow: '#f0abfc',
    pants: '#1c1829',
    pantsShade: '#13101c',
    boots: '#3b1f4d',
    overlayStyle: 'visor',
  },
  {
    id: 'preset-crystal-scout',
    name: 'Crystal Scout',
    variant: 'slim',
    skin: '#e0bfa7',
    skinShade: '#c5a085',
    hair: '#45314f',
    hairShade: '#2d1e36',
    eye: '#38bdf8',
    eyeWhite: '#f0f9ff',
    shirt: '#2c2540',
    shirtShade: '#1f1930',
    accent: '#06b6d4',
    accentGlow: '#67e8f9',
    pants: '#242033',
    pantsShade: '#181524',
    boots: '#3d2c3e',
    overlayStyle: 'goggles',
  },
  {
    id: 'preset-obsidian-knight',
    name: 'Obsidian Knight',
    variant: 'classic',
    skin: '#2e2a38',
    skinShade: '#1e1b26',
    hair: '#221f2b',
    hairShade: '#14121c',
    eye: '#c084fc',
    eyeWhite: '#ede9fe',
    shirt: '#373245',
    shirtShade: '#242030',
    accent: '#7e22ce',
    accentGlow: '#d8b4fe',
    pants: '#282433',
    pantsShade: '#1a1724',
    boots: '#4c1d95',
    overlayStyle: 'knight',
  },
  {
    id: 'preset-aurora-mage',
    name: 'Aurora Mage',
    variant: 'slim',
    skin: '#e8c7b0',
    skinShade: '#cca68d',
    hair: '#583d70',
    hairShade: '#3d2850',
    eye: '#a78bfa',
    eyeWhite: '#f5f3ff',
    shirt: '#22193d',
    shirtShade: '#150f29',
    accent: '#c026d3',
    accentGlow: '#f5d0fe',
    pants: '#1a1430',
    pantsShade: '#110c21',
    boots: '#3a2259',
    overlayStyle: 'robe',
  },
];

function fillRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, color: string) {
  ctx.fillStyle = color;
  ctx.fillRect(x, y, w, h);
}

function drawSkinBox(
  ctx: CanvasRenderingContext2D,
  ox: number,
  oy: number,
  w: number,
  h: number,
  d: number,
  base: string,
  shade: string
) {
  // Top
  fillRect(ctx, ox + d, oy, w, d, base);
  // Bottom
  fillRect(ctx, ox + d + w, oy, w, d, shade);
  // Right
  fillRect(ctx, ox, oy + d, d, h, shade);
  // Front
  fillRect(ctx, ox + d, oy + d, w, h, base);
  // Left
  fillRect(ctx, ox + d + w, oy + d, d, h, shade);
  // Back
  fillRect(ctx, ox + d + w + d, oy + d, w, h, shade);
}

function renderPaletteToDataUrl(p: SkinPalette): string {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  ctx.clearRect(0, 0, 64, 64);

  // HEAD (0,0) 8x8x8
  drawSkinBox(ctx, 0, 0, 8, 8, 8, p.skin, p.skinShade);
  // Hair cap
  fillRect(ctx, 8, 0, 8, 8, p.hair);
  fillRect(ctx, 8, 8, 8, 2, p.hair);
  fillRect(ctx, 8, 10, 1, 2, p.hairShade);
  fillRect(ctx, 15, 10, 1, 2, p.hairShade);
  fillRect(ctx, 24, 8, 8, 6, p.hair);
  fillRect(ctx, 24, 14, 8, 2, p.hairShade);
  fillRect(ctx, 0, 8, 8, 4, p.hairShade);
  fillRect(ctx, 16, 8, 8, 4, p.hairShade);
  // Eyes on head front (8,8..16,16)
  fillRect(ctx, 9, 12, 2, 1, p.eyeWhite);
  fillRect(ctx, 10, 12, 1, 1, p.eye);
  fillRect(ctx, 13, 12, 2, 1, p.eyeWhite);
  fillRect(ctx, 13, 12, 1, 1, p.eye);

  if (p.overlayStyle === 'visor') {
    fillRect(ctx, 8, 12, 8, 1, p.accent);
    fillRect(ctx, 9, 12, 2, 1, p.accentGlow);
    fillRect(ctx, 13, 12, 2, 1, p.accentGlow);
  } else if (p.overlayStyle === 'knight') {
    // Helmet slit
    fillRect(ctx, 8, 8, 8, 3, p.shirtShade);
    fillRect(ctx, 8, 11, 2, 5, p.shirt);
    fillRect(ctx, 14, 11, 2, 5, p.shirt);
    fillRect(ctx, 10, 12, 1, 1, p.accentGlow);
    fillRect(ctx, 13, 12, 1, 1, p.accentGlow);
    fillRect(ctx, 11, 14, 2, 2, p.shirtShade);
  }

  // HAT OVERLAY (32,0)
  if (p.overlayStyle === 'hood') {
    fillRect(ctx, 40, 0, 8, 8, p.accent);
    fillRect(ctx, 40, 8, 8, 2, p.accent);
    fillRect(ctx, 40, 10, 1, 6, p.shirt);
    fillRect(ctx, 47, 10, 1, 6, p.shirt);
    fillRect(ctx, 32, 8, 8, 8, p.shirtShade);
    fillRect(ctx, 48, 8, 8, 8, p.shirtShade);
    fillRect(ctx, 56, 8, 8, 8, p.shirtShade);
    fillRect(ctx, 42, 9, 4, 1, p.accentGlow);
  } else if (p.overlayStyle === 'goggles') {
    fillRect(ctx, 40, 9, 8, 2, p.hairShade);
    fillRect(ctx, 41, 9, 2, 2, p.accentGlow);
    fillRect(ctx, 45, 9, 2, 2, p.accentGlow);
    fillRect(ctx, 43, 10, 2, 1, p.accent);
  } else if (p.overlayStyle === 'knight') {
    fillRect(ctx, 43, 0, 2, 8, p.accent);
    fillRect(ctx, 43, 8, 2, 2, p.accentGlow);
  } else if (p.overlayStyle === 'robe') {
    fillRect(ctx, 40, 0, 8, 2, p.accent);
    fillRect(ctx, 40, 8, 8, 1, p.accentGlow);
  }

  // TORSO (16,16) 8x12x4
  drawSkinBox(ctx, 16, 16, 8, 12, 4, p.shirt, p.shirtShade);
  // Emblem & belt
  fillRect(ctx, 23, 21, 2, 4, p.accent);
  fillRect(ctx, 23, 22, 2, 1, p.accentGlow);
  fillRect(ctx, 20, 29, 8, 2, p.pantsShade);
  fillRect(ctx, 23, 29, 2, 2, p.accentGlow);
  // Back rune stripe
  fillRect(ctx, 35, 22, 2, 6, p.accent);
  fillRect(ctx, 35, 23, 2, 1, p.accentGlow);

  // JACKET OVERLAY (16,32)
  if (p.overlayStyle === 'scarf') {
    fillRect(ctx, 20, 36, 8, 2, p.accent);
    fillRect(ctx, 21, 38, 2, 3, p.accentGlow);
    fillRect(ctx, 32, 36, 8, 2, p.accent);
  } else {
    fillRect(ctx, 20, 36, 2, 10, p.accent);
    fillRect(ctx, 26, 36, 2, 10, p.accent);
    fillRect(ctx, 20, 45, 8, 1, p.accentGlow);
  }

  // ARMS (Classic=4px, Slim=3px)
  const aw = p.variant === 'slim' ? 3 : 4;
  // Right arm (40,16)
  drawSkinBox(ctx, 40, 16, aw, 12, 4, p.shirt, p.shirtShade);
  fillRect(ctx, 44, 29, aw, 3, p.skin); // hand
  fillRect(ctx, 44, 27, aw, 2, p.accent); // cuff
  // Left arm (32,48)
  drawSkinBox(ctx, 32, 48, aw, 12, 4, p.shirt, p.shirtShade);
  fillRect(ctx, 36, 61, aw, 3, p.skin);
  fillRect(ctx, 36, 59, aw, 2, p.accent);
  // Right sleeve shoulder accent (40,32)
  fillRect(ctx, 44, 36, aw, 3, p.accent);
  fillRect(ctx, 44, 36, aw, 1, p.accentGlow);
  // Left sleeve shoulder accent (48,48)
  fillRect(ctx, 52, 52, aw, 3, p.accent);
  fillRect(ctx, 52, 52, aw, 1, p.accentGlow);

  // RIGHT LEG (0,16)
  drawSkinBox(ctx, 0, 16, 4, 12, 4, p.pants, p.pantsShade);
  fillRect(ctx, 4, 28, 4, 4, p.boots);
  fillRect(ctx, 0, 28, 4, 4, p.boots);
  fillRect(ctx, 8, 28, 4, 4, p.boots);
  fillRect(ctx, 12, 28, 4, 4, p.boots);
  fillRect(ctx, 4, 28, 4, 1, p.accent);

  // LEFT LEG (16,48)
  drawSkinBox(ctx, 16, 48, 4, 12, 4, p.pants, p.pantsShade);
  fillRect(ctx, 20, 60, 4, 4, p.boots);
  fillRect(ctx, 16, 60, 4, 4, p.boots);
  fillRect(ctx, 24, 60, 4, 4, p.boots);
  fillRect(ctx, 28, 60, 4, 4, p.boots);
  fillRect(ctx, 20, 60, 4, 1, p.accent);

  return canvas.toDataURL('image/png');
}

export function generateStarterSkins(): SavedSkinEntry[] {
  if (typeof document === 'undefined') return [];
  const now = new Date().toISOString();
  return STARTER_PALETTES.map((p) => ({
    id: p.id,
    name: p.name,
    variant: p.variant,
    dataUrl: renderPaletteToDataUrl(p),
    source: 'preset' as const,
    addedAt: now,
  }));
}
