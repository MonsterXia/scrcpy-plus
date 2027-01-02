$ErrorActionPreference = 'Stop'

# NSIS may replace an existing installation with the same app ID. Only install
# on the disposable GitHub-hosted runner, never on a developer's workstation.
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or $env:RUNNER_OS -ne 'Windows') {
  throw 'Installation smoke checks require a disposable GitHub-hosted Windows runner'
}

$pkg = Get-Content package.json -Raw | ConvertFrom-Json
$installer = (Resolve-Path "release/$($pkg.version)/$($pkg.productName)-$($pkg.version)-win-x64.exe").Path
. "$PSScriptRoot/lib/windows-signature.ps1"
$signing = $env:WINDOWS_SIGNING ?? 'unsigned'
if ($env:GITHUB_JOB -eq 'windows-signed-release' -and $signing -cne 'required') {
  throw 'The Windows signing job cannot accept unsigned artifacts'
}
$receipt = Get-VerifiedWindowsArtifact $installer $signing $env:WINDOWS_PUBLISHER $pkg.version
if ($receipt.productVersion -cne $pkg.version) { throw 'NSIS installer version mismatch' }
$unpacked = Join-Path (Split-Path $installer) "win-unpacked/$($pkg.productName).exe"
$receipt.application = Get-VerifiedWindowsArtifact $unpacked $signing $env:WINDOWS_PUBLISHER $pkg.version
Write-Host "Windows signing: $signing. Installer and application: $($receipt.authenticodeStatus)"
$installDir = Join-Path $env:RUNNER_TEMP ('Scrcpy Harmony Installed ' + [guid]::NewGuid())
$executable = Join-Path $installDir "$($pkg.productName).exe"
function Install-AtTestPath([string]$package, [string]$mode = 'currentuser', [string]$options = '') {
  Write-Host "Installing $(Split-Path -Leaf $package) /$mode $options"
  $installerProcess = Start-Process -FilePath $package -ArgumentList "/S /$mode $options /D=$installDir" -WindowStyle Hidden -PassThru
  if (!$installerProcess.WaitForExit(120000)) {
    Stop-Process -Id $installerProcess.Id -Force
    throw 'NSIS installation timed out'
  }
  if ($installerProcess.ExitCode -ne 0) {
    throw "NSIS installation failed: $($installerProcess.ExitCode) (/$mode $options)"
  }
  # Do not compare the historical upgrade baseline against current resource pins.
  if ($package -eq $installer) {
    $installed = Get-VerifiedWindowsArtifact $executable $signing $env:WINDOWS_PUBLISHER $pkg.version
    if ($installed.sha256 -cne $receipt.application.sha256) { throw 'Installed application hash mismatch' }
    $uninstaller = Join-Path $installDir "Uninstall $($pkg.productName).exe"
    $receipt.uninstaller = Get-VerifiedWindowsArtifact $uninstaller $signing $env:WINDOWS_PUBLISHER $pkg.version
    # Check on fresh installation, after an upgrade, and in both installation modes.
    foreach ($name in @('d3dcompiler_47.dll', 'StdUtils.dll')) {
      $localCopies = @(Get-ChildItem -LiteralPath $installDir -Filter $name -Recurse -Force)
      if ($localCopies.Count) { throw "Unexpected installed or retained file: $($localCopies.FullName)" }
    }
    node script/check-desktop-notices.mjs (Join-Path $installDir 'resources') win32-x64
    if ($LASTEXITCODE -ne 0) { throw 'Installed desktop ASAR and notices check failed' }
    node script/audit-harmony-native.mjs (Join-Path $installDir 'resources') win32-x64
    if ($LASTEXITCODE -ne 0) { throw 'Installed Harmony resources differ from the reviewed inputs' }
    node script/check-host-libusb.mjs (Join-Path $installDir 'resources/hdc')
    if ($LASTEXITCODE -ne 0) { throw 'Installed HDC and libusb check failed' }
  }
}
function Assert-InstalledUsbStream {
  $iosDevice = Join-Path $installDir 'resources/ios-provisioning/device/ios-device.exe'
  $check = Start-Process -FilePath $iosDevice -ArgumentList '--check-usb-stream' -NoNewWindow -PassThru
  if (!$check.WaitForExit(60000)) {
    Stop-Process -Id $check.Id -Force
    throw 'Installed iOS USB stream check timed out'
  }
  if ($check.ExitCode -ne 0) {
    throw "Installed iOS USB stream check failed: $($check.ExitCode)"
  }
}
if ($env:SCRCPY_PLUS_UPGRADE_BASELINE) {
  Install-AtTestPath $env:SCRCPY_PLUS_UPGRADE_BASELINE
  if (!(Test-Path -LiteralPath (Join-Path $installDir 'd3dcompiler_47.dll') -PathType Leaf)) {
    throw 'Expected the historical dev.5 application-local D3DCompiler before upgrade'
  }
  if (!(Test-Path -LiteralPath (Join-Path $installDir 'resources/airplay/plus_airplay.node') -PathType Leaf)) {
    throw 'Verified dev.5 receiver missing before upgrade'
  }
  Install-AtTestPath $installer 'currentuser' '--updated'
} else {
  Install-AtTestPath $installer
}
if (!(Test-Path -LiteralPath $executable -PathType Leaf)) {
  throw "Installed executable is missing: $executable"
}
if ((Get-Item -LiteralPath $executable).VersionInfo.CompanyName -ne $pkg.author) {
  throw 'Installed executable CompanyName does not match the application author'
}

try {
  Assert-InstalledUsbStream
  & ./build/ios-provisioning/venv/Scripts/python.exe -IB script/inventory-ios-helper.py --fail-on-drift --fail-on-blockers (Join-Path $installDir 'resources/ios-provisioning') $installer
  if ($LASTEXITCODE -ne 0) { throw 'Installed iOS helper inventory failed' }
  node script/check-android-usb-package.mjs (Join-Path $installDir 'resources') win32-x64 $installer
  if ($LASTEXITCODE -ne 0) { throw 'Installed Android USB package check failed' }
  node script/check-ui-package.mjs (Join-Path $installDir 'resources')
  if ($LASTEXITCODE -ne 0) { throw 'Installed UI asset check failed' }
  if ($env:IOS_SIGN_RELEASE_DIR) {
    & $env:IOS_PYTHON script/ios-sign/kit.py seal $env:IOS_SIGN_RELEASE_DIR (Join-Path $installDir 'resources/ios-provisioning') $installer
    if ($LASTEXITCODE -ne 0) { throw 'Installed signing helper differs from its source kit' }
  }
  if ($env:SCRCPY_PLUS_CHECK_USB_RELINK -eq '1') {
    node script/check-android-usb-relink.cjs (Join-Path $installDir 'resources') $executable
    if ($LASTEXITCODE -ne 0) { throw 'Installed Android USB relink check failed' }
  }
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
  if (!(Test-Path -LiteralPath $hdc -PathType Leaf)) { throw 'Installed HDC is missing' }
  & $hdc kill
  if ($LASTEXITCODE -ne 0) { throw "Installed HDC cleanup failed: $LASTEXITCODE" }
}

$extractorHash = (Get-Content -Raw -LiteralPath "$installer.nsis7z.sha256").Trim()
if ($extractorHash -cnotmatch '^[0-9a-f]{64}$') { throw 'Invalid rebuilt extractor receipt' }
python script/check-nsis-package.py $installer --installed $installDir --nsis7z-sha256 $extractorHash
if ($LASTEXITCODE -ne 0) { throw 'NSIS plug-in, stub or installed notice check failed' }

function Get-TestShortcuts([string]$mode) {
  $folders = if ($mode -eq 'allusers') { 'CommonPrograms', 'CommonDesktopDirectory' } else { 'Programs', 'DesktopDirectory' }
  foreach ($folder in $folders) {
    Join-Path ([Environment]::GetFolderPath($folder)) "$($pkg.productName).lnk"
  }
}
function Assert-Shortcut([string]$link) {
  if (!(Test-Path -LiteralPath $link -PathType Leaf)) { throw "Missing shortcut: $link" }
  $shortcut = (New-Object -ComObject WScript.Shell).CreateShortcut($link)
  if ($shortcut.TargetPath -ne $executable -or $shortcut.Arguments -ne '') { throw "Unexpected target or arguments in $link" }
  if ($shortcut.Description -cne $pkg.description -or $shortcut.IconLocation -ne "$executable,0") {
    throw "Incorrect description or icon in $link"
  }
  $folder = (New-Object -ComObject Shell.Application).Namespace((Split-Path -Parent $link))
  $item = $folder.ParseName((Split-Path -Leaf $link))
  $id = $item.ExtendedProperty('System.AppUserModel.ID')
  if ($id -cne $pkg.appId) { throw "Incorrect AppUserModelID '$id' in $link" }
  Write-Host "Verified $link -> $executable ($id)"
}
function Uninstall-FromTestPath([string]$mode) {
  # Wait for the child that performs the removal from TEMP as well.
  $uninstaller = Join-Path $installDir "Uninstall $($pkg.productName).exe"
  $process = Start-Process -FilePath $uninstaller -ArgumentList "/S /$mode" -PassThru -Wait
  if ($process.ExitCode -ne 0) { throw "Silent uninstall failed: $($process.ExitCode)" }
  foreach ($file in (@($executable, $uninstaller, (Join-Path $installDir 'licenses/nsis'), $installDir) + @(Get-TestShortcuts $mode))) {
    if (Test-Path -LiteralPath $file) { throw "Uninstall left $file" }
  }
  Write-Host "Silent $mode uninstall removed the installation directory and shortcuts"
}

$userLinks = @(Get-TestShortcuts 'currentuser')
foreach ($link in $userLinks) { Assert-Shortcut $link }
# An automatic update must respect a desktop shortcut removed by the user.
Remove-Item -LiteralPath $userLinks[1]
Install-AtTestPath $installer 'currentuser' '--updated'
Assert-InstalledUsbStream
Assert-Shortcut $userLinks[0]
if (Test-Path -LiteralPath $userLinks[1]) { throw 'Update recreated the deleted desktop shortcut' }
$marker = 'scrcpy-nsis-' + [guid]::NewGuid()
node script/check-nsis-jump-list.cjs seed $executable $marker
if ($LASTEXITCODE -ne 0) { throw 'Could not verify seeded Jump List' }
Uninstall-FromTestPath 'currentuser'
node script/check-nsis-jump-list.cjs removed $executable $marker
if ($LASTEXITCODE -ne 0) { throw 'Uninstall left the seeded Jump List' }

Install-AtTestPath $installer 'allusers'
Assert-InstalledUsbStream
foreach ($link in (Get-TestShortcuts 'allusers')) { Assert-Shortcut $link }
foreach ($link in $userLinks) {
  if (Test-Path -LiteralPath $link) { throw "Per-machine install wrote per-user shortcut $link" }
}
Uninstall-FromTestPath 'allusers'

$receipt.sourceCommit = $env:GITHUB_SHA
$receipt.runUrl = "https://github.com/$env:GITHUB_REPOSITORY/actions/runs/$env:GITHUB_RUN_ID"
$receipt.installer = Split-Path $installer -Leaf
$receipt.version = $pkg.version
$receipt.signing = $signing
$receipt.nsis7zSha256 = $extractorHash
$receipt.installationAndStartup = 'passed'
$receipt | ConvertTo-Json | Set-Content -Encoding utf8 (Join-Path (Split-Path $installer) 'verification-win-x64.json')
