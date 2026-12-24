# Downloads the WebView2 library (Microsoft, BSD license) that the app is built with, into app\lib.
# One fixed version, checked against its SHA-256, so every build uses exactly the same files.
# tools\build.ps1 runs this by itself when the files are missing.
$ErrorActionPreference = 'Stop'
$version = '1.0.4443.33'
$sha256 = 'A570CB0767DB31C525040C4F889AA32CEDBD71FF92D5FC2E0E98B85F9530D44B'
$lib = Join-Path (Split-Path $PSScriptRoot) 'app\lib'
$files = @{
    'lib/net462/Microsoft.Web.WebView2.Core.dll'    = 'Microsoft.Web.WebView2.Core.dll'
    'runtimes/win-x64/native/WebView2Loader.dll'    = 'WebView2Loader.dll'
    'LICENSE.txt'                                   = 'WebView2-LICENSE.txt'
    'NOTICE.txt'                                    = 'WebView2-NOTICE.txt'
}
$stamp = Join-Path $lib 'version.txt'
if ((Test-Path $stamp) -and (Get-Content $stamp) -eq $version) { return }

Add-Type -AssemblyName System.IO.Compression, System.IO.Compression.FileSystem
[Net.ServicePointManager]::SecurityProtocol = 'Tls12'
$package = Join-Path $env:TEMP "webview2-$version.nupkg"
Write-Host "Downloading WebView2 $version from nuget.org..."
(New-Object Net.WebClient).DownloadFile("https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/$version/microsoft.web.webview2.$version.nupkg", $package)
try {
    if ((Get-FileHash $package -Algorithm SHA256).Hash -ne $sha256) { throw 'The downloaded WebView2 package is not the expected one (wrong SHA-256).' }
    New-Item -ItemType Directory -Force $lib | Out-Null
    $zip = [IO.Compression.ZipFile]::OpenRead($package)
    try {
        foreach ($name in $files.Keys) {
            [IO.Compression.ZipFileExtensions]::ExtractToFile($zip.GetEntry($name), (Join-Path $lib $files[$name]), $true)
        }
    }
    finally { $zip.Dispose() }
    Set-Content $stamp $version
}
finally { Remove-Item $package }
