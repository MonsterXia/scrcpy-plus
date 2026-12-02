$ErrorActionPreference = 'Stop'

# NSIS may replace an existing installation with the same app ID. Only install
# on the disposable GitHub-hosted runner, never on a developer's workstation.
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or $env:RUNNER_OS -ne 'Windows') {
  throw 'Installation smoke checks require a disposable GitHub-hosted Windows runner'
}

$pkg = Get-Content package.json -Raw | ConvertFrom-Json
$installer = (Resolve-Path "release/$($pkg.version)/$($pkg.productName)-$($pkg.version)-win-x64.exe").Path
$installDir = Join-Path $env:RUNNER_TEMP ('Scrcpy Harmony Installed ' + [guid]::NewGuid())
$executable = Join-Path $installDir "$($pkg.productName).exe"
function Install-AtTestPath([string]$package) {
  $installerProcess = Start-Process -FilePath $package -ArgumentList "/S /currentuser /D=$installDir" -WindowStyle Hidden -PassThru
  if (!$installerProcess.WaitForExit(120000)) {
    Stop-Process -Id $installerProcess.Id -Force
    throw 'NSIS installation timed out'
  }
  if ($installerProcess.ExitCode -ne 0) {
    throw "NSIS installation failed: $($installerProcess.ExitCode)"
  }
}
if ($env:SCRCPY_PLUS_UPGRADE_BASELINE) {
  Install-AtTestPath $env:SCRCPY_PLUS_UPGRADE_BASELINE
  if (!(Test-Path -LiteralPath (Join-Path $installDir 'resources/airplay/plus_airplay.node') -PathType Leaf)) {
    throw 'Verified dev.5 receiver missing before upgrade'
  }
}
Install-AtTestPath $installer
if (!(Test-Path -LiteralPath $executable -PathType Leaf)) {
  throw "Installed executable is missing: $executable"
}
if ((Get-Item -LiteralPath $executable).VersionInfo.CompanyName -ne $pkg.author) {
  throw 'Installed executable CompanyName does not match the application author'
}

try {
  node --test test/release-pack.test.cjs
  if ($LASTEXITCODE -ne 0) { throw 'Installer preflight regression failed' }
  & ./build/ios-provisioning/venv/Scripts/python.exe script/inventory-ios-helper.py (Join-Path $installDir 'resources/ios-provisioning') $installer developer_disk_image ioregistry ipsw_parser opack2 pmd_net_addr pmd_net_proto pmd_pytcp pycrashreport pygnuutils pyiosbackup pymobiledevice3 pytun_pmd3 remotezip2 av
  if ($LASTEXITCODE -ne 0) { throw 'Cannot inventory installed helper' }
  node script/check-android-usb-package.mjs (Join-Path $installDir 'resources') win32-x64 $installer
  if ($LASTEXITCODE -ne 0) { throw 'Installed Android USB package check failed' }
  if ($env:SCRCPY_PLUS_UPGRADE_BASELINE) {
    $inventory = Join-Path $env:RUNNER_TEMP 'ios-media-after-upgrade.tsv'
    & ./build/ios-provisioning/venv/Scripts/python.exe script/audit-windows-ios-media.py $installDir $inventory --expect-no-pyav
    if ($LASTEXITCODE -ne 0) { throw 'Installed iOS media audit failed after upgrade' }
  }
  if ($env:SCRCPY_PLUS_FONT_EVIDENCE) {
    foreach ($scale in @('1', '1.25', '1.5')) {
      node script/smoke-app.mjs $executable $scale
      if ($LASTEXITCODE -ne 0) { throw "Installed Chinese UI check failed at scale $scale" }
    }
  } else {
    node script/smoke-app.mjs $executable
    if ($LASTEXITCODE -ne 0) { throw 'Installed application startup check failed' }
  }
} finally {
  # HDC can outlive the UI; the runner is isolated and has no user's devices.
  $hdc = Join-Path $installDir 'resources/hdc/hdc.exe'
  if (Test-Path -LiteralPath $hdc) { & $hdc kill }
}
