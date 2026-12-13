# SPDX-License-Identifier: MIT
# No install actions. Use the locked NSIS tool and x86-unicode resources.
param(
    [Parameter(Mandatory)][string]$Makensis,
    [Parameter(Mandatory)][string]$PluginDirectory,
    [switch]$Desktop
)
$ErrorActionPreference = 'Stop'
$headers = (Resolve-Path "$PSScriptRoot/../node_modules/app-builder-lib/templates/nsis/include").Path
$plugin = (Resolve-Path -LiteralPath $PluginDirectory).Path
$work = Join-Path ([IO.Path]::GetTempPath()) ("Scrcpy probe " + [guid]::NewGuid().ToString('N'))
$probe = Join-Path $work 'helper probe.exe'
$marker = Join-Path $work 'child.ok'

function Invoke-HelperProbe([string]$Arguments) {
    $process = Start-Process -FilePath $probe -WindowStyle Hidden -ArgumentList $Arguments -PassThru
    if (-not $process.WaitForExit(15000)) { throw "Timeout for $Arguments" }
    if ($process.ExitCode -ne 0) { throw "Probe $Arguments returned $($process.ExitCode)" }
    Write-Output "Passed $Arguments"
}

New-Item -ItemType Directory -Path $work | Out-Null
try {
    & $Makensis /V2 "/DOUT=$probe" "/DPLUGIN=$plugin" "/DHEADER=$headers\StdUtils.nsh" `
        "/DHEADERS=$headers" "/DHELPERS=$PSScriptRoot\nsis\installer-helpers.nsh" "$PSScriptRoot\nsis\stdutils-probe.nsi"
    if ($LASTEXITCODE -ne 0) { throw "makensis returned $LASTEXITCODE" }
    Invoke-HelperProbe '--updated /currentuser /D=C:\Path With Spaces'
    Invoke-HelperProbe '/S /allusers  /D=C:\Fixture App With Spaces'
    Invoke-HelperProbe '--probe-edge --UpDaTeD=1 /CurrentUser --allusers-extra "--prefix=/allusers" /D=C:\Path --delete-app-data'
    Invoke-HelperProbe '--probe-edge --updated /currentuser _?=C:\Path --delete-app-data'
    Invoke-HelperProbe '--probe-flags /allusers --keep-shortcuts --no-desktop-shortcut --delete-app-data --force-run'
    if ($Desktop) {
        foreach ($mode in @('--probe-launch', '--probe-desktop')) {
            Invoke-HelperProbe $mode
            for ($i = 0; $i -lt 100 -and -not (Test-Path -LiteralPath $marker); $i++) {
                Start-Sleep -Milliseconds 100
            }
            if ((Get-Content -LiteralPath $marker -Raw) -ne 'updated') { throw 'Unexpected child arguments' }
            Remove-Item -LiteralPath $marker
            Write-Output "$mode opened the probe with --updated"
        }
    }
} finally {
    foreach ($file in @($marker, (Join-Path $work 'child.tmp'), $probe)) {
        # The child can still be exiting after publishing the marker.
        for ($i = 0; Test-Path -LiteralPath $file; $i++) {
            try { Remove-Item -LiteralPath $file -Force; break }
            catch {
                if ($i -ge 50) { throw }
                Start-Sleep -Milliseconds 100
            }
        }
    }
    [IO.Directory]::Delete($work)
}
