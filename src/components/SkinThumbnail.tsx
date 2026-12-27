import { useEffect, useRef } from 'react';
import type { SkinVariant } from '../types/launcher';

interface SkinThumbnailProps {
  skinSource: string;
  variant: SkinVariant;
  size?: number;
  headOnly?: boolean;
  className?: string;
}

export function SkinThumbnail({
  skinSource,
  variant,
  size = 56,
  headOnly = false,
  className = '',
}: SkinThumbnailProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let cancelled = false;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (cancelled) return;
      const isLegacy = img.naturalHeight === 32;
      ctx.imageSmoothingEnabled = false;
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      if (headOnly) {
        ctx.drawImage(img, 8, 8, 8, 8, 0, 0, 8, 8);
        ctx.drawImage(img, 40, 8, 8, 8, 0, 0, 8, 8);
        return;
      }

      const armW = variant === 'slim' ? 3 : 4;
      // Head + Hat
      ctx.drawImage(img, 8, 8, 8, 8, 4, 0, 8, 8);
      ctx.drawImage(img, 40, 8, 8, 8, 4, 0, 8, 8);
      // Torso + Jacket
      ctx.drawImage(img, 20, 20, 8, 12, 4, 8, 8, 12);
      if (!isLegacy) ctx.drawImage(img, 20, 36, 8, 12, 4, 8, 8, 12);
      // Right Arm + Sleeve
      ctx.drawImage(img, 44, 20, armW, 12, 4 - armW, 8, armW, 12);
      if (!isLegacy) ctx.drawImage(img, 44, 36, armW, 12, 4 - armW, 8, armW, 12);
      // Left Arm + Sleeve
      if (isLegacy) {
        ctx.save();
        ctx.translate(12 + armW, 8);
        ctx.scale(-1, 1);
        ctx.drawImage(img, 44, 20, armW, 12, 0, 0, armW, 12);
        ctx.restore();
      } else {
        ctx.drawImage(img, 36, 52, armW, 12, 12, 8, armW, 12);
        ctx.drawImage(img, 52, 52, armW, 12, 12, 8, armW, 12);
      }
      // Legs + Pants
      ctx.drawImage(img, 4, 20, 4, 12, 4, 20, 4, 12);
      if (!isLegacy) ctx.drawImage(img, 4, 36, 4, 12, 4, 20, 4, 12);
      if (isLegacy) {
        ctx.save();
        ctx.translate(12, 20);
        ctx.scale(-1, 1);
        ctx.drawImage(img, 4, 20, 4, 12, 0, 0, 4, 12);
        ctx.restore();
      } else {
        ctx.drawImage(img, 20, 52, 4, 12, 8, 20, 4, 12);
        ctx.drawImage(img, 4, 52, 4, 12, 8, 20, 4, 12);
      }
    };
    img.src = skinSource;
    return () => {
      cancelled = true;
    };
  }, [skinSource, variant, headOnly]);

  const width = headOnly ? 8 : 16;
  const height = headOnly ? 8 : 32;
  const displayWidth = headOnly ? size : Math.round(size * 0.5);

  return (
    <canvas
      ref={canvasRef}
      width={width}
      height={height}
      style={{ width: displayWidth, height: size, imageRendering: 'pixelated' }}
      className={className}
    />
  );
}
