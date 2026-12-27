import { useEffect, useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import { ARTWORK_PATHS } from '../data/defaults';
import type { FpsPreset, GameProfile, GcPreset, ModLoader, MojangVersionEntry } from '../types/launcher';
import { filterMinecraftVersions, formatRamLabel, LOADER_LABELS, validateProfileName } from '../utils/launcherLogic';

interface ProfileModalProps {
  open: boolean;
  onClose: () => void;
  editingProfile: GameProfile | null;
  existingNames: string[];
  versions: MojangVersionEntry[];
  onSave: (profileData: {
    name: string;
    description: string;
    mcVersion: string;
    loader: ModLoader;
    ramMb: number;
    gcPreset: GcPreset;
    fpsPreset: FpsPreset;
    artworkKey: GameProfile['artworkKey'];
  }) => void;
}

const LOADERS: ModLoader[] = ['vanilla', 'fabric', 'forge', 'neoforge', 'quilt'];
const ARTWORK_OPTIONS: Array<{ key: GameProfile['artworkKey']; label: string }> = [
  { key: 'hero', label: 'Obsidian Rift' },
  { key: 'survival', label: 'Citadel' },
  { key: 'shaders', label: 'Aurora Lake' },
  { key: 'speed', label: 'Void Portal' },
];

export function ProfileModal({
  open,
  onClose,
  editingProfile,
  existingNames,
  versions,
  onSave,
}: ProfileModalProps) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [mcVersion, setMcVersion] = useState('1.21.4');
  const [includeSnapshots, setIncludeSnapshots] = useState(false);
  const [loader, setLoader] = useState<ModLoader>('fabric');
  const [ramMb, setRamMb] = useState(4096);
  const [gcPreset, setGcPreset] = useState<GcPreset>('g1gc-aikar');
  const [fpsPreset, setFpsPreset] = useState<FpsPreset>('competitive');
  const [artworkKey, setArtworkKey] = useState<GameProfile['artworkKey']>('hero');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    if (editingProfile) {
      setName(editingProfile.name);
      setDescription(editingProfile.description);
      setMcVersion(editingProfile.mcVersion);
      setLoader(editingProfile.loader);
      setRamMb(editingProfile.ramMb);
      setGcPreset(editingProfile.gcPreset);
      setFpsPreset(editingProfile.fpsPreset);
      setArtworkKey(editingProfile.artworkKey);
    } else {
      setName('');
      setDescription('');
      setMcVersion(versions.find((v) => v.type === 'release')?.id || '1.21.4');
      setLoader('fabric');
      setRamMb(4096);
      setGcPreset('g1gc-aikar');
      setFpsPreset('competitive');
      setArtworkKey('speed');
    }
    setError(null);
  }, [open, editingProfile, versions]);

  if (!open) return null;

  const availableVersions = filterMinecraftVersions(versions, { includeSnapshots, limit: 80 });
  const versionOptions = availableVersions.length > 0 ? availableVersions : [{ id: mcVersion, type: 'release' as const, url: '', time: '', releaseTime: '' }];

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const validationError = validateProfileName(name, existingNames, editingProfile?.name);
    if (validationError) {
      setError(validationError);
      return;
    }
    onSave({
      name: name.trim(),
      description: description.trim() || `${LOADER_LABELS[loader]} ${mcVersion} instance`,
      mcVersion,
      loader,
      ramMb,
      gcPreset,
      fpsPreset,
      artworkKey,
    });
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="profile-modal-title"
    >
      <form
        onSubmit={handleSubmit}
        className="nova-enter max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-xl border border-violet-500/25 bg-[#120f1c] p-6 shadow-2xl"
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="profile-modal-title" className="text-xl font-semibold text-[#f5f3fa]">
              {editingProfile ? 'Edit Profile' : 'Create Game Profile'}
            </h2>
            <p className="mt-1 text-sm text-[#a59ab8]">
              Isolate Minecraft version, mod loader, memory allocation, and mod list per profile.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close profile dialog"
            className="rounded-lg p-1.5 text-[#a59ab8] hover:bg-white/5 hover:text-white cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-5 space-y-4">
          <div>
            <label htmlFor="profile-name-input" className="block text-sm font-medium text-[#e9e3f5]">
              Profile name
            </label>
            <input
              id="profile-name-input"
              type="text"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setError(null);
              }}
              placeholder="e.g. Skyblock Fabric 1.21.4"
              className="mt-1.5 w-full rounded-lg border border-violet-500/20 bg-[#0b0912] px-3.5 py-2.5 text-sm text-white placeholder-[#6f6382] focus:border-violet-400 focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="profile-desc-input" className="block text-sm font-medium text-[#e9e3f5]">
              Description
            </label>
            <input
              id="profile-desc-input"
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Optional note about this instance"
              className="mt-1.5 w-full rounded-lg border border-violet-500/20 bg-[#0b0912] px-3.5 py-2.5 text-sm text-white placeholder-[#6f6382] focus:border-violet-400 focus:outline-none"
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <div className="flex items-center justify-between">
                <label htmlFor="profile-mc-version" className="block text-sm font-medium text-[#e9e3f5]">
                  Minecraft version
                </label>
                <label className="flex items-center gap-1.5 text-xs text-[#a59ab8] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeSnapshots}
                    onChange={(e) => setIncludeSnapshots(e.target.checked)}
                    className="accent-violet-500"
                  />
                  Snapshots
                </label>
              </div>
              <select
                id="profile-mc-version"
                value={mcVersion}
                onChange={(e) => setMcVersion(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-violet-500/20 bg-[#0b0912] px-3 py-2.5 font-mono text-sm text-white focus:border-violet-400 focus:outline-none"
              >
                {versionOptions.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.id} {v.type === 'snapshot' ? '(snapshot)' : ''}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="profile-loader" className="block text-sm font-medium text-[#e9e3f5]">
                Mod loader
              </label>
              <select
                id="profile-loader"
                value={loader}
                onChange={(e) => setLoader(e.target.value as ModLoader)}
                className="mt-1.5 w-full rounded-lg border border-violet-500/20 bg-[#0b0912] px-3 py-2.5 text-sm text-white focus:border-violet-400 focus:outline-none"
              >
                {LOADERS.map((l) => (
                  <option key={l} value={l}>
                    {LOADER_LABELS[l]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between text-sm">
              <label htmlFor="profile-ram" className="font-medium text-[#e9e3f5]">
                RAM allocation
              </label>
              <span className="font-mono tabular-nums text-violet-300">{formatRamLabel(ramMb)}</span>
            </div>
            <input
              id="profile-ram"
              type="range"
              min={1024}
              max={16384}
              step={256}
              value={ramMb}
              onChange={(e) => setRamMb(Number(e.target.value))}
              className="nova-slider mt-2.5 w-full"
            />
          </div>

          <div>
            <span className="block text-sm font-medium text-[#e9e3f5]">Cover artwork</span>
            <div className="mt-2 grid grid-cols-4 gap-2.5">
              {ARTWORK_OPTIONS.map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setArtworkKey(opt.key)}
                  className={`group overflow-hidden rounded-lg border text-left transition-all cursor-pointer ${
                    artworkKey === opt.key
                      ? 'border-violet-400 shadow-[0_0_16px_-4px_rgba(168,85,247,0.7)]'
                      : 'border-violet-500/15 opacity-75 hover:opacity-100'
                  }`}
                >
                  <img
                    src={ARTWORK_PATHS[opt.key]}
                    alt={opt.label}
                    referrerPolicy="no-referrer"
                    className="h-14 w-full object-cover"
                  />
                  <div className="truncate bg-[#0b0912] px-2 py-1 text-[11px] text-[#d7d0e5]">
                    {opt.label}
                  </div>
                </button>
              ))}
            </div>
          </div>

          {error && (
            <div className="rounded-lg border border-rose-500/30 bg-rose-950/25 px-3.5 py-2 text-xs text-rose-200">
              {error}
            </div>
          )}
        </div>

        <div className="mt-6 flex items-center justify-end gap-3 border-t border-violet-500/12 pt-4">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg px-4 py-2 text-sm font-medium text-[#a59ab8] hover:bg-white/5 hover:text-white cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            className="nova-btn-primary rounded-lg px-5 py-2 text-sm font-semibold text-white cursor-pointer"
          >
            {editingProfile ? 'Save Changes' : 'Create Profile'}
          </button>
        </div>
      </form>
    </div>
  );
}
