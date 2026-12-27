#!/usr/bin/env bash
set -euo pipefail

# Build NOVA Launcher as a Linux .deb and .AppImage via Tauri 2.
if ! command -v cargo >/dev/null 2>&1; then
  echo "Rust toolchain (cargo) not found. Install it from https://rustup.rs/ and re-run."
  exit 1
fi

npm install
npm install --save-dev @tauri-apps/cli@2
npx tauri build --bundles deb,appimage

echo "Linux packages generated under src-tauri/target/release/bundle/deb/ and appimage/"
