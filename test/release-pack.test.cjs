const { test } = require('node:test')
const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const vm = require('node:vm')
const runtimeNotices = import('../script/lib/electron-runtime-notices.mjs')
const hostUsb = import('../script/lib/host-libusb.mjs')
const manifest = require('../package.json')
const stage = path.resolve('dist')
const nsisDirectory = path.join(os.tmpdir(), 'scrcpy-nsis-fixture')
const nsisInclude = path.join(nsisDirectory, 'scrcpy-shortcuts.nsh')

for (const [argv, publish] of [[[], 'never'], [['--publish'], 'always'], [['--no-publish'], 'never'], [['--publish', '--no-publish'], 'never']]) {
  test(`pack ${argv.join(' ')} emits the Plus target with publish=${publish}`, async () => {
    const options = await releasePack(argv)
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

async function releasePack(argv, {
  env = {},
  platform = 'darwin',
  arch = 'arm64',
  license = manifest.license,
  check = async () => assert.equal(license, 'MIT'),
  verify = async () => {},
  verifyIos = async () => {},
  verifyAndroid = async () => {},
  verifyNotices = async () => {},
  verifyMcp = () => {},
  verifyUsb = async () => {},
  prepare = async () => nsisInclude,
  build = async () => {},
  calls = [],
} = {}) {
  let options
  let cwd = process.cwd()
  const chdir = directory => {
    cwd = path.resolve(cwd, directory)
    assert.equal(cwd, stage)
    calls.push('chdir')
  }
  const members = { hdc: { file: 'fixture-hash' } }
  const source = fs.readFileSync('script/pack.mjs', 'utf8').replace(/^import .*$/gm, '')
  await vm.runInNewContext(`(async () => { ${source} })()`, {
    desktopFiles: (await import('../script/lib/desktop-files.mjs')).desktopFiles,
    checkEmbeddedMcp(root, directory) {
      assert.equal(root, process.cwd())
      assert.equal(directory, stage)
      verifyMcp()
    },
    checkDesktopNotices: async options => {
      assert.equal(options.stage, stage)
      assert.equal(options.root, process.cwd())
      assert.equal(options.target, platform + '-' + arch)
      await verifyNotices()
    },
    harmonyMembers: async repository => {
      assert.equal(repository, process.cwd())
      calls.push('harmonyMembers')
      return members
    },
    verifyStagedHarmonyResources: async (resources, input) => {
      assert.equal(resources, path.join(stage, 'resources'))
      assert.equal(input, members)
      calls.push('verify')
      await verify()
    },
    validatePlatformBackends: async (directory, workspace) => {
      assert.equal(directory, path.join(stage, 'resources'))
      assert.equal(workspace, process.cwd())
      await verifyAndroid()
    },
    inspectAndroidUsbSources: async directory => {
      assert.equal(directory, path.join(stage, 'resources'))
      await verifyUsb()
    },
    validateIosProvisioning: async directory => {
      assert.equal(directory, path.join(stage, 'resources/ios-provisioning'))
      await verifyIos()
    },
    checkInstallerLicense: async directory => {
      assert.equal(directory, stage)
      calls.push('license')
      await check(directory)
    },
    ...(await hostUsb),
    ...(await runtimeNotices),
    macReleaseConfig: (await import('../script/lib/macos-release.mjs')).macReleaseConfig,
    windowsReleaseConfig: (await import('../script/lib/windows-release.mjs')).windowsReleaseConfig,
    buildNsisExtractor: directory => { assert.equal(directory, nsisDirectory) },
    verifyNsisInstaller: async (file, directory) => {
      assert.equal(directory, nsisDirectory)
      calls.push(file)
    },
    prepareShortcutTemplates: async directory => {
      assert.equal(directory, nsisDirectory)
      calls.push('prepare')
      return prepare()
    },
    cd: chdir,
    fs: {
      readJson: async file => {
        assert.equal(path.resolve(cwd, file), path.join(stage, 'package.json'))
        calls.push('read manifest')
        return { ...manifest, license }
      },
      mkdtemp: async prefix => {
        assert.equal(prefix, path.join(os.tmpdir(), 'scrcpy-nsis-'))
        calls.push('mkdtemp')
        return nsisDirectory
      },
      remove: async directory => {
        assert.equal(directory, nsisDirectory)
        calls.push('remove')
      },
    },
    path, os, isMac: platform === 'darwin',
    process: { argv: [process.execPath, 'script/pack.mjs', ...argv], arch, platform, env, chdir, cwd: () => cwd },
    builder: { build: async value => {
      assert.equal(cwd, stage)
      calls.push('build')
      options = value
      await build()
    } },
  })
  return options
}

test('pack refuses stale embedded MCP files before launching the packager', async () => {
  await assert.rejects(releasePack([], {
    verifyMcp: () => { throw new Error('Stale embedded MCP file') },
    build: async () => assert.fail('packager ran with a stale adapter'),
  }), /Stale embedded MCP file/)
})

test('Windows packaging is explicitly unsigned except in the dedicated release job', async () => {
  const env = { WIN_CSC_LINK: 'fixture', CSC_LINK: 'fixture', WIN_CSC_KEY_PASSWORD: 'fixture', CSC_KEY_PASSWORD: 'fixture' }
  const target = { platform: 'win32', arch: 'x64', env }
  const { config } = await releasePack(['--no-publish'], target)
  assert.equal(config.win.signExecutable, false)
  assert.equal(config.win.azureSignOptions, undefined)
  assert.deepEqual(env, {})
  Object.assign(env, {
    WINDOWS_SIGNING: 'required', GITHUB_ACTIONS: 'true', RUNNER_ENVIRONMENT: 'github-hosted',
    GITHUB_REPOSITORY: 'MonsterXia/scrcpy-plus', GITHUB_REF: 'refs/heads/master', GITHUB_REF_PROTECTED: 'true',
    GITHUB_EVENT_NAME: 'workflow_dispatch', GITHUB_JOB: 'windows-signed-release',
    WINDOWS_PUBLISHER: 'CN=Fixture, O=Example', WINDOWS_SIGNING_ACCOUNT: 'fixture',
    WINDOWS_SIGNING_PROFILE: 'fixture-profile', WINDOWS_SIGNING_ENDPOINT: 'https://eus.codesigning.azure.net',
    AZURE_CLIENT_ID: 'fictional-client', AZURE_TENANT_ID: 'fictional-tenant', AZURE_CLIENT_SECRET: 'fictional-secret',
  })
  const flags = ['--no-publish', '--windows-release']
  const signed = await releasePack(flags, target)
  assert.equal(signed.publish, 'never')
  assert.equal(signed.config.forceCodeSigning, true)
  const options = signed.config.win
  assert.doesNotMatch(JSON.stringify(signed), /fictional/)
  assert.deepEqual(options.azureSignOptions, {
    publisherName: env.WINDOWS_PUBLISHER, endpoint: env.WINDOWS_SIGNING_ENDPOINT,
    codeSigningAccountName: 'fixture', certificateProfileName: 'fixture-profile',
    fileDigest: 'SHA256', timestampDigest: 'SHA256', timestampRfc3161: 'http://timestamp.acs.microsoft.com',
  })
  const { WinPackager } = require('app-builder-lib')
  const signs = file => WinPackager.prototype.shouldSignFile.call({ platformSpecificBuildOptions: options }, path.resolve(file), true)
  const stem = manifest.productName + '-' + manifest.version + '-win-x64'
  for (const file of [manifest.productName + '.exe', stem + '.exe', stem + '.__uninstaller.exe']) assert.ok(signs(file))
  for (const file of ['hdc.exe', 'ios-device.exe', 'ios-sign.exe', 'Other ' + manifest.productName + '.exe']) assert.ok(!signs(file))
  for (const key of Object.keys(env)) {
    await assert.rejects(releasePack(flags, { ...target, env: { ...env, [key]: '' } }), error => {
      assert.doesNotMatch(error.message, /fictional/)
      return /Windows|signing/.test(error.message)
    }, key)
  }
  for (const argv of [[], ['--windows-release'], [...flags, '--mit-candidate'], [...flags, '--publish'], [...flags, '--adhoc-sign']]) {
    await assert.rejects(releasePack(argv, target), /Windows signing/)
  }
  for (const change of [{ GITHUB_REF: 'refs/heads/other' }, { GITHUB_EVENT_NAME: 'pull_request' },
    { WINDOWS_SIGNING_ENDPOINT: 'https://eus.codesigning.azure.net.invalid' }, { WINDOWS_PUBLISHER: ' ' }]) {
    await assert.rejects(releasePack(flags, { ...target, env: { ...env, ...change } }), /signing/)
  }
})

test('pack blocks incomplete desktop notices before building', async () => {
  await assert.rejects(releasePack([], {
    verifyNotices: async () => { throw new Error('Missing desktop notice') },
    build: async () => assert.fail('packager ran with incomplete notices'),
  }), /Missing desktop notice/)
})

test('pack refuses changed Android staging before launching the packager', async () => {
  await assert.rejects(releasePack([], {
    verifyAndroid: async () => { throw new Error('Unexpected staged Android members') },
    build: async () => assert.fail('packager ran with invalid Android resources'),
  }), /Unexpected staged Android members/)
})

test('pack refuses missing USB relink materials before launching the packager', async () => {
  await assert.rejects(releasePack([], {
    verifyUsb: async () => { throw new Error('Missing USB source') },
    build: async () => assert.fail('packager ran without the USB source archive'),
  }), /Missing USB source/)
})

test('pack refuses changed iOS staging before launching the packager', async () => {
  await assert.rejects(releasePack([], {
    verifyIos: async () => { throw new Error('Unexpected iOS helper member: stale.txt') },
    build: async () => assert.fail('packager ran with invalid iOS resources'),
  }), /Unexpected iOS helper member/)
})

for (const platform of ['darwin', 'win32']) test(`${platform} includes only desktop entries even with old diagnostics in dist`, async () => {
  // electron-builder normalizes only the top-level files field. A second
  // platform matcher with exclusions alone implicitly includes **/*.
  const { doMergeConfigs } = require('app-builder-lib/out/util/config/config')
  const { getMainFileMatchers } = require('app-builder-lib/out/fileMatcher')
  const options = await releasePack([], { platform, arch: 'x64' })
  const config = doMergeConfigs([options.config])
  const info = { projectDir: stage, buildResourcesDir: 'build', config, debugLogger: {} }
  const expand = pattern => pattern.replaceAll('${arch}', 'x64')
  const dest = path.resolve('release', 'app')
  const args = [stage, dest, expand, config[platform === 'darwin' ? 'mac' : 'win']]
  const filters = getMainFileMatchers(...args, { info }, path.dirname(dest), false).map(m => m.createFilter())
  const stat = { isDirectory: () => false }
  const included = file => filters.some(filter => filter(path.join(stage, file), stat))
  for (const name of ['main/index.js', 'preload/index.js', 'renderer/index.html', 'LICENSE', 'THIRD_PARTY_NOTICES.txt', 'package.json', 'cli/index.cjs', 'cli/mcp.cjs', 'cli/THIRD_PARTY_LICENSES.txt'])
    assert.ok(included(name), name)
  for (const name of ['display/renderer/assets/old.css', 'diagnostics/report.json', 'cli/unlisted.cjs', 'old.tgz'])
    assert.equal(included(name), false, name)
})

test('pack emits the exact desktop targets, deployment filters and output paths', async () => {
  const { config } = await releasePack([])
  const { afterExtract, ...plain } = config
  assert.equal(afterExtract, (await runtimeNotices).retainElectronNotices)
  assert.deepEqual(structuredClone(plain), {
    appId: 'io.scrcpyplus.desktop',
    directories: { output: `../release/${manifest.version}` },
    asarUnpack: ['node_modules/**/*.node'],
    files: [
      'main', 'preload', 'renderer', 'LICENSE', 'THIRD_PARTY_NOTICES.txt',
      'cli/index.cjs', 'cli/mcp.cjs', 'cli/THIRD_PARTY_LICENSES.txt',
      '!node_modules/usb/libusb/examples/{ezusb.c,ezusb.h,fxload.c}',
      '!node_modules/usb/{test,libusb/tests}/**',
      '!node_modules/usb/prebuilds/!(darwin-x64+arm64)/**',
    ],
    extraResources: {
      from: 'resources', to: './', filter: ['**/*', '!airplay', '!airplay/**', '!**/plus_airplay.node'],
    },
    artifactName: '${productName}-${version}-${os}-${arch}.${ext}',
    nsis: { allowToChangeInstallationDirectory: true, oneClick: false },
    win: {
      extraFiles: [{ from: '../vendor/nsis', to: 'licenses/nsis', filter: ['**/*', '!StdUtils-*'] }],
      target: [{ target: 'nsis' }],
    },
    mac: {
      icon: 'mac-icon/icon.icns',
      extendInfo: {
        CFBundleIconName: 'Icon',
        NSCameraUsageDescription: 'Send the selected mirror to the Scrcpy Plus virtual camera. 将所选投屏发送到 Scrcpy Plus 虚拟摄像头。',
      },
      extraResources: [{ from: 'build/mac-icon/Assets.car', to: 'Assets.car' }],
      signIgnore: ['/ios-provisioning/device/_internal/tzdata/'],
      electronLanguages: ['zh_CN', 'en'],
      target: [{ target: 'dmg' }],
    },
    publish: { ...manifest.publish, channel: 'latest' },
  })
  for (const output of ['custom output/with spaces', path.resolve('absolute output')]) {
    const { config } = await releasePack([], { env: { SCRCPY_PLUS_PACK_OUTPUT: output } })
    assert.equal(config.directories.output, path.resolve(output))
  }
})

test('non-arm64 Mac keeps its channel macro while Windows and Linux use latest', async () => {
  for (const [platform, arch, channel] of [
    ['darwin', 'x64', 'latest-${arch}'], ['win32', 'x64', 'latest'], ['linux', 'x64', 'latest'],
  ]) {
    const calls = []
    const { config } = await releasePack([], { platform, arch, calls })
    assert.equal(config.publish.channel, channel)
    assert.equal(config.afterPack, undefined)
    assert.equal(config.linux, undefined)
    assert.equal(config.nsis.include, platform === 'win32' ? nsisInclude : undefined)
    const expected = ['chdir', 'read manifest', 'license', 'harmonyMembers', 'verify']
    expected.push(...(platform === 'win32' ? ['mkdtemp', 'prepare', 'build', 'remove'] : ['build']))
    assert.deepEqual(calls, expected)
  }
})

test('Windows removes the private templates when preparation or packing rejects', async () => {
  for (const operation of ['prepare', 'build']) {
    const failure = new Error(operation)
    const calls = []
    await assert.rejects(releasePack([], {
      platform: 'win32', arch: 'x64', calls,
      [operation]: async () => { throw failure },
    }), error => error === failure)
    assert.deepEqual(calls, [
      'chdir', 'read manifest', 'license', 'harmonyMembers', 'verify', 'mkdtemp', 'prepare',
      ...(operation === 'build' ? ['build'] : []), 'remove',
    ])
  }
})

test('resource verification failure stops dispatch and NSIS template preparation', async () => {
  const calls = []
  await assert.rejects(releasePack([], {
    platform: 'win32', arch: 'x64', calls,
    verify: async () => { throw new Error('invalid staged resources') },
  }), /invalid staged resources/)
  assert.deepEqual(calls, ['chdir', 'read manifest', 'license', 'harmonyMembers', 'verify'])
})

test('pack filters USB tests and keeps the prebuild for the packaging target', async () => {
  const { getNodeModuleFileMatcher } = require('app-builder-lib/out/fileMatcher.js')
  const { doMergeConfigs } = require('app-builder-lib/out/util/config/config.js')
  const prebuilds = ['darwin-x64+arm64', 'win32-x64', 'win32-arm64', 'win32-ia32', 'linux-x64']
  for (const [platform, arch, expected] of [
    ['mac', 'arm64', 'darwin-x64+arm64'], ['mac', 'x64', 'darwin-x64+arm64'],
    ['win', 'x64', 'win32-x64'], ['win', 'arm64', 'win32-arm64'], ['win', 'ia32', 'win32-ia32'],
  ]) {
    const options = await releasePack(['--no-publish'], { platform: platform === 'mac' ? 'darwin' : 'win32', arch })
    const config = doMergeConfigs([options.config])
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
  for (const flags of [['--adhoc-sign'], ['--publish'], ['--publish', '--no-publish']]) {
    const calls = []
    await assert.rejects(releasePack(['--release', ...flags], { calls }), /incompatible/)
    assert.deepEqual(calls, [])
  }
  for (const platform of ['win32', 'linux']) {
    const calls = []
    await assert.rejects(releasePack(['--release'], { platform, calls }), /requires macOS/)
    assert.deepEqual(calls, [])
  }
})

test('ordinary PR packaging stays ad-hoc without release hooks', async () => {
  const { config } = await releasePack(['--no-publish', '--adhoc-sign'])
  assert.equal(config.mac.identity, '-')
  assert.equal(config.mac.notarize, false)
  assert.equal(config.afterPack, (await hostUsb).installMacPackageUsb)
  assert.equal(config.artifactBuildCompleted, undefined)
  assert.equal(config.forceCodeSigning, undefined)
  const { config: windows } = await releasePack(['--adhoc-sign'], { platform: 'win32', arch: 'x64' })
  assert.equal(windows.afterPack, undefined)
})

test('release packaging requires Developer ID, notarization and DMG finalization', async () => {
  const { config, publish } = await releasePack(['--no-publish', '--release'], { env: {
    APPLE_KEYCHAIN_PROFILE: 'test-profile', APPLE_TEAM_ID: 'TESTTEAM01', CSC_LINK: 'fixture.p12',
  } })
  assert.equal(config.forceCodeSigning, true)
  assert.equal(config.mac.type, 'distribution')
  assert.equal(config.mac.hardenedRuntime, true)
  assert.equal(config.mac.notarize, true)
  assert.deepEqual(JSON.parse(JSON.stringify(config.mac.target)), [{ target: 'dmg' }, { target: 'zip' }])
  assert.equal(config.dmg.sign, true)
  assert.equal(typeof config.afterSign, 'function')
  assert.equal(typeof config.artifactBuildCompleted, 'function')
  assert.equal(config.afterPack, (await hostUsb).installMacPackageUsb)
  assert.equal(publish, 'never')
})

test('ordinary and MIT candidate builds both preflight even a stale AGPL stage before packaging', async () => {
  for (const flags of [[], ['--no-publish']]) {
    const calls = []
    await assert.rejects(releasePack(['--mit-candidate', '--publish', ...flags], { calls }), /cannot be published/)
    assert.deepEqual(calls, ['chdir', 'read manifest'])
  }
  for (const args of [['--mit-candidate'], []]) {
    const calls = []
    await assert.rejects(releasePack(args, {
      license: 'AGPL-3.0', calls, check: async () => { throw Error('restricted fixture') },
    }), /restricted fixture/)
    assert.deepEqual(calls, ['chdir', 'read manifest', 'license'])
    calls.length = 0
    const { publish } = await releasePack(args, { calls })
    assert.equal(publish, 'never')
    assert.deepEqual(calls, ['chdir', 'read manifest', 'license', 'harmonyMembers', 'verify', 'build'])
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

test('MIT candidates require one matching USB stream declaration before the target dependencies', async t => {
  const { checkInstallerLicense } = await import('../script/lib/installer-license.mjs')
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'installer-usb-stream-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const helper = path.join(root, 'resources', 'ios-provisioning')
  const internal = path.join(helper, 'device', '_internal')
  fs.mkdirSync(internal, { recursive: true })
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ license: 'MIT' }))
  fs.writeFileSync(path.join(root, 'resources', 'platform-backends.json'), '{}')
  const notices = path.join(helper, 'THIRD_PARTY_NOTICES.txt')
  const manifest = (files, platform, arch) => fs.writeFileSync(path.join(helper, 'manifest.json'),
    JSON.stringify({ platform, arch, files: files.map(file => ({ file })) }))
  const current = 'scrcpy-plus-ios-usb-stream 0.1.0 — MIT'
  const old = 'scrcpy-plus-ios-usb-stream 0.1.0 — AGPL-3.0'
  const blocked = () => assert.rejects(checkInstallerLicense(root), /USB stream license declaration/)
  const mac = 'aarch64-apple-darwin'
  const win = 'x86_64-pc-windows-msvc'
  manifest(['device/ios_usb_stream.dll/metadata', 'device/_internal/ios_usb_stream.dll.old'])
  await checkInstallerLicense(root)
  for (const [file, platform, arch, target, other, newline] of [
    ['libios_usb_stream.dylib', 'darwin', 'arm64', mac, win, '\n'],
    ['ios_usb_stream.dll', 'win32', 'x64', win, mac, '\r\n'],
  ]) {
    const library = path.join(internal, file)
    const listed = platform === 'win32' ? 'device\\_internal\\IOS_USB_STREAM.DLL' : 'device/_internal/' + file
    const heading = 'Rust USB stream dependencies (' + target + ')'
    const wrong = 'Rust USB stream dependencies (' + other + ')'
    const write = (...lines) => fs.writeFileSync(notices, [...lines, ''].join(newline))
    const valid = () => write('Python notices', '', current, '', heading, 'smoltcp 0.14.0 — 0BSD',
      'Rust signing component dependencies', 'scrcpy-plus-ios-sign 0.1.0 — MIT', 'WDA')

    // A manifest entry alone must trigger the check, including Windows paths on a Mac host.
    manifest([listed], platform, arch)
    await blocked()
    for (const lines of [
      [heading], [current], [heading, current], [current, wrong], [current, heading, wrong],
      [current, heading, heading], [current, current, heading], [old, heading],
      [current.replace('0.1.0', '0.2.0'), heading], [current + ' OR Apache-2.0', heading],
      ['prefix ' + current, heading], [old, current, heading], [current, heading, 'WDA', old],
      [current, heading, 'Rust signing component dependencies', current],
    ]) {
      write(...lines)
      await blocked()
    }
    valid()
    await checkInstallerLicense(root)
    manifest([listed], platform, 'wrong')
    await blocked()
    manifest([listed], platform === 'win32' ? 'darwin' : 'win32', arch)
    await blocked()

    // The staged copy and manifest describe the same component, not two declarations.
    fs.writeFileSync(library, 'library')
    manifest([listed, platform === 'win32' ? 'ios-sign.exe' : 'ios-sign'], platform, arch)
    await checkInstallerLicense(root)
    manifest([])
    await checkInstallerLicense(root)
    write(old, heading)
    await blocked()
    fs.unlinkSync(notices)
    await blocked()
    valid()
    manifest([platform === 'win32' ? 'libios_usb_stream.dylib' : 'ios_usb_stream.dll'])
    await blocked()
    fs.unlinkSync(library)
    fs.unlinkSync(notices)
  }

  manifest(['ios-sign', 'device/_internal/libios_usb_stream.dylib'])
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ license: 'AGPL-3.0' }))
  fs.writeFileSync(notices, [old, 'Rust USB stream dependencies (' + mac + ')',
    'Rust signing component dependencies', 'scrcpy-plus-ios-sign 0.1.0 — AGPL-3.0', 'WDA'].join('\n'))
  await assert.rejects(checkInstallerLicense(root), error => {
    assert.match(error.message, /desktop \(AGPL-3\.0\)/)
    assert.match(error.message, /scrcpy-plus-ios-sign 0\.1\.0 \(AGPL-3\.0\)/)
    assert.match(error.message, /scrcpy-plus-ios-usb-stream 0\.1\.0 \(AGPL-3\.0\)/)
    return true
  })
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

test('Windows verifies the completed installer against the private extractor build', async () => {
  const calls = []
  const options = await releasePack([], { platform: 'win32', arch: 'x64', calls })
  await options.config.artifactBuildCompleted({ file: 'package.7z' })
  await options.config.artifactBuildCompleted({ file: 'installer.exe' })
  assert.deepEqual(calls.filter(name => name.endsWith('.exe') || name.endsWith('.7z')), ['installer.exe'])
})

test('Windows plugin and payload checks keep historical installers separate', () => {
  execFileSync(process.platform === 'win32' ? 'python' : 'python3', ['-B', 'test/test_nsis_stdutils.py'])
})

test('private NSIS templates replace StdUtils and both installer extraction paths', async t => {
  const { prepareShortcutTemplates } = await import('../script/lib/nsis-shortcuts.mjs')
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'scrcpy-extractor-test-'))
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }))
  const include = await prepareShortcutTemplates(directory)
  assert.match(fs.readFileSync(include, 'utf8'), /!addplugindir \/x86-unicode/)
  assert.match(fs.readFileSync(include, 'utf8'), /!include "installer-helpers.nsh"/)
  const helpers = fs.readFileSync(path.join(directory, 'installer-helpers.nsh'), 'utf8')
  for (const op of ['TestParameter', 'GetAllParameters', 'GetParentPath', 'ExecShellAsUser']) {
    assert.ok(helpers.includes('!define StdUtils.' + op + ' "!insertmacro Scrcpy'))
  }
  assert.doesNotMatch(helpers, /StdUtils::/)
  // CommandLineToArgvW supplies pointers to variable-length strings. An
  // inline &wN array would read N characters even for a short /S argument.
  assert.doesNotMatch(helpers, /\*\$\d+\(\s*&w/i)
  assert.match(helpers, /lstrcpynW\(w \.r7, p r6, i \$\{NSIS_MAX_STRLEN\}\)/i)
  const script = fs.readFileSync(path.join(directory, 'extractAppPackage.nsh'), 'utf8')
  assert.doesNotMatch(script, /^ *Nsis7z::Extract/im)
  assert.equal((script.match(/scrcpy7z::Extract [^\n]+\n +\$\{If\} \$\{Errors\}\n +SetErrorLevel 1\n +Abort/g) ?? []).length, 2)
})
