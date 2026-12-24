$ErrorActionPreference = 'Stop'
$version = 'v1.19.35'
$asset = "mihomo-windows-amd64-v1-$version.zip"
$expected = '41c6bb95874d4975a4438e7afbebbb148cfc3167bf81d421a7243ceb9a338962'
$dir = Join-Path $PSScriptRoot '..\core'
[void][IO.Directory]::CreateDirectory($dir)
$zip = Join-Path $dir $asset
if (!(Test-Path -LiteralPath $zip) -or (Get-FileHash -LiteralPath $zip).Hash -ne $expected) {
    $ProgressPreference = 'SilentlyContinue'
    Invoke-WebRequest -UseBasicParsing "https://github.com/MetaCubeX/mihomo/releases/download/$version/$asset" -OutFile $zip -TimeoutSec 150
}
if ((Get-FileHash -LiteralPath $zip).Hash -ne $expected) { throw 'Mihomo archive checksum mismatch' }
Add-Type -AssemblyName System.IO.Compression.FileSystem
$archive = [IO.Compression.ZipFile]::OpenRead($zip)
try {
    $exe = @($archive.Entries | Where-Object { $_.Name -like 'mihomo*.exe' })
    if ($exe.Count -ne 1) { throw 'Unexpected Mihomo archive contents' }
    $dest = Join-Path $dir 'mihomo.exe'
    [IO.Compression.ZipFileExtensions]::ExtractToFile($exe[0], $dest, $true)
    Get-FileHash -LiteralPath $dest | Format-List Hash
} finally { $archive.Dispose() }
if (!(Test-Path (Join-Path $dir 'LICENSE'))) {
    Invoke-WebRequest -UseBasicParsing "https://raw.githubusercontent.com/MetaCubeX/mihomo/$version/LICENSE" -OutFile (Join-Path $dir 'LICENSE') -TimeoutSec 40
}
