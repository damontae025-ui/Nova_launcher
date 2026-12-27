import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  Loader2,
  LogOut,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  getMojangTextureProxyUrl,
  pollMicrosoftSignIn,
  requestMicrosoftDeviceCode,
  type DeviceCodeResponse,
} from '../services/api';
import { tauriBridge } from '../services/tauriBridge';
import { isValidMinecraftTextureUrl } from '../utils/skinUtils';
import { SkinThumbnail } from './SkinThumbnail';
import type { MicrosoftAccount, RuntimeCapabilities } from '../types/launcher';

interface AuthModalProps {
  open: boolean;
  onClose: () => void;
  account: MicrosoftAccount | null;
  runtime: RuntimeCapabilities | null;
  onAuthenticated: (account: MicrosoftAccount, sessionToken: string | null) => void;
  onSignOut: () => void;
  onRefreshRuntime: () => Promise<RuntimeCapabilities | null>;
  onOpenSkins?: () => void;
}

type ModalPhase = 'idle' | 'requesting' | 'waiting' | 'error';

export function AuthModal({
  open,
  onClose,
  account,
  runtime,
  onAuthenticated,
  onSignOut,
  onRefreshRuntime,
  onOpenSkins,
}: AuthModalProps) {
  const [phase, setPhase] = useState<ModalPhase>('idle');
  const [error, setError] = useState<string | null>(null);
  const [deviceCode, setDeviceCode] = useState<DeviceCodeResponse['deviceCode'] | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [checkingConfig, setCheckingConfig] = useState(false);
  const [statusLabel, setStatusLabel] = useState('Waiting for you to approve on Microsoft...');
  const pollTimerRef = useRef<number | null>(null);
  const isOpenRef = useRef(open);
  isOpenRef.current = open;

  const stopPolling = useCallback(() => {
    if (pollTimerRef.current !== null) {
      window.clearTimeout(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  const startSignIn = useCallback(async () => {
    stopPolling();
    setPhase('requesting');
    setError(null);
    setDeviceCode(null);
    setStatusLabel('Getting your Microsoft sign-in code...');

    try {
      if (tauriBridge.available()) {
        const challenge = await tauriBridge.startMicrosoftLogin();
        if (!isOpenRef.current) return;
        setDeviceCode({
          user_code: challenge.userCode,
          device_code: challenge.deviceCode,
          verification_uri: challenge.verificationUri,
          expires_in: 900,
          interval: challenge.interval || 5,
          message: '',
        });
        setPhase('waiting');
        setStatusLabel('Waiting for you to approve on Microsoft...');

        const scheduleRustPoll = (delayMs: number) => {
          pollTimerRef.current = window.setTimeout(async () => {
            if (!isOpenRef.current) return;
            try {
              const verified = await tauriBridge.pollMicrosoftLogin(challenge.deviceCode);
              if (!isOpenRef.current) return;
              onAuthenticated(verified, null);
              setPhase('idle');
            } catch (err) {
              const msg = err instanceof Error ? err.message : '';
              if (msg === 'PENDING') {
                scheduleRustPoll((challenge.interval || 5) * 1000);
              } else if (msg === 'SLOW_DOWN') {
                scheduleRustPoll(((challenge.interval || 5) + 5) * 1000);
              } else {
                setError(msg || 'Sign-in could not be completed.');
                setPhase('error');
              }
            }
          }, delayMs);
        };
        scheduleRustPoll((challenge.interval || 5) * 1000);
        return;
      }

      const result = await requestMicrosoftDeviceCode();
      if (!isOpenRef.current) return;
      if (!result.configured || !result.deviceCode) {
        setError(result.error || 'Microsoft sign-in is not configured on this server yet.');
        setPhase('error');
        return;
      }

      const dc = result.deviceCode;
      setDeviceCode(dc);
      setPhase('waiting');
      setStatusLabel('Waiting for you to approve on Microsoft...');

      let intervalMs = Math.max(3, Number(dc.interval || 5)) * 1000;

      const scheduleWebPoll = () => {
        pollTimerRef.current = window.setTimeout(async () => {
          if (!isOpenRef.current) return;
          try {
            const poll = await pollMicrosoftSignIn(dc.device_code);
            if (!isOpenRef.current) return;
            if (poll.status === 'pending') {
              scheduleWebPoll();
              return;
            }
            if (poll.status === 'slow_down') {
              intervalMs += 3000;
              scheduleWebPoll();
              return;
            }
            if (poll.status === 'authenticated' && poll.account) {
              setStatusLabel('Verified Minecraft ownership!');
              onAuthenticated(poll.account, poll.sessionToken ?? null);
              setPhase('idle');
              setDeviceCode(null);
              return;
            }
            setError(poll.error || 'Sign-in did not complete. Please try again.');
            setPhase('error');
          } catch (err) {
            setError(err instanceof Error ? err.message : 'Lost connection while checking sign-in.');
            setPhase('error');
          }
        }, intervalMs);
      };

      scheduleWebPoll();
    } catch (err) {
      if (!isOpenRef.current) return;
      setError(err instanceof Error ? err.message : 'Unable to reach Microsoft sign-in.');
      setPhase('error');
    }
  }, [onAuthenticated, stopPolling]);

  // Automatically start sign-in when configured so it feels like 1 click
  useEffect(() => {
    if (!open) {
      stopPolling();
      setError(null);
      setDeviceCode(null);
      setPhase('idle');
      return;
    }

    if (!account && (runtime?.hasMicrosoftClientId || tauriBridge.available())) {
      void startSignIn();
    }

    return () => stopPolling();
  }, [open, account, runtime?.hasMicrosoftClientId, startSignIn, stopPolling]);

  // Auto-detect when the user returns after adding MICROSOFT_CLIENT_ID in Secrets / .env
  useEffect(() => {
    if (!open || account || runtime?.hasMicrosoftClientId || tauriBridge.available()) return;
    const handleFocus = async () => {
      const updated = await onRefreshRuntime();
      if (updated?.hasMicrosoftClientId && isOpenRef.current) {
        void startSignIn();
      }
    };
    window.addEventListener('focus', handleFocus);
    return () => window.removeEventListener('focus', handleFocus);
  }, [open, account, runtime?.hasMicrosoftClientId, onRefreshRuntime, startSignIn]);

  if (!open) return null;

  const isConfigured = Boolean(runtime?.hasMicrosoftClientId || tauriBridge.available());

  const handleCopy = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1600);
    } catch {
      setCopiedKey(null);
    }
  };

  const handleRecheck = async () => {
    setCheckingConfig(true);
    setError(null);
    const updated = await onRefreshRuntime();
    setCheckingConfig(false);
    if (updated?.hasMicrosoftClientId) {
      void startSignIn();
    } else if (updated?.microsoftClientIdIssue === 'invalid-format') {
      setError('Still seeing a placeholder value. Update MICROSOFT_CLIENT_ID with your Entra ID Application (client) ID UUID and restart the server.');
    } else {
      setError('MICROSOFT_CLIENT_ID is still not set. Add your Entra ID Application (client) ID UUID to Secrets or .env and restart the server.');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
    >
      <div className="nova-enter w-full max-w-md rounded-2xl border border-violet-500/25 bg-[#120f1c] p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="auth-modal-title" className="text-xl font-semibold text-[#f5f3fa]">
              {account ? 'Your Minecraft Account' : 'Sign in with Microsoft'}
            </h2>
            <p className="mt-1 text-sm text-[#a59ab8]">
              {account
                ? 'Verified official Minecraft: Java Edition account.'
                : 'Uses the official Microsoft sign-in flow and checks game ownership automatically.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close sign-in modal"
            className="rounded-lg p-1.5 text-[#a59ab8] hover:bg-white/5 hover:text-white cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {account ? (
          <div className="mt-6 space-y-5">
            <div className="flex items-center gap-4 rounded-xl border border-emerald-500/25 bg-emerald-950/20 p-4">
              {account.skinUrl && isValidMinecraftTextureUrl(account.skinUrl) ? (
                <div className="flex h-12 w-12 items-center justify-center rounded-lg border border-emerald-400/30 bg-[#0b0912]">
                  <SkinThumbnail
                    skinSource={
                      tauriBridge.available()
                        ? account.skinUrl
                        : getMojangTextureProxyUrl(account.skinUrl)
                    }
                    variant={account.skinVariant || 'classic'}
                    size={36}
                    headOnly
                  />
                </div>
              ) : (
                <div className="flex h-12 w-12 items-center justify-center rounded-lg border border-emerald-400/30 bg-emerald-900/30">
                  <ShieldCheck className="h-6 w-6 text-emerald-400" />
                </div>
              )}
              <div className="min-w-0 flex-1">
                <div className="truncate font-display text-lg font-semibold text-white">
                  {account.gamertag}
                </div>
                <div className="truncate font-mono text-xs text-emerald-300/90">
                  Java Edition verified
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              {onOpenSkins && (
                <button
                  type="button"
                  onClick={onOpenSkins}
                  className="inline-flex items-center gap-2 rounded-lg border border-violet-500/25 bg-[#181426] px-3.5 py-2 text-xs font-medium text-violet-200 hover:border-violet-400/50 cursor-pointer"
                >
                  Open Skins
                </button>
              )}
              <div className="ml-auto flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={onSignOut}
                  className="inline-flex items-center gap-2 rounded-lg border border-violet-500/20 px-4 py-2 text-sm font-medium text-[#e9e3f5] hover:border-rose-500/40 hover:text-rose-200 cursor-pointer"
                >
                  <LogOut className="h-4 w-4" />
                  Sign Out
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="nova-btn-primary rounded-lg px-5 py-2 text-sm font-semibold text-white cursor-pointer"
                >
                  Done
                </button>
              </div>
            </div>
          </div>
        ) : isConfigured ? (
          <div className="mt-6 space-y-5">
            {phase === 'requesting' && (
              <div className="flex flex-col items-center gap-3 rounded-xl border border-violet-500/18 bg-[#0b0912] px-4 py-8 text-center">
                <Loader2 className="h-6 w-6 animate-spin text-violet-400" />
                <p className="text-sm text-[#d7d0e5]">Starting official Microsoft sign-in...</p>
              </div>
            )}

            {phase === 'waiting' && deviceCode && (
              <div className="space-y-4">
                <div className="rounded-xl border border-violet-500/30 bg-[#0b0912] p-5 text-center">
                  <div className="text-xs text-[#a59ab8]">Step 1 — Copy this code</div>
                  <div className="mt-2 font-mono text-3xl font-semibold tracking-[0.18em] text-white select-all">
                    {deviceCode.user_code}
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleCopy('code', deviceCode.user_code)}
                    className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-violet-500/25 bg-[#181426] px-3.5 py-1.5 text-xs font-medium text-violet-200 hover:border-violet-400/50 cursor-pointer"
                  >
                    {copiedKey === 'code' ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-400" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        Copy code
                      </>
                    )}
                  </button>
                </div>

                <a
                  href={deviceCode.verification_uri || 'https://www.microsoft.com/link'}
                  target="_blank"
                  rel="noreferrer"
                  className="nova-btn-primary flex w-full items-center justify-center gap-2 rounded-xl px-5 py-3 text-sm font-semibold text-white whitespace-nowrap"
                >
                  Step 2 — Open Microsoft Sign-In
                  <ExternalLink className="h-4 w-4" />
                </a>

                <div className="flex items-center justify-center gap-2 text-xs text-[#a59ab8]">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-violet-300" />
                  <span>{statusLabel}</span>
                </div>
              </div>
            )}

            {phase === 'error' && (
              <div className="space-y-4">
                <div className="rounded-xl border border-rose-500/30 bg-rose-950/25 p-4 text-sm text-rose-200">
                  {error || 'Sign-in could not be completed.'}
                </div>
                <button
                  type="button"
                  onClick={() => void startSignIn()}
                  className="nova-btn-primary flex w-full items-center justify-center gap-2 rounded-xl px-5 py-2.5 text-sm font-semibold text-white cursor-pointer"
                >
                  <RefreshCw className="h-4 w-4" />
                  Try Again
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="mt-6 space-y-4">
            <p className="text-xs leading-relaxed text-[#a59ab8]">
              Microsoft requires your own free Entra ID public app ID so logins stay official and no passwords or secrets are ever needed.
            </p>

            {(error || runtime?.microsoftClientIdIssue === 'invalid-format') && (
              <div className="rounded-xl border border-amber-500/30 bg-amber-950/20 px-3.5 py-2.5 text-xs text-amber-200">
                {error || (
                  <>
                    The current <code className="font-mono">MICROSOFT_CLIENT_ID</code> value is a placeholder, not a valid UUID. Replace it with your real Application (client) ID from step 1 below.
                  </>
                )}
              </div>
            )}

            <ol className="space-y-3 rounded-xl border border-violet-500/16 bg-[#0b0912] p-4 text-xs text-[#d7d0e5]">
              <li className="flex gap-2.5">
                <span className="font-mono font-semibold text-violet-300">1.</span>
                <div className="flex-1 space-y-1.5">
                  <div>
                    Register a free app at{' '}
                    <a
                      href="https://portal.azure.com/#view/Microsoft_AAD_RegisteredApps/ApplicationsListBlade"
                      target="_blank"
                      rel="noreferrer"
                      className="text-violet-300 underline underline-offset-2 hover:text-violet-200"
                    >
                      Microsoft Entra ID
                    </a>{' '}
                    (no redirect URI needed).
                  </div>
                  <div className="flex items-center justify-between gap-2 rounded-lg border border-violet-500/15 bg-[#120f1c] px-2.5 py-1">
                    <span className="text-[11px] text-[#a59ab8]">
                      Name: <strong className="text-white">NOVA Launcher</strong>
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleCopy('appname', 'NOVA Launcher')}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-violet-300 hover:text-white cursor-pointer"
                    >
                      {copiedKey === 'appname' ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
                      {copiedKey === 'appname' ? 'Copied' : 'Copy'}
                    </button>
                  </div>
                </div>
              </li>
              <li className="flex gap-2.5">
                <span className="font-mono font-semibold text-violet-300">2.</span>
                <span>
                  Choose <strong>Personal Microsoft accounts only</strong>, then under <strong>Authentication</strong> turn on <strong>Allow public client flows</strong>.
                </span>
              </li>
              <li className="flex gap-2.5">
                <span className="font-mono font-semibold text-violet-300">3.</span>
                <div className="flex-1 space-y-2">
                  <div>
                    Open <strong>Secrets</strong> (in AI Studio) or your local <code className="font-mono">.env</code> and paste the UUID <strong>Application (client) ID</strong> into:
                  </div>
                  <div className="flex items-center justify-between gap-2 rounded-lg border border-violet-500/20 bg-[#120f1c] px-3 py-1.5">
                    <code className="font-mono text-violet-200">MICROSOFT_CLIENT_ID</code>
                    <button
                      type="button"
                      onClick={() => void handleCopy('env', 'MICROSOFT_CLIENT_ID')}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-violet-300 hover:text-white cursor-pointer"
                    >
                      {copiedKey === 'env' ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
                      {copiedKey === 'env' ? 'Copied' : 'Copy'}
                    </button>
                  </div>
                  <div className="font-mono text-[11px] text-[#8d82a0]">
                    Format: xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx
                  </div>
                </div>
              </li>
            </ol>

            <button
              type="button"
              onClick={() => void handleRecheck()}
              disabled={checkingConfig}
              className="nova-btn-primary flex w-full items-center justify-center gap-2 rounded-xl px-5 py-2.5 text-sm font-semibold text-white whitespace-nowrap disabled:opacity-60 cursor-pointer"
            >
              <RefreshCw className={`h-4 w-4 ${checkingConfig ? 'animate-spin' : ''}`} />
              {checkingConfig ? 'Checking...' : 'Check & Start Sign-In'}
            </button>
            <p className="text-center text-[11px] text-[#766b8b]">
              This dialog re-checks automatically when you return to this tab.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
