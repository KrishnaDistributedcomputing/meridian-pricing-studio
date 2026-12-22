[CmdletBinding()]
param([switch] $Live)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
Push-Location $PSScriptRoot
try {
    $msbuild = (Get-Command MSBuild.exe -ErrorAction Stop).Source
    & $msbuild Meridian.csproj /restore /t:Rebuild /p:Configuration=Release /p:DeployExtension=false /nologo /v:minimal
    if ($LASTEXITCODE) { throw 'The VSIX project failed to build.' }

    $compiler = Join-Path (Split-Path $msbuild) 'Roslyn\csc.exe'
    if (!(Test-Path $compiler)) {
        $compiler = Join-Path (Split-Path (Split-Path $msbuild)) 'Roslyn\csc.exe'
    }
    & $compiler /nologo /langversion:7.3 /target:exe /out:obj\ClientTests.exe /r:System.Net.Http.dll /r:System.Web.Extensions.dll MeridianClient.cs Tests\ClientTests.cs
    if ($LASTEXITCODE) { throw 'Client tests failed to compile.' }
    & .\obj\ClientTests.exe
    if ($LASTEXITCODE) { throw 'Offline contract tests failed.' }
    & powershell.exe -NoProfile -NonInteractive -STA -File .\Tests\WindowTests.ps1
    if ($LASTEXITCODE) { throw 'The planner window test failed.' }
    if ($Live) {
        & .\obj\ClientTests.exe --live
        if ($LASTEXITCODE) { throw 'The public MCP production check failed.' }
    }

    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $vsix = Get-Item .\bin\Release\Meridian.vsix
    $archive = [System.IO.Compression.ZipFile]::OpenRead($vsix.FullName)
    try {
        foreach ($name in @('extension.vsixmanifest','Meridian.pkgdef','Meridian.dll','[Content_Types].xml')) {
            $entry = $archive.GetEntry($name)
            if (!$entry -or !$entry.Length) { throw "Missing required VSIX entry $name" }
        }
        $reader = [System.IO.StreamReader]::new($archive.GetEntry('extension.vsixmanifest').Open())
        try { [xml]$manifest = $reader.ReadToEnd() } finally { $reader.Dispose() }
        if ($manifest.PackageManifest.Metadata.Identity.Id -ne "Meridian.AzurePlanner") { throw "Unexpected VSIX identity" }
        if (!$manifest.SelectSingleNode("//*[local-name()='Asset'][@Type='Microsoft.VisualStudio.VsPackage']")) { throw "VSPackage registration missing" }
        Write-Host "VSIX integrity checks passed." $vsix.Length "bytes"
    } finally { $archive.Dispose() }
    Get-FileHash $vsix.FullName -Algorithm SHA256 | Format-List
} finally {
    Pop-Location
}
