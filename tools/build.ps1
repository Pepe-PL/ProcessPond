# Builds everything people need to download, into dist\:
#   ProcessPond.exe          the app: app\src, the shared part of helper\src and all pages in one file
#   ProcessPondHelper.exe    the helper for Lively (helper\src)
#   ProcessPond-Lively.zip   the wallpaper for Lively
#
# Usage:  powershell -ExecutionPolicy Bypass -File tools\build.ps1 [app] [helper] [lively]
# Without names it builds everything. Nothing to install: the C# compiler is built into Windows, and
# the WebView2 library is downloaded once (tools\get-webview2.ps1).
# Close the programs first (fish icon by the clock > Exit), or their files are locked.
param([Parameter(ValueFromRemainingArguments)][ValidateSet('app', 'helper', 'lively')][string[]]$only = @('app', 'helper', 'lively'))
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot
$dist = Join-Path $root 'dist'
New-Item -ItemType Directory -Force $dist | Out-Null
Add-Type -AssemblyName System.Drawing, System.IO.Compression, System.IO.Compression.FileSystem

# Makes an .ico with PNG images inside from a fish of the Kenney pack. $crop is the square to cut out: left, top, side
# (each picture is a 64-unit cell with an empty margin).
function New-Icon([string]$fish, [double[]]$crop) {
    $bitmap = [Drawing.Bitmap]::FromFile((Join-Path $root "assets\kenney_fish-pack\PNG\Double\$fish.png"))
    $k = $bitmap.Width / 64
    $images = foreach ($size in 16, 24, 32, 48, 256) {
        $canvas = New-Object Drawing.Bitmap $size, $size
        $g = [Drawing.Graphics]::FromImage($canvas)
        $g.InterpolationMode = 'HighQualityBicubic'
        $g.PixelOffsetMode = 'HighQuality'
        $g.DrawImage($bitmap, (New-Object Drawing.Rectangle 0, 0, $size, $size), [single]($crop[0] * $k), [single]($crop[1] * $k), [single]($crop[2] * $k), [single]($crop[2] * $k), 'Pixel')
        $g.Dispose()
        $stream = New-Object IO.MemoryStream
        $canvas.Save($stream, [Drawing.Imaging.ImageFormat]::Png)
        $canvas.Dispose()
        , @($size, $stream.ToArray())
    }
    $bitmap.Dispose()
    $ico = Join-Path $env:TEMP "processpond-$fish.ico"
    $w = New-Object IO.BinaryWriter ([IO.File]::Create($ico))
    $w.Write([uint16]0); $w.Write([uint16]1); $w.Write([uint16]$images.Count)
    $offset = 6 + 16 * $images.Count
    foreach ($i in $images) {
        $side = [byte]($i[0] % 256) # 256 is written as 0
        $w.Write($side); $w.Write($side); $w.Write([uint16]0); $w.Write([uint16]1); $w.Write([uint16]32)
        $w.Write([uint32]$i[1].Length); $w.Write([uint32]$offset)
        $offset += $i[1].Length
    }
    foreach ($i in $images) { $w.Write([byte[]]$i[1]) }
    $w.Close()
    $ico
}

$csc = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
$shared = '/nologo', '/target:winexe', '/platform:x64', '/optimize+', '/warn:4', '/codepage:65001',
    '/r:System.Windows.Forms.dll', '/r:System.Drawing.dll', '/r:System.Core.dll', '/r:Microsoft.CSharp.dll', '/r:System.Web.Extensions.dll'

function Compile([string]$name, [string]$ico, [string[]]$options) {
    & $csc $shared "/win32icon:$ico" "/out:$(Join-Path $dist $name)" $options
    if ($LASTEXITCODE) { throw "$name did not compile (see above). If the file is in use, close the program first." }
}

# Packs folders into a zip; paths inside need forward slashes.
function Pack([string]$zip, [Collections.IDictionary]$folders, [string]$skip) {
    if (Test-Path $zip) { Remove-Item $zip }
    $archive = [IO.Compression.ZipFile]::Open($zip, 'Create')
    foreach ($folder in $folders.Keys) {
        foreach ($file in Get-ChildItem $folder -Recurse -File) {
            $name = $folders[$folder] + $file.FullName.Substring($folder.Length + 1).Replace('\', '/')
            if ($skip -and $name -match $skip) { continue }
            [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive, $file.FullName, $name, 'Optimal')
        }
    }
    foreach ($name in 'LICENSE', 'NOTICE') {
        [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive, (Join-Path $root $name), "$name.txt", 'Optimal')
    }
    $archive.Dispose()
}
$wallpaper = Join-Path $root 'wallpaper'
$helper = Join-Path $root 'helper\src'
# Every language goes into both programs (en.js is only the pattern for new ones).
$shared += Get-ChildItem (Join-Path $wallpaper 'lang\*.js') -Exclude 'en.js' | ForEach-Object { "/res:$($_.FullName),lang/$($_.Name)" }

# The app is the pufferfish, the helper a small fish, so that they are easy to tell apart.
$appIcon = New-Icon 'fish_brown' 4, 4, 56
$helperIcon = New-Icon 'fish_green' 4, 5, 56
try {
    # --- the app
    if ($only -contains 'app') {
        & (Join-Path $PSScriptRoot 'get-webview2.ps1')
        $lib = Join-Path $root 'app\lib'
        $pages = Join-Path $env:TEMP 'processpond-pages.zip'
        Pack $pages ([ordered]@{ $wallpaper = ''; (Join-Path $root 'app\page') = 'app/'; $lib = 'licenses/' }) '^(LivelyInfo\.json|preview\.gif|thumbnail\.jpg)$|^lang/|^licenses/(?!WebView2-)'
        # Descriptions of Windows' own functions (for the song that plays now) are part of Windows.
        $net = Split-Path $csc
        $winmd = Join-Path $env:WINDIR 'System32\WinMetadata'
        try {
            Compile 'ProcessPond.exe' $appIcon (@(
                "/win32manifest:$(Join-Path $root 'app\src\app.manifest')"
                '/r:System.IO.Compression.dll'
                "/r:$net\System.Runtime.dll", "/r:$net\System.Runtime.InteropServices.WindowsRuntime.dll"
                "/r:$winmd\Windows.Foundation.winmd", "/r:$winmd\Windows.Media.winmd", "/r:$winmd\Windows.Storage.winmd"
                "/r:$lib\Microsoft.Web.WebView2.Core.dll"
                "/res:$lib\Microsoft.Web.WebView2.Core.dll,Microsoft.Web.WebView2.Core.dll"
                "/res:$lib\WebView2Loader.dll,WebView2Loader.dll"
                "/res:$pages,pages.zip"
                (Join-Path $root 'app\src\*.cs')
            ) + ('Audio', 'Classifier', 'Collector', 'Common', 'Games', 'Labels' | ForEach-Object { Join-Path $helper "$_.cs" }))
        }
        finally { Remove-Item $pages }
    }

    # --- the helper for Lively
    if ($only -contains 'helper') { Compile 'ProcessPondHelper.exe' $helperIcon (Join-Path $helper '*.cs') }
}
finally { Remove-Item $appIcon, $helperIcon }

# --- the wallpaper for Lively: LivelyInfo.json must be at the root of the zip
if ($only -contains 'lively') { Pack (Join-Path $dist 'ProcessPond-Lively.zip') @{ $wallpaper = '' } }

Get-ChildItem $dist | Select-Object Name, @{ n = 'KB'; e = { [math]::Round($_.Length / 1KB) } } | Format-Table -AutoSize
