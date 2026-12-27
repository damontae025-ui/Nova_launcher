$ErrorActionPreference = "Stop"

# Build NOVA Launcher as a Windows NSIS .exe installer and .msi via Tauri 2.
if (-not (Get-Command cargo -ErrorAction SilentlyContinue)) {
  Write-Error "Rust toolchain (cargo) not found. Install via: winget install Rustlang.Rustup"
}

npm install
npm install --save-dev @tauri-apps/cli@2
npx tauri build --bundles nsis,msi

Write-Host "Windows installers generated under src-tauri\target\release\bundle\nsis\ and msi\"
