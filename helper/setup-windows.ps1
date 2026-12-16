$ErrorActionPreference = 'Stop'
$helperDirectory = $PSScriptRoot
$portableDirectory = Join-Path $helperDirectory '.tools\node'
$portableNode = Join-Path $portableDirectory 'node.exe'
$nodeCommand = Get-Command node.exe -ErrorAction SilentlyContinue
$nodePath = if (Test-Path -LiteralPath $portableNode) { $portableNode } elseif ($nodeCommand) { $nodeCommand.Source } else { $null }
if ($nodePath) {
    $major = [int](& $nodePath -p 'process.versions.node.split(".")[0]')
    if ($major -lt 22) { $nodePath = $null }
}
if (-not $nodePath) {
    if (-not [Environment]::Is64BitOperatingSystem) { throw 'A 64-bit Windows installation is required.' }
    New-Item -ItemType Directory -Path $portableDirectory -Force | Out-Null
    $releases = Invoke-RestMethod -Uri 'https://nodejs.org/dist/index.json'
    $release = $releases | Where-Object { $_.version -match '^v22\.' -and $_.files -contains 'win-x64-zip' } | Select-Object -First 1
    if (-not $release) { throw 'Could not find the supported Node.js release.' }
    $filename = 'node-' + $release.version + '-win-x64.zip'
    $baseUrl = 'https://nodejs.org/dist/' + $release.version + '/'
    $checksumText = (Invoke-WebRequest -UseBasicParsing -Uri ($baseUrl + 'SHASUMS256.txt')).Content
    $expected = (($checksumText -split "`n" | Where-Object { $_.Trim().EndsWith('  ' + $filename) }) -split '\s+')[0]
    if ($expected -notmatch '^[a-fA-F0-9]{64}$') { throw 'Could not verify the Node.js checksum.' }
    $archivePath = Join-Path $portableDirectory 'node.zip'
    Write-Host 'Downloading portable Node.js (no administrator access or PATH changes)...'
    Invoke-WebRequest -UseBasicParsing -Uri ($baseUrl + $filename) -OutFile $archivePath
    if ((Get-FileHash -LiteralPath $archivePath -Algorithm SHA256).Hash.ToLowerInvariant() -ne $expected.ToLowerInvariant()) { throw 'Node.js checksum mismatch.' }
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $archive = [System.IO.Compression.ZipFile]::OpenRead($archivePath)
    try {
        $entry = @($archive.Entries | Where-Object { $_.FullName -match '^node-v[\d.]+-win-x64/node.exe$' })
        if ($entry.Count -ne 1) { throw 'Unexpected Node.js archive layout.' }
        [System.IO.Compression.ZipFileExtensions]::ExtractToFile($entry[0], $portableNode, $true)
        $license = @($archive.Entries | Where-Object { $_.FullName -match '/LICENSE$' }) | Select-Object -First 1
        if ($license) { [System.IO.Compression.ZipFileExtensions]::ExtractToFile($license, (Join-Path $portableDirectory 'LICENSE'), $true) }
    } finally { $archive.Dispose() }
    Remove-Item -LiteralPath $archivePath
    $nodePath = $portableNode
}
& $nodePath (Join-Path $helperDirectory 'setup.mjs')
if ($LASTEXITCODE -ne 0) { throw 'Helper setup failed. Read the error above and run Setup again.' }
