$ErrorActionPreference = 'Stop'
$installDir = Join-Path $env:LOCALAPPDATA 'Programs\NOVA Launcher'
$exe = Join-Path $installDir 'NovaLauncher.exe'
$startMenu = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\NOVA Launcher.lnk'
$desktop = Join-Path ([Environment]::GetFolderPath('Desktop')) 'NOVA Launcher.lnk'
New-Item -ItemType Directory -Force -Path $installDir | Out-Null
Copy-Item -LiteralPath (Join-Path (Split-Path $PSScriptRoot -Parent) 'NovaLauncher.exe') -Destination $exe -Force
$shell = New-Object -ComObject WScript.Shell
foreach ($shortcut in @($startMenu, $desktop)) {
  $link = $shell.CreateShortcut($shortcut)
  $link.TargetPath = $exe
  $link.WorkingDirectory = $installDir
  $link.IconLocation = "$exe,0"
  $link.Save()
}
$uninstaller = Join-Path $installDir 'Uninstall.bat'
Copy-Item -LiteralPath (Join-Path (Split-Path $PSScriptRoot -Parent) 'Uninstall.bat') -Destination $uninstaller -Force
Copy-Item -LiteralPath $PSScriptRoot -Destination (Join-Path $installDir 'scripts') -Recurse -Force
New-Item -Path 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\NovaLauncher' -Force | Out-Null
Set-ItemProperty -Path 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\NovaLauncher' -Name DisplayName -Value 'NOVA Launcher'
Set-ItemProperty -Path 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\NovaLauncher' -Name DisplayVersion -Value '0.1.0'
Set-ItemProperty -Path 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\NovaLauncher' -Name UninstallString -Value "`"$uninstaller`""
Write-Host "Installed NOVA Launcher to $installDir"
