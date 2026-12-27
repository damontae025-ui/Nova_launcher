import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Copy, Check, Plus, RefreshCw, Trash2, Wifi, WifiOff } from 'lucide-react';
import { fetchServerStatus } from '../../services/api';
import type { ServerEntry, ServerStatusResult } from '../../types/launcher';
import { validateServerAddress } from '../../utils/launcherLogic';

interface ServersViewProps {
  servers: ServerEntry[];
  onAddServer: (server: ServerEntry) => void;
  onRemoveServer: (id: string) => void;
}

export function ServersView({ servers, onAddServer, onRemoveServer }: ServersViewProps) {
  const [statuses, setStatuses] = useState<Record<string, ServerStatusResult>>({});
  const [loadingMap, setLoadingMap] = useState<Record<string, boolean>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [nameInput, setNameInput] = useState('');
  const [addressInput, setAddressInput] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const checkServer = useCallback(async (server: ServerEntry) => {
    setLoadingMap((prev) => ({ ...prev, [server.id]: true }));
    const res = await fetchServerStatus(server.address);
    setStatuses((prev) => ({ ...prev, [server.id]: res }));
    setLoadingMap((prev) => ({ ...prev, [server.id]: false }));
  }, []);

  const refreshAll = useCallback(() => {
    servers.forEach((s) => {
      void checkServer(s);
    });
  }, [servers, checkServer]);

  useEffect(() => {
    refreshAll();
  }, [refreshAll]);

  const handleCopyAddress = async (server: ServerEntry) => {
    try {
      await navigator.clipboard.writeText(server.address);
      setCopiedId(server.id);
      setTimeout(() => setCopiedId(null), 1600);
    } catch {
      setCopiedId(null);
    }
  };

  const handleAdd = (e: FormEvent) => {
    e.preventDefault();
    const check = validateServerAddress(addressInput);
    if (!check.valid) {
      setFormError(check.error || 'Enter a valid server address.');
      return;
    }
    if (servers.some((s) => s.address.toLowerCase() === check.normalized)) {
      setFormError('This server is already in your browser list.');
      return;
    }
    const displayName = nameInput.trim() || check.normalized;
    onAddServer({
      id: `srv-${Date.now()}`,
      name: displayName,
      address: check.normalized,
      region: 'Custom',
      description: 'User-added Minecraft Java Edition server.',
    });
    setNameInput('');
    setAddressInput('');
    setFormError(null);
  };

  return (
    <div className="nova-enter space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#f5f3fa]">Server Browser</h1>
          <p className="mt-1 text-sm text-[#a59ab8]">
            Live Minecraft Java Edition status queried through api.mcstatus.io.
          </p>
        </div>
        <button
          type="button"
          onClick={refreshAll}
          className="inline-flex items-center gap-2 rounded-lg border border-violet-500/25 bg-[#120f1c] px-4 py-2 text-xs font-medium text-[#f5f3fa] hover:border-violet-400/50 whitespace-nowrap cursor-pointer"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Refresh All
        </button>
      </div>

      {/* Add Custom Server */}
      <form onSubmit={handleAdd} className="nova-panel rounded-xl p-4 sm:p-5">
        <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
          <div>
            <label htmlFor="server-name-input" className="block text-xs font-medium text-[#d7d0e5]">
              Server label
            </label>
            <input
              id="server-name-input"
              type="text"
              value={nameInput}
              onChange={(e) => setNameInput(e.target.value)}
              placeholder="e.g. Friends SMP"
              className="mt-1.5 w-full rounded-lg border border-violet-500/20 bg-[#0b0912] px-3 py-2 text-sm text-white placeholder-[#6f6382] focus:border-violet-400 focus:outline-none"
            />
          </div>
          <div>
            <label htmlFor="server-addr-input" className="block text-xs font-medium text-[#d7d0e5]">
              Address
            </label>
            <input
              id="server-addr-input"
              type="text"
              value={addressInput}
              onChange={(e) => {
                setAddressInput(e.target.value);
                setFormError(null);
              }}
              placeholder="play.example.org"
              className="mt-1.5 w-full rounded-lg border border-violet-500/20 bg-[#0b0912] px-3 py-2 font-mono text-sm text-white placeholder-[#6f6382] focus:border-violet-400 focus:outline-none"
            />
          </div>
          <button
            type="submit"
            className="nova-btn-primary inline-flex h-[40px] items-center justify-center gap-1.5 rounded-lg px-4 text-xs font-semibold text-white whitespace-nowrap cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            Add Server
          </button>
        </div>
        {formError && <p className="mt-2.5 text-xs text-rose-300">{formError}</p>}
      </form>

      {/* Server List */}
      <div className="divide-y divide-violet-500/12 rounded-xl border border-violet-500/14 bg-[#120f1c]">
        {servers.map((server) => {
          const status = statuses[server.id];
          const loading = Boolean(loadingMap[server.id]);
          return (
            <article key={server.id} className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:p-5">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-violet-500/18 bg-[#181426] font-display text-lg font-bold text-violet-300">
                {status?.icon ? (
                  <img
                    src={status.icon}
                    alt={`${server.name} icon`}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  server.name.charAt(0).toUpperCase()
                )}
              </div>

              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                  <h2 className="font-display text-base font-semibold text-[#f5f3fa]">{server.name}</h2>
                  <span className="font-mono text-xs text-[#8d81a3]">{server.address}</span>
                  <span className="text-xs text-[#5c516f]" aria-hidden="true">·</span>
                  <span className="text-xs text-[#8d81a3]">{server.region}</span>
                </div>
                <p className="mt-1 truncate text-xs text-[#a59ab8]">
                  {status?.motd?.clean || server.description}
                </p>
                <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                  {loading ? (
                    <span className="text-[#8d81a3]">Checking live status...</span>
                  ) : status?.online ? (
                    <>
                      <span className="inline-flex items-center gap-1 font-medium text-emerald-400">
                        <Wifi className="h-3.5 w-3.5" />
                        Online
                      </span>
                      <span className="font-mono tabular-nums text-[#e9e3f5]">
                        {status.players?.online?.toLocaleString() ?? 0} / {status.players?.max?.toLocaleString() ?? 0} players
                      </span>
                      {status.version?.name_clean && (
                        <span className="font-mono text-[#a59ab8]">{status.version.name_clean}</span>
                      )}
                    </>
                  ) : (
                    <span className="inline-flex items-center gap-1 font-medium text-rose-300">
                      <WifiOff className="h-3.5 w-3.5" />
                      {status?.error ? 'Unreachable' : 'No ping response'}
                    </span>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => void handleCopyAddress(server)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-violet-500/20 bg-[#181426] px-3 py-2 text-xs font-medium text-[#e9e3f5] hover:border-violet-400/40 whitespace-nowrap cursor-pointer"
                >
                  {copiedId === server.id ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                  {copiedId === server.id ? 'Copied' : 'Copy IP'}
                </button>
                <button
                  type="button"
                  onClick={() => void checkServer(server)}
                  aria-label={`Refresh ${server.name}`}
                  className="rounded-lg border border-violet-500/20 p-2 text-[#a59ab8] hover:border-violet-400/40 hover:text-white cursor-pointer"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
                </button>
                <button
                  type="button"
                  onClick={() => onRemoveServer(server.id)}
                  aria-label={`Remove ${server.name}`}
                  className="rounded-lg border border-violet-500/20 p-2 text-[#a59ab8] hover:border-rose-500/40 hover:text-rose-300 cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
