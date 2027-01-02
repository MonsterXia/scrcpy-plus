const assert = require('node:assert/strict')
const { spawnSync } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')
const { test } = require('node:test')
const vm = require('node:vm')

// Run the macOS acceptance flow with no real mounts, subprocesses or filesystem changes.
const mac = fs.readFileSync('script/check-macos-install.mjs', 'utf8')
  .replace(/^import .*$/gm, '').replaceAll('import.meta.url', '"file:///repo/script/check-macos-install.mjs"')
const windows = fs.readFileSync('script/check-windows-install.ps1', 'utf8').replaceAll('\r\n', '\n')
const flag = '--check-usb-stream'

for (const mode of ['clean installation', 'upgrade', 'release installation']) {
  test(`macOS checks the installed iOS helper after ${mode}`, async () => {
    const upgrade = mode === 'upgrade'
    const argv = mode === 'release installation' ? ['--release'] : []
    const env = {
      GITHUB_ENV: 'fixture-environment',
      GITHUB_ACTIONS: 'true', RUNNER_ENVIRONMENT: 'github-hosted', EXPECTED_ARCH: 'arm64',
      RUNNER_TEMP: path.resolve('fixture path'), SCRCPY_PLUS_UPGRADE_BASELINE: upgrade ? 'old.dmg' : '', APPLE_TEAM_ID: 'FIXTURE001',
    }
    const root = path.join(env.RUNNER_TEMP, 'scrcpy-harmony-dmg-000000')
    const helper = path.join(root, 'Installed Apps/Fixture App.app/Contents/Resources/ios-provisioning/device/ios-device')
    const calls = []
    const { sha256 } = await import('../script/lib/cli-archive.mjs')
    let receipt, exported
    const run = (failure, auditFailure) => vm.runInNewContext(`(async () => { ${mac} })()`, {
      assert, path, URL, constants: fs.constants,
      process: { platform: 'darwin', arch: 'arm64', argv, execPath: 'node', env },
      realpath: value => value, mkdtemp: () => root,
      rm: file => { assert.equal(file, root); calls.push({ command: 'remove', args: [file] }) },
      lstat: async file => { assert.equal(file, root); throw Object.assign(new Error(), { code: 'ENOENT' }) },
      mkdir() {}, access() {}, validateIosProvisioning() {}, stat: () => ({ size: 1 }),
      readFile: file => file instanceof URL ? '{"productName":"Fixture App","version":"1"}' : Buffer.from('icon'),
      verifyTrustedMacArtifact() {}, runSigningCommand: () => argv.includes('--release') ? 'CDHash=abcd' : 'Signature=adhoc',
      verifyMacReleaseFiles: () => ({ updateArchive: { file: 'update.zip' }, cliSha256: 'a'.repeat(64) }),
      sha256, writeFile(file, data) { receipt = data },
      appendFile(file, data) { assert.equal(file, env.GITHUB_ENV); exported = data },
      execFileSync(command, args, options) {
        calls.push({ command, args: [...args], timeout: options.timeout })
        if (args[0] === 'script/audit-harmony-native.mjs' && auditFailure) throw auditFailure
        if (command === helper && failure) throw failure
        if (command === '/usr/libexec/PlistBuddy') return 'Icon'
      },
    })
    await run()
    if (argv.includes('--release')) {
      assert.equal(JSON.parse(receipt).teamId, env.APPLE_TEAM_ID)
      assert.equal(JSON.parse(receipt).cliSha256, 'a'.repeat(64))
      assert.equal(exported, 'MAC_INSTALL_RECEIPT_SHA256=' + sha256(receipt) + '\n')
    } else {
      assert.equal(exported, undefined)
    }
    const probe = calls.findIndex(c => c.command === helper)
    assert.deepEqual(calls[probe], { command: helper, args: [flag], timeout: 60_000 })
    assert.equal(calls.filter(c => c.command === helper).length, 1)
    const installed = calls.findIndex(c => c.command === (upgrade ? 'swift' : 'ditto'))
    assert.ok(installed >= 0 && installed < probe)
    const audit = calls.findIndex(c => c.args[0] === 'script/audit-harmony-native.mjs')
    assert.ok(audit > installed && audit < calls.findIndex(c => c.args[0] === 'script/check-host-libusb.mjs'))
    assert.deepEqual(calls[audit].args.slice(1), [
      path.join(root, 'Installed Apps/Fixture App.app/Contents/Resources'),
      'darwin-arm64', '--signed-hdc', 'resources/hdc/hdc',
    ])
    assert.ok(calls.findIndex(c => c.args[0] === 'script/smoke-app.mjs') > probe)
    assert.equal(calls.at(-2).args[0], 'kill')
    assert.equal(calls.at(-1).command, 'remove')
    calls.length = 0
    await assert.rejects(run(undefined, new Error('unexpected HDC')), /unexpected HDC/)
    assert.equal(calls.at(-1).args[0], 'script/audit-harmony-native.mjs')
    for (const failure of [new Error('exit 7'), new Error('ETIMEDOUT')]) {
      calls.length = 0
      await assert.rejects(run(failure), error => error === failure)
      assert.ok(!calls.some(c => c.args[0] === 'script/smoke-app.mjs'))
      assert.equal(calls.at(-1).args[0], 'kill')
    }
  })
}

test('Windows checks the current installer after clean install, upgrade and machine-wide install', () => {
  const first = windows.indexOf('\n  Assert-InstalledUsbStream\n')
  const installed = windows.indexOf('} else {\n  Install-AtTestPath $installer\n}')
  assert.ok(installed >= 0 && first > installed)
  assert.ok(first < windows.indexOf('if ($env:IOS_SIGN_RELEASE_DIR)'))
  assert.match(windows, /^Install-AtTestPath \$installer 'currentuser' '--updated'\nAssert-InstalledUsbStream$/m)
  assert.match(windows, /^Install-AtTestPath \$installer 'allusers'\nAssert-InstalledUsbStream$/m)
  assert.match(windows, /Join-Path \$installDir 'resources\/ios-provisioning\/device\/ios-device\.exe'/)
  assert.match(windows, /Start-Process .* -ArgumentList '--check-usb-stream' .* -PassThru/)
  assert.match(windows, /!\$check\.WaitForExit\(60000\)[\s\S]*?Stop-Process -Id \$check\.Id -Force\s+throw/)
  assert.match(windows, /if \(\$check\.ExitCode -ne 0\) \{\s+throw/)
})

test('Windows rejects a failed or stalled installed iOS helper', t => {
  // Extract just the check, never the NSIS or shortcut operations.
  const check = windows.match(/^function Assert-InstalledUsbStream\b[\s\S]+?^}/m)?.[0]
  assert.ok(check)
  const result = spawnSync('pwsh', ['-NoProfile', '-NonInteractive', '-Command', `
    $ErrorActionPreference = 'Stop'
    $installDir = Join-Path $PWD 'Fixture App'
    function Start-Process([string]$FilePath, [string]$ArgumentList, [switch]$NoNewWindow, [switch]$PassThru) {
      if ($FilePath -ne (Join-Path $installDir 'resources/ios-provisioning/device/ios-device.exe') -or
          $ArgumentList -ne '${flag}' -or !$PassThru) { throw 'Unexpected invocation' }
      $child = [pscustomobject]@{ Id = 42; ExitCode = $code }
      $child | Add-Member ScriptMethod WaitForExit { param($ms)
        if ($ms -ne 60000) { throw 'Wrong timeout' }
        return $this.ExitCode -ne -1
      }
      return $child
    }
    function Stop-Process([int]$Id, [switch]$Force) {
      if ($Id -ne 42 -or !$Force) { throw 'Wrong child' }
      $script:stopped = $true
    }
    ${check}
    foreach ($code in @(0, 7, -1)) {
      $script:stopped = $false
      $message = ''
      try { Assert-InstalledUsbStream } catch { $message = $_.Exception.Message }
      if (($code -eq 0 -and $message) -or ($code -eq 7 -and $message -notmatch 'failed.*7') -or
          ($code -eq -1 -and $message -notmatch 'timed out') -or ($script:stopped -ne ($code -eq -1))) {
        throw "Unexpected result for $code ($message)"
      }
    }
  `], { encoding: 'utf8', timeout: 30_000 })
  if (result.error?.code === 'ENOENT') return t.skip('PowerShell Core unavailable')
  assert.ifError(result.error)
  assert.equal(result.status, 0, result.stderr)
})
