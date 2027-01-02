// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { spawnSync } = require('node:child_process')
const { readFileSync } = require('node:fs')
const { test } = require('node:test')

const script = readFileSync('script/check-windows-install.ps1', 'utf8')

function check(t, fixture) {
  const result = spawnSync('pwsh', ['-NoProfile', '-NonInteractive', '-Command',
    "$ErrorActionPreference = 'Stop'\n$installDir = 'Fixture App'\n" + fixture],
  { encoding: 'utf8', timeout: 30_000 })
  if (result.error?.code === 'ENOENT') return t.skip('PowerShell Core unavailable')
  assert.ifError(result.error)
  assert.equal(result.status, 0, result.stderr)
}

test('Windows smoke cleanup fails if the bundled HDC is missing or cannot stop', t => {
  const release = script.match(/^} finally \{\r?\n([\s\S]*?)^}/m)?.[1]
  assert.match(release, /resources\/hdc\/hdc\.exe/)
  check(t, `
    function Join-Path($parent, $child) {
      if ($parent -ne $installDir -or $child -ne 'resources/hdc/hdc.exe') { throw 'Unexpected path' }
      return 'Invoke-FixtureHdc'
    }
    function Test-Path($LiteralPath, $PathType) { return $exists }
    function Invoke-FixtureHdc {
      if ($args.Count -ne 1 -or $args[0] -ne 'kill') { throw 'Unexpected HDC command' }
      $script:calls++
      $script:LASTEXITCODE = $code
    }
    foreach ($code in @(0, 7, -1)) {
      $exists = $code -ne -1
      $calls = 0
      $message = ''
      try {
        ${release}
      } catch { $message = $_.Exception.Message }
      if ($calls -ne [int]$exists -or ($code -eq 0 -and $message) -or
          ($code -eq 7 -and $message -notmatch 'HDC.*7') -or ($code -eq -1 -and $message -notmatch 'HDC.*missing')) {
        throw "Unexpected cleanup for $code ($message)"
      }
    }
  `)
})

test('Windows smoke cleanup requires NSIS to remove the installation directory in both scopes', t => {
  const uninstall = script.match(/^function Uninstall-FromTestPath\b[\s\S]+?^}/m)?.[0]
  assert.ok(uninstall)
  check(t, `
    $pkg = @{ productName = 'Fixture' }
    $executable = Join-Path $installDir 'Fixture.exe'
    function Get-TestShortcuts { return 'Fixture.lnk' }
    function Test-Path($LiteralPath) { return $LiteralPath -eq $remaining }
    function Start-Process { return @{ ExitCode = 0 } }
    ${uninstall}
    foreach ($mode in @('currentuser', 'allusers')) {
      foreach ($remaining in @('', $installDir, 'Fixture.lnk')) {
        $message = ''
        try { Uninstall-FromTestPath $mode } catch { $message = $_.Exception.Message }
        if ((!$remaining -and $message) -or ($remaining -and $message -ne "Uninstall left $remaining")) {
          throw "Unexpected cleanup for $mode leaving '$remaining' ($message)"
        }
      }
    }
  `)
})
