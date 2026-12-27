import { AlertTriangle, ExternalLink, Trash2 } from 'lucide-react';
import type { DownloadTask } from '../../types/launcher';
import { formatBytes } from '../../utils/launcherLogic';

interface DownloadsViewProps {
  tasks: DownloadTask[];
  onClearTasks: () => void;
  onRemoveTask: (id: string) => void;
}

export function DownloadsView({ tasks, onClearTasks, onRemoveTask }: DownloadsViewProps) {
  return (
    <div className="nova-enter space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#f5f3fa]">Downloads & Updates</h1>
          <p className="mt-1 text-sm text-[#a59ab8]">
            Verified Modrinth file URLs, sizes, and SHA-512 checksums resolved live from official servers.
          </p>
        </div>
        {tasks.length > 0 && (
          <button
            type="button"
            onClick={onClearTasks}
            className="rounded-lg border border-violet-500/20 bg-[#120f1c] px-3.5 py-2 text-xs font-medium text-[#d7d0e5] hover:border-rose-500/40 hover:text-rose-200 whitespace-nowrap cursor-pointer"
          >
            Clear Queue
          </button>
        )}
      </div>

      <div className="flex items-start gap-3 rounded-xl border border-amber-500/25 bg-amber-950/20 p-4 text-sm text-amber-100/90">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
        <p className="text-xs leading-relaxed text-amber-200/85">
          NOVA never fakes download progress bars. In this browser preview, resolving a mod or shader fetches the real
          official download URL and SHA-512 checksum so you can download it directly or hand off automatic parallel
          extraction and SHA-verified disk writes to the Tauri 2 Rust downloader (<code className="font-mono">src-tauri/src/commands/downloader.rs</code>).
        </p>
      </div>

      {tasks.length === 0 ? (
        <div className="rounded-xl border border-violet-500/14 bg-[#120f1c] p-12 text-center">
          <p className="text-sm font-medium text-[#f5f3fa]">No queued downloads yet</p>
          <p className="mt-1 text-xs text-[#a59ab8]">
            Add mods, shaders, or resource packs from Modrinth to inspect their real download URLs and SHA-512 hashes here.
          </p>
        </div>
      ) : (
        <div className="divide-y divide-violet-500/12 rounded-xl border border-violet-500/14 bg-[#120f1c]">
          {tasks.map((task) => (
            <article key={task.id} className="flex flex-wrap items-center gap-4 p-4">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium text-[#f5f3fa]">{task.title}</span>
                  <span className="text-xs text-[#5c516f]" aria-hidden="true">·</span>
                  <span className="text-xs capitalize text-violet-300">{task.category}</span>
                  <span className="text-xs text-[#5c516f]" aria-hidden="true">·</span>
                  <span className="text-xs text-[#8d81a3]">{task.profileName}</span>
                </div>
                <div className="mt-1 truncate font-mono text-xs text-[#a59ab8]">
                  {task.fileName} · {formatBytes(task.sizeBytes)}
                </div>
                {task.sha512 && (
                  <div className="mt-0.5 truncate font-mono text-[11px] text-[#766b8b]">
                    SHA-512: {task.sha512}
                  </div>
                )}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <span className="text-xs font-medium text-amber-300">
                  Metadata verified
                </span>
                <a
                  href={task.sourceUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-violet-500/25 bg-[#181426] px-3 py-1.5 text-xs font-medium text-[#f5f3fa] hover:border-violet-400/50 whitespace-nowrap"
                >
                  Direct File
                  <ExternalLink className="h-3 w-3" />
                </a>
                <button
                  type="button"
                  onClick={() => onRemoveTask(task.id)}
                  aria-label={`Remove ${task.title} from queue`}
                  className="rounded-lg border border-violet-500/20 p-2 text-[#a59ab8] hover:border-rose-500/40 hover:text-rose-300 cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
