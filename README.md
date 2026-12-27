# NOVA Launcher and NOVA OPTIMIZER

Run the app locally with Node.js:

1. Install dependencies with `npm install`.
2. Start the local server with `npm run dev`.
3. Open `http://localhost:3000/optimizer.html` for NOVA OPTIMIZER. The existing launcher remains at `/`.

NOVA OPTIMIZER reads live Linux-container CPU, memory, storage, and process data. Crostini often hides the Chromebook's GPU and thermal sensors, so those values are reported unavailable when they cannot be read. Cleanup previews regular files older than seven days directly in the Linux temporary directory and skips folders and symlinks. Configuration backups are limited to NOVA's settings under `~/.config/nova-optimizer/`; the app does not snapshot ChromeOS or arbitrary Linux configuration. The assistant uses Gemini when `GEMINI_API_KEY` is set in the server environment and sends the user's question with selected Crostini metrics. Without a key, it uses local guidance and sends no data to an AI service.

The optimizer adds SAFE, GAMING, and EXTREME PERFORMANCE plans. Applying one updates only the active NOVA Launcher profile's Java heap and FPS preset, saves the prior profile in browser storage, reads the result back, and offers a verified rollback. User autostart entries can be moved into NOVA's disabled-entry folder and restored. System autostart entries are read-only. Package installs are limited to the displayed package allowlist and run with non-interactive `sudo -n`; they work only when the Linux account already has passwordless sudo. A failed or timed-out command is shown as failed. NOVA never asks for a sudo password and does not accept arbitrary shell text. Minecraft logs are pattern-checked locally; when a Gemini key is configured, the selected log is sent to Gemini for an additional summary.
