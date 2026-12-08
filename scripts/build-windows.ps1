param([string]$PostgresBin = 'C:/Program Files/PostgreSQL/19/bin')
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
Set-Location -LiteralPath $root
$temp = [IO.Path]::GetFullPath([IO.Path]::GetTempPath())
$stage = [IO.Path]::GetFullPath((Join-Path $temp ('dm-studio-build-' + [guid]::NewGuid().ToString('N'))))
if (!$stage.StartsWith($temp, [StringComparison]::OrdinalIgnoreCase) -or (Split-Path $stage -Leaf) -notlike 'dm-studio-build-*') {
    throw 'Invalid staging path.'
}
$releaseDir = Join-Path $root 'release'

function Check-Exit([string]$step) {
    if ($LASTEXITCODE -ne 0) { throw "$step failed with exit code $LASTEXITCODE." }
}

try {
    $payload = Join-Path $stage 'payload'
    New-Item -ItemType Directory -Path $payload, $releaseDir -Force | Out-Null
    npm.cmd run build
    Check-Exit 'Production build'
    Copy-Item -LiteralPath @('dist','server','shared','package.json','package-lock.json') -Destination $payload -Recurse
    New-Item -ItemType Directory -Path (Join-Path $payload 'scripts') | Out-Null
    Copy-Item -LiteralPath 'scripts/database.mjs' -Destination (Join-Path $payload 'scripts')
    npm.cmd ci --prefix $payload --omit=dev --ignore-scripts --no-audit --no-fund
    Check-Exit 'Production dependency install'

    $node = (Get-Command node.exe).Source
    Copy-Item -LiteralPath $node -Destination $payload
    Push-Location -LiteralPath $payload
    try {
        & (Join-Path $payload 'node.exe') --input-type=module -e "import sharp from 'sharp'; await sharp({ create: { width: 2, height: 2, channels: 3, background: 'black' } }).webp().toBuffer();"
        Check-Exit 'Packaged gallery image renderer'
    } finally { Pop-Location }
    $nodeVersion = & $node --version
    curl.exe -fsSL --retry 2 "https://raw.githubusercontent.com/nodejs/node/$nodeVersion/LICENSE" -o (Join-Path $payload 'node-license.txt')
    Check-Exit 'Fetch Node license'

    $pgRoot = Split-Path (Resolve-Path -LiteralPath $PostgresBin) -Parent
    $pgDest = Join-Path $payload 'postgres'
    New-Item -ItemType Directory -Path $pgDest | Out-Null
    foreach ($name in @('bin','lib','share','server_license.txt','commandlinetools_3rd_party_licenses.txt')) {
        Copy-Item -LiteralPath (Join-Path $pgRoot $name) -Destination $pgDest -Recurse
    }
    $zip = Join-Path $stage 'studio.zip'
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    [IO.Compression.ZipFile]::CreateFromDirectory($payload, $zip)
    $compiler = Join-Path $env:WINDIR 'Microsoft.NET/Framework64/v4.0.30319/csc.exe'
    $stagedExe = Join-Path $stage 'Hashtag-Property-Studio.exe'
    $icon = Join-Path $root 'public/brand/hashtag-studio.ico'
    & $compiler /nologo /platform:x64 /optimize+ /target:exe "/out:$stagedExe" "/win32icon:$icon" "/resource:$zip,studio-payload.zip" /reference:System.IO.Compression.dll /reference:System.IO.Compression.FileSystem.dll (Join-Path $PSScriptRoot 'studio-launcher.cs')
    Check-Exit 'Windows launcher compilation'
    $exe = Join-Path $releaseDir 'Hashtag-Property-Studio.exe'
    Copy-Item -LiteralPath $stagedExe -Destination $exe -Force
    Get-Item -LiteralPath $exe
} finally {
    if (Test-Path -LiteralPath $stage) { Remove-Item -LiteralPath $stage -Recurse -Force }
}
