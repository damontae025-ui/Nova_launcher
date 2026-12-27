import { useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Download,
  FileArchive,
  Loader2,
  Smartphone,
  Wrench,
} from 'lucide-react';
import type { TargetOs } from '../../types/launcher';
import { formatShortSha256 } from '../../utils/worldBackupUtils';

type PackageOs = TargetOs | 'ios';

const FEATURE_MATRIX: Array<{
  feature: string;
  state: 'live' | 'backend-needed';
  detail: string;
}> = [
  {
    feature: 'Mojang Version Manifest (Releases & Snapshots)',
    state: 'live',
    detail: 'Fetched live via Express proxy from piston-meta.mojang.com.',
  },
  {
    feature: 'Fabric, Quilt, Forge & NeoForge Metadata',
    state: 'live',
    detail: 'Resolved live from each loader’s official API / Maven metadata.',
  },
  {
    feature: 'Modrinth Mod, Shader & Resource Pack Manager',
    state: 'live',
    detail: 'Real search, version resolution, SHA-1/SHA-512 checksums, update checks, and profile lists.',
  },
  {
    feature: 'Modpack Exporter (Modrinth .mrpack & CurseForge .zip)',
    state: 'live',
    detail: 'Exports spec-compliant modpacks with verified hashes, options.txt overrides, and modlist.html.',
  },
  {
    feature: 'World Backup Manager (IndexedDB Vault & Rust Disk Vault)',
    state: 'live',
    detail: 'Archive, SHA-256 verify, restore, and export singleplayer Minecraft saves.',
  },
  {
    feature: 'Microsoft OAuth Token Exchange & Keychain',
    state: 'backend-needed',
    detail: 'Complete Microsoft → Xbox Live → XSTS → Minecraft ownership flow is wired in server.ts and src-tauri/src/commands/auth.rs; add MICROSOFT_CLIENT_ID UUID to activate.',
  },
  {
    feature: 'Official Asset, Library & Mod Verified Downloads',
    state: 'live',
    detail: 'Implemented in src-tauri/src/commands/downloader.rs and launcher.rs with HTTPS allowlists and SHA-1/SHA-512 verification (runs inside the Tauri 2 desktop build).',
  },
  {
    feature: 'Local Java Process Spawn, Mod Sync & Crash Logs',
    state: 'live',
    detail: 'Implemented in src-tauri/src/commands/launcher.rs with Java detection, Fabric/Quilt auto-resolution, options.txt export, and redacted log streaming (runs inside the Tauri 2 desktop build).',
  },
  {
    feature: 'Loader Installer Execution (Forge / NeoForge)',
    state: 'backend-needed',
    detail: 'Requires running official installer JARs once into the shared versions folder (Fabric & Quilt resolve automatically).',
  },
];

const PACKAGE_TARGETS: Array<{
  os: PackageOs;
  name: string;
  formats: string;
  runner: string;
  script: string;
  note: string;
}> = [
  {
    os: 'windows',
    name: 'Windows Installer',
    formats: '.exe (NSIS) · .msi',
    runner: 'windows-latest CI / local PC',
    script: 'scripts/build-windows.ps1',
    note: 'Real native desktop launcher with Java launching and OS keyring token storage.',
  },
  {
    os: 'linux',
    name: 'Linux Package',
    formats: '.deb · .AppImage',
    runner: 'ubuntu-22.04 CI / local Linux',
    script: 'scripts/build-deb.sh',
    note: 'Debian/Ubuntu .deb package with WebKitGTK 4.1 dependencies declared.',
  },
  {
    os: 'macos',
    name: 'macOS Bundle',
    formats: '.dmg · .app.zip',
    runner: 'macos-latest CI / local Mac',
    script: 'npx tauri build --target universal-apple-darwin',
    note: 'Universal Apple Silicon + Intel desktop bundle with -XstartOnFirstThread JVM support.',
  },
  {
    os: 'ios',
    name: 'iOS Companion',
    formats: '.ipa (Companion)',
    runner: 'macos-latest + Xcode',
    script: 'scripts/build-ios-ipa.sh',
    note: 'Manages profiles, mods, backups, skins, and .mrpack exports. Desktop Java Minecraft cannot run on stock iOS.',
  },
];

const BUILD_COMMANDS: Record<PackageOs, { title: string; prereqs: string; commands: string }> = {
  linux: {
    title: 'Linux (.deb / .AppImage)',
    prereqs: 'Install Rust (rustup), Node 20+, and WebKitGTK 4.1 + OpenSSL dev headers.',
    commands: `sudo apt update && sudo apt install -y libwebkit2gtk-4.1-dev build-essential curl wget file libxdo-dev libssl-dev libayatana-appindicator3-dev librsvg2-dev
chmod +x scripts/build-deb.sh
./scripts/build-deb.sh`,
  },
  windows: {
    title: 'Windows (.exe NSIS / .msi)',
    prereqs: 'Install Rust (MSVC toolchain), Visual Studio C++ Build Tools, Node 20+, and WebView2.',
    commands: `winget install Rustlang.Rustup OpenJS.NodeJS.LTS
powershell -ExecutionPolicy Bypass -File scripts\\build-windows.ps1`,
  },
  macos: {
    title: 'macOS (.dmg / .app.zip)',
    prereqs: 'Install Xcode Command Line Tools, Rust (rustup), and Node 20+.',
    commands: `xcode-select --install
rustup target add aarch64-apple-darwin x86_64-apple-darwin
npm install && npm install --save-dev @tauri-apps/cli@2
npx tauri build --target universal-apple-darwin --bundles dmg,app`,
  },
  ios: {
    title: 'iOS Companion (.ipa)',
    prereqs: 'Requires macOS with Xcode 15+, Rust iOS targets, and an Apple Developer Team (or AltStore/Sideloadly for unsigned debug builds).',
    commands: `chmod +x scripts/build-ios-ipa.sh
./scripts/build-ios-ipa.sh`,
  },
};

export function ArchitectureView() {
  const [selectedOs, setSelectedOs] = useState<PackageOs>('linux');
  const [copied, setCopied] = useState(false);
  const [downloadingZip, setDownloadingZip] = useState(false);
  const [zipStatus, setZipStatus] = useState<{ kind: 'success' | 'error'; text: string } | null>(
    null
  );

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(BUILD_COMMANDS[selectedOs].commands);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  const handleDownloadPortableZip = async () => {
    setDownloadingZip(true);
    setZipStatus(null);
    try {
      const res = await fetch('/api/package/zip');
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(errBody?.error || `Failed generating ZIP (HTTP ${res.status}).`);
      }
      const filesHeader = res.headers.get('X-Archive-Files') || '';
      const sha256Header = res.headers.get('X-Archive-Sha256') || '';
      const blob = await res.blob();

      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'nova-launcher-portable.zip';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

      const mb = (blob.size / 1024 / 1024).toFixed(2);
      setZipStatus({
        kind: 'success',
        text: `Downloaded nova-launcher-portable.zip (${mb} MB${filesHeader ? `, ${filesHeader} files` : ''}${sha256Header ? `, sha256: ${formatShortSha256(sha256Header)}` : ''}).`,
      });
    } catch (err) {
      setZipStatus({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Unable to download portable ZIP bundle.',
      });
    } finally {
      setDownloadingZip(false);
    }
  };

  return (
    <div className="nova-enter space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-[#f5f3fa]">
          OS Packages & Desktop Build
        </h1>
        <p className="mt-1 text-sm text-[#a59ab8]">
          Download the portable cross-OS source <code className="font-mono text-violet-300">.zip</code> right now, or build native <code className="font-mono text-violet-300">.exe</code>, <code className="font-mono text-violet-300">.deb</code>, <code className="font-mono text-violet-300">.dmg</code>, and <code className="font-mono text-violet-300">.ipa</code> packages via the included scripts and GitHub Actions workflow.
        </p>
      </div>

      {/* Real Downloadable Portable ZIP Banner */}
      <section className="rounded-xl border border-violet-500/30 bg-[#151123] p-5 sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-base font-semibold text-white">
              <FileArchive className="h-5 w-5 text-violet-300" />
              Portable Cross-OS Source & Build Bundle (.zip)
            </div>
            <p className="text-xs leading-relaxed text-[#a59ab8]">
              Includes the full React + TypeScript UI, prebuilt web bundle (<code className="font-mono">dist/</code>), <code className="font-mono">src-tauri/</code> Rust backend, <code className="font-mono">scripts/</code> packaging helpers, and <code className="font-mono">.github/workflows/build-releases.yml</code>. Secrets and <code className="font-mono">.env</code> files are excluded.
            </p>
          </div>

          <button
            type="button"
            disabled={downloadingZip}
            onClick={() => void handleDownloadPortableZip()}
            className="nova-btn-primary inline-flex shrink-0 items-center justify-center gap-2 rounded-xl px-5 py-2.5 text-sm font-semibold text-white whitespace-nowrap disabled:opacity-60 cursor-pointer"
          >
            {downloadingZip ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Download className="h-4 w-4" />
            )}
            {downloadingZip ? 'Packaging .zip…' : 'Download .zip Bundle'}
          </button>
        </div>

        {zipStatus && (
          <div
            className={`mt-4 rounded-lg border px-4 py-2.5 text-xs ${
              zipStatus.kind === 'success'
                ? 'border-emerald-500/30 bg-emerald-950/25 text-emerald-200'
                : 'border-rose-500/30 bg-rose-950/25 text-rose-200'
            }`}
          >
            {zipStatus.text}
          </div>
        )}
      </section>

      {/* Honest Platform Target Matrix */}
      <section className="grid gap-4 sm:grid-cols-2">
        {PACKAGE_TARGETS.map((target) => {
          const isIos = target.os === 'ios';
          return (
            <div
              key={target.os}
              className="flex flex-col justify-between rounded-xl border border-violet-500/16 bg-[#120f1c] p-5"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h2 className="flex items-center gap-2 font-display text-base font-semibold text-[#f5f3fa]">
                      {isIos && <Smartphone className="h-4 w-4 text-violet-300" />}
                      {target.name}
                    </h2>
                    <div className="mt-0.5 font-mono text-xs text-violet-300">
                      {target.formats}
                    </div>
                  </div>
                  <span className="shrink-0 font-mono text-[11px] text-[#8d82a0]">
                    {target.runner}
                  </span>
                </div>
                <p className="mt-2.5 text-xs leading-relaxed text-[#a59ab8]">{target.note}</p>
              </div>

              <div className="mt-4 flex items-center justify-between gap-2 border-t border-violet-500/12 pt-3">
                <code className="truncate font-mono text-[11px] text-[#8d82a0]">
                  {target.script}
                </code>
                <button
                  type="button"
                  onClick={() => setSelectedOs(target.os)}
                  className="shrink-0 rounded-lg border border-violet-500/25 bg-[#181426] px-3 py-1.5 text-xs font-medium text-violet-200 hover:border-violet-400/55 hover:text-white cursor-pointer"
                >
                  Build steps
                </button>
              </div>
            </div>
          );
        })}
      </section>

      <div className="flex items-start gap-2.5 rounded-xl border border-amber-500/25 bg-amber-950/20 px-4 py-3 text-xs text-amber-200/95">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
        <span>
          This web server runs on Linux without Rust, Windows NSIS, or Apple Xcode, so native{' '}
          <code className="font-mono">.exe</code>, <code className="font-mono">.deb</code>,{' '}
          <code className="font-mono">.dmg</code>, and <code className="font-mono">.ipa</code> binaries
          cannot be compiled inside this sandbox. Download the <code className="font-mono">.zip</code>{' '}
          above and push a <code className="font-mono">v*</code> tag to GitHub (or run the matching
          script locally) to generate real signed/unsigned installers automatically.
        </span>
      </div>

      {/* Cross-Platform Build Instructions */}
      <section className="nova-panel rounded-xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-[#f5f3fa]">Tauri 2 Build Commands</h2>
            <p className="mt-0.5 text-xs text-[#a59ab8]">
              Automated via <code className="font-mono text-violet-300">.github/workflows/build-releases.yml</code> and documented in <code className="font-mono text-violet-300">docs/BUILD.md</code>.
            </p>
          </div>
          <div className="flex flex-wrap items-center rounded-lg border border-violet-500/18 bg-[#0b0912] p-1">
            {([
              { id: 'linux', label: 'Linux .deb' },
              { id: 'windows', label: 'Windows .exe' },
              { id: 'macos', label: 'macOS .dmg' },
              { id: 'ios', label: 'iOS .ipa' },
            ] as Array<{ id: PackageOs; label: string }>).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSelectedOs(tab.id)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap cursor-pointer ${
                  selectedOs === tab.id
                    ? 'bg-violet-600/30 text-white'
                    : 'text-[#a59ab8] hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium text-[#e9e3f5]">
              {BUILD_COMMANDS[selectedOs].title}
            </span>
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-violet-300 hover:text-violet-200 cursor-pointer"
            >
              {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? 'Copied' : 'Copy commands'}
            </button>
          </div>
          <p className="text-xs text-[#a59ab8]">{BUILD_COMMANDS[selectedOs].prereqs}</p>
          <pre className="overflow-x-auto rounded-lg border border-violet-500/15 bg-[#07060b] p-4 font-mono text-xs leading-relaxed text-violet-200/90">
            {BUILD_COMMANDS[selectedOs].commands}
          </pre>
        </div>
      </section>

      {/* Honest Feature Matrix */}
      <section className="divide-y divide-violet-500/12 rounded-xl border border-violet-500/14 bg-[#120f1c]">
        {FEATURE_MATRIX.map((row) => (
          <div
            key={row.feature}
            className="flex flex-col gap-2 p-4 sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="min-w-0">
              <div className="text-sm font-medium text-[#f5f3fa]">{row.feature}</div>
              <p className="mt-0.5 text-xs text-[#a59ab8]">{row.detail}</p>
            </div>
            <div className="shrink-0">
              {row.state === 'live' ? (
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-400">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Implemented
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-300">
                  <Wrench className="h-3.5 w-3.5" />
                  Setup needed
                </span>
              )}
            </div>
          </div>
        ))}
      </section>
    </div>
  );
}
