import { useEffect, useMemo, useRef, useState } from 'react';
import { getSkinFaceCoordinates } from '../utils/skinUtils';
import type { SkinVariant } from '../types/launcher';

interface SkinViewer3DProps {
  skinSource: string;
  capeSource?: string | null;
  variant: SkinVariant;
  showOuterLayer: boolean;
  showCape: boolean;
  animationMode: 'idle' | 'walk' | 'still';
  autoRotate: boolean;
  rotationSignal?: { yaw: number; pitch: number; nonce: number };
}

type FaceMap = {
  front: string;
  back: string;
  left: string;
  right: string;
  top: string;
  bottom: string;
};

interface ExtractedFaces {
  isLegacy: boolean;
  head: FaceMap;
  hat: FaceMap | null;
  torso: FaceMap;
  jacket: FaceMap | null;
  rightArm: FaceMap;
  rightSleeve: FaceMap | null;
  leftArm: FaceMap;
  leftSleeve: FaceMap | null;
  rightLeg: FaceMap;
  rightPant: FaceMap | null;
  leftLeg: FaceMap;
  leftPant: FaceMap | null;
}

function sliceFace(
  img: HTMLImageElement,
  coords: readonly [number, number, number, number],
  mirrorX = false
): string {
  const [sx, sy, sw, sh] = coords;
  const c = document.createElement('canvas');
  c.width = sw;
  c.height = sh;
  const ctx = c.getContext('2d');
  if (!ctx) return '';
  ctx.imageSmoothingEnabled = false;
  if (mirrorX) {
    ctx.translate(sw, 0);
    ctx.scale(-1, 1);
  }
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);
  return c.toDataURL('image/png');
}

function sliceBox(
  img: HTMLImageElement,
  box: {
    front: readonly [number, number, number, number];
    back: readonly [number, number, number, number];
    left: readonly [number, number, number, number];
    right: readonly [number, number, number, number];
    top: readonly [number, number, number, number];
    bottom: readonly [number, number, number, number];
  } | null,
  mirror = false
): FaceMap | null {
  if (!box) return null;
  return {
    front: sliceFace(img, box.front, mirror),
    back: sliceFace(img, box.back, mirror),
    left: sliceFace(img, box.left, mirror),
    right: sliceFace(img, box.right, mirror),
    top: sliceFace(img, box.top, mirror),
    bottom: sliceFace(img, box.bottom, mirror),
  };
}

function VoxelBox({
  w,
  h,
  d,
  faces,
  transparent = false,
  offsetY = 0,
}: {
  w: number;
  h: number;
  d: number;
  faces: FaceMap;
  transparent?: boolean;
  offsetY?: number;
}) {
  const common = {
    position: 'absolute' as const,
    left: '50%',
    top: '50%',
    imageRendering: 'pixelated' as const,
    backfaceVisibility: transparent ? ('visible' as const) : ('hidden' as const),
    backgroundRepeat: 'no-repeat',
    backgroundSize: '100% 100%',
    pointerEvents: 'none' as const,
  };

  return (
    <div
      style={{
        position: 'absolute',
        left: '50%',
        top: '50%',
        transformStyle: 'preserve-3d',
        transform: `translate3d(0px, ${offsetY}px, 0px)`,
      }}
    >
      <div
        style={{
          ...common,
          width: w,
          height: h,
          marginLeft: -w / 2,
          marginTop: -h / 2,
          backgroundImage: `url(${faces.front})`,
          transform: `translateZ(${d / 2}px)`,
        }}
      />
      <div
        style={{
          ...common,
          width: w,
          height: h,
          marginLeft: -w / 2,
          marginTop: -h / 2,
          backgroundImage: `url(${faces.back})`,
          transform: `rotateY(180deg) translateZ(${d / 2}px)`,
        }}
      />
      <div
        style={{
          ...common,
          width: d,
          height: h,
          marginLeft: -d / 2,
          marginTop: -h / 2,
          backgroundImage: `url(${faces.right})`,
          transform: `rotateY(-90deg) translateZ(${w / 2}px)`,
        }}
      />
      <div
        style={{
          ...common,
          width: d,
          height: h,
          marginLeft: -d / 2,
          marginTop: -h / 2,
          backgroundImage: `url(${faces.left})`,
          transform: `rotateY(90deg) translateZ(${w / 2}px)`,
        }}
      />
      <div
        style={{
          ...common,
          width: w,
          height: d,
          marginLeft: -w / 2,
          marginTop: -d / 2,
          backgroundImage: `url(${faces.top})`,
          transform: `rotateX(90deg) translateZ(${h / 2}px)`,
        }}
      />
      <div
        style={{
          ...common,
          width: w,
          height: d,
          marginLeft: -w / 2,
          marginTop: -d / 2,
          backgroundImage: `url(${faces.bottom})`,
          transform: `rotateX(-90deg) translateZ(${h / 2}px)`,
        }}
      />
    </div>
  );
}

export function SkinViewer3D({
  skinSource,
  capeSource,
  variant,
  showOuterLayer,
  showCape,
  animationMode,
  autoRotate,
  rotationSignal,
}: SkinViewer3DProps) {
  const [faces, setFaces] = useState<ExtractedFaces | null>(null);
  const [capeFaces, setCapeFaces] = useState<FaceMap | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [yaw, setYaw] = useState(-22);
  const [pitch, setPitch] = useState(-8);
  const [phase, setPhase] = useState(0);
  const draggingRef = useRef<{ x: number; y: number; yaw: number; pitch: number } | null>(null);

  useEffect(() => {
    if (rotationSignal) {
      setYaw(rotationSignal.yaw);
      setPitch(rotationSignal.pitch);
    }
  }, [rotationSignal]);

  // Slice Minecraft skin texture into crisp face data URLs
  useEffect(() => {
    let cancelled = false;
    setLoadError(null);
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (cancelled) return;
      try {
        const isLegacy = img.naturalHeight === 32;
        const coords = getSkinFaceCoordinates(variant, isLegacy);
        setFaces({
          isLegacy,
          head: sliceBox(img, coords.head)!,
          hat: sliceBox(img, coords.hat),
          torso: sliceBox(img, coords.torso)!,
          jacket: sliceBox(img, coords.jacket),
          rightArm: sliceBox(img, coords.rightArm)!,
          rightSleeve: sliceBox(img, coords.rightSleeve),
          leftArm: sliceBox(img, coords.leftArm, isLegacy)!,
          leftSleeve: sliceBox(img, coords.leftSleeve),
          rightLeg: sliceBox(img, coords.rightLeg)!,
          rightPant: sliceBox(img, coords.rightPant),
          leftLeg: sliceBox(img, coords.leftLeg, isLegacy)!,
          leftPant: sliceBox(img, coords.leftPant),
        });
      } catch {
        setLoadError('Could not read pixels from this skin texture.');
      }
    };
    img.onerror = () => {
      if (!cancelled) setLoadError('Unable to load skin texture.');
    };
    img.src = skinSource;

    return () => {
      cancelled = true;
    };
  }, [skinSource, variant]);

  // Slice Mojang cape texture if present
  useEffect(() => {
    if (!capeSource || !showCape) {
      setCapeFaces(null);
      return;
    }
    let cancelled = false;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (cancelled) return;
      try {
        setCapeFaces({
          front: sliceFace(img, [1, 1, 10, 16]),
          back: sliceFace(img, [12, 1, 10, 16]),
          right: sliceFace(img, [0, 1, 1, 16]),
          left: sliceFace(img, [11, 1, 1, 16]),
          top: sliceFace(img, [1, 0, 10, 1]),
          bottom: sliceFace(img, [11, 0, 10, 1]),
        });
      } catch {
        setCapeFaces(null);
      }
    };
    img.onerror = () => {
      if (!cancelled) setCapeFaces(null);
    };
    img.src = capeSource;
    return () => {
      cancelled = true;
    };
  }, [capeSource, showCape]);

  // Smooth animation loop (auto-rotate + walk/idle swing)
  useEffect(() => {
    if (animationMode === 'still' && !autoRotate) return;
    let rafId = 0;
    let last = performance.now();

    const tick = (now: number) => {
      const dt = Math.min((now - last) / 1000, 0.05);
      last = now;
      if (autoRotate && !draggingRef.current) {
        setYaw((y) => (y + dt * 26) % 360);
      }
      if (animationMode !== 'still') {
        setPhase((p) => p + dt * (animationMode === 'walk' ? 4.8 : 1.8));
      }
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [animationMode, autoRotate]);

  const S = 8.5; // pixels per Minecraft voxel unit
  const armW = variant === 'slim' ? 3 : 4;

  const angles = useMemo(() => {
    if (animationMode === 'walk') {
      return {
        limb: Math.sin(phase) * 28,
        armZ: Math.cos(phase * 0.5) * 2 + 2,
        headY: Math.sin(phase * 0.5) * 5,
        headX: Math.cos(phase) * 2,
        bob: Math.abs(Math.sin(phase)) * -3.5,
        capeX: 16 + Math.abs(Math.sin(phase)) * 10,
      };
    }
    if (animationMode === 'idle') {
      return {
        limb: 0,
        armZ: Math.sin(phase) * 2.5 + 2.5,
        headY: Math.sin(phase * 0.65) * 4,
        headX: Math.cos(phase * 0.5) * 1.5,
        bob: Math.sin(phase) * 1.5,
        capeX: 10 + Math.sin(phase) * 2.5,
      };
    }
    return { limb: 0, armZ: 0, headY: 0, headX: 0, bob: 0, capeX: 8 };
  }, [animationMode, phase]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    draggingRef.current = { x: e.clientX, y: e.clientY, yaw, pitch };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    const dx = e.clientX - draggingRef.current.x;
    const dy = e.clientY - draggingRef.current.y;
    setYaw(draggingRef.current.yaw + dx * 0.65);
    setPitch(Math.max(-45, Math.min(45, draggingRef.current.pitch - dy * 0.45)));
  };

  const handlePointerUp = () => {
    draggingRef.current = null;
  };

  return (
    <div
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      className="relative flex h-[380px] w-full select-none items-center justify-center overflow-hidden rounded-2xl border border-violet-500/20 bg-[radial-gradient(circle_at_50%_42%,rgba(147,51,234,0.22),rgba(11,9,18,0.96)_68%)] touch-none cursor-grab active:cursor-grabbing sm:h-[430px]"
      role="img"
      aria-label="Interactive 3D Minecraft skin preview. Drag to rotate."
    >
      {/* Subtle voxel floor shadow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute bottom-10 h-6 w-40 rounded-full bg-violet-950/60 blur-md"
      />

      {loadError ? (
        <p className="px-6 text-center text-sm text-rose-200">{loadError}</p>
      ) : !faces ? (
        <div className="text-sm text-[#a59ab8]">Rendering 3D model…</div>
      ) : (
        <div
          style={{
            width: 0,
            height: 0,
            perspective: '900px',
            transform: `translate3d(0px, ${-8 + angles.bob}px, 0px)`,
          }}
        >
          <div
            style={{
              position: 'relative',
              transformStyle: 'preserve-3d',
              transform: `rotateX(${pitch}deg) rotateY(${yaw}deg)`,
            }}
          >
            {/* HEAD */}
            <div
              style={{
                position: 'absolute',
                left: '50%',
                top: '50%',
                transformStyle: 'preserve-3d',
                transform: `translate3d(0px, ${-10 * S}px, 0px) rotateY(${angles.headY}deg) rotateX(${angles.headX}deg)`,
              }}
            >
              <VoxelBox w={8 * S} h={8 * S} d={8 * S} faces={faces.head} />
              {showOuterLayer && faces.hat && (
                <VoxelBox
                  w={8.7 * S}
                  h={8.7 * S}
                  d={8.7 * S}
                  faces={faces.hat}
                  transparent
                />
              )}
            </div>

            {/* TORSO */}
            <VoxelBox w={8 * S} h={12 * S} d={4 * S} faces={faces.torso} />
            {showOuterLayer && faces.jacket && (
              <VoxelBox
                w={8.5 * S}
                h={12.4 * S}
                d={4.5 * S}
                faces={faces.jacket}
                transparent
              />
            )}

            {/* CAPE */}
            {showCape && capeFaces && (
              <div
                style={{
                  position: 'absolute',
                  left: '50%',
                  top: '50%',
                  transformStyle: 'preserve-3d',
                  transform: `translate3d(0px, ${-5.4 * S}px, ${-2.4 * S}px) rotateX(${angles.capeX}deg)`,
                }}
              >
                <VoxelBox
                  w={10 * S}
                  h={16 * S}
                  d={0.8 * S}
                  faces={capeFaces}
                  offsetY={8 * S}
                />
              </div>
            )}

            {/* RIGHT ARM (viewer left) */}
            <div
              style={{
                position: 'absolute',
                left: '50%',
                top: '50%',
                transformStyle: 'preserve-3d',
                transform: `translate3d(${-(4 + armW / 2) * S}px, ${-4.5 * S}px, 0px) rotateZ(${angles.armZ}deg) rotateX(${-angles.limb}deg)`,
              }}
            >
              <VoxelBox
                w={armW * S}
                h={12 * S}
                d={4 * S}
                faces={faces.rightArm}
                offsetY={4.5 * S}
              />
              {showOuterLayer && faces.rightSleeve && (
                <VoxelBox
                  w={(armW + 0.45) * S}
                  h={12.45 * S}
                  d={4.45 * S}
                  faces={faces.rightSleeve}
                  transparent
                  offsetY={4.5 * S}
                />
              )}
            </div>

            {/* LEFT ARM (viewer right) */}
            <div
              style={{
                position: 'absolute',
                left: '50%',
                top: '50%',
                transformStyle: 'preserve-3d',
                transform: `translate3d(${(4 + armW / 2) * S}px, ${-4.5 * S}px, 0px) rotateZ(${-angles.armZ}deg) rotateX(${angles.limb}deg)`,
              }}
            >
              <VoxelBox
                w={armW * S}
                h={12 * S}
                d={4 * S}
                faces={faces.leftArm}
                offsetY={4.5 * S}
              />
              {showOuterLayer && faces.leftSleeve && (
                <VoxelBox
                  w={(armW + 0.45) * S}
                  h={12.45 * S}
                  d={4.45 * S}
                  faces={faces.leftSleeve}
                  transparent
                  offsetY={4.5 * S}
                />
              )}
            </div>

            {/* RIGHT LEG (viewer left) */}
            <div
              style={{
                position: 'absolute',
                left: '50%',
                top: '50%',
                transformStyle: 'preserve-3d',
                transform: `translate3d(${-2 * S}px, ${6 * S}px, 0px) rotateX(${angles.limb}deg)`,
              }}
            >
              <VoxelBox
                w={4 * S}
                h={12 * S}
                d={4 * S}
                faces={faces.rightLeg}
                offsetY={6 * S}
              />
              {showOuterLayer && faces.rightPant && (
                <VoxelBox
                  w={4.45 * S}
                  h={12.4 * S}
                  d={4.45 * S}
                  faces={faces.rightPant}
                  transparent
                  offsetY={6 * S}
                />
              )}
            </div>

            {/* LEFT LEG (viewer right) */}
            <div
              style={{
                position: 'absolute',
                left: '50%',
                top: '50%',
                transformStyle: 'preserve-3d',
                transform: `translate3d(${2 * S}px, ${6 * S}px, 0px) rotateX(${-angles.limb}deg)`,
              }}
            >
              <VoxelBox
                w={4 * S}
                h={12 * S}
                d={4 * S}
                faces={faces.leftLeg}
                offsetY={6 * S}
              />
              {showOuterLayer && faces.leftPant && (
                <VoxelBox
                  w={4.45 * S}
                  h={12.4 * S}
                  d={4.45 * S}
                  faces={faces.leftPant}
                  transparent
                  offsetY={6 * S}
                />
              )}
            </div>
          </div>
        </div>
      )}

      <span className="pointer-events-none absolute bottom-3 left-4 text-[11px] text-[#8d82a0]">
        Drag to rotate 360°
      </span>
    </div>
  );
}
