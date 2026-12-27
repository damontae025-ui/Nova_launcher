$ErrorActionPreference = 'SilentlyContinue'
$installDir = Join-Path $env:LOCALAPPDATA 'Programs\NOVA Launcher'
Remove-Item (Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\NOVA Launcher.lnk') -Force
Remove-Item (Join-Path ([Environment]::GetFolderPath('Desktop')) 'NOVA Launcher.lnk') -Force
Remove-Item 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\NovaLauncher' -Recurse -Force
Remove-Item -LiteralPath $installDir -Recurse -Force
Write-Host 'NOVA Launcher removed. Worlds, backups and profiles were kept.'
