# SPDX-License-Identifier: MIT
function Assert-WindowsSignature($Signature, [string]$Mode, [string]$Publisher) {
  if ($Mode -ceq 'unsigned') {
    if ($Signature.Status -ne 'NotSigned' -or $Signature.SignerCertificate -or $Signature.TimeStamperCertificate) {
      throw 'Expected an unsigned Windows artifact'
    }
    return
  }
  if ($Mode -cne 'required') { throw 'Invalid Windows signing mode' }
  if ($Signature.Status -ne 'Valid' -or $Signature.SignatureType -ne 'Authenticode') {
    throw 'A valid embedded Authenticode signature is required'
  }
  if ([string]::IsNullOrWhiteSpace($Publisher) -or $Signature.SignerCertificate.Subject -cne $Publisher) {
    throw 'Unexpected Windows publisher'
  }
  if (!$Signature.TimeStamperCertificate) { throw 'Missing Windows signing timestamp' }
}

function Get-VerifiedWindowsArtifact([string]$File, [string]$Mode, [string]$Publisher, [string]$Version) {
  $signature = Get-AuthenticodeSignature -LiteralPath $File -ErrorAction Stop
  Assert-WindowsSignature $signature $Mode $Publisher
  if ($Mode -ceq 'required') {
    # Verify every signature. SignTool also returns a nonzero status for timestamp warnings.
    $sdk = Join-Path ${env:ProgramFiles(x86)} 'Windows Kits/10/bin'
    $tool = Get-ChildItem -Path "$sdk/*/x64/signtool.exe" -File |
      Sort-Object FullName -Descending | Select-Object -First 1
    if (!$tool) { throw 'Windows SDK SignTool is required' }
    & $tool.FullName verify /pa /all /tw /q $File | Out-Host
    if ($LASTEXITCODE -ne 0) { throw 'Windows signature or timestamp verification failed' }
  }
  $info = (Get-Item -LiteralPath $File).VersionInfo
  if ("$($info.ProductMajorPart).$($info.ProductMinorPart).$($info.ProductBuildPart)" -cne ($Version -split '[-+]')[0]) {
    throw 'Windows product version mismatch'
  }
  return @{
    sha256 = (Get-FileHash -LiteralPath $File -Algorithm SHA256).Hash.ToLowerInvariant()
    authenticodeStatus = [string]$signature.Status
    signer = $signature.SignerCertificate.Subject
    timestamped = [bool]$signature.TimeStamperCertificate
    productVersion = $info.ProductVersion
  }
}
