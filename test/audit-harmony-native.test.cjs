// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { spawnSync } = require('node:child_process')
const { createHash } = require('node:crypto')
const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const { test } = require('node:test')

const script = path.resolve(__dirname, '../script/audit-harmony-native.mjs')
const digest = bytes => createHash('sha256').update(bytes).digest('hex')
const agent = 'uitest_agent_v1.1.3.so'
const run = (...args) => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' })
const checksPermissions = process.platform !== 'win32' && process.getuid() !== 0

test('Windows audits current installations, skips the old upgrade baseline and propagates failures', async t => {
  const script = await fs.readFile('script/check-windows-install.ps1', 'utf8')
  const install = script.match(/^function Install-AtTestPath\b[\s\S]+?^}/m)?.[0]
  assert.ok(install)
  const fixture = await fs.mkdtemp(path.join(os.tmpdir(), 'install-audit-'))
  t.after(() => fs.rm(fixture, { recursive: true, force: true }))
  await fs.mkdir(path.join(fixture, 'Fixture App', 'resources'), { recursive: true })
  // Exercise the real conditional in isolation. Never launch an installer or a device tool.
  const result = spawnSync('pwsh', ['-NoProfile', '-NonInteractive', '-Command', `
    $ErrorActionPreference = 'Stop'
    $installer = 'current.exe'
    $installDir = Join-Path $PWD 'Fixture App'
    $pkg = @{ productName = 'Fixture App' }
    $executable = Join-Path $installDir 'Fixture App.exe'
    $receipt = @{ application = @{ sha256 = 'expected' } }
    $digest = 'expected'
    $verified = 0
    function Get-VerifiedWindowsArtifact($File) {
      if ($File -notin @($executable, (Join-Path $installDir 'Uninstall Fixture App.exe'))) { throw 'Unexpected binary' }
      $script:verified++
      return @{ sha256 = $digest }
    }
    $calls = 0
    $usb = 0
    $notices = 0
    function Start-Process {
      $child = [pscustomobject]@{ ExitCode = 0 }
      $child | Add-Member ScriptMethod WaitForExit { return $true }
      return $child
    }
    function node {
      if ($args[0] -eq 'script/check-desktop-notices.mjs' -and $args[1] -eq (Join-Path $installDir 'resources') -and $args[2] -eq 'win32-x64') {
        $script:notices++
        $script:LASTEXITCODE = $noticeCode
        return
      }
      if ($args[0] -eq 'script/check-host-libusb.mjs' -and $args[1] -eq (Join-Path $installDir 'resources/hdc')) {
        $script:usb++
        $script:LASTEXITCODE = 0
        return
      }
      if ($args.Count -ne 3 -or $args[0] -ne 'script/audit-harmony-native.mjs' -or
          $args[1] -ne (Join-Path $installDir 'resources') -or $args[2] -ne 'win32-x64') {
        throw 'Unexpected audit command'
      }
      $script:calls++
      $script:LASTEXITCODE = $code
    }
    ${install}
    $code = 0
    $noticeCode = 0
    foreach ($member in @('d3dcompiler_47.dll', 'resources/StdUtils.dll')) {
      $file = Join-Path $installDir $member
      [IO.File]::WriteAllText($file, 'fixture')
      Install-AtTestPath 'baseline.exe'
      if ($verified) { throw 'Applied current signature policy to historical baseline' }
      try { Install-AtTestPath $installer 'currentuser' '--updated'; throw 'Ignored retained DLL' } catch {
        if ($_.Exception.Message -notmatch 'Unexpected installed or retained file') { throw }
      }
      Remove-Item -LiteralPath $file
      $verified = 0
    }
    $digest = 'replaced'
    try { Install-AtTestPath $installer; throw 'Accepted a replaced executable' } catch {
      if ($_.Exception.Message -notmatch 'Installed application hash mismatch') { throw }
    }
    $digest = 'expected'
    $verified = 0
    if ($calls -or $usb -or $notices) { throw 'Checked a historical build against current pins' }
    Install-AtTestPath $installer
    Install-AtTestPath $installer 'currentuser' '--updated'
    Install-AtTestPath $installer 'allusers'
    if ($verified -ne 6) { throw 'Missing installed signature checks' }
    if ($calls -ne 3 -or $usb -ne 3 -or $notices -ne 3) { throw 'Missing audit' }
    $noticeCode = 1
    try { Install-AtTestPath $installer; throw 'Ignored notice audit failure' } catch {
      if ($_.Exception.Message -notmatch 'Installed desktop ASAR') { throw }
    }
    $noticeCode = 0
    $code = 1
    try { Install-AtTestPath $installer } catch {
      if ($_.Exception.Message -match 'Installed Harmony resources') { exit 0 }
      throw
    }
    exit 1
  `], { cwd: fixture, encoding: 'utf8', timeout: 30000 })
  if (result.error?.code === 'ENOENT') return t.skip('PowerShell Core unavailable')
  assert.ifError(result.error)
  assert.equal(result.status, 0, result.stderr)
})

// Minimal thin arm64 image. Its signature bytes deliberately do not form a valid signature.
function image(signatureSize) {
  const bytes = Buffer.alloc(16384 + signatureSize)
  bytes.writeUInt32LE(0xfeedfacf)
  bytes.writeUInt32LE(0x0100000c, 4)
  bytes.writeUInt32LE(2, 16)
  bytes.writeUInt32LE(88, 20)
  bytes.writeUInt32LE(0x19, 32)
  bytes.writeUInt32LE(72, 36)
  bytes.write('__LINKEDIT', 40)
  const length = bytes.length - 4096
  bytes.writeBigUInt64LE(BigInt(Math.ceil(length / 16384) * 16384), 64)
  bytes.writeBigUInt64LE(4096n, 72)
  bytes.writeBigUInt64LE(BigInt(length), 80)
  bytes.writeUInt32LE(0x1d, 104)
  bytes.writeUInt32LE(16, 108)
  bytes.writeUInt32LE(16384, 112)
  bytes.writeUInt32LE(signatureSize, 116)
  bytes.fill(0x42, 16384)
  return bytes
}

async function fixture(t, target, signed = false) {
  const { auditHarmonyNative } = await import('../script/audit-harmony-native.mjs')
  const { deviceArchives } = await import('../script/resources.mjs')
  const [host, sdk] = deviceArchives(...target.split('-'))
  const workspace = await fs.mkdtemp(path.join(os.tmpdir(), 'harmony audit '))
  t.after(() => fs.rm(workspace, { recursive: true, force: true }))
  const resources = path.join(workspace, 'Resources')
  const resolve = name => path.join(resources, name)
  const put = async (name, data) => {
    await fs.mkdir(path.dirname(name), { recursive: true })
    await fs.writeFile(name, data)
  }
  const windows = target === 'win32-x64'
  const binary = windows ? 'hdc.exe' : 'hdc'
  const library = windows ? 'libusb_shared.dll' : 'libusb_shared.dylib'
  const original = windows ? Buffer.from('windows') : image(48)
  const kit = { 'xdevice-devicetest-LICENSE': 'wheel notice', [agent]: 'agent' }
  const pins = {
    [host.sha256]: { [binary]: digest(original), [library]: digest('vendor') },
    [sdk.sha256]: Object.fromEntries(Object.entries(kit).map(([name, bytes]) => [name, digest(bytes)])),
  }
  await put(path.join(workspace, 'vendor/harmony-host/members.json'), JSON.stringify(pins))
  const usb = require('../vendor/harmony-host/libusb/manifest.json')
  await put(path.join(workspace, 'vendor/harmony-host/libusb/manifest.json'), JSON.stringify(usb))
  if (windows || signed) {
    for (const name of Object.keys(usb.materials)) await put(resolve('hdc/' + name), 'material')
  }
  await put(resolve('hdc/' + library), windows || signed ? 'rebuilt' : 'vendor')
  await put(resolve('hdc/' + binary), signed ? image(8000) : original)
  const originalHdc = signed ? path.join(workspace, 'reference') : undefined
  if (signed) await put(originalHdc, original)
  for (const [name, bytes] of Object.entries(kit)) await put(resolve('uitestkit_sdk/' + name), bytes)

  const libraries = []
  for (let i = 0; i < 6; i++) {
    const file = 'video' + i + '.so'
    libraries.push({ file, entry: 'libscrcpy/' + file, size: file.length, sha256: digest(file) })
    await put(resolve('native-video/' + file), file)
  }
  const wheel = { sha256: digest('wheel'), size: 5, url: 'fixture.whl', prefix: 'devicetest/res/recorder/' }
  const manifest = { libraries, wheel, sha256: digest('jar'), size: 3, url: 'fixture.jar' }
  const notices = { 'manifest.json': JSON.stringify(manifest), 'README.md': 'source', LICENSE: 'notice',
    'xdevice-devicetest-LICENSE': 'wheel notice' }
  for (const [name, bytes] of Object.entries(notices)) {
    await put(path.join(workspace, 'vendor/native-video', name), bytes)
    await put(resolve('native-video/' + name), bytes)
  }
  return {
    manifest, resolve, originalHdc, resources,
    audit: () => auditHarmonyNative(resources, target, { originalHdc, workspace }),
  }
}

test('the separate USB check cannot take ownership of the HDC executable', async t => {
  const { resources, audit } = await fixture(t, 'win32-x64')
  const file = path.join(resources, '../vendor/harmony-host/libusb/manifest.json')
  const usb = JSON.parse(await fs.readFile(file))
  delete usb.materials['libusb-README.md']
  usb.materials['hdc.exe'] = digest('substitute')
  await fs.writeFile(file, JSON.stringify(usb))
  await assert.rejects(audit(), /Unexpected rebuilt libusb inputs/)
})

test('project confirmation is limited to the reviewed HDC and device release manifests', async t => {
  const { isReviewedHarmonyRelease } = await import('../script/lib/harmony-redistribution.mjs')
  const { deviceArchives } = await import('../script/resources.mjs')
  const workspace = await fs.mkdtemp(path.join(os.tmpdir(), 'harmony-scope-'))
  t.after(() => fs.rm(workspace, { recursive: true, force: true }))
  const files = ['vendor/harmony-host/sdk.json', 'vendor/harmony-host/members.json', 'vendor/native-video/manifest.json']
  for (const file of files) {
    await fs.mkdir(path.join(workspace, path.dirname(file)), { recursive: true })
    await fs.copyFile(file, path.join(workspace, file))
  }
  const [hdc, agent] = deviceArchives('win32', 'x64')
  const check = () => isReviewedHarmonyRelease(workspace, hdc, agent)
  assert.equal(await check(), true)
  assert.equal(await isReviewedHarmonyRelease(workspace, { ...hdc, sha256: digest('other sdk') }, agent), false)
  assert.equal(await isReviewedHarmonyRelease(workspace, hdc, { ...agent, version: '1.1.0' }), false)
  for (const file of files) {
    const copy = path.join(workspace, file)
    const changed = (await fs.readFile(copy, 'utf8')).replace(/[0-9a-f]{64}/, digest('new release'))
    await fs.writeFile(copy, changed)
    assert.equal(await check(), false, file)
    await fs.copyFile(file, copy)
  }
})

for (const target of ['darwin-arm64', 'darwin-x64', 'win32-x64']) {
  test(target + ' pairs each supplier file with its pin, leaving rebuilt USB to its own check', async t => {
    const { audit, resolve } = await fixture(t, target)
    await fs.writeFile(resolve('app.asar'), 'unrelated')
    const report = await audit()
    assert.deepEqual(report.problems, [])
    assert.equal(report.ok, true)
    assert.equal(report.redistribution, 'unverified')
    const windows = target === 'win32-x64'
    assert.equal(report.files.length, windows ? 13 : 14)
    assert.equal(report.separateLibusbCheck.length, windows ? 4 : 0)
    assert.ok(report.files.every(item => item.match === 'exact' && item.sha256 === item.expectedSha256))
    assert.equal(report.files.filter(item => item.source.startsWith('devicetest/res/recorder/') &&
      item.sdkSource === 'libscrcpy/' + path.basename(item.source)).length, 6)
    assert.equal(report.archivePins['native-video'].sha256, digest('wheel'))
    assert.equal(report.archivePins['native-video-sdk'].sha256, digest('jar'))
    assert.equal(report.archivePins.hdc.target, target.replace('darwin', 'mac').replace('win32', 'win'))
    assert.ok(report.files.some(item => item.source === (windows ? 'toolchains/hdc.exe' : 'toolchains/hdc')))
    assert.ok(report.files.some(item => item.source === 'devicetest/res/prototype/native/' + agent))
    assert.ok(report.files.some(item => item.source === 'xdevice_devicetest-26.0.0.500.dist-info/licenses/LICENSE'))
    if (windows) {
      await fs.unlink(resolve('hdc/libusb-source.zip'))
      assert.equal((await audit()).problems[0].path, 'hdc/libusb-source.zip')
    }
  })
}

test('reports simultaneous drift, missing and extra files even with a rewritten installed manifest', async t => {
  const { audit, resolve, manifest } = await fixture(t, 'darwin-arm64')
  const replaced = 'native-video/video0.so'
  await fs.copyFile(resolve('native-video/video1.so'), resolve(replaced))
  manifest.libraries[0].sha256 = manifest.libraries[1].sha256
  await fs.writeFile(resolve('native-video/manifest.json'), JSON.stringify(manifest))
  await fs.writeFile(resolve('native-video/old.so'), 'old')
  await fs.unlink(resolve('native-video/LICENSE'))
  await fs.writeFile(resolve('uitestkit_sdk/' + agent), 'other')
  await fs.writeFile(resolve('hdc/hdc'), 'wrong')
  const report = await audit()
  assert.equal(report.ok, false)
  assert.deepEqual(report.problems.map(issue => issue.path).sort(), [
    'hdc/hdc', 'uitestkit_sdk/' + agent, replaced, 'native-video/manifest.json',
    'native-video/old.so', 'native-video/LICENSE',
  ].sort())
  const file = report.files.find(item => item.path === replaced)
  assert.equal(file.expectedSha256, digest('video0.so'))
  assert.equal(file.sha256, digest('video1.so'))
  assert.equal(await fs.readFile(resolve(replaced), 'utf8'), 'video1.so')
})

test('rejects redirected resources, case aliases and non-files without following them', async t => {
  const { audit, resolve } = await fixture(t, 'win32-x64')
  await fs.rename(resolve('hdc'), resolve('renamed'))
  await fs.symlink(resolve('renamed'), resolve('hdc'), 'junction')
  await fs.rename(resolve('uitestkit_sdk'), resolve('UITESTKIT_SDK'))
  await fs.unlink(resolve('native-video/video1.so'))
  await fs.mkdir(resolve('native-video/video1.so'))
  if (process.platform !== 'win32') {
    await fs.rename(resolve('native-video/LICENSE'), resolve('outside'))
    await fs.symlink(resolve('outside'), resolve('native-video/LICENSE'))
  }
  const report = await audit()
  assert.equal(report.ok, false)
  assert.deepEqual(report.problems.map(item => item.path), [
    'hdc', 'uitestkit_sdk', 'native-video/video1.so',
    ...(process.platform === 'win32' ? [] : ['native-video/LICENSE']),
  ])
  assert.equal(report.files.some(item => item.path.startsWith('hdc/')), false)
})

test('resigning can only change the trailing signature and its derived lengths', async () => {
  const { compareSignedHdc } = await import('../script/audit-harmony-native.mjs')
  const original = image(48)
  const signed = image(8000)
  signed[16384] ^= 1
  assert.equal(compareSignedHdc(original, signed), 16384)
  for (const offset of [16, 64, 72, 80, 112, 116, 2048, 16383]) {
    const changed = Buffer.from(signed)
    changed[offset] ^= 1
    assert.throws(() => compareSignedHdc(original, changed), /outside its signature/)
  }
  assert.throws(() => compareSignedHdc(original, signed.subarray(0, 16384)), /extent/)
  assert.throws(() => compareSignedHdc(original, Buffer.concat([signed, Buffer.of(1)])), /outside/)
})

test('Intel HDC accepts the SDK 16 KiB alignment and a 4 KiB re-signature', async () => {
  const { compareSignedHdc } = await import('../script/audit-harmony-native.mjs')
  const original = image(8000)
  original.writeUInt32LE(0x01000007, 4)
  assert.equal(compareSignedHdc(original, original), 16384)
  const signed = image(9000)
  signed.writeUInt32LE(0x01000007, 4)
  signed.writeBigUInt64LE(24576n, 64)
  assert.equal(compareSignedHdc(original, signed), 16384)
  signed.writeBigUInt64LE(28672n, 64)
  assert.throws(() => compareSignedHdc(original, signed), /outside its signature/)
})

test('signed mode requires a pinned original, unchanged content and a passing system verification', async t => {
  const { audit, resolve, originalHdc } = await fixture(t, 'darwin-arm64', true)
  const signed = image(8000)
  const failure = async () => {
    const report = await audit()
    assert.equal(report.ok, false)
    assert.equal(report.problems.length, 1)
    assert.equal(report.problems[0].path, 'hdc/hdc')
    return report.problems[0].reason
  }
  assert.match(await failure(), /codesign|requires macOS/)
  signed[512] ^= 1
  await fs.writeFile(resolve('hdc/hdc'), signed)
  assert.match(await failure(), /outside its signature/)
  await fs.writeFile(originalHdc, signed)
  assert.match(await failure(), /pinned archive member/)
})

test('CLI refuses an implicit platform, stray options and incomplete packages', async t => {
  const { resources } = await fixture(t, 'win32-x64')
  for (const args of [['linux-x64'], ['win32-x64', '--signed-hdc', 'file'], ['darwin-arm64', '--signed-hdc']]) {
    const invalid = run(resources, ...args)
    assert.equal(invalid.status, 2)
    assert.match(invalid.stderr, /Usage:/)
  }
  const result = run(resources, 'win32-x64')
  assert.equal(result.status, 1)
  const report = JSON.parse(result.stdout)
  assert.equal(report.ok, false)
  assert.ok(report.problems.some(item => item.path === 'hdc/hdc.exe'))
  assert.ok(report.problems.some(item => item.path === 'uitestkit_sdk/' + agent))
})

test('CLI retains other groups in the report when a package directory is unreadable', async t => {
  if (!checksPermissions) return t.skip('requires POSIX access checks')
  const { resources, resolve } = await fixture(t, 'darwin-arm64')
  const kit = resolve('uitestkit_sdk')
  await fs.chmod(kit, 0)
  try {
    const result = run(resources, 'darwin-arm64')
    assert.equal(result.status, 1)
    assert.equal(result.stderr, '')
    const report = JSON.parse(result.stdout)
    assert.equal(report.ok, false)
    assert.match(report.problems.find(item => item.path === 'uitestkit_sdk').reason, /EACCES/)
    assert.ok(report.files.some(item => item.path === 'hdc/hdc'))
    assert.ok(report.files.some(item => item.path === 'native-video/LICENSE'))
  } finally {
    await fs.chmod(kit, 0o700)
  }
})

test('CLI distinguishes original HDC read failures from a readable digest mismatch', async t => {
  const { resources, originalHdc } = await fixture(t, 'darwin-arm64', true)
  const audit = () => run(resources, 'darwin-arm64', '--signed-hdc', originalHdc)
  const mismatch = audit()
  assert.equal(mismatch.status, 1)
  assert.match(JSON.parse(mismatch.stdout).problems[0].reason, /pinned archive member/)

  const baselineFailure = pattern => {
    const result = audit()
    assert.equal(result.status, 2)
    assert.equal(result.stdout, '')
    assert.match(result.stderr, pattern)
  }
  if (checksPermissions) {
    await fs.chmod(originalHdc, 0)
    try {
      baselineFailure(/EACCES/)
    } finally {
      await fs.chmod(originalHdc, 0o600)
    }
  }
  await fs.truncate(originalHdc, 16 * 1024 * 1024 + 1)
  baselineFailure(/exceeds 16 MiB/)
  await fs.unlink(originalHdc)
  baselineFailure(/ENOENT/)
  await fs.mkdir(originalHdc)
  baselineFailure(/regular file/)
})
