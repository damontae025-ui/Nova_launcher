import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Download,
  Layers,
  Loader2,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  UserCircle2,
} from 'lucide-react';
import {
  fetchMojangSkinProfile,
  getMojangTextureProxyUrl,
  resetMojangSkin,
  setMojangActiveCape,
  uploadMojangSkin,
} from '../../services/api';
import { tauriBridge } from '../../services/tauriBridge';
import type { MicrosoftAccount, SavedSkinEntry, SkinVariant } from '../../types/launcher';
import { generateStarterSkins } from '../../utils/skinGenerator';
import {
  base64ToBytes,
  bytesToBase64,
  extractDataUrlBase64,
  formatShortUuid,
  isValidMinecraftTextureUrl,
  validateSkinBytes,
} from '../../utils/skinUtils';
import { SkinThumbnail } from '../SkinThumbnail';
import { SkinViewer3D } from '../SkinViewer3D';

const SKIN_LOCKER_KEY = 'nova_launcher_skin_locker_v1';

interface SkinsViewProps {
  account: MicrosoftAccount | null;
  sessionToken: string | null;
  onAccountUpdated: (updated: MicrosoftAccount) => void;
  onOpenAuth: () => void;
}

function loadSavedSkins(): SavedSkinEntry[] {
  try {
    const raw = localStorage.getItem(SKIN_LOCKER_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (s): s is SavedSkinEntry =>
        Boolean(s && typeof s.id === 'string' && typeof s.name === 'string' && typeof s.dataUrl === 'string')
    );
  } catch {
    return [];
  }
}

export function SkinsView({
  account,
  sessionToken,
  onAccountUpdated,
  onOpenAuth,
}: SkinsViewProps) {
  const starterSkins = useMemo(() => generateStarterSkins(), []);
  const [userSkins, setUserSkins] = useState<SavedSkinEntry[]>(() => loadSavedSkins());

  const [selectedSkinId, setSelectedSkinId] = useState<string>('mojang-active');
  const [variant, setVariant] = useState<SkinVariant>(account?.skinVariant || 'classic');
  const [showOuterLayer, setShowOuterLayer] = useState(true);
  const [showCape, setShowCape] = useState(true);
  const [animationMode, setAnimationMode] = useState<'idle' | 'walk' | 'still'>('idle');
  const [autoRotate, setAutoRotate] = useState(true);
  const [rotationSignal, setRotationSignal] = useState<{ yaw: number; pitch: number; nonce: number } | undefined>();

  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const [dragOver, setDragOver] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Persist user-uploaded skins safely in localStorage (public skin PNGs only, no tokens)
  useEffect(() => {
    try {
      localStorage.setItem(SKIN_LOCKER_KEY, JSON.stringify(userSkins.slice(0, 24)));
    } catch {
      // Ignore storage quota errors
    }
  }, [userSkins]);

  // Default to active Mojang skin when authenticated, otherwise first starter preset
  useEffect(() => {
    if (account?.skinUrl && isValidMinecraftTextureUrl(account.skinUrl)) {
      setSelectedSkinId('mojang-active');
      if (account.skinVariant) setVariant(account.skinVariant);
    } else if (selectedSkinId === 'mojang-active' && starterSkins.length > 0) {
      setSelectedSkinId(starterSkins[0].id);
      setVariant(starterSkins[0].variant);
    }
  }, [account?.skinUrl, account?.skinVariant, starterSkins]);

  const allSkins = useMemo(() => [...userSkins, ...starterSkins], [userSkins, starterSkins]);

  const activeMojangSource = useMemo(() => {
    if (!account?.skinUrl || !isValidMinecraftTextureUrl(account.skinUrl)) return null;
    return tauriBridge.available() ? account.skinUrl : getMojangTextureProxyUrl(account.skinUrl);
  }, [account?.skinUrl]);

  const activeCape = useMemo(() => {
    const capes = account?.capes || [];
    return capes.find((c) => c.state === 'ACTIVE') || null;
  }, [account?.capes]);

  const activeCapeSource = useMemo(() => {
    if (!activeCape?.url || !isValidMinecraftTextureUrl(activeCape.url)) return null;
    return tauriBridge.available() ? activeCape.url : getMojangTextureProxyUrl(activeCape.url);
  }, [activeCape?.url]);

  const selectedEntry = useMemo(() => {
    if (selectedSkinId === 'mojang-active') return null;
    return allSkins.find((s) => s.id === selectedSkinId) || null;
  }, [allSkins, selectedSkinId]);

  const previewSource = useMemo(() => {
    if (selectedSkinId === 'mojang-active' && activeMojangSource) return activeMojangSource;
    if (selectedEntry) return selectedEntry.dataUrl;
    return starterSkins[0]?.dataUrl || '';
  }, [selectedSkinId, activeMojangSource, selectedEntry, starterSkins]);

  const isViewingLiveMojang = selectedSkinId === 'mojang-active' && Boolean(activeMojangSource);

  const canModifyMojang = Boolean(
    account && (tauriBridge.available() || sessionToken)
  );

  const handleImportFile = useCallback(async (file: File) => {
    setFeedback(null);
    if (!file.name.toLowerCase().endsWith('.png') && file.type !== 'image/png') {
      setFeedback({ kind: 'error', text: 'Please select a Minecraft skin .png file (64×64 or 64×32).' });
      return;
    }

    const buffer = new Uint8Array(await file.arrayBuffer());
    const check = validateSkinBytes(buffer);
    if (!check.valid) {
      setFeedback({ kind: 'error', text: check.error || 'Invalid skin PNG file.' });
      return;
    }

    const base64 = bytesToBase64(buffer);
    const dataUrl = `data:image/png;base64,${base64}`;
    const cleanName = file.name.replace(/\.png$/i, '').slice(0, 28) || 'Custom Skin';

    const entry: SavedSkinEntry = {
      id: `user-${Date.now()}`,
      name: cleanName,
      variant,
      dataUrl,
      source: 'uploaded',
      addedAt: new Date().toISOString(),
    };

    setUserSkins((prev) => [entry, ...prev].slice(0, 24));
    setSelectedSkinId(entry.id);
    setFeedback({
      kind: 'success',
      text: canModifyMojang
        ? `Added "${cleanName}" (${check.width}×${check.height}). Click Apply to Mojang to wear it in-game.`
        : `Added "${cleanName}" (${check.width}×${check.height}) to your local locker. Sign in with Microsoft to apply it to Mojang.`,
    });
  }, [variant, canModifyMojang]);

  const handleRefreshProfile = async () => {
    if (!canModifyMojang) {
      onOpenAuth();
      return;
    }
    setBusyAction('refresh');
    setFeedback(null);
    try {
      const updated = tauriBridge.available()
        ? await tauriBridge.fetchSkinProfile()
        : await fetchMojangSkinProfile(sessionToken!);
      onAccountUpdated(updated);
      setSelectedSkinId('mojang-active');
      if (updated.skinVariant) setVariant(updated.skinVariant);
      setFeedback({ kind: 'success', text: 'Synced your live Minecraft profile from Mojang.' });
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Unable to refresh Mojang profile.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleApplyToMojang = async (targetEntry?: SavedSkinEntry) => {
    if (!canModifyMojang) {
      onOpenAuth();
      return;
    }

    const entry = targetEntry || selectedEntry;
    if (!entry) {
      setFeedback({ kind: 'error', text: 'Choose a skin from your locker or upload a PNG first.' });
      return;
    }

    const base64 = extractDataUrlBase64(entry.dataUrl);
    if (!base64) {
      setFeedback({ kind: 'error', text: 'Selected skin is not a valid PNG data stream.' });
      return;
    }

    const targetVariant = targetEntry ? targetEntry.variant : variant;
    setBusyAction('apply');
    setFeedback(null);
    try {
      const updated = tauriBridge.available()
        ? await tauriBridge.uploadSkinPng(base64ToBytes(base64), targetVariant)
        : await uploadMojangSkin(sessionToken!, base64, targetVariant);
      onAccountUpdated(updated);
      setSelectedSkinId('mojang-active');
      setVariant(targetVariant);
      setFeedback({
        kind: 'success',
        text: `Applied "${entry.name}" (${targetVariant}) to your official Mojang profile!`,
      });
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Mojang rejected the skin update.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleResetSkin = async () => {
    if (!canModifyMojang) return;
    setBusyAction('reset');
    setFeedback(null);
    try {
      const updated = tauriBridge.available()
        ? await tauriBridge.resetActiveSkin()
        : await resetMojangSkin(sessionToken!);
      onAccountUpdated(updated);
      setSelectedSkinId('mojang-active');
      setFeedback({ kind: 'success', text: 'Reset your Mojang skin back to the default character.' });
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Unable to reset Mojang skin.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleSelectCape = async (capeId: string | null) => {
    if (!canModifyMojang) return;
    setBusyAction('cape');
    setFeedback(null);
    try {
      const updated = tauriBridge.available()
        ? await tauriBridge.setActiveCape(capeId)
        : await setMojangActiveCape(sessionToken!, capeId);
      onAccountUpdated(updated);
      setFeedback({
        kind: 'success',
        text: capeId ? 'Updated your active Mojang cape.' : 'Cape hidden on your Mojang profile.',
      });
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Unable to change cape.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleDownloadCurrent = () => {
    if (!previewSource) return;
    const link = document.createElement('a');
    link.href = previewSource;
    const safeName = (selectedEntry?.name || account?.gamertag || 'nova-skin')
      .toLowerCase()
      .replace(/[^a-z0-9-_]+/g, '-');
    link.download = `${safeName}.png`;
    link.click();
  };

  const handleDeleteUserSkin = (id: string) => {
    setUserSkins((prev) => prev.filter((s) => s.id !== id));
    if (selectedSkinId === id) {
      setSelectedSkinId(activeMojangSource ? 'mojang-active' : starterSkins[0]?.id || '');
    }
  };

  return (
    <div className="nova-enter space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-[#f5f3fa]">Skins</h1>
          <p className="mt-1 text-sm text-[#a59ab8]">
            Preview characters in 3D, organize your skin locker, and sync directly with your Mojang profile.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,.png"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleImportFile(f);
              e.target.value = '';
            }}
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-2 rounded-lg border border-violet-500/25 bg-[#120f1c] px-3.5 py-2 text-xs font-medium text-[#e9e3f5] hover:border-violet-400/50 cursor-pointer"
          >
            <Upload className="h-3.5 w-3.5 text-violet-300" />
            Upload PNG
          </button>
          <button
            type="button"
            onClick={handleDownloadCurrent}
            disabled={!previewSource}
            className="inline-flex items-center gap-2 rounded-lg border border-violet-500/20 bg-[#120f1c] px-3.5 py-2 text-xs font-medium text-[#e9e3f5] hover:border-violet-400/45 disabled:opacity-50 cursor-pointer"
          >
            <Download className="h-3.5 w-3.5 text-violet-300" />
            Export PNG
          </button>
        </div>
      </div>

      {feedback && (
        <div
          className={`rounded-xl border px-4 py-3 text-sm ${
            feedback.kind === 'success'
              ? 'border-emerald-500/30 bg-emerald-950/20 text-emerald-200'
              : 'border-rose-500/30 bg-rose-950/20 text-rose-200'
          }`}
        >
          {feedback.text}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Left: Interactive 3D Stage */}
        <section
          className={`lg:col-span-5 space-y-3 ${dragOver ? 'ring-2 ring-violet-400 rounded-2xl' : ''}`}
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            const f = e.dataTransfer.files?.[0];
            if (f) void handleImportFile(f);
          }}
        >
          <div className="relative">
            <SkinViewer3D
              skinSource={previewSource}
              capeSource={activeCapeSource}
              variant={variant}
              showOuterLayer={showOuterLayer}
              showCape={showCape}
              animationMode={animationMode}
              autoRotate={autoRotate}
              rotationSignal={rotationSignal}
            />
            {dragOver && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center rounded-2xl bg-violet-950/75 text-sm font-medium text-white backdrop-blur-xs">
                Drop a 64×64 PNG skin to preview
              </div>
            )}
            <div className="pointer-events-none absolute left-4 top-3.5 flex items-center gap-2 text-xs text-[#d7d0e5]">
              <span className="font-medium text-white">
                {isViewingLiveMojang ? `${account?.gamertag} (Live)` : selectedEntry?.name || 'Skin Preview'}
              </span>
              <span className="font-mono text-[#a59ab8]">
                {variant === 'slim' ? 'Slim · 3px' : 'Classic · 4px'}
              </span>
            </div>
          </div>

          {/* Stage Controls */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-violet-500/15 bg-[#120f1c] p-2.5">
            <div className="flex items-center gap-1">
              {(['idle', 'walk', 'still'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setAnimationMode(mode)}
                  className={`rounded-md px-2.5 py-1.5 text-xs font-medium cursor-pointer transition-colors ${
                    animationMode === mode
                      ? 'bg-violet-600/25 text-white'
                      : 'text-[#a59ab8] hover:text-white'
                  }`}
                >
                  {mode === 'idle' ? 'Idle' : mode === 'walk' ? 'Walk' : 'Still'}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setAutoRotate((v) => !v)}
                className={`rounded-md px-2.5 py-1.5 text-xs font-medium cursor-pointer transition-colors ${
                  autoRotate ? 'bg-violet-600/20 text-violet-200' : 'text-[#a59ab8] hover:text-white'
                }`}
              >
                Spin
              </button>
              <button
                type="button"
                onClick={() => setShowOuterLayer((v) => !v)}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-xs font-medium cursor-pointer transition-colors ${
                  showOuterLayer ? 'bg-violet-600/20 text-violet-200' : 'text-[#a59ab8] hover:text-white'
                }`}
              >
                <Layers className="h-3.5 w-3.5" />
                Layers
              </button>
              <button
                type="button"
                onClick={() => {
                  setAutoRotate(false);
                  setRotationSignal((prev) => ({ yaw: 0, pitch: -4, nonce: (prev?.nonce || 0) + 1 }));
                }}
                className="rounded-md px-2 py-1.5 text-xs text-[#a59ab8] hover:text-white cursor-pointer"
              >
                Front
              </button>
              <button
                type="button"
                onClick={() => {
                  setAutoRotate(false);
                  setRotationSignal((prev) => ({ yaw: 180, pitch: -4, nonce: (prev?.nonce || 0) + 1 }));
                }}
                className="rounded-md px-2 py-1.5 text-xs text-[#a59ab8] hover:text-white cursor-pointer"
              >
                Back
              </button>
            </div>
          </div>

          {/* Model + Primary Apply Action */}
          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-violet-500/15 bg-[#120f1c] p-3">
            <div className="flex items-center gap-1 rounded-lg border border-violet-500/15 bg-[#0b0912] p-1">
              <button
                type="button"
                onClick={() => setVariant('classic')}
                className={`rounded-md px-3 py-1.5 text-xs font-medium cursor-pointer ${
                  variant === 'classic' ? 'bg-violet-600/25 text-white' : 'text-[#a59ab8] hover:text-white'
                }`}
              >
                Classic
              </button>
              <button
                type="button"
                onClick={() => setVariant('slim')}
                className={`rounded-md px-3 py-1.5 text-xs font-medium cursor-pointer ${
                  variant === 'slim' ? 'bg-violet-600/25 text-white' : 'text-[#a59ab8] hover:text-white'
                }`}
              >
                Slim
              </button>
            </div>

            {canModifyMojang ? (
              <button
                type="button"
                onClick={() => void handleApplyToMojang()}
                disabled={busyAction !== null || isViewingLiveMojang}
                className="nova-btn-primary ml-auto inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold text-white whitespace-nowrap disabled:opacity-50 cursor-pointer"
              >
                {busyAction === 'apply' ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Check className="h-3.5 w-3.5" />
                )}
                {isViewingLiveMojang ? 'Active on Mojang' : 'Apply to Mojang'}
              </button>
            ) : (
              <button
                type="button"
                onClick={onOpenAuth}
                className="nova-btn-primary ml-auto inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold text-white whitespace-nowrap cursor-pointer"
              >
                <UserCircle2 className="h-3.5 w-3.5" />
                Sign In to Apply
              </button>
            )}
          </div>
        </section>

        {/* Right: Mojang Account Connection + Quick Skin Switcher */}
        <section className="lg:col-span-7 space-y-5">
          {/* Mojang Profile Panel */}
          <div className="rounded-2xl border border-violet-500/18 bg-[#120f1c] p-5">
            {account ? (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-center gap-3.5">
                    {activeMojangSource ? (
                      <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-emerald-400/30 bg-[#0b0912]">
                        <SkinThumbnail skinSource={activeMojangSource} variant={account.skinVariant || 'classic'} size={36} headOnly />
                      </div>
                    ) : (
                      <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-emerald-400/30 bg-emerald-950/30">
                        <ShieldCheck className="h-6 w-6 text-emerald-400" />
                      </div>
                    )}
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-display text-lg font-semibold text-white">
                          {account.gamertag}
                        </span>
                        <span className="font-mono text-[11px] text-emerald-300">Verified</span>
                      </div>
                      <div className="font-mono text-xs text-[#8d82a0]">
                        {formatShortUuid(account.uuid)}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleRefreshProfile()}
                      disabled={busyAction !== null}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-violet-500/20 px-3 py-1.5 text-xs font-medium text-[#e9e3f5] hover:border-violet-400/45 disabled:opacity-50 cursor-pointer"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${busyAction === 'refresh' ? 'animate-spin' : ''}`} />
                      Sync
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleResetSkin()}
                      disabled={busyAction !== null}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-violet-500/20 px-3 py-1.5 text-xs font-medium text-[#e9e3f5] hover:border-rose-400/45 hover:text-rose-200 disabled:opacity-50 cursor-pointer"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      Reset
                    </button>
                  </div>
                </div>

                {/* Live Mojang Capes */}
                {account.capes && account.capes.length > 0 && (
                  <div className="border-t border-violet-500/12 pt-3.5">
                    <div className="mb-2 flex items-center justify-between text-xs">
                      <span className="font-medium text-[#d7d0e5]">Owned Capes</span>
                      <button
                        type="button"
                        onClick={() => setShowCape((v) => !v)}
                        className="text-violet-300 hover:text-white cursor-pointer"
                      >
                        {showCape ? 'Hide in preview' : 'Show in preview'}
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => void handleSelectCape(null)}
                        disabled={busyAction !== null}
                        className={`rounded-lg border px-3 py-1.5 text-xs font-medium cursor-pointer ${
                          !activeCape
                            ? 'border-violet-400/50 bg-violet-600/20 text-white'
                            : 'border-violet-500/15 bg-[#0b0912] text-[#a59ab8] hover:text-white'
                        }`}
                      >
                        None
                      </button>
                      {account.capes.map((cape) => (
                        <button
                          key={cape.id}
                          type="button"
                          onClick={() => void handleSelectCape(cape.id)}
                          disabled={busyAction !== null}
                          className={`rounded-lg border px-3 py-1.5 text-xs font-medium cursor-pointer ${
                            cape.state === 'ACTIVE'
                              ? 'border-violet-400/50 bg-violet-600/20 text-white'
                              : 'border-violet-500/15 bg-[#0b0912] text-[#a59ab8] hover:text-white'
                          }`}
                        >
                          {cape.alias}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex min-w-0 flex-1 items-start gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-violet-500/25 bg-violet-950/30">
                    <Sparkles className="h-5 w-5 text-violet-300" />
                  </div>
                  <div className="min-w-0">
                    <h2 className="text-sm font-semibold text-white">
                      Connect your Microsoft Mojang profile
                    </h2>
                    <p className="mt-0.5 text-xs text-[#a59ab8]">
                      Sign in to load your live skin and capes, and push changes straight to Minecraft Services. Local previews still work anytime.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onOpenAuth}
                  className="inline-flex shrink-0 items-center justify-center gap-2 rounded-lg border border-violet-400/40 bg-violet-600/15 px-3.5 py-2 text-xs font-semibold text-violet-100 hover:bg-violet-600/25 whitespace-nowrap cursor-pointer"
                >
                  <UserCircle2 className="h-4 w-4" />
                  Microsoft Sign-In
                </button>
              </div>
            )}
          </div>

          {/* Quick Skin Switcher Grid */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-semibold text-[#f5f3fa]">
                Quick Skin Switcher
              </h2>
              <span className="font-mono text-xs text-[#8d82a0]">
                {allSkins.length} {allSkins.length === 1 ? 'skin' : 'skins'}
              </span>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              {activeMojangSource && account && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedSkinId('mojang-active');
                    if (account.skinVariant) setVariant(account.skinVariant);
                  }}
                  className={`flex items-center gap-3 rounded-xl border p-3.5 text-left transition-colors cursor-pointer ${
                    selectedSkinId === 'mojang-active'
                      ? 'border-emerald-400/55 bg-emerald-950/20'
                      : 'border-violet-500/15 bg-[#120f1c] hover:border-violet-400/35'
                  }`}
                >
                  <div className="flex h-16 w-12 shrink-0 items-center justify-center rounded-lg bg-[#0b0912]">
                    <SkinThumbnail skinSource={activeMojangSource} variant={account.skinVariant || 'classic'} size={54} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium text-white">{account.gamertag}</div>
                    <div className="mt-0.5 text-xs text-emerald-300">Live Mojang</div>
                    <div className="mt-1 font-mono text-[11px] text-[#8d82a0]">
                      {account.skinVariant || 'classic'}
                    </div>
                  </div>
                </button>
              )}

              {allSkins.map((skin) => {
                const selected = selectedSkinId === skin.id;
                return (
                  <div
                    key={skin.id}
                    className={`flex items-center justify-between gap-3 rounded-xl border p-3 transition-colors ${
                      selected
                        ? 'border-violet-400/60 bg-violet-950/25'
                        : 'border-violet-500/15 bg-[#120f1c] hover:border-violet-400/35'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedSkinId(skin.id);
                        setVariant(skin.variant);
                      }}
                      className="flex min-w-0 flex-1 items-center gap-3 text-left cursor-pointer"
                    >
                      <div className="flex h-16 w-12 shrink-0 items-center justify-center rounded-lg bg-[#0b0912]">
                        <SkinThumbnail skinSource={skin.dataUrl} variant={skin.variant} size={54} />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-medium text-white">{skin.name}</div>
                        <div className="mt-0.5 font-mono text-[11px] text-[#8d82a0]">
                          {skin.variant} · {skin.source === 'uploaded' ? 'Custom' : 'Starter'}
                        </div>
                      </div>
                    </button>

                    <div className="flex shrink-0 flex-col items-end gap-1.5">
                      {canModifyMojang ? (
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedSkinId(skin.id);
                            setVariant(skin.variant);
                            void handleApplyToMojang(skin);
                          }}
                          disabled={busyAction !== null}
                          className="rounded-md border border-violet-500/25 bg-[#181426] px-2.5 py-1 text-[11px] font-medium text-violet-200 hover:border-violet-400/50 cursor-pointer disabled:opacity-50"
                        >
                          Wear
                        </button>
                      ) : selected ? (
                        <span className="font-mono text-[11px] text-violet-300">Viewing</span>
                      ) : null}

                      {skin.source === 'uploaded' && (
                        <button
                          type="button"
                          onClick={() => handleDeleteUserSkin(skin.id)}
                          aria-label={`Remove ${skin.name}`}
                          className="rounded-md p-1 text-[#8d82a0] hover:bg-rose-500/10 hover:text-rose-300 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
