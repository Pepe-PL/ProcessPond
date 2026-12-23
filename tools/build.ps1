# Builds everything people need to download, into dist\:
#   ProcessPondHelper.exe   the helper (helper\src), compiled with the C# compiler built into Windows
#   ProcessPond.zip         the wallpaper for Lively
#
# Usage:  powershell -ExecutionPolicy Bypass -File tools\build.ps1
# Nothing to install. Close the helper first (fish icon by the clock > Exit), or its file is locked.
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot
$dist = Join-Path $root 'dist'
New-Item -ItemType Directory -Force $dist | Out-Null
Add-Type -AssemblyName System.Drawing, System.IO.Compression, System.IO.Compression.FileSystem

# --- icon: the pufferfish from the Kenney pack (it fills a small square best), as PNG images inside an .ico
$bitmap = [Drawing.Bitmap]::FromFile((Join-Path $root 'assets\kenney_fish-pack\PNG\Double\fish_brown.png'))
$images = foreach ($size in 16, 24, 32, 48, 256) {
    $canvas = New-Object Drawing.Bitmap $size, $size
    $g = [Drawing.Graphics]::FromImage($canvas)
    $g.InterpolationMode = 'HighQualityBicubic'
    $g.PixelOffsetMode = 'HighQuality'
    # The fish fills about 5..59 of the 64-unit cell; crop the empty margin.
    $k = $bitmap.Width / 64
    $g.DrawImage($bitmap, (New-Object Drawing.Rectangle 0, 0, $size, $size), [single](4 * $k), [single](4 * $k), [single](56 * $k), [single](56 * $k), 'Pixel')
    $g.Dispose()
    $stream = New-Object IO.MemoryStream
    $canvas.Save($stream, [Drawing.Imaging.ImageFormat]::Png)
    $canvas.Dispose()
    , @($size, $stream.ToArray())
}
$bitmap.Dispose()
$ico = Join-Path $env:TEMP 'processpond.ico'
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

# --- helper
$exe = Join-Path $dist 'ProcessPondHelper.exe'
$csc = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
& $csc /nologo /target:winexe /platform:x64 /optimize+ /warn:4 /codepage:65001 "/win32icon:$ico" "/out:$exe" `
    /r:System.Windows.Forms.dll /r:System.Drawing.dll /r:System.Core.dll /r:Microsoft.CSharp.dll (Join-Path $root 'helper\src\*.cs')
$failed = $LASTEXITCODE
Remove-Item $ico
if ($failed) { throw 'The helper did not compile (see above). If the file is in use, close the helper first.' }

# --- wallpaper: LivelyInfo.json must be at the root of the zip, paths need forward slashes
$zip = Join-Path $dist 'ProcessPond.zip'
if (Test-Path $zip) { Remove-Item $zip }
$source = Join-Path $root 'wallpaper'
$archive = [IO.Compression.ZipFile]::Open($zip, 'Create')
foreach ($file in Get-ChildItem $source -Recurse -File) {
    $name = $file.FullName.Substring($source.Length + 1).Replace('\', '/')
    [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive, $file.FullName, $name, 'Optimal')
}
[void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive, (Join-Path $root 'LICENSE'), 'LICENSE.txt', 'Optimal')
$archive.Dispose()

Get-ChildItem $dist | Select-Object Name, @{ n = 'KB'; e = { [math]::Round($_.Length / 1KB) } } | Format-Table -AutoSize
