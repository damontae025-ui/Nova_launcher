#!/usr/bin/env bash
set -euo pipefail
rm -f "$HOME/.local/bin/nova-launcher" "$HOME/.local/share/applications/nova-launcher.desktop" "$HOME/.local/share/icons/hicolor/256x256/apps/nova-launcher.png"
rm -rf "$HOME/.local/opt/nova-launcher"
if command -v update-desktop-database >/dev/null 2>&1; then update-desktop-database "$HOME/.local/share/applications" || true; fi
echo 'NOVA Launcher removed. Worlds, backups and profiles were kept.'
