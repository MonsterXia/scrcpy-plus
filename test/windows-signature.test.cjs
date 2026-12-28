// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { spawnSync } = require('node:child_process')

test('Windows signature gates reject missing, untrusted, catalog, untimestamped and foreign signatures', t => {
  // No certificate store, Windows SDK, installer or network is involved.
  const check = spawnSync('pwsh', ['-NoProfile', '-NonInteractive', '-Command', `
    $ErrorActionPreference = 'Stop'
    . ./script/lib/windows-signature.ps1
    $null = [scriptblock]::Create((Get-Content -Raw ./script/check-windows-install.ps1))
    $publisher = 'CN=Fixture, O=Example'
    $valid = @{
      Status = 'Valid'
      SignatureType = 'Authenticode'
      SignerCertificate = @{ Subject = $publisher; PrivateKey = 'never-export-this' }
      TimeStamperCertificate = @{ Subject = 'CN=Test TSA' }
    }
    $unsigned = @{ Status = 'NotSigned' }
    Assert-WindowsSignature $valid required $publisher
    Assert-WindowsSignature $unsigned unsigned ''
    function Expect-Rejection($signature, $mode, $subject) {
      try { Assert-WindowsSignature $signature $mode $subject } catch { return }
      throw 'Unexpected acceptance'
    }
    Expect-Rejection $unsigned required $publisher
    Expect-Rejection $valid required ''
    Expect-Rejection $valid required 'CN=Fixture'
    Expect-Rejection $valid unsigned ''
    Expect-Rejection $valid typo $publisher
    foreach ($change in @(@{ Status = 'HashMismatch' }, @{ Status = 'NotTrusted' },
      @{ Status = 'UnknownError' }, @{ SignatureType = 'Catalog' },
      @{ SignerCertificate = $null }, @{ TimeStamperCertificate = $null })) {
      $bad = $valid.Clone()
      foreach ($key in $change.Keys) { $bad[$key] = $change[$key] }
      Expect-Rejection $bad required $publisher
      Expect-Rejection $bad unsigned ''
    }
    function Get-AuthenticodeSignature { $valid }
    function Get-Item { @{ VersionInfo = @{ ProductMajorPart = 1; ProductMinorPart = 2; ProductBuildPart = 3; ProductVersion = '1.2.3' } } }
    function Get-FileHash { @{ Hash = 'A' * 64 } }
    function Get-ChildItem { @{ FullName = { $global:LASTEXITCODE = $verifyExit } } }
    \${env:ProgramFiles(x86)} = (Get-Location).Path
    $verifyExit = 0
    $entry = Get-VerifiedWindowsArtifact example.exe required $publisher 1.2.3
    if (!$entry.timestamped -or $entry.signer -cne $publisher -or $entry.sha256 -cne ('a' * 64)) { throw 'Invalid receipt' }
    if (($entry | ConvertTo-Json) -match 'never-export-this') { throw 'Unexpected field in receipt' }
    foreach ($case in @(@{ code = 0; version = '2.0.0' }, @{ code = 2; version = '1.2.3' })) {
      $verifyExit = $case.code
      try { Get-VerifiedWindowsArtifact example.exe required $publisher $case.version } catch { continue }
      throw 'Accepted version mismatch or SignTool warning'
    }
    Write-Output 'Passed signature fixtures'
  `], { encoding: 'utf8' })
  if (check.error?.code === 'ENOENT') return t.skip('PowerShell 7 required')
  assert.equal(check.status, 0, check.stderr)
  assert.match(check.stdout, /Passed signature fixtures/)
})
