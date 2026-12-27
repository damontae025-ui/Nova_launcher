import { useState } from 'react';
import { Check, Copy, Download, Plus } from 'lucide-react';
import { fetchModrinthVersions, searchModrinth } from '../../services/api';
import type { FpsPreset, GameProfile, GcPreset, InstalledMod, TargetOs } from '../../types/launcher';
import {
  buildJvmArgs,
  buildOptionsTxtPreset,
  formatRamLabel,
  GC_LABELS,
  LOADER_LABELS,
  RECOMMENDED_PERF_MOD_SLUGS,
  recommendRamMb,
} from '../../utils/launcherLogic';

interface PerformanceViewProps {
  activeProfile: GameProfile;
  targetOs: TargetOs;
  onChangeTargetOs: (os: TargetOs) => void;
  onUpdateProfile: (patch: Partial<GameProfile>) => void;
  onInstallMod: (mod: InstalledMod) => void;
}

const FPS_PRESETS: Array<{ id: FpsPreset; title: string; summary: string }> = [
  {
    id: 'balanced',
    title: 'Balanced',
    summary: 'Fancy graphics, 16-chunk render distance, smooth lighting, VSync enabled.',
  },
  {
    id: 'competitive',
    title: 'Competitive',
    summary: '12-chunk distance, fast leaves, clouds off, unlocked 240 FPS ceiling.',
  },
  {
    id: 'extreme',
    title: 'Extreme FPS',
    summary: '8-chunk distance, minimal particles, mipmaps 0, shadows off, maximum frame pacing.',
  },
];

export function PerformanceView({
  activeProfile,
  targetOs,
  onChangeTargetOs,
  onUpdateProfile,
  onInstallMod,
}: PerformanceViewProps) {
  const [copied, setCopied] = useState(false);
  const [busySlug, setBusySlug] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const recommendedRam = recommendRamMb(activeProfile.loader, activeProfile.mods.length);
  const jvmArgs = buildJvmArgs({
    ramMb: activeProfile.ramMb,
    gcPreset: activeProfile.gcPreset,
    fpsPreset: activeProfile.fpsPreset,
    targetOs,
    extraJvmArgs: activeProfile.extraJvmArgs,
  });
  const optionsTxt = buildOptionsTxtPreset(activeProfile.fpsPreset);

  const handleCopyArgs = async () => {
    try {
      await navigator.clipboard.writeText(jvmArgs.join(' '));
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  const handleDownloadOptions = () => {
    const content = Object.entries(optionsTxt)
      .map(([k, v]) => `${k}:${v}`)
      .join('\n');
    const blob = new Blob([content], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `options-${activeProfile.fpsPreset}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleAddPerfMod = async (slug: string, title: string) => {
    setBusySlug(slug);
    setNotice(null);
    try {
      const search = await searchModrinth({
        query: slug,
        type: 'mod',
        mcVersion: activeProfile.mcVersion,
        loader: activeProfile.loader === 'vanilla' ? 'fabric' : activeProfile.loader,
        limit: 3,
      });
      const hit = search.hits.find((h) => h.slug === slug) || search.hits[0];
      if (!hit) {
        setNotice(`No ${LOADER_LABELS[activeProfile.loader]} build found for ${title} on ${activeProfile.mcVersion}.`);
        return;
      }
      const versions = await fetchModrinthVersions(
        hit.project_id,
        activeProfile.mcVersion,
        activeProfile.loader === 'vanilla' ? undefined : activeProfile.loader
      );
      if (versions.length === 0 || versions[0].files.length === 0) {
        setNotice(`No downloadable file available for ${title} (${activeProfile.mcVersion}).`);
        return;
      }
      const latest = versions[0];
      const file = latest.files.find((f) => f.primary) || latest.files[0];
      onInstallMod({
        projectId: hit.project_id,
        slug: hit.slug,
        title: hit.title,
        author: hit.author,
        description: hit.description,
        iconUrl: hit.icon_url,
        projectType: 'mod',
        versionId: latest.id,
        versionNumber: latest.version_number,
        fileName: file.filename,
        downloadUrl: file.url,
        sha512: file.hashes?.sha512 || null,
        sha1: file.hashes?.sha1 || null,
        fileSize: file.size || 0,
        mcVersion: activeProfile.mcVersion,
        loader: activeProfile.loader,
        enabled: true,
        installedAt: new Date().toISOString(),
      });
      setNotice(`Added ${hit.title} (${latest.version_number}) to ${activeProfile.name}.`);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Unable to resolve Modrinth performance mod.');
    } finally {
      setBusySlug(null);
    }
  };

  return (
    <div className="nova-enter space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-[#f5f3fa]">Performance & Memory</h1>
        <p className="mt-1 text-sm text-[#a59ab8]">
          Tune heap allocation, garbage collection flags, and FPS presets for{' '}
          <span className="font-medium text-[#e9e3f5]">{activeProfile.name}</span>.
        </p>
      </div>

      {/* RAM Allocation */}
      <section className="nova-panel rounded-xl p-5 sm:p-6">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-[#f5f3fa]">RAM Allocation</h2>
            <p className="mt-0.5 text-xs text-[#a59ab8]">
              Recommended for {LOADER_LABELS[activeProfile.loader]} with {activeProfile.mods.length} mods:{' '}
              <button
                type="button"
                onClick={() => onUpdateProfile({ ramMb: recommendedRam })}
                className="font-mono font-medium text-violet-300 underline underline-offset-2 hover:text-violet-200 cursor-pointer"
              >
                {formatRamLabel(recommendedRam)}
              </button>
            </p>
          </div>
          <div className="font-mono text-2xl font-semibold tabular-nums text-violet-300">
            {formatRamLabel(activeProfile.ramMb)}
          </div>
        </div>

        <input
          type="range"
          min={1024}
          max={16384}
          step={256}
          value={activeProfile.ramMb}
          aria-label="Allocated RAM in megabytes"
          onChange={(e) => onUpdateProfile({ ramMb: Number(e.target.value) })}
          className="nova-slider mt-5 w-full"
        />

        <div className="mt-2 flex justify-between font-mono text-[11px] tabular-nums text-[#766b8b]">
          <span>1 GB</span>
          <span>4 GB</span>
          <span>8 GB</span>
          <span>12 GB</span>
          <span>16 GB</span>
        </div>
      </section>

      {/* FPS Optimization Presets */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-semibold text-[#f5f3fa]">FPS Optimization Preset</h2>
          <button
            type="button"
            onClick={handleDownloadOptions}
            className="inline-flex items-center gap-1.5 rounded-lg border border-violet-500/20 bg-[#120f1c] px-3 py-1.5 text-xs font-medium text-[#e9e3f5] hover:border-violet-400/40 whitespace-nowrap cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
            Export options.txt
          </button>
        </div>
        <div className="grid gap-3 md:grid-cols-3">
          {FPS_PRESETS.map((preset) => {
            const active = activeProfile.fpsPreset === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => onUpdateProfile({ fpsPreset: preset.id })}
                className={`rounded-xl border p-4 text-left transition-all cursor-pointer ${
                  active
                    ? 'border-violet-400/65 bg-violet-600/15 shadow-[0_0_20px_-8px_rgba(168,85,247,0.6)]'
                    : 'border-violet-500/14 bg-[#120f1c] hover:border-violet-500/35'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-display text-sm font-semibold text-[#f5f3fa]">{preset.title}</span>
                  {active && <span className="text-xs font-medium text-violet-300">Selected</span>}
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-[#a59ab8]">{preset.summary}</p>
              </button>
            );
          })}
        </div>
      </section>

      {/* Garbage Collector + JVM Flags */}
      <section className="nova-panel rounded-xl p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-[#f5f3fa]">Garbage Collector & JVM Flags</h2>
            <p className="mt-0.5 text-xs text-[#a59ab8]">Generated deterministically for your selected OS and heap size.</p>
          </div>
          <div className="flex items-center rounded-lg border border-violet-500/18 bg-[#0b0912] p-1">
            {(['linux', 'windows', 'macos'] as TargetOs[]).map((os) => (
              <button
                key={os}
                type="button"
                onClick={() => onChangeTargetOs(os)}
                className={`rounded-md px-3 py-1 text-xs font-medium cursor-pointer ${
                  targetOs === os ? 'bg-violet-600/30 text-white' : 'text-[#a59ab8] hover:text-white'
                }`}
              >
                {os === 'macos' ? 'macOS' : os === 'windows' ? 'Windows' : 'Linux'}
              </button>
            ))}
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {(Object.keys(GC_LABELS) as GcPreset[]).map((gc) => {
            const active = activeProfile.gcPreset === gc;
            return (
              <button
                key={gc}
                type="button"
                onClick={() => onUpdateProfile({ gcPreset: gc })}
                className={`rounded-lg border p-3 text-left transition-colors cursor-pointer ${
                  active
                    ? 'border-violet-400/60 bg-violet-600/15'
                    : 'border-violet-500/14 bg-[#0b0912] hover:border-violet-500/30'
                }`}
              >
                <div className="text-xs font-semibold text-[#f5f3fa]">{GC_LABELS[gc].name}</div>
                <div className="mt-1 text-[11px] leading-snug text-[#8d81a3]">{GC_LABELS[gc].summary}</div>
              </button>
            );
          })}
        </div>

        <div>
          <label htmlFor="extra-jvm-args" className="block text-xs font-medium text-[#d7d0e5]">
            Extra JVM arguments (sanitized flag tokens only)
          </label>
          <input
            id="extra-jvm-args"
            type="text"
            value={activeProfile.extraJvmArgs}
            onChange={(e) => onUpdateProfile({ extraJvmArgs: e.target.value })}
            placeholder="-Dlog4j2.formatMsgNoLookups=true"
            className="mt-1.5 w-full rounded-lg border border-violet-500/20 bg-[#0b0912] px-3 py-2 font-mono text-xs text-white placeholder-[#6f6382] focus:border-violet-400 focus:outline-none"
          />
        </div>

        <div>
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[#d7d0e5]">Generated Launch Arguments</span>
            <button
              type="button"
              onClick={handleCopyArgs}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-violet-300 hover:text-violet-200 cursor-pointer"
            >
              {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? 'Copied' : 'Copy flags'}
            </button>
          </div>
          <pre className="mt-2 overflow-x-auto rounded-lg border border-violet-500/15 bg-[#07060b] p-3.5 font-mono text-xs leading-relaxed text-violet-200/90">
            {jvmArgs.join(' ')}
          </pre>
        </div>
      </section>

      {/* Recommended Performance Mods */}
      <section className="space-y-3">
        <div>
          <h2 className="text-base font-semibold text-[#f5f3fa]">Recommended Performance Mods</h2>
          <p className="mt-0.5 text-xs text-[#a59ab8]">
            Fetched live from Modrinth for {activeProfile.mcVersion} ({LOADER_LABELS[activeProfile.loader]}).
          </p>
        </div>

        {notice && (
          <div className="rounded-lg border border-violet-500/30 bg-violet-950/25 px-4 py-2.5 text-xs text-violet-100">
            {notice}
          </div>
        )}

        <div className="divide-y divide-violet-500/12 rounded-xl border border-violet-500/14 bg-[#120f1c]">
          {RECOMMENDED_PERF_MOD_SLUGS.map((rec) => {
            const added = activeProfile.mods.some((m) => m.slug === rec.slug);
            const supportsLoader = activeProfile.loader === 'vanilla' || rec.loaders.includes(activeProfile.loader);
            return (
              <div key={rec.slug} className="flex flex-wrap items-center justify-between gap-4 p-4">
                <div>
                  <div className="font-medium text-[#f5f3fa]">{rec.title}</div>
                  <div className="text-xs text-[#a59ab8]">
                    {rec.role}
                    <span className="mx-1.5 text-[#5c516f]" aria-hidden="true">·</span>
                    <span>{rec.loaders.map((l) => LOADER_LABELS[l]).join(', ')}</span>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={added || !supportsLoader || busySlug === rec.slug}
                  onClick={() => void handleAddPerfMod(rec.slug, rec.title)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                    added
                      ? 'border border-emerald-500/35 bg-emerald-950/30 text-emerald-300'
                      : supportsLoader
                      ? 'border border-violet-500/35 bg-violet-600/20 text-violet-100 hover:border-violet-400/65 hover:bg-violet-600/35 disabled:opacity-60'
                      : 'border border-violet-500/15 bg-[#0b0912] text-[#766b8b] cursor-not-allowed'
                  }`}
                >
                  {added ? (
                    <>
                      <Check className="h-3.5 w-3.5" />
                      Added
                    </>
                  ) : busySlug === rec.slug ? (
                    'Resolving...'
                  ) : !supportsLoader ? (
                    'Loader unsupported'
                  ) : (
                    <>
                      <Plus className="h-3.5 w-3.5" />
                      Add Mod
                    </>
                  )}
                </button>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
