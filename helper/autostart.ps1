# Starts the ProcessPond helper with Windows, without a console window.
#
#   powershell -ExecutionPolicy Bypass -File helper\autostart.ps1           install and start now
#   powershell -ExecutionPolicy Bypass -File helper\autostart.ps1 -Remove   uninstall and stop
#
# It only adds one shortcut to your own Startup folder (Win+R, shell:startup). No admin rights.
# If you move the project folder, run it again.
param([switch]$Remove)

$ErrorActionPreference = 'Stop'
$helper = Join-Path $PSScriptRoot 'processpond-helper.mjs'
$link = Join-Path ([Environment]::GetFolderPath('Startup')) 'ProcessPond helper.lnk'

# Stop a running copy of this helper (its collector ends by itself).
Get-CimInstance Win32_Process -Filter "Name='node.exe'" |
    Where-Object { $_.CommandLine -and $_.CommandLine.Contains($helper) } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force }

if ($Remove) {
    if (Test-Path -LiteralPath $link) { Remove-Item -LiteralPath $link }
    'ProcessPond helper: removed from autostart and stopped.'
    return
}

$node = (Get-Command node -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1).Source
if (-not $node) { throw 'Node.js was not found. Install it from https://nodejs.org and try again.' }

$shortcut = (New-Object -ComObject WScript.Shell).CreateShortcut($link)
$shortcut.TargetPath = Join-Path $env:SystemRoot 'System32\conhost.exe'
$shortcut.Arguments = '--headless "{0}" "{1}"' -f $node, $helper
$shortcut.WorkingDirectory = $PSScriptRoot
$shortcut.Description = 'Sends the process list to the ProcessPond wallpaper'
$shortcut.Save()

Start-Process -FilePath $link
'ProcessPond helper: started, and it will start with Windows from now on.'
