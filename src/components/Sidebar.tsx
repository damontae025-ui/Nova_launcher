import {
  Blocks,
  Gauge,
  Cpu,
  Download,
  Globe,
  Image as ImageIcon,
  Layers,
  Palette,
  Play,
  ShieldCheck,
  Shirt,
  UserCircle2,
  X,
  FolderGit2,
} from 'lucide-react';
import type { MicrosoftAccount, NavTab } from '../types/launcher';
import { NovaLogo } from './NovaLogo';

interface SidebarProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  account: MicrosoftAccount | null;
  onOpenAuth: () => void;
  pendingDownloadCount: number;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

const NAV_ITEMS: Array<{ id: NavTab; label: string; icon: typeof Play }> = [
  { id: 'play', label: 'Play', icon: Play },
  { id: 'profiles', label: 'Profiles', icon: Layers },
  { id: 'mods', label: 'Mods', icon: Blocks },
  { id: 'visuals', label: 'Shaders', icon: Palette },
  { id: 'resourcepacks', label: 'Resource Packs', icon: ImageIcon },
  { id: 'skins', label: 'Skins', icon: Shirt },
  { id: 'performance', label: 'Performance', icon: Cpu },
  { id: 'servers', label: 'Servers', icon: Globe },
  { id: 'downloads', label: 'Downloads', icon: Download },
  { id: 'architecture', label: 'Desktop Build', icon: FolderGit2 },
];

export function Sidebar({
  activeTab,
  onSelectTab,
  account,
  onOpenAuth,
  pendingDownloadCount,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const handleSelect = (tab: NavTab) => {
    onSelectTab(tab);
    onCloseMobile();
  };

  return (
    <>
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/70 backdrop-blur-xs lg:hidden"
          onClick={onCloseMobile}
          aria-hidden="true"
        />
      )}
      <aside
        aria-label="Primary navigation"
        className={`fixed inset-y-0 left-0 z-50 flex w-[248px] shrink-0 flex-col border-r border-violet-500/15 bg-[#0b0912] transition-transform duration-200 ease-out lg:static lg:translate-x-0 ${
          mobileOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex h-16 items-center justify-between px-5 border-b border-violet-500/10">
          <button
            type="button"
            onClick={() => handleSelect('play')}
            className="focus-visible:outline-2 focus-visible:outline-violet-400 rounded-md cursor-pointer"
            aria-label="Go to NOVA home"
          >
            <NovaLogo />
          </button>
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Close navigation menu"
            className="rounded-lg p-1.5 text-[#a59ab8] hover:bg-violet-500/10 hover:text-white lg:hidden cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelect(item.id)}
                aria-current={active ? 'page' : undefined}
                className={`group flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium whitespace-nowrap transition-colors duration-150 cursor-pointer focus-visible:outline-2 focus-visible:outline-violet-400 ${
                  active
                    ? 'bg-violet-600/20 text-white shadow-[inset_0_0_0_1px_rgba(168,85,247,0.34)]'
                    : 'text-[#a59ab8] hover:bg-[#161224] hover:text-[#f5f3fa]'
                }`}
              >
                <Icon
                  className={`h-[18px] w-[18px] shrink-0 transition-colors ${
                    active ? 'text-violet-300' : 'text-[#766b8b] group-hover:text-violet-300'
                  }`}
                />
                <span className="truncate">{item.label}</span>
                {item.id === 'downloads' && pendingDownloadCount > 0 && (
                  <span className="ml-auto font-mono text-xs tabular-nums text-violet-300">
                    {pendingDownloadCount}
                  </span>
                )}
              </button>
            );
          })}
          <a href="/optimizer.html" className="group mt-3 flex w-full items-center gap-3 rounded-lg border border-violet-500/15 bg-violet-500/[0.06] px-3 py-2.5 text-sm font-medium text-violet-200 transition-colors hover:border-violet-400/35 hover:bg-violet-500/10">
            <Gauge className="h-[18px] w-[18px] shrink-0 text-violet-300" />
            <span className="truncate">NOVA Optimizer</span>
          </a>
        </nav>

        <div className="border-t border-violet-500/12 p-3">
          <button
            type="button"
            onClick={() => {
              onOpenAuth();
              onCloseMobile();
            }}
            className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left transition-colors hover:bg-[#161224] cursor-pointer focus-visible:outline-2 focus-visible:outline-violet-400"
          >
            {account ? (
              <ShieldCheck className="h-5 w-5 shrink-0 text-emerald-400" />
            ) : (
              <UserCircle2 className="h-5 w-5 shrink-0 text-violet-300" />
            )}
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-medium text-[#f5f3fa]">
                {account ? account.gamertag : 'Sign in with Microsoft'}
              </div>
              <div className="truncate text-xs text-[#766b8b]">
                {account ? 'Official account verified' : 'Required to launch game'}
              </div>
            </div>
          </button>
        </div>
      </aside>
    </>
  );
}
