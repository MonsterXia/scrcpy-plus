const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const runtimeNotices = import('../script/lib/electron-runtime-notices.mjs')

for (const [argv, publish] of [[[], 'never'], [['--publish'], 'always'], [['--no-publish'], 'never'], [['--publish', '--no-publish'], 'never']]) {
  test(`pack ${argv.join(' ')} emits the Plus target with publish=${publish}`, async () => {
    let options
    const source = fs.readFileSync('script/pack.mjs', 'utf8').replace(/^import .*$/gm, '')
    await vm.runInNewContext(`(async () => { ${source} })()`, {
      harmonyMembers: async () => ({}),
      verifyStagedHarmonyResources: async () => {},
      checkInstallerLicense: async () => assert.fail('legacy packaging invoked the MIT candidate check'),
      installMacPackageUsb: (await import('../script/lib/host-libusb.mjs')).installMacPackageUsb,
      ...(await runtimeNotices),
      macReleaseConfig: (await import('../script/lib/macos-release.mjs')).macReleaseConfig,
      cd: directory => assert.equal(directory, 'dist'),
      fs: { readJson: async () => ({ ...require('../package.json'), license: 'AGPL-3.0' }) },
      path: require('node:path'),
      isMac: true, process: { argv, arch: 'arm64', env: {} },
      builder: { build: async value => { options = value } },
    })
    assert.equal(options.config.afterExtract, (await runtimeNotices).retainElectronNotices)
    assert.equal(options.config.mac.icon, 'mac-icon/icon.icns')
    assert.equal(options.config.mac.extendInfo.CFBundleIconName, 'Icon')
    assert.equal(options.publish, publish)
    assert.equal(options.config.publish.provider, 'github')
    assert.equal(options.config.publish.owner, 'MonsterXia')
    assert.equal(options.config.publish.repo, 'scrcpy-plus')
    assert.equal(options.config.publish.channel, 'latest')
    assert.equal(options.config.appId, 'io.scrcpyplus.desktop')
    assert.ok(options.config.extraResources.filter.includes('!airplay/**'))
    assert.ok(options.config.extraResources.filter.includes('!**/plus_airplay.node'))
  })
}

async function releasePack(argv, env = {}, platform = 'darwin', license = 'AGPL-3.0', check = async () => {}) {
  let options
  const source = fs.readFileSync('script/pack.mjs', 'utf8').replace(/^import .*$/gm, '')
  await vm.runInNewContext(`(async () => { ${source} })()`, {
    harmonyMembers: async () => ({}),
    verifyStagedHarmonyResources: async () => {},
    checkInstallerLicense: check,
    installMacPackageUsb: (await import('../script/lib/host-libusb.mjs')).installMacPackageUsb,
    ...(await runtimeNotices),
    macReleaseConfig: (await import('../script/lib/macos-release.mjs')).macReleaseConfig,
    cd() {}, fs: { readJson: async () => ({ ...require('../package.json'), license }) },
    path: require('node:path'), isMac: platform === 'darwin',
    process: { argv, arch: 'arm64', platform, env },
    builder: { build: async value => { options = value } },
  })
  return options
}

test('pack filters USB tests and keeps the prebuild for the packaging target', async () => {
  const { getNodeModuleFileMatcher } = require('app-builder-lib/out/fileMatcher.js')
  const { config } = await releasePack(['--no-publish'])
  const prebuilds = ['darwin-x64+arm64', 'win32-x64', 'win32-arm64', 'win32-ia32', 'linux-x64']
  for (const [platform, arch, expected] of [
    ['mac', 'arm64', 'darwin-x64+arm64'], ['mac', 'x64', 'darwin-x64+arm64'],
    ['win', 'x64', 'win32-x64'], ['win', 'arm64', 'win32-arm64'], ['win', 'ia32', 'win32-ia32'],
  ]) {
    const matcher = getNodeModuleFileMatcher(process.cwd(), process.cwd(),
      pattern => pattern.replaceAll('${arch}', arch), config[platform], { config, debugLogger: { isEnabled: false } })
    const filter = matcher.createFilter()
    const included = file => filter(file, { moduleFullFilePath: 'node_modules/usb/' + file, isDirectory: () => false })
    for (const dir of prebuilds) {
      assert.equal(included('prebuilds/' + dir + '/node.napi.node'), dir === expected, platform + '/' + arch + '/' + dir)
    }
    for (const file of ['test/worker.cjs', 'libusb/tests/webusb-test-shim/index.js']) assert.equal(included(file), false)
    for (const file of ['dist/index.js', 'build/Release/usb_bindings.node', 'libusb/libusb/core.c', 'libusb/COPYING']) {
      assert.equal(included(file), true)
    }
  }
})

test('release packaging refuses missing signing and notarization credentials', async () => {
  await assert.rejects(releasePack(['--release']), /APPLE_KEYCHAIN_PROFILE/)
})

test('release packaging cannot opt into ad-hoc signing or immediate publishing', async () => {
  for (const flag of ['--adhoc-sign', '--publish']) {
    await assert.rejects(releasePack(['--release', flag]), /incompatible/)
  }
})

test('ordinary PR packaging stays ad-hoc without release hooks', async () => {
  const { config } = await releasePack(['--no-publish', '--adhoc-sign'])
  assert.equal(config.mac.identity, '-')
  assert.equal(config.mac.notarize, false)
  assert.equal(config.artifactBuildCompleted, undefined)
  assert.equal(config.forceCodeSigning, undefined)
})

test('release packaging requires Developer ID, notarization and DMG finalization', async () => {
  const { config, publish } = await releasePack(['--no-publish', '--release'], {
    APPLE_KEYCHAIN_PROFILE: 'test-profile', APPLE_TEAM_ID: 'TESTTEAM01', CSC_LINK: 'fixture.p12',
  })
  assert.equal(config.forceCodeSigning, true)
  assert.equal(config.mac.type, 'distribution')
  assert.equal(config.mac.hardenedRuntime, true)
  assert.equal(config.mac.notarize, true)
  assert.equal(config.dmg.sign, true)
  assert.equal(typeof config.afterSign, 'function')
  assert.equal(typeof config.artifactBuildCompleted, 'function')
  assert.equal(publish, 'never')
})

test('MIT candidates and packages declaring MIT run the license check before packaging', async () => {
  await assert.rejects(releasePack(['--mit-candidate', '--publish']), /cannot be published/)
  const check = async directory => {
    assert.equal(directory, require('node:path').resolve('dist'))
    throw Error('restricted fixture')
  }
  for (const [args, license] of [[['--mit-candidate'], 'AGPL-3.0'], [[], 'MIT']]) {
    await assert.rejects(releasePack(args, {}, 'darwin', license, check), /restricted fixture/)
  }
})

test('installer migration checks the staged desktop, backend manifest and frozen USB payload', async t => {
  const { checkInstallerLicense } = await import('../script/lib/installer-license.mjs')
  const path = require('node:path')
  const root = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'installer-license-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  fs.mkdirSync(path.join(root, 'resources/ios-provisioning'), { recursive: true })
  const write = (name, value) => fs.writeFileSync(path.join(root, name), JSON.stringify(value))
  write('package.json', { license: 'MIT' })
  write('resources/platform-backends.json', { android: {} })
  const payload = 'resources/ios-provisioning/manifest.json'
  write(payload, { files: [{ file: 'WDA.ipa' }] })
  await checkInstallerLicense(root)
  write(payload, { files: [{ file: 'device/_internal/remotezip2-0.0.3.dist-info/METADATA' }] })
  await checkInstallerLicense(root)
  for (const file of ['device/_internal/pmd_net_proto-0.0.3.dist-info/METADATA',
    'device/_internal/remotezip2-0.0.2.dist-info/METADATA',
    'device/_internal/pytun_pmd3-3.0.3.dist-info/METADATA',
    'device/_internal/pymobiledevice3/services', 'device/_internal/av.libs/libx265-123.dll']) {
    write(payload, { files: [{ file }] })
    await assert.rejects(checkInstallerLicense(root), /migration pending/)
  }
  write(payload, { files: [] })
  write('resources/platform-backends.json', { airplay: {} })
  await assert.rejects(checkInstallerLicense(root), /UxPlay/)
  write('resources/platform-backends.json', { android: {} })
  fs.mkdirSync(path.join(root, 'resources/airplay'))
  await assert.rejects(checkInstallerLicense(root), /UxPlay/)
  fs.rmdirSync(path.join(root, 'resources/airplay'))
  write('package.json', { license: 'AGPL-3.0' })
  await assert.rejects(checkInstallerLicense(root), /desktop \(AGPL-3.0\)/)
})

test('MIT candidate preflight reports the packaged signer license independently of the desktop and its dependencies', async t => {
  const { checkInstallerLicense } = await import('../script/lib/installer-license.mjs')
  const path = require('node:path')
  const root = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'installer-signer-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const helper = path.join(root, 'resources', 'ios-provisioning')
  fs.mkdirSync(helper, { recursive: true })
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ license: 'MIT' }))
  fs.writeFileSync(path.join(root, 'resources', 'platform-backends.json'), '{}')
  const manifest = path.join(helper, 'manifest.json')
  const notices = path.join(helper, 'THIRD_PARTY_NOTICES.txt')
  // Adjacent Python and WDA notices must not supply the Rust root declaration.
  const old = 'scrcpy-plus-ios-sign 0.1.0 — AGPL-3.0'
  function writeNotices(rootEntry, newline) {
    fs.writeFileSync(notices, [old, 'Rust signing component dependencies', '', rootEntry,
      'some-dependency 1.0.0 — AGPL-3.0', '', 'WDA', old, ''].join(newline))
  }
  for (const [file, newline] of [['ios-sign', '\n'], ['ios-sign.exe', '\r\n']]) {
    fs.writeFileSync(manifest, JSON.stringify({ files: [{ file }] }))
    writeNotices(old, newline)
    await assert.rejects(checkInstallerLicense(root), /scrcpy-plus-ios-sign 0\.1\.0 \(AGPL-3\.0\)/)
    for (const permissive of ['MIT', 'MIT OR Apache-2.0']) {
      writeNotices('scrcpy-plus-ios-sign 0.2.0 — ' + permissive, newline)
      await checkInstallerLicense(root)
    }
    for (const value of ['AGPL-3.0-only ', '(AGPL-3.0-only)', '(( GPL-2.0+ ))']) {
      writeNotices('scrcpy-plus-ios-sign 0.2.0 — ' + value, newline)
      await assert.rejects(checkInstallerLicense(root), /scrcpy-plus-ios-sign 0\.2\.0/)
    }
    for (const entry of ['', 'scrcpy-plus-ios-sign 0.2.0 —   ', 'scrcpy-plus-ios-sign 0.2.0 — see included license']) {
      writeNotices(entry, newline)
      await assert.rejects(checkInstallerLicense(root), /signer license declaration/)
    }
  }
  // An unlisted signer left in the staged resources still ships through extraResources.
  fs.writeFileSync(manifest, JSON.stringify({ files: [] }))
  fs.writeFileSync(path.join(helper, 'ios-sign'), '')
  writeNotices(old, '\n')
  await assert.rejects(checkInstallerLicense(root), /scrcpy-plus-ios-sign 0\.1\.0 \(AGPL-3\.0\)/)
  fs.unlinkSync(notices)
  await assert.rejects(checkInstallerLicense(root), /signer license declaration/)
})

test('MIT candidate checks unlisted staged helper entries alongside the historical manifest', async t => {
  const { checkInstallerLicense } = await import('../script/lib/installer-license.mjs')
  const path = require('node:path')
  const root = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'installer-helper-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const helper = path.join(root, 'resources', 'ios-provisioning')
  const internal = path.join(helper, 'device', '_internal')
  fs.mkdirSync(internal, { recursive: true })
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ license: 'MIT' }))
  fs.writeFileSync(path.join(root, 'resources', 'platform-backends.json'), '{}')
  const manifest = path.join(helper, 'manifest.json')
  fs.writeFileSync(manifest, '{"files":[]}')
  fs.mkdirSync(path.join(internal, 'remotezip2-0.0.3.dist-info'))
  fs.writeFileSync(path.join(internal, 'libx2650.dll'), '')

  // electron-builder copies a link as a link. A directory junction works on
  // Windows without requiring Developer Mode.
  const linkType = process.platform === 'win32' ? 'junction' : 'dir'
  fs.symlinkSync(helper, path.join(internal, 'loop'), linkType)
  await checkInstallerLicense(root)

  fs.mkdirSync(path.join(internal, 'PMD_Net_Proto-0.0.3.dist-info'))
  fs.mkdirSync(path.join(internal, 'pymobiledevice3'))
  fs.mkdirSync(path.join(internal, 'RemoteZip2-0.0.2.dist-info'))
  fs.symlinkSync(helper, path.join(internal, 'pytun_pmd3-3.0.3.dist-info'), linkType)
  fs.mkdirSync(path.join(internal, 'av.libs'))
  fs.writeFileSync(path.join(internal, 'av.libs', 'LIBX264-165.DLL'), '')
  fs.writeFileSync(path.join(internal, 'av.libs', 'libx265-123.dll'), '')
  fs.writeFileSync(manifest, JSON.stringify({ files: [
    { file: 'device\\_internal\\pyiosbackup\\legacy.py' },
    { file: 'device/_internal/pymobiledevice3/legacy.py' },
  ] }))
  await assert.rejects(checkInstallerLicense(root), error => {
    const prefix = 'Installer license migration pending: '
    assert.ok(error.message.startsWith(prefix))
    assert.deepEqual(error.message.slice(prefix.length).split(', ').sort(), [
      'libx264-165.dll', 'libx265-123.dll', 'pmd_net_proto', 'pyiosbackup',
      'pymobiledevice3', 'pytun_pmd3-3.0.3.dist-info', 'remotezip2-0.0.2.dist-info',
    ])
    return true
  })
})
