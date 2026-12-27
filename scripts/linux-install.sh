#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
BIN="$HOME/.local/opt/nova-launcher"
APPS="$HOME/.local/share/applications"
ICONS="$HOME/.local/share/icons/hicolor/256x256/apps"
mkdir -p "$BIN" "$APPS" "$ICONS" "$HOME/.local/bin"
install -m 0755 "$ROOT/NovaLauncher.AppImage" "$BIN/NovaLauncher.AppImage"
install -m 0644 "$ROOT/nova-launcher.png" "$ICONS/nova-launcher.png"
cat > "$HOME/.local/bin/nova-launcher" <<'EOF'
#!/usr/bin/env sh
exec "$HOME/.local/opt/nova-launcher/NovaLauncher.AppImage" "$@"
EOF
chmod 0755 "$HOME/.local/bin/nova-launcher"
cat > "$APPS/nova-launcher.desktop" <<EOF
[Desktop Entry]
Name=NOVA Launcher
Comment=Minecraft Java Edition launcher
Exec=$HOME/.local/bin/nova-launcher
Icon=nova-launcher
Terminal=false
Type=Application
Categories=Game;
EOF
chmod 0644 "$APPS/nova-launcher.desktop"
if command -v update-desktop-database >/dev/null 2>&1; then update-desktop-database "$APPS" || true; fi
echo 'NOVA Launcher installed for this user.'
