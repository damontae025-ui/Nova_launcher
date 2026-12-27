# Building NOVA Launcher Packages

NOVA Launcher pairs a React + TypeScript + Tailwind CSS frontend with a modular Rust Tauri 2 backend under `src-tauri/`. GitHub Actions (`.github/workflows/build-releases.yml`) produces the Windows and Linux installer files below on version tags and runs install, launch, and uninstall checks on clean runners.

## Desktop release files

- `NovaLauncher-Setup.exe`: current-user Windows wizard, Start menu and desktop shortcuts, and registered uninstaller.
- `NovaLauncher-windows.zip`: extract and double-click `Install.bat`; `Uninstall.bat` removes the app and shortcuts.
- `nova-launcher_<version>_amd64.deb` and `nova-launcher_<version>_arm64.deb`: Debian packages with declared GTK/WebKit runtime dependencies, desktop entry, and icon.
- `nova-launcher-linux-amd64.zip` and `nova-launcher-linux-arm64.zip`: extract and run `bash install.sh`; run `bash uninstall.sh` to remove it. These contain an AppImage and add a per-user application menu entry.

The Linux packages use Tauri's GTK/WebKit runtime, not Qt. The `.deb` declares runtime dependencies so apt and software centers can install them. The Linux ZIP includes the AppImage runtime. All uninstallers remove application files and shortcuts while preserving worlds, backups, and profiles.

## Automated Releases (Recommended)
Push the project to GitHub and either:
- Run **Actions → Build Cross-Platform Releases → Run workflow**, or
- Push a version tag (`git tag v0.1.0 && git push origin v0.1.0`).

GitHub Actions compiles native binaries on each OS runner:
| Platform | Artifacts | Runner |
| --- | --- | --- |
| Windows | `*-setup.exe` (NSIS), `*.msi` | `windows-latest` |
| Linux | `*.deb`, `*.AppImage` | `ubuntu-22.04` |
| macOS | `*.dmg`, `NOVA-Launcher-macOS-universal.zip` | `macos-latest` |
| iOS Companion | `NOVA-Launcher-iOS-Companion-unsigned.ipa` | `macos-latest` (Xcode) |
| Cross-OS Source | `nova-launcher-portable.zip` | `ubuntu-latest` |

> **Important Note on iOS (`.ipa`):** Apple's stock iOS sandbox does not permit running desktop Minecraft: Java Edition JVM binaries. The `.ipa` target builds NOVA Launcher as an **iOS Companion App** for managing profiles, browsing Modrinth mods/shaders/resource packs, previewing skins, managing backups, and exporting `.mrpack` modpacks. Signed distribution requires an Apple Developer certificate in Xcode.

## Local Build Scripts

### Portable Cross-OS Bundle (`.zip`)
```bash
npm run build
npm run package:zip
```
Outputs `release-out/nova-launcher-portable.zip` (excludes `.env` secrets, `node_modules`, and `target/`).

### Linux (`.deb` / `.AppImage`)
```bash
sudo apt update && sudo apt install -y \
  libwebkit2gtk-4.1-dev build-essential curl wget file libxdo-dev \
  libssl-dev libayatana-appindicator3-dev librsvg2-dev
chmod +x scripts/build-deb.sh
./scripts/build-deb.sh
```
Artifacts appear in `src-tauri/target/release/bundle/deb/` and `appimage/`.

### Windows (`.exe` NSIS / `.msi`)
Install Rust (`MSVC` toolchain) and Visual Studio C++ Build Tools, then run:
```powershell
powershell -ExecutionPolicy Bypass -File scripts\build-windows.ps1
```
Artifacts appear in `src-tauri\target\release\bundle\nsis\` and `msi\`.

### macOS (`.dmg` / `.app.zip`)
```bash
xcode-select --install
rustup target add aarch64-apple-darwin x86_64-apple-darwin
npm install && npm install --save-dev @tauri-apps/cli@2
npx tauri build --target universal-apple-darwin --bundles dmg,app
```

### iOS Companion (`.ipa`, macOS + Xcode only)
```bash
chmod +x scripts/build-ios-ipa.sh
./scripts/build-ios-ipa.sh
```
Outputs `release-out/NOVA-Launcher-iOS-Companion.ipa`.

## Required Environment Variable for Microsoft Sign-In
Set `MICROSOFT_CLIENT_ID` to your Entra ID Application (client) ID **UUID** (with *Personal Microsoft accounts only* and *Allow public client flows* enabled). Never commit secrets or user tokens.
