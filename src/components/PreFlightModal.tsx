import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  FolderOpen,
  Loader2,
  Package,
  Play,
  ShieldX,
  Square,
  Terminal,
  X,
} from 'lucide-react';
import { tauriBridge } from '../services/tauriBridge';
import type {
  GameProfile,
  LaunchGameResult,
  LaunchProgressEvent,
  PreFlightCheckItem,
  TargetOs,
} from '../types/launcher';
import { LOADER_LABELS } from '../utils/launcherLogic';
import { buildLaunchPlan, redactAccessTokenInLog } from '../utils/launchPlanUtils';

interface PreFlightModalProps {
  open: boolean;
  onClose: () => void;
  profile: GameProfile;
  checks: PreFlightCheckItem[];
  canLaunch: boolean;
  targetOs: TargetOs;
  onOpenAuth: () => void;
  onOpenArchitecture: () => void;
  onExportModpack: () => void;
}

interface TauriEventBridge {
  listen?: <T>(
    event: string,
    handler: (ev: { payload: T }) => void
  ) => Promise<() => void>;
}

export function PreFlightModal({
  open,
  onClose,
  profile,
  checks,
  canLaunch,
  targetOs,
  onOpenAuth,
  onOpenArchitecture,
  onExportModpack,
}: PreFlightModalProps) {
  const [copied, setCopied] = useState(false);
  const [copiedCmd, setCopiedCmd] = useState(false);
  const [showCommand, setShowCommand] = useState(false);
  const [launching, setLaunching] = useState(false);
  const [launchError, setLaunchError] = useState<string | null>(null);
  const [progress, setProgress] = useState<LaunchProgressEvent | null>(null);
  const [runningGame, setRunningGame] = useState<LaunchGameResult | null>(null);
  const [logs, setLogs] = useState<string[]>([]);
  const logEndRef = useRef<HTMLDivElement | null>(null);

  const plan = useMemo(() => buildLaunchPlan(profile, targetOs), [profile, targetOs]);

  useEffect(() => {
    if (!open) return;
    setLaunchError(null);
    if (!runningGame && !launching) {
      setProgress(null);
    }
  }, [open, profile.id, runningGame, launching]);

  useEffect(() => {
    if (!open || !tauriBridge.available()) return;

    const internals = (
      window as unknown as {
        __TAURI_INTERNALS__?: { plugins?: { event?: TauriEventBridge } };
        __TAURI__?: { event?: TauriEventBridge };
      }
    );
    const eventApi = internals.__TAURI__?.event ?? internals.__TAURI_INTERNALS__?.plugins?.event;
    if (!eventApi?.listen) return;

    const unsubs: Array<() => void> = [];
    let cancelled = false;

    void eventApi
      .listen<LaunchProgressEvent>('launch://progress', (ev) => {
        if (!cancelled) setProgress(ev.payload);
      })
      .then((fn) => unsubs.push(fn))
      .catch(() => {});

    void eventApi
      .listen<string>('launch://log', (ev) => {
        if (!cancelled) {
          const safeLine = redactAccessTokenInLog(String(ev.payload || ''));
          setLogs((prev) => [...prev.slice(-149), safeLine]);
        }
      })
      .then((fn) => unsubs.push(fn))
      .catch(() => {});

    void eventApi
      .listen<number>('launch://exit', (ev) => {
        if (!cancelled) {
          setRunningGame(null);
          setLaunching(false);
          setProgress({
            stage: 'running',
            message: `Minecraft process exited (code ${ev.payload}).`,
            progress: 100,
          });
        }
      })
      .then((fn) => unsubs.push(fn))
      .catch(() => {});

    return () => {
      cancelled = true;
      for (const fn of unsubs) fn();
    };
  }, [open]);

  useEffect(() => {
    logEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [logs.length]);

  if (!open) return null;

  const isDesktop = tauriBridge.available();

  const handleCopyFlags = async () => {
    try {
      await navigator.clipboard.writeText(plan.jvmArgs.join(' '));
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  const handleCopyCommand = async () => {
    try {
      await navigator.clipboard.writeText(plan.commandPreview);
      setCopiedCmd(true);
      setTimeout(() => setCopiedCmd(false), 1800);
    } catch {
      setCopiedCmd(false);
    }
  };

  const handleLaunchNow = async () => {
    setLaunching(true);
    setLaunchError(null);
    setLogs([]);
    setProgress({
      stage: 'auth',
      message: 'Starting native launch pipeline…',
      progress: 5,
    });
    try {
      const result = await tauriBridge.launchProfile(profile);
      setRunningGame(result);
      setProgress({
        stage: 'running',
        message: `Running ${profile.name} (PID ${result.pid})`,
        progress: 100,
        detail: `${result.loadedMods} mod${result.loadedMods === 1 ? '' : 's'} · ${result.loadedShaders} shader${result.loadedShaders === 1 ? '' : 's'} · ${result.loadedResourcePacks} pack${result.loadedResourcePacks === 1 ? '' : 's'}`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to launch Minecraft Java Edition.';
      setLaunchError(msg);
      setProgress(null);
    } finally {
      setLaunching(false);
    }
  };

  const handleStopGame = async () => {
    try {
      await tauriBridge.stopRunningGame();
      setRunningGame(null);
      setProgress({
        stage: 'running',
        message: 'Minecraft process stopped.',
        progress: 0,
      });
    } catch (err) {
      setLaunchError(err instanceof Error ? err.message : 'Failed stopping Minecraft process.');
    }
  };

  const handleOpenFolder = async () => {
    try {
      await tauriBridge.openProfileFolder(profile.id);
    } catch (err) {
      setLaunchError(err instanceof Error ? err.message : 'Unable to open profile folder.');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="preflight-title"
    >
      <div className="nova-enter flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-violet-500/25 bg-[#120f1c] shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-violet-500/12 px-6 py-5">
          <div className="min-w-0">
            <h2 id="preflight-title" className="font-display text-xl font-semibold text-[#f5f3fa]">
              {runningGame
                ? `${profile.name} is Running`
                : canLaunch
                ? `Launch ${profile.name}`
                : `Launch Minecraft — ${profile.name}`}
            </h2>
            <p className="mt-1 text-xs text-[#a59ab8]">
              {LOADER_LABELS[profile.loader]} · {profile.mcVersion} · Java {plan.requiredJavaMajor}+ ·{' '}
              <span className="font-mono tabular-nums">
                {plan.enabledMods.length} mod{plan.enabledMods.length === 1 ? '' : 's'} ·{' '}
                {plan.enabledShaders.length} shader{plan.enabledShaders.length === 1 ? '' : 's'} ·{' '}
                {plan.enabledResourcePacks.length} pack{plan.enabledResourcePacks.length === 1 ? '' : 's'}
              </span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close launch pre-flight modal"
            className="rounded-lg p-1.5 text-[#a59ab8] hover:bg-white/5 hover:text-white cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto px-6 py-5">
          {launchError && (
            <div className="rounded-xl border border-rose-500/35 bg-rose-950/25 px-4 py-3 text-xs text-rose-200">
              {launchError}
            </div>
          )}

          {!isDesktop && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-violet-500/25 bg-violet-950/25 px-4 py-3 text-xs text-violet-100">
              <div className="min-w-0 flex-1 leading-relaxed">
                <span className="font-semibold text-white">Browser preview mode:</span>{' '}
                Your browser cannot spawn Java directly on your PC. Export this profile as{' '}
                <code className="font-mono text-violet-200">.mrpack</code> to launch with your mods in{' '}
                <span className="font-medium text-white">Modrinth App</span> or{' '}
                <span className="font-medium text-white">Prism Launcher</span>, or run the included{' '}
                <span className="font-medium text-white">NOVA desktop app</span>.
              </div>
            </div>
          )}

          {/* Live Desktop Launch Progress */}
          {progress && (
            <div className="rounded-xl border border-violet-500/25 bg-[#0b0912] p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-medium text-white">{progress.message}</span>
                <span className="font-mono tabular-nums text-violet-300">
                  {progress.progress}%
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-violet-950/70">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-violet-500 to-fuchsia-400 transition-all duration-300"
                  style={{ width: `${Math.max(4, progress.progress)}%` }}
                />
              </div>
              {progress.detail && (
                <div className="text-[11px] text-[#a59ab8]">{progress.detail}</div>
              )}
            </div>
          )}

          {/* Streaming Logs when launching/running */}
          {logs.length > 0 && (
            <div className="rounded-xl border border-violet-500/18 bg-[#07060b] p-3">
              <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-medium text-[#a59ab8]">
                <Terminal className="h-3.5 w-3.5 text-violet-300" />
                Live Game Console (tokens redacted)
              </div>
              <div className="max-h-40 overflow-y-auto font-mono text-[11px] leading-relaxed text-[#d7d0e5]">
                {logs.map((line, idx) => (
                  <div key={`${idx}-${line.slice(0, 12)}`}>{line}</div>
                ))}
                <div ref={logEndRef} />
              </div>
            </div>
          )}

          {/* Pre-flight Checklist */}
          <div className="divide-y divide-violet-500/12 rounded-xl border border-violet-500/14 bg-[#0b0912] px-4">
            {checks.map((item) => (
              <div key={item.id} className="flex items-start gap-3 py-3">
                {item.status === 'ready' && (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                )}
                {item.status === 'action-required' && (
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                )}
                {item.status === 'blocked' && (
                  <ShieldX className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-medium text-[#f5f3fa]">{item.label}</span>
                    <span
                      className={`text-[11px] font-medium ${
                        item.status === 'ready'
                          ? 'text-emerald-400'
                          : item.status === 'action-required'
                          ? 'text-amber-400'
                          : 'text-rose-400'
                      }`}
                    >
                      {item.status === 'ready'
                        ? 'Ready'
                        : item.status === 'action-required'
                        ? 'Pending'
                        : 'Required'}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-[#a59ab8]">{item.detail}</p>
                  {item.id === 'microsoft-auth' && item.status !== 'ready' && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenAuth();
                      }}
                      className="mt-2 inline-flex items-center gap-1 rounded-md border border-violet-500/30 bg-[#181426] px-2.5 py-1 text-[11px] font-medium text-violet-200 hover:border-violet-400/60 hover:text-white cursor-pointer"
                    >
                      Sign in with Microsoft
                    </button>
                  )}
                  {item.id === 'native-runtime' && item.status !== 'ready' && (
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onExportModpack();
                        }}
                        className="inline-flex items-center gap-1 rounded-md border border-violet-500/30 bg-[#181426] px-2.5 py-1 text-[11px] font-medium text-violet-200 hover:border-violet-400/60 hover:text-white cursor-pointer"
                      >
                        <Package className="h-3 w-3" />
                        Export .mrpack to launch now
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenArchitecture();
                        }}
                        className="inline-flex items-center gap-1 rounded-md border border-violet-500/20 px-2.5 py-1 text-[11px] font-medium text-[#d7d0e5] hover:border-violet-400/45 hover:text-white cursor-pointer"
                      >
                        How to build NOVA desktop
                      </button>
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>

          {/* Enabled Content Summary */}
          <div className="rounded-xl border border-violet-500/14 bg-[#0b0912] p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#f5f3fa]">
                Content Loaded on Launch
              </span>
              <span className="font-mono text-[11px] text-[#8d82a0]">
                {plan.disabledMods.length > 0
                  ? `${plan.disabledMods.length} disabled skipped`
                  : 'All enabled'}
              </span>
            </div>

            {plan.enabledMods.length === 0 &&
            plan.enabledShaders.length === 0 &&
            plan.enabledResourcePacks.length === 0 ? (
              <p className="text-xs text-[#8d82a0]">
                No mods, shaders, or resource packs enabled yet. This profile will launch as pure{' '}
                {LOADER_LABELS[profile.loader]} {profile.mcVersion}.
              </p>
            ) : (
              <div className="space-y-1.5 text-xs text-[#d7d0e5]">
                {plan.enabledMods.length > 0 && (
                  <div>
                    <span className="text-[#8d82a0]">Mods: </span>
                    {plan.enabledMods.map((m) => m.title).join(', ')}
                  </div>
                )}
                {plan.enabledShaders.length > 0 && (
                  <div>
                    <span className="text-[#8d82a0]">Shaders: </span>
                    {plan.enabledShaders.map((s) => s.title).join(', ')}
                  </div>
                )}
                {plan.enabledResourcePacks.length > 0 && (
                  <div>
                    <span className="text-[#8d82a0]">Resource Packs: </span>
                    {plan.enabledResourcePacks.map((r) => r.title).join(', ')}
                  </div>
                )}
              </div>
            )}

            {plan.warnings.length > 0 && (
              <div className="space-y-1 pt-1">
                {plan.warnings.map((warn) => (
                  <div
                    key={warn}
                    className="flex items-start gap-2 rounded-lg border border-amber-500/25 bg-amber-950/20 px-3 py-2 text-[11px] text-amber-200"
                  >
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-300" />
                    <span>{warn}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Expandable Sanitized Launch Command Preview */}
          <div className="rounded-xl border border-violet-500/14 bg-[#0b0912] px-4 py-3">
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setShowCommand((v) => !v)}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-violet-300 hover:text-white cursor-pointer"
              >
                {showCommand ? (
                  <ChevronDown className="h-3.5 w-3.5" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5" />
                )}
                Inspect Java launch command
              </button>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={handleCopyFlags}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-[#a59ab8] hover:text-white cursor-pointer"
                >
                  <Copy className="h-3 w-3" />
                  {copied ? 'Copied Flags' : 'Copy JVM Flags'}
                </button>
                {showCommand && (
                  <button
                    type="button"
                    onClick={handleCopyCommand}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-[#a59ab8] hover:text-white cursor-pointer"
                  >
                    <Copy className="h-3 w-3" />
                    {copiedCmd ? 'Copied Cmd' : 'Copy Cmd'}
                  </button>
                )}
              </div>
            </div>
            {showCommand && (
              <pre className="mt-2.5 max-h-36 overflow-auto rounded-lg border border-violet-500/15 bg-[#07060b] p-3 font-mono text-[11px] leading-relaxed text-[#d7d0e5] whitespace-pre-wrap break-words">
                {plan.commandPreview}
              </pre>
            )}
          </div>
        </div>

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-violet-500/12 px-6 py-4">
          <div className="flex flex-wrap items-center gap-2">
            {isDesktop ? (
              <>
                <button
                  type="button"
                  onClick={() => void handleOpenFolder()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-violet-500/20 bg-[#181426] px-3 py-2 text-xs font-medium text-[#e9e3f5] hover:border-violet-400/45 whitespace-nowrap cursor-pointer"
                >
                  <FolderOpen className="h-3.5 w-3.5 text-violet-300" />
                  Open Folder
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onExportModpack();
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-violet-500/20 bg-[#181426] px-3 py-2 text-xs font-medium text-[#e9e3f5] hover:border-violet-400/45 whitespace-nowrap cursor-pointer"
                >
                  <Package className="h-3.5 w-3.5 text-violet-300" />
                  Export .mrpack
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenArchitecture();
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-violet-500/20 bg-[#181426] px-3 py-2 text-xs font-medium text-[#e9e3f5] hover:border-violet-400/45 whitespace-nowrap cursor-pointer"
              >
                Desktop Build Guide
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            {!isDesktop && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenAuth();
                }}
                className="rounded-lg border border-violet-500/25 px-3 py-2 text-xs font-medium text-violet-200 hover:border-violet-400/50 hover:bg-violet-500/10 whitespace-nowrap cursor-pointer"
              >
                Sign In
              </button>
            )}

            {runningGame ? (
              <button
                type="button"
                onClick={() => void handleStopGame()}
                className="inline-flex items-center gap-2 rounded-lg border border-rose-500/50 bg-rose-950/50 px-4 py-2 text-xs font-semibold text-rose-100 hover:bg-rose-900/60 whitespace-nowrap cursor-pointer"
              >
                <Square className="h-3.5 w-3.5 fill-current" />
                Stop Game
              </button>
            ) : canLaunch && isDesktop ? (
              <button
                type="button"
                disabled={launching}
                onClick={() => void handleLaunchNow()}
                className="nova-btn-primary inline-flex items-center gap-2 rounded-lg px-5 py-2 text-xs font-semibold text-white whitespace-nowrap disabled:opacity-60 cursor-pointer"
              >
                {launching ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Play className="h-3.5 w-3.5 fill-current" />
                )}
                {launching ? 'Launching…' : 'Launch Minecraft Java'}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onExportModpack();
                }}
                className="nova-btn-primary inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold text-white whitespace-nowrap cursor-pointer"
              >
                <Package className="h-3.5 w-3.5" />
                Export .mrpack
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
