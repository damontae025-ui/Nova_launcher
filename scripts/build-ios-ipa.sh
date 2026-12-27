#!/usr/bin/env bash
set -euo pipefail

# Build NOVA Launcher iOS Companion App as an .ipa (requires macOS + Xcode).
# NOTE: Minecraft: Java Edition cannot run natively inside stock iOS; this .ipa
# provides profile management, Modrinth browsing, backups, skins, and .mrpack export.
if [[ "$(uname -s)" != "Darwin" ]]; then
  echo "Building an Apple .ipa requires macOS with Xcode installed."
  exit 1
fi
if ! command -v cargo >/dev/null 2>&1; then
  echo "Rust toolchain (cargo) not found. Install from https://rustup.rs/ and re-run."
  exit 1
fi

rustup target add aarch64-apple-ios aarch64-apple-ios-sim
npm install
npm install --save-dev @tauri-apps/cli@2
npx tauri ios init --ci
npx tauri ios build --ci

APP_DIR=$(find src-tauri/gen/apple/build -name "*.app" | head -n 1 || true)
if [[ -z "$APP_DIR" ]]; then
  echo "No .app bundle found. Configure Xcode signing team or run with --debug."
  exit 1
fi

mkdir -p release-out/ios-payload/Payload
cp -R "$APP_DIR" release-out/ios-payload/Payload/
(cd release-out/ios-payload && zip -r ../NOVA-Launcher-iOS-Companion.ipa Payload)
echo "Created release-out/NOVA-Launcher-iOS-Companion.ipa"
