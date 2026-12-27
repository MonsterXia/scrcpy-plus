const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const { createHash, X509Certificate } = require('node:crypto')
const hash = bytes => createHash('sha256').update(bytes).digest('hex')
const lgplLicense = 'native/ios-sign/forks/apple-codesign-quick/LICENSE'
const isideloadLicense = 'native/ios-sign/forks/isideload/LICENSE'
const fixtureHead = 'a'.repeat(40)
const appleNotice = 'forks/APPLE-CERTIFICATES.txt'
const appleChains = [
  ['forks/apple-codesign-quick/assets/AppleIncRootCertificate.cer', 'forks/apple-codesign-quick/assets/AppleWWDRCAG3.cer'],
  ['forks/isideload/src/assets/apple_root.cer', 'forks/isideload/src/assets/AppleWWDRCAG3.cer'],
]
const appleInputs = [appleNotice, ...appleChains.flat()]

function writeAppleInputs(write) {
  for (const file of appleInputs) {
    const source = 'native/ios-sign/' + file
    write(source, fs.readFileSync(source))
  }
}

function fixture(t) {
  // Match the canonical project path used by Node's module loader on macOS.
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ios-build-cache-')))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const write = (file, value) => {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true })
    fs.writeFileSync(path.join(root, file), value)
  }
  return { root, write }
}

test('WDA patch upgrades use a new source cache and preserve legacy or edited source', t => {
  const { root, write } = fixture(t)
  write('script/ios-wda.mjs', fs.readFileSync('script/ios-wda.mjs'))
  const commit = 'a'.repeat(40), sourceName = 'WebDriverAgent-' + commit
  write(`archive/${sourceName}/WebDriverAgent.xcodeproj/project.pbxproj`, 'project')
  write(`archive/${sourceName}/socket.m`, 'loopback-old\n')
  write(`archive/${sourceName}/session.m`, 'original\n')
  const display = (file, find, replace) => {
    write(`archive/${sourceName}/${file}`, find)
    return { file, find, replace, sha256: hash(find), patchedSha256: hash(replace) }
  }
  const branding = {
    runner: display('Runner/Info.plist', 'Mobilerun', 'Scrcpy Plus'),
    broadcast: display('Broadcast/Info.plist', 'WebDriverAgent Broadcast', 'Scrcpy Plus Broadcast'),
    stopped: display('Broadcast/Handler.m', 'WebDriverAgent stopped the broadcast', 'Scrcpy Plus stopped the broadcast'),
    disconnected: display('Broadcast/Client.m', 'Lost the connection to WebDriverAgent', 'Lost the connection to Scrcpy Plus'),
    catalog: {
      ...display('AppIcon.appiconset/Contents.json', 'icon-1024.png', 'scrcpy-plus-1024.png'),
      upstreamIconSha256: hash('upstream icon'), iconSha256: hash('project icon'),
    },
  }
  write(`archive/${sourceName}/AppIcon.appiconset/icon-1024.png`, 'upstream icon')
  write('vendor/ios-wda/scrcpy-plus-1024.png', 'project icon')
  write(`build/ios-wda/${sourceName}/WebDriverAgent.xcodeproj/project.pbxproj`, 'legacy project')
  write(`build/ios-wda/${sourceName}/socket.m`, 'user edits must survive')
  const archive = path.join(root, `build/ios-wda/${commit}.tar.gz`)
  const tar = spawnSync('tar', ['-czf', archive, '-C', path.join(root, 'archive'), sourceName], { encoding: 'utf8' })
  assert.equal(tar.status, 0, tar.stderr)
  const manifest = {
    commit, branding, archive: 'https://invalid.example/no-network', sha256: hash(fs.readFileSync(archive)),
    localPatch: { file: 'socket.m', find: 'loopback-old', replace: 'loopback-new', sha256: hash('loopback-old\n'), patchedSha256: hash('loopback-new\n') },
  }
  function prepare(version) {
    const patch = `--- a/session.m\n+++ b/session.m\n@@ -1 +1 @@\n-original\n+${version}\n`
    write('vendor/ios-wda/session.patch', patch)
    manifest.sessionOwnershipPatch = { file: 'session.patch', target: 'session.m', sha256: hash(patch), sourceSha256: hash('original\n'), patchedSha256: hash(version + '\n') }
    write('vendor/ios-wda/manifest.json', JSON.stringify(manifest))
    return spawnSync(process.execPath, ['script/ios-wda.mjs', 'fetch'], { cwd: root, encoding: 'utf8' })
  }
  const expectedIcon = branding.catalog.upstreamIconSha256
  branding.catalog.upstreamIconSha256 = hash('unknown icon')
  assert.match(prepare('version-one').stderr, /branding checksum mismatch: icon-1024.png/)
  branding.catalog.upstreamIconSha256 = expectedIcon
  const first = prepare('version-one')
  assert.equal(first.status, 0, first.stderr)
  const firstSource = first.stdout.trim().split('\n').at(-1)
  assert.equal(fs.readFileSync(path.join(firstSource, 'session.m'), 'utf8'), 'version-one\n')
  assert.equal(prepare('version-one').status, 0)
  for (const spec of Object.values(branding)) {
    assert.equal(fs.readFileSync(path.join(firstSource, spec.file), 'utf8'), spec.replace)
  }
  const icons = path.join(firstSource, 'AppIcon.appiconset')
  assert.deepEqual(fs.readdirSync(icons).sort(), ['Contents.json', branding.catalog.replace])
  const icon = path.join(icons, branding.catalog.replace)
  assert.equal(fs.readFileSync(icon, 'utf8'), 'project icon')
  fs.writeFileSync(icon, 'user edit')
  assert.match(prepare('version-one').stderr, /branding checksum mismatch: scrcpy-plus-1024.png/)
  assert.equal(fs.readFileSync(icon, 'utf8'), 'user edit')
  const second = prepare('version-two')
  assert.equal(second.status, 0, second.stderr)
  const secondSource = second.stdout.trim().split('\n').at(-1)
  assert.notEqual(secondSource, firstSource)
  assert.equal(fs.readFileSync(path.join(secondSource, 'session.m'), 'utf8'), 'version-two\n')
  assert.equal(fs.readFileSync(path.join(firstSource, 'session.m'), 'utf8'), 'version-one\n')
  assert.equal(fs.readFileSync(path.join(root, `build/ios-wda/${sourceName}/socket.m`), 'utf8'), 'user edits must survive')
  fs.writeFileSync(path.join(secondSource, 'session.m'), 'unknown edits')
  const edited = prepare('version-two')
  assert.notEqual(edited.status, 0)
  assert.match(edited.stderr, /Unexpected WDA source/)
  assert.equal(fs.readFileSync(path.join(secondSource, 'session.m'), 'utf8'), 'unknown edits')
})

const usbInputs = [
  'script/build-ios-usb-stream.mjs', 'script/lib/ios-cargo.mjs', 'script/ios-usb-stream-notices.mjs',
  'native/ios-usb-stream/Cargo.toml', 'native/ios-usb-stream/Cargo.lock', 'native/ios-usb-stream/ios_usb_stream.h',
  'native/ios-usb-stream/src/lib.rs', 'native/ios-usb-stream/src/ffi.rs', 'native/ios-usb-stream/src/frames.rs',
]

const wdaInputs = [
  'vendor/ios-wda/manifest.json', 'vendor/ios-wda/session-ownership.patch', 'vendor/ios-wda/LICENSE',
  'vendor/ios-wda/scrcpy-plus-1024.png',
  'vendor/ios-wda/source-attributions.txt', 'vendor/ios-sign/registry/Apache-2.0.txt',
]

function writeWdaInputs(write) {
  for (const file of ['script/ios-wda-notices.mjs', ...wdaInputs]) write(file, fs.readFileSync(file))
}

function writeUsbInputs(root, write) {
  write('native/ios-device/usb_stream.py', 'fixture')
  for (const file of usbInputs) write(file, fs.readFileSync(file))
  fs.cpSync('vendor/ios-usb-stream', path.join(root, 'vendor/ios-usb-stream'), { recursive: true })
}

function cargoReport(...messages) {
  return [...messages, { reason: 'build-finished', success: true }]
    .map(message => JSON.stringify(message)).join('\r\n') + '\r\n'
}

test('provisioning refreshes an existing default unsigned app before packaging it', t => {
  const { root, write } = fixture(t)
  writeAppleInputs(write)
  writeUsbInputs(root, write)
  fs.symlinkSync(path.resolve('node_modules'), path.join(root, 'node_modules'), 'junction')
  write('vendor/ios-sign/registry/manifest.json', '{}')
  write(isideloadLicense, fs.readFileSync(isideloadLicense))
  write(lgplLicense, fs.readFileSync(lgplLicense))
  write('script/build-ios-provisioning.mjs', fs.readFileSync('script/build-ios-provisioning.mjs'))
  write('script/ios-provisioning-resources.mjs', fs.readFileSync('script/ios-provisioning-resources.mjs'))
  writeWdaInputs(write)
  write('native/ios-sign/LICENSE', 'fixture')
  const app = 'build/ios-wda/unsigned/Build/Products/Debug-iphoneos/WebDriverAgentRunner-Runner.app'
  write(app, 'previous Runner')
  // Only the expensive/external compilation boundary is replaced. Real build
  // orchestration, filesystem, packaging selection and cache hashing execute.
  write('script/ios-wda.mjs', `import fs from 'node:fs'; fs.writeFileSync(${JSON.stringify(app)}, 'current Runner')`)
  write('native/ios-device/package_wda.py', "require('node:fs').copyFileSync(process.argv[2], process.argv[3])")
  for (const file of ['LICENSES/MIT.txt', 'native/ios-sign/Cargo.toml', 'native/ios-sign/Cargo.lock', 'native/ios-sign/src/main.rs', 'native/ios-device/device.py', 'native/ios-device/usb_services.py', 'native/ios-device/usb_rsd.py', 'native/ios-device/developer_lockdown.py', 'native/ios-device/rsd_session.py', 'native/ios-device/xpc_values.py', 'native/ios-device/xpc_transport.py', 'native/ios-device/ddi_mount.py', 'native/ios-device/ddi_images.py', 'native/ios-device/image_service.py', 'native/ios-device/ddi_ticket.py', 'native/ios-device/cryptex_service.py', 'native/ios-device/core_launch.py', 'native/ios-device/dtx_connection.py', 'native/ios-device/dtx_archive.py', 'native/ios-device/dtx_wire.py', 'native/ios-device/instruments.py', 'native/ios-device/trace_record.py', 'native/ios-device/workspace.py', 'native/ios-device/web_inspection.py', 'native/ios-device/ios-device.spec', 'native/ios-device/requirements.lock', 'native/ios-device/validate_ipa.py', 'native/ios-device/notices.py']) write(file, 'fixture')
  write('native/ios-device/validate_ipa.py', `
    require('node:assert/strict').equal(process.argv[3], '--require-branding')
    require('node:fs').writeFileSync('validated', require('node:fs').readFileSync(process.argv[2]))
  `)
  write('preload.cjs', `const cp = require('node:child_process'); const real = cp.spawnSync;
    cp.spawnSync = (file, args, options) => file === 'cargo' ? {status: 23} : real(file, args, options);
    require('node:module').syncBuiltinESMExports(); Object.defineProperty(process, 'platform', {value:'darwin'});
    Object.defineProperty(process, 'arch', {value:'arm64'});`)
  const env = { ...process.env, IOS_PYTHON: process.execPath }
  delete env.IOS_WDA_APP; delete env.IOS_WDA_IPA; delete env.IOS_SIGN_RELEASE_DIR
  const result = spawnSync(process.execPath, ['--require', './preload.cjs', 'script/build-ios-provisioning.mjs'], { cwd: root, env, encoding: 'utf8' })
  assert.match(result.stderr, /cargo failed/)
  assert.equal(fs.readFileSync(path.join(root, 'validated'), 'utf8'), 'current Runner')
  assert.equal(fs.readFileSync(path.join(root, 'build/ios-provisioning/WDA.ipa'), 'utf8'), 'current Runner')
})

// Run in the fixture's child process. Keep the real build and notice modules
// so that the tests cross both Cargo boundaries and the PyInstaller handoff.
function mockProvisioningTools(windows) {
  const cp = require('node:child_process')
  const fs = require('node:fs')
  const path = require('node:path')
  const assert = require('node:assert/strict')
  Object.defineProperty(process, 'platform', { value: windows ? 'win32' : 'darwin' })
  Object.defineProperty(process, 'arch', { value: windows ? 'x64' : 'arm64' })
  const filename = windows ? 'ios_usb_stream.dll' : 'libios_usb_stream.dylib'
  const inherited = process.env.IOS_USB_STREAM_LIBRARY
  let library
  cp.execFileSync = (file, args, options) => {
    assert.equal(file, 'cargo')
    assert.ok(args.includes('--locked'))
    const target = args[args.indexOf('--target') + 1]
    const manifest = args[args.indexOf('--manifest-path') + 1]
    assert.equal(manifest, 'native/ios-usb-stream/Cargo.toml')
    console.log('USB cargo', args[0], target)
    assert.equal(args[0], 'tree')
    if (process.env.FIXTURE_REUSE_USB === '1') fs.writeFileSync(library, 'later build')
    const pins = JSON.parse(fs.readFileSync('vendor/ios-usb-stream/manifest.json'))
    const rows = Object.entries(pins).map(([name, pin]) => name + ' v' + pin.version + '|' + pin.license + '|' + pin.repository)
    return ['scrcpy-plus-ios-usb-stream v0.1.0 (' + options.cwd + ')|MIT|', ...rows].join('\n')
  }
  cp.spawnSync = (file, args, options) => {
    if (args[0] === 'native/ios-device/validate_ipa.py') {
      assert.equal(args[2], '--require-branding')
      console.log('Validated WDA branding')
    }
    if (file === 'git') {
      assert.ok(process.env.IOS_SIGN_RELEASE_DIR, 'Local signer builds must not require Git')
      assert.deepEqual(args, ['rev-parse', '--verify', 'HEAD'])
      const head = process.env.FIXTURE_GIT_HEAD
      return { status: head ? 0 : 128, stdout: (head || '') + '\r\n' }
    }
    if (file === 'cargo' && args[0] === 'build') {
      const target = args[args.indexOf('--target') + 1]
      const manifest = args[args.indexOf('--manifest-path') + 1]
      assert.equal(target, windows ? 'x86_64-pc-windows-msvc' : 'aarch64-apple-darwin')
      for (const flag of ['--locked', '--release', '--message-format=json-render-diagnostics']) assert.ok(args.includes(flag))
      const usb = args.includes('--lib')
      if (usb) {
        assert.equal(manifest, 'native/ios-usb-stream/Cargo.toml')
        const flags = options.env.CARGO_ENCODED_RUSTFLAGS.split('\x1f')
        assert.ok(flags.includes('-Cprefer-dynamic=no'))
        assert.ok(flags.includes(windows ? '-Ctarget-feature=+crt-static' : '-Clink-arg=-Wl,-install_name,@rpath/' + filename))
        library = path.join(options.env.CARGO_TARGET_DIR, target, 'release', filename)
      } else {
        assert.equal(manifest, 'native/ios-sign/Cargo.toml')
        assert.equal(args[args.indexOf('--bin') + 1], 'scrcpy-plus-ios-sign')
        assert.equal(options.env.CARGO_ENCODED_RUSTFLAGS, process.env.CARGO_ENCODED_RUSTFLAGS)
      }
      console.log(usb ? 'USB cargo build' : 'cargo invoked build', target)
      const stdout = fs.readFileSync(usb ? 'cdylib.jsonl' : 'bin.jsonl', 'utf8')
      return { status: 0, stdout }
    }
    if (file === 'cargo') console.log('cargo invoked', args[0])
    if (args[1] === 'PyInstaller') {
      assert.ok(library && path.isAbsolute(library), 'Build the USB library before freezing the helper')
      const input = options.env.IOS_USB_STREAM_LIBRARY
      assert.ok(path.isAbsolute(input))
      assert.equal(path.basename(input), filename)
      assert.equal(path.dirname(path.dirname(input)), path.resolve('build/ios-provisioning'))
      if (process.env.FIXTURE_FAIL_FREEZE === '1') return { status: 1 }
      const internal = path.join(args[args.indexOf('--distpath') + 1], 'ios-device', '_internal')
      fs.mkdirSync(internal, { recursive: true })
      fs.copyFileSync(input, path.join(internal, filename))
    } else {
      assert.equal((options.env || process.env).IOS_USB_STREAM_LIBRARY, inherited)
    }
    return { status: 0, stdout: fs.readFileSync('metadata.json', 'utf8') }
  }
  require('node:module').syncBuiltinESMExports()
}

function provisioningBuild(t, windows = process.platform === 'win32') {
  const { root, write } = fixture(t)
  writeAppleInputs(write)
  writeUsbInputs(root, write)
  fs.symlinkSync(path.resolve('node_modules'), path.join(root, 'node_modules'), 'junction')
  write('vendor/ios-sign/registry/manifest.json', '{}')
  write(isideloadLicense, fs.readFileSync(isideloadLicense))
  write(lgplLicense, fs.readFileSync(lgplLicense))
  write('script/build-ios-provisioning.mjs', fs.readFileSync('script/build-ios-provisioning.mjs'))
  write('script/ios-provisioning-resources.mjs', fs.readFileSync('script/ios-provisioning-resources.mjs'))
  for (const file of ['LICENSES/MIT.txt', 'native/ios-sign/Cargo.toml', 'native/ios-sign/Cargo.lock', 'native/ios-sign/src/main.rs', 'native/ios-device/device.py', 'native/ios-device/usb_services.py', 'native/ios-device/usb_rsd.py', 'native/ios-device/developer_lockdown.py', 'native/ios-device/rsd_session.py', 'native/ios-device/xpc_values.py', 'native/ios-device/xpc_transport.py', 'native/ios-device/ddi_mount.py', 'native/ios-device/ddi_images.py', 'native/ios-device/image_service.py', 'native/ios-device/ddi_ticket.py', 'native/ios-device/cryptex_service.py', 'native/ios-device/core_launch.py', 'native/ios-device/dtx_connection.py', 'native/ios-device/dtx_archive.py', 'native/ios-device/dtx_wire.py', 'native/ios-device/instruments.py', 'native/ios-device/trace_record.py', 'native/ios-device/workspace.py', 'native/ios-device/web_inspection.py', 'native/ios-device/ios-device.spec', 'native/ios-device/requirements.lock', 'native/ios-device/package_wda.py', 'native/ios-device/validate_ipa.py', 'native/ios-device/notices.py', 'script/ios-wda.mjs']) write(file, 'fixture')
  writeWdaInputs(write)
  write('input.ipa', 'unsigned Runner')
  const target = windows ? 'x86_64-pc-windows-msvc' : 'aarch64-apple-darwin'
  const filename = windows ? 'ios_usb_stream.dll' : 'libios_usb_stream.dylib'
  const library = `cargo output/${target}/release/${filename}`
  write(library, 'stream library')
  const signerName = 'scrcpy-plus-ios-sign' + (windows ? '.exe' : '')
  const executable = `cargo output/${target}/release/${signerName}`
  write(executable, 'current signer')
  write('native/ios-sign/target/release/' + signerName, 'obsolete signer')
  const artifacts = {}
  for (const [kind, name, crate, file] of [
    ['bin', 'scrcpy-plus-ios-sign', 'ios-sign', executable],
    ['cdylib', 'ios_usb_stream', 'ios-usb-stream', library],
  ]) {
    const absolute = path.join(root, file)
    const artifact = {
      reason: 'compiler-artifact', manifest_path: path.join(root, 'native', crate, 'Cargo.toml'),
      target: { name, kind: [kind], crate_types: [kind] }, fresh: true,
      filenames: [absolute + '.pdb', absolute], executable: kind === 'bin' ? absolute : null,
    }
    artifacts[kind] = artifact
    write(kind + '.jsonl', cargoReport({ ...artifact, manifest_path: path.join(root, 'dependency/Cargo.toml') }, artifact))
  }
  write('build/ios-provisioning/venv/' + (windows ? 'Scripts/python.exe' : 'bin/python'), 'python')
  const frozen = 'build/ios-provisioning/frozen/ios-device'
  write(frozen + (windows ? '/ios-device.exe' : '/ios-device'), 'helper')
  const signer = { name: 'scrcpy-plus-ios-sign', version: '0.1.0', source: null,
    license: 'MIT', manifest_path: path.join(root, 'native/ios-sign/Cargo.toml') }
  write('LICENSES/MIT.txt', fs.readFileSync('LICENSES/MIT.txt'))
  write('native/ios-sign/LICENSE', fs.readFileSync('native/ios-sign/LICENSE'))
  write('metadata.json', JSON.stringify({ packages: [signer] }))
  write('preload.cjs', `(${mockProvisioningTools})(${windows})`)
  const env = { ...process.env, FIXTURE_GIT_HEAD: fixtureHead, IOS_WDA_IPA: path.join(root, 'input.ipa'), CARGO_TARGET_DIR: path.join(root, 'cargo output') }
  delete env.IOS_SIGN_RELEASE_DIR
  const build = (extraEnv = {}) => spawnSync(process.execPath, ['--require', './preload.cjs', 'script/build-ios-provisioning.mjs'], { cwd: root, env: { ...env, ...extraEnv }, encoding: 'utf8' })
  return { root, write, signer, frozen, build, library, target, filename, artifacts, output: path.join(root, 'resources/ios-provisioning') }
}

for (const windows of [true, false]) {
  test(`provisioning stages the ${windows ? 'Windows' : 'macOS'} signer reported by Cargo with a custom target directory`, t => {
    const { build, output } = provisioningBuild(t, windows)
    const name = windows ? 'ios-sign.exe' : 'ios-sign'
    const result = build()
    assert.equal(result.status, 0, result.stderr)
    const cached = build()
    assert.equal(cached.status, 0, cached.stderr)
    assert.match(cached.stdout, /already current/)
    assert.doesNotMatch(cached.stdout, /cargo/)
    assert.equal(fs.readFileSync(path.join(output, name), 'utf8'), 'current signer')
    const manifest = JSON.parse(fs.readFileSync(path.join(output, 'manifest.json')))
    assert.equal(manifest.files.find(entry => entry.file === name)?.sha256, hash('current signer'))
  })

  test(`provisioning freezes the reported ${windows ? 'Windows' : 'macOS'} USB library when another build reuses the path`, t => {
    const { root, build, output, filename, library } = provisioningBuild(t, windows)
    const result = build({ FIXTURE_REUSE_USB: '1' })
    assert.equal(result.status, 0, result.stderr)
    assert.equal(fs.readFileSync(path.join(root, library), 'utf8'), 'later build')
    const member = 'device/_internal/' + filename
    assert.equal(fs.readFileSync(path.join(output, member), 'utf8'), 'stream library')
    const manifest = JSON.parse(fs.readFileSync(path.join(output, 'manifest.json')))
    assert.equal(manifest.files.find(entry => entry.file === member)?.sha256, hash('stream library'))
    const cached = build()
    assert.match(cached.stdout, /already current/)
    assert.doesNotMatch(cached.stdout, /cargo/)
  })
}

test('provisioning keeps the reported signer bytes when a later tool reuses the output path', t => {
  const { root, write, build, artifacts, output } = provisioningBuild(t)
  const { bin } = artifacts
  const custom = 'configured output/' + path.basename(bin.executable)
  const executable = path.join(root, custom)
  write(custom, 'configured signer')
  write('bin.jsonl', cargoReport({ ...bin, executable, filenames: [executable], fresh: false }))
  fs.appendFileSync(path.join(root, 'preload.cjs'), `
    const cp = require('node:child_process')
    const spawn = cp.spawnSync
    cp.spawnSync = (file, args, options) => {
      if (file === 'cargo' && args[0] === 'metadata') require('node:fs').writeFileSync(${JSON.stringify(custom)}, 'later build')
      return spawn(file, args, options)
    }
    require('node:module').syncBuiltinESMExports()`)
  const result = build()
  assert.equal(result.status, 0, result.stderr)
  assert.equal(fs.readFileSync(executable, 'utf8'), 'later build')
  const name = process.platform === 'win32' ? 'ios-sign.exe' : 'ios-sign'
  assert.equal(fs.readFileSync(path.join(output, name), 'utf8'), 'configured signer')
})

for (const kind of ['bin', 'cdylib']) {
  test(`provisioning rejects unverified Cargo ${kind} output and retains the complete previous build`, t => {
    const { root, write, build, artifacts, output } = provisioningBuild(t)
    const initial = build()
    assert.equal(initial.status, 0, initial.stderr)
    const manifest = path.join(output, 'manifest.json')
    const previous = fs.readFileSync(manifest)
    write('input.ipa', 'updated Runner')
    const record = artifacts[kind]
    const file = record.filenames.at(-1)
    const relative = path.relative(root, file)
    const invalid = (report, error = /Cargo artifact/) => {
      write(kind + '.jsonl', report)
      assertNoticeFailure(build(), error)
      assert.deepEqual(fs.readFileSync(manifest), previous)
    }
    invalid(cargoReport())
    invalid(cargoReport(record, record))
    invalid(JSON.stringify(record))
    invalid(cargoReport(record, { reason: 'build-finished', success: false }), /Invalid Cargo result/)
    for (const change of [
      { manifest_path: path.join(root, 'another/Cargo.toml') },
      { manifest_path: path.relative(root, record.manifest_path) },
      { target: { ...record.target, name: 'other' } },
      { target: { ...record.target, kind: ['example'] } },
      { target: { ...record.target, crate_types: ['rlib'] } },
      { profile: { test: true } },
      { filenames: [file, file] },
      { filenames: [relative], executable: kind === 'bin' ? relative : null },
      { executable: kind === 'bin' ? null : file },
      { executable: path.join(root, path.basename(file)) },
    ]) invalid(cargoReport({ ...record, ...change }))
    const valid = cargoReport(record)
    fs.unlinkSync(file)
    invalid(valid, /ENOENT/)
    if (process.platform !== 'win32') {
      fs.symlinkSync(path.join(root, 'input.ipa'), file)
      invalid(valid, /Invalid (iOS signer|USB stream library)/)
      fs.unlinkSync(file)
    }
    write(relative, '')
    invalid(valid, /Invalid (iOS signer|USB stream library)/)
    write('input.ipa', 'unsigned Runner')
    assert.match(build().stdout, /already current/)
  })
}

test('Apple CA files match the reviewed Root and WWDR G3 chain in both forks', () => {
  const notice = fs.readFileSync('native/ios-sign/' + appleNotice, 'utf8')
  const chains = appleChains.map(files => files.map(file => {
    const der = fs.readFileSync('native/ios-sign/' + file)
    const cert = new X509Certificate(der)
    assert.ok(cert.ca && cert.raw.equals(der))
    assert.ok(notice.includes(file) && notice.includes('SHA-256 ' + hash(der)))
    return cert
  }))
  for (const [root, g3] of chains) {
    assert.match(root.subject, /CN=Apple Root CA/)
    assert.match(g3.subject, /OU=G3/)
    for (const cert of [root, g3]) {
      assert.ok(cert.checkIssued(root) && cert.verify(root.publicKey))
    }
  }
  assert.deepEqual(chains[0].map(c => c.raw), chains[1].map(c => c.raw))
})

test('Apple CA inputs are checked before cache reuse and notices ship once', t => {
  const { build, output, root, write } = provisioningBuild(t)
  const first = build()
  assert.equal(first.status, 0, first.stderr)
  const notice = fs.readFileSync('native/ios-sign/' + appleNotice, 'utf8')
  const installed = fs.readFileSync(path.join(output, 'THIRD_PARTY_NOTICES.txt'), 'utf8')
  assert.equal(installed.split(notice).length, 2)
  for (const file of appleInputs) {
    const p = 'native/ios-sign/' + file
    const original = fs.readFileSync(p)
    fs.unlinkSync(path.join(root, p))
    assertNoticeFailure(build(), /Apple certificate/)
    write(p, original.subarray(1))
    const result = build()
    assertNoticeFailure(result, /Apple certificate/)
    assert.doesNotMatch(result.stdout, /already current|cargo invoked/)
    write(p, original)
  }
  assert.match(build().stdout, /already current/)
})

test('provisioning refreshes nested signer modules and enforces one local MIT root', t => {
  const { build, write, signer, output } = provisioningBuild(t)
  const first = build()
  assert.equal(first.status, 0, first.stderr)
  const stamp = () => JSON.parse(fs.readFileSync(path.join(output, 'manifest.json'))).stamp
  const original = stamp()
  write('native/ios-sign/src/protocol/input.rs', 'module')
  const second = build()
  assert.equal(second.status, 0, second.stderr)
  assert.notEqual(stamp(), original)
  const current = stamp()
  write('native/ios-sign/LICENSE', 'stale notice')
  assertNoticeFailure(build(), /signer LICENSE/)
  write('native/ios-sign/LICENSE', fs.readFileSync('native/ios-sign/LICENSE'))
  write('native/ios-sign/src/protocol/input.rs', 'changed')
  for (const packages of [[], [signer, signer], [{ ...signer, license: 'AGPL-3.0' }],
    [{ ...signer, source: registrySource }]]) {
    write('metadata.json', JSON.stringify({ packages }))
    assertNoticeFailure(build(), /scrcpy-plus-ios-sign/)
    assert.equal(stamp(), current)
  }
})

test('provisioning ships the reviewed WDA attributions and licenses on both targets', t => {
  const source = JSON.parse(fs.readFileSync('vendor/ios-wda/manifest.json'))
  const socket = source.localPatch, session = source.sessionOwnershipPatch
  for (const windows of [true, false]) {
    const { build, output } = provisioningBuild(t, windows)
    const result = build()
    assert.equal(result.status, 0, result.stderr)
    assert.match(result.stdout, /Validated WDA branding/)
    const manifest = JSON.parse(fs.readFileSync(path.join(output, 'manifest.json')))
    assert.equal(manifest.wdaCommit, source.commit)
    const notices = fs.readFileSync(path.join(output, 'THIRD_PARTY_NOTICES.txt'), 'utf8')
    assert.equal(manifest.files.find(entry => entry.file === 'THIRD_PARTY_NOTICES.txt').sha256, hash(notices))
    const parts = notices.split('\nWDA\n')
    assert.equal(parts.length, 2)
    const wda = parts[1]
    for (const expected of [
      source.repository + '/tree/' + source.commit, source.sha256,
      socket.file, socket.sha256, socket.patchedSha256, session.target, session.file,
      session.sha256, session.sourceSha256, session.patchedSha256,
      'Scrcpy Plus Broadcast', source.branding.catalog.file, source.branding.catalog.iconSha256,
      source.branding.stopped.file, source.branding.disconnected.file,
      fs.readFileSync('vendor/ios-wda/LICENSE', 'utf8'),
      'Copyright (c) 2018-present, Facebook, Inc. All rights reserved.',
      'Copyright (c) 2026-present, Droidrun. All rights reserved.',
      'CocoaAsyncSocket/GCDAsyncSocket.h', 'CocoaAsyncSocket/GCDAsyncSocket.m',
      'This class is in the public domain.', 'Robbie Hanson in Q3 2010', 'Robbie Hanson in Q4 2010',
      'Deusty LLC and the Apple development community',
      'LRUCache/LRUCache.h', 'LRUCache/LRUCache.m', 'LRUCache/LRUCacheNode.h', 'LRUCache/LRUCacheNode.m',
      'See the NOTICE file distributed with this work', 'contains no separate NOTICE file.',
      'Routing/FBHTTPStatusCodes.h', 'Copyright (C) 2013 Neo Visionaries Inc.',
      fs.readFileSync('vendor/ios-sign/registry/Apache-2.0.txt', 'utf8'),
    ]) assert.ok(wda.includes(expected), expected)
    assert.doesNotMatch(wda, /GCDWebServer|GCDAsyncUdpSocket|Tun2SocksKit/)
  }
})

test('provisioning verifies WDA inputs before cache reuse and tracks changes to the generator', t => {
  const { build, output, write } = provisioningBuild(t)
  const result = build()
  assert.equal(result.status, 0, result.stderr)
  const existing = fs.readFileSync(path.join(output, 'THIRD_PARTY_NOTICES.txt'))
  assert.match(build().stdout, /already current/)
  for (const file of wdaInputs) {
    const original = fs.readFileSync(file)
    write(file, original.subarray(0, -1))
    const failure = build()
    assert.equal(failure.status, 1)
    assert.ok(failure.stderr.includes('Review WDA notices for changed input: ' + file.slice('vendor/'.length)), failure.stderr)
    assert.doesNotMatch(failure.stdout, /already current|cargo invoked/)
    write(file, original)
  }
  assert.deepEqual(fs.readFileSync(path.join(output, 'THIRD_PARTY_NOTICES.txt')), existing)
  assert.match(build().stdout, /already current/)
  const generator = 'script/ios-wda-notices.mjs'
  write(generator, fs.readFileSync(generator, 'utf8') + '\n// fixture change\n')
  const rebuilt = build()
  assert.equal(rebuilt.status, 0, rebuilt.stderr)
  assert.match(rebuilt.stdout, /cargo invoked/)
})

test('provisioning rebuilds the helper after a workspace module changes', t => {
  const { write, build, output } = provisioningBuild(t)
  assert.equal(build().status, 0)
  const notices = fs.readFileSync(path.join(output, 'THIRD_PARTY_NOTICES.txt'), 'utf8')
  for (const name of ['instruments', 'core_launch', 'dtx_connection', 'dtx_archive', 'dtx_wire', 'usb_rsd', 'usb_stream', 'developer_lockdown', 'rsd_session', 'xpc_values', 'xpc_transport', 'ddi_mount', 'ddi_images', 'image_service', 'ddi_ticket', 'cryptex_service', 'trace_record', 'web_inspection']) {
    assert.ok(notices.includes(name + '.py'))
    assert.match(build().stdout, /already current/)
    write('native/ios-device/' + name + '.py', 'replacement ' + name)
    const rebuilt = build()
    assert.equal(rebuilt.status, 0, rebuilt.stderr)
    assert.match(rebuilt.stdout, /cargo invoked/)
  }
})

function prepareSignerInputs(root, write) {
  const entries = {}
  for (const name of ['Cargo.toml', 'Cargo.lock', 'LICENSE', 'src/main.rs',
    'forks/isideload/LICENSE', 'forks/apple-codesign-quick/LICENSE', ...appleInputs]) {
    const data = fs.readFileSync(path.join(root, 'native/ios-sign', name))
    write('prepared/source/' + name, data)
    entries[name] = hash(data)
  }
  return entries
}

for (const windows of [false, true]) {
  test(`provisioning builds the ${windows ? 'Windows' : 'macOS'} USB stream even with a prepared signer`, t => {
    const { root, write, build, output, target, filename } = provisioningBuild(t, windows)
    const env = { IOS_SIGN_RELEASE_DIR: path.join(root, 'prepared'), IOS_USB_STREAM_LIBRARY: 'stale-library' }
    write('prepared/' + (windows ? 'ios-sign.exe' : 'ios-sign'), 'prepared signer')
    write('prepared/source/build-info.json', JSON.stringify({
      sourceCommit: fixtureHead, target, lockSha256: hash('fixture'), buildSignerSha256: hash('prepared signer'),
      signerInputs: prepareSignerInputs(root, write),
    }))
    const result = build(env)
    assert.equal(result.status, 0, result.stderr)
    assert.doesNotMatch(result.stdout, /cargo invoked build/)
    assert.ok(result.stdout.includes('USB cargo build ' + target))
    assert.ok(result.stdout.includes('USB cargo tree ' + target))
    const manifest = JSON.parse(fs.readFileSync(path.join(output, 'manifest.json')))
    assert.equal(manifest.platform, windows ? 'win32' : 'darwin')
    assert.equal(manifest.arch, windows ? 'x64' : 'arm64')
    const member = 'device/_internal/' + filename
    assert.equal(manifest.files.find(entry => entry.file === member)?.sha256, hash('stream library'))
    const notices = fs.readFileSync(path.join(output, 'THIRD_PARTY_NOTICES.txt'), 'utf8')
    const usb = notices.split('\nRust signing component dependencies\n')[0]
    assert.ok(notices.includes(fs.readFileSync('native/ios-sign/' + appleNotice, 'utf8')))
    assert.ok(usb.includes('Rust USB stream dependencies (' + target + ')'))
    assert.ok(usb.includes(fs.readFileSync('vendor/ios-usb-stream/smoltcp-LICENSE-0BSD.txt', 'utf8')))
    const cached = build(env)
    assert.match(cached.stdout, /already current/)
    assert.doesNotMatch(cached.stdout, /cargo/)
    fs.unlinkSync(path.join(output, member))
    const repaired = build(env)
    assert.equal(repaired.status, 0, repaired.stderr)
    assert.ok(repaired.stdout.includes('USB cargo build ' + target))
    assert.equal(fs.readFileSync(path.join(output, member), 'utf8'), 'stream library')
  })
}

test('provisioning invalidates the USB stream cache on source and notice changes', t => {
  const { build, write, root, output, library } = provisioningBuild(t)
  const first = build()
  assert.equal(first.status, 0, first.stderr)
  for (const file of usbInputs) {
    fs.appendFileSync(path.join(root, file), '\n')
    const rebuilt = build()
    assert.equal(rebuilt.status, 0, rebuilt.stderr)
    assert.match(rebuilt.stdout, /USB cargo build/, file)
  }
  const manifest = path.join(output, 'manifest.json')
  const previous = fs.readFileSync(manifest)
  for (const [file, error] of [
    ['vendor/ios-usb-stream/manifest.json', /Review USB stream notice manifest/],
    ['vendor/ios-usb-stream/smoltcp-LICENSE-0BSD.txt', /USB stream notice checksum mismatch/],
  ]) {
    fs.appendFileSync(path.join(root, file), '\n')
    assertNoticeFailure(build(), error)
    fs.unlinkSync(path.join(root, file))
    assertNoticeFailure(build(), /ENOENT/)
    assert.deepEqual(fs.readFileSync(manifest), previous)
    write(file, fs.readFileSync(file))
    assert.match(build().stdout, /already current/)
  }
  write(library, '')
  write('native/ios-device/usb_stream.py', 'new wrapper')
  assertNoticeFailure(build(), /Invalid USB stream library/)
  assert.deepEqual(fs.readFileSync(manifest), previous)
})

test('provisioning associates cached resources with the prepared release signer', t => {
  const { root, write, build, output, target } = provisioningBuild(t)
  const name = process.platform === 'win32' ? 'ios-sign.exe' : 'ios-sign'
  const env = { IOS_SIGN_RELEASE_DIR: path.join(root, 'prepared') }
  for (const content of ['first helper', 'replacement helper']) {
    write('prepared/' + name, content)
    const info = { sourceCommit: fixtureHead, target, lockSha256: hash('fixture'), buildSignerSha256: hash(content),
      signerInputs: prepareSignerInputs(root, write) }
    const metadata = 'prepared/source/build-info.json'
    write(metadata, JSON.stringify(info))
    const result = build(env)
    assert.equal(result.status, 0, result.stderr)
    assert.equal(fs.readFileSync(path.join(output, name), 'utf8'), content)
    assert.match(build(env).stdout, /already current/)
    for (const key of ['lockSha256', 'buildSignerSha256']) {
      write(metadata, JSON.stringify({ ...info, [key]: hash('stale') }))
      assertNoticeFailure(build(env), /Prepared signer/)
    }
  }
})

test('a prepared signer must match Git HEAD and the host target before cache reuse', t => {
  const { root, write, build, output, target } = provisioningBuild(t, false)
  const env = { IOS_SIGN_RELEASE_DIR: path.join(root, 'prepared') }
  const metadata = 'prepared/source/build-info.json'
  const info = { sourceCommit: fixtureHead, target, lockSha256: hash('fixture'), buildSignerSha256: hash('signer'),
    signerInputs: prepareSignerInputs(root, write) }
  write('prepared/ios-sign', 'signer')
  write(metadata, JSON.stringify(info))
  const first = build(env)
  assert.equal(first.status, 0, first.stderr)
  const manifest = path.join(output, 'manifest.json')
  const previous = fs.readFileSync(manifest)
  // Keep the binary, lock and other cache inputs identical even when HEAD moves.
  for (const [change, error, head = fixtureHead] of [
    [{}, /Prepared signer sourceCommit/, 'b'.repeat(40)],
    [{}, /Cannot verify Git HEAD/, ''],
    [{ sourceCommit: undefined }, /Prepared signer sourceCommit/],
    [{ signerInputs: undefined }, /Prepared signer inputs/],
    [{ target: undefined }, /Prepared signer target/],
    [{ target: 'x86_64-pc-windows-msvc' }, /Prepared signer target/],
  ]) {
    write(metadata, JSON.stringify({ ...info, ...change }))
    const result = build({ ...env, FIXTURE_GIT_HEAD: head })
    assertNoticeFailure(result, error)
    assert.doesNotMatch(result.stdout, /cargo|already current/)
  }
  assert.deepEqual(fs.readFileSync(manifest), previous)
  write(metadata, JSON.stringify(info))
  assert.match(build(env).stdout, /already current/)
  for (const file of ['prepared/source/LICENSE', 'prepared/source/src/main.rs',
    'native/ios-sign/Cargo.toml', 'native/ios-sign/src/main.rs', isideloadLicense]) {
    const saved = fs.readFileSync(path.join(root, file))
    write(file, 'same HEAD, changed signer inputs')
    assertNoticeFailure(build(env), /Prepared signer inputs/)
    assert.deepEqual(fs.readFileSync(manifest), previous)
    write(file, saved)
  }
})

test('provisioning ships the complete pinned isideload workspace notice', t => {
  const { root, write, build, output, signer } = provisioningBuild(t)
  const repository = 'https://github.com/nab138/isideload'
  write('native/ios-sign/forks/isideload/Cargo.toml', '')
  const pkg = { name: 'isideload', version: '0.5.2', license: 'MIT', repository,
    source: null, manifest_path: path.join(root, 'native/ios-sign/forks/isideload/Cargo.toml') }
  write('metadata.json', JSON.stringify({ packages: [signer, pkg] }))
  const result = build()
  assert.equal(result.status, 0, result.stderr)
  const license = fs.readFileSync(isideloadLicense, 'utf8')
  assert.equal(hash(license), 'c6e929e3490b6475e382b4f74aaddd068deb3bf27cca2109821591e692dfcb3b')
  const notices = fs.readFileSync(path.join(output, 'THIRD_PARTY_NOTICES.txt'), 'utf8')
  assert.ok(notices.includes(`isideload 0.5.2 — MIT\n${repository}\n${license}`))
  const manifest = JSON.parse(fs.readFileSync(path.join(output, 'manifest.json')))
  assert.equal(manifest.files.find(f => f.file === 'THIRD_PARTY_NOTICES.txt').sha256, hash(notices))

  write(isideloadLicense, license + 'fixture edit\n')
  const refreshed = build()
  assert.equal(refreshed.status, 0, refreshed.stderr)
  assert.ok(fs.readFileSync(path.join(output, 'THIRD_PARTY_NOTICES.txt'), 'utf8').includes('fixture edit\n'))

  write('native/ios-sign/Cargo.lock', 'fixture source change')
  write('metadata.json', JSON.stringify({ packages: [signer, { ...pkg, source: 'registry+https://github.com/rust-lang/crates.io-index' }] }))
  const changed = build()
  assert.notEqual(changed.status, 0)
  assert.match(changed.stderr, /Review the bundled isideload license/)
})

test('provisioning includes the LGPL text for the locked signing library', t => {
  const { write, build, output, signer } = provisioningBuild(t)
  write('native/ios-sign/forks/apple-codesign-quick/Cargo.toml', '')
  const pkg = { name: 'apple-codesign-quick', version: '0.1.0', license: 'LGPL-2.1-or-later',
    repository: 'https://github.com/Dadoum/apple-crates', source: null,
    manifest_path: path.resolve(output, '../../native/ios-sign/forks/apple-codesign-quick/Cargo.toml') }
  write('metadata.json', JSON.stringify({ packages: [signer, pkg] }))
  const result = build()
  assert.equal(result.status, 0, result.stderr)
  const license = fs.readFileSync(lgplLicense, 'utf8')
  assert.equal(hash(license), '20e50fe7aae3e56378ebf0417d9de904f55a0e61e4df315333e632a4d3555d95')
  const notices = fs.readFileSync(path.join(output, 'THIRD_PARTY_NOTICES.txt'), 'utf8')
  assert.ok(notices.includes(`apple-codesign-quick 0.1.0 — LGPL-2.1-or-later\n${pkg.repository}\n${license}`))
  write(lgplLicense, license + 'fixture edit\n')
  write('metadata.json', JSON.stringify({ packages: [signer, { ...pkg, license: 'changed' }] }))
  assert.match(build().stderr, /Review the bundled apple-codesign-quick license/)
})

test('provisioning manifest hashes framework files without reading directory symlinks', t => {
  if (process.platform === 'win32') return t.skip('macOS framework symlink layout')
  const { root, write, frozen, build, output } = provisioningBuild(t)
  write(frozen + '/_internal/Python.framework/Versions/3.13/Python', 'runtime')
  fs.symlinkSync('3.13', path.join(root, frozen, '_internal/Python.framework/Versions/Current'))
  fs.symlinkSync('Versions/Current/Python', path.join(root, frozen, '_internal/Python.framework/Python'))
  const first = build()
  assert.equal(first.status, 0, first.stderr)
  const manifest = JSON.parse(fs.readFileSync(path.join(output, 'manifest.json')))
  assert.ok(manifest.files.some(e => e.file.endsWith('Versions/3.13/Python') && e.sha256 === hash('runtime')))
  assert.equal(fs.readlinkSync(path.join(output, 'device/_internal/Python.framework/Versions/Current')), '3.13')
  const cached = build()
  assert.equal(cached.status, 0, cached.stderr)
  assert.match(cached.stdout, /already current/)
  assert.doesNotMatch(cached.stdout, /cargo invoked/)
  fs.writeFileSync(path.join(output, 'device/_internal/Python.framework/Versions/3.13/Python'), 'corrupt')
  const repaired = build()
  assert.equal(repaired.status, 0, repaired.stderr)
  assert.match(repaired.stdout, /cargo invoked/)
  assert.equal(fs.readFileSync(path.join(output, 'device/_internal/Python.framework/Python'), 'utf8'), 'runtime')
})

test('WDA archive reuses valid cached bytes and replaces a bad cache only after verification', async t => {
  const { cacheWdaArchive } = await import('../script/ios-wda.mjs')
  const { root, write } = fixture(t)
  const archive = path.join(root, 'pinned.tar.gz')
  const expected = Buffer.from('pinned archive payload')
  const manifest = { archive: 'https://example.test/pinned.tar.gz', sha256: hash(expected) }
  let requests = 0
  const download = async () => { requests++; return new Response(expected) }
  write('pinned.tar.gz', 'truncated')
  await assert.rejects(cacheWdaArchive(archive, manifest, async () => new Response('wrong')), /checksum mismatch/)
  await assert.rejects(cacheWdaArchive(archive, manifest, async () => new Response(new ReadableStream({
    pull(controller) { controller.error(new Error('download interrupted')) },
  }))), /interrupted/)
  assert.equal(fs.readFileSync(archive, 'utf8'), 'truncated')
  await cacheWdaArchive(archive, manifest, download)
  await cacheWdaArchive(archive, manifest, download)
  assert.equal(requests, 1)
  assert.deepEqual(fs.readFileSync(archive), expected)
  assert.deepEqual(fs.readdirSync(root), ['pinned.tar.gz'])
})

test('provisioning rebuilds a cached resource tree with an unexpected member', t => {
  const { build, output } = provisioningBuild(t)
  const first = build()
  assert.equal(first.status, 0, first.stderr)
  fs.writeFileSync(path.join(output, 'device/old-build.txt'), 'obsolete')
  const repaired = build()
  assert.equal(repaired.status, 0, repaired.stderr)
  assert.match(repaired.stdout, /cargo invoked/)
  assert.equal(fs.existsSync(path.join(output, 'device/old-build.txt')), false)
})

test('runtime accepts the built framework and empty directories and checks installed link targets', async t => {
  if (process.platform === 'win32') return t.skip('macOS framework symlink layout')
  const { root, write, frozen, build, output } = provisioningBuild(t)
  const { IosHelper } = require('./helpers/load-automation.cjs')('src/main/lib/ios-provisioning/helper.ts', { '../devices/ios-wda': {} })
  write(frozen + '/lib/Versions/A/runtime', 'runtime')
  fs.mkdirSync(path.join(root, frozen, 'empty'))
  fs.symlinkSync('A', path.join(root, frozen, 'lib/Versions/Current'))
  fs.symlinkSync('Versions/Current/runtime', path.join(root, frozen, 'lib/runtime'))
  const result = build()
  assert.equal(result.status, 0, result.stderr)
  // The runtime runs on the real test host, including Linux CI, while the
  // framework fixture was built for the supported macOS arm64 target.
  if (process.platform !== 'darwin' || process.arch !== 'arm64') {
    const manifest = path.join(output, 'manifest.json')
    const built = JSON.parse(fs.readFileSync(manifest))
    assert.equal(built.platform, 'darwin')
    assert.equal(built.arch, 'arm64')
    fs.writeFileSync(manifest, JSON.stringify({ ...built, platform: process.platform, arch: process.arch }))
  }
  const executable = path.join(output, 'device/ios-device')
  const verify = native => new IosHelper(output, 'fixture', native).deviceExecutable()
  for (const native of [true, false]) assert.equal(await verify(native), executable)
  fs.writeFileSync(executable, 're-signed')
  await assert.rejects(verify(true), /helper-unavailable/)
  assert.equal(await verify(false), executable)
  const alias = path.join(output, 'device/lib/runtime')
  fs.unlinkSync(alias)
  fs.symlinkSync('Versions/A/runtime', alias)
  await assert.rejects(verify(false), /helper-unavailable/)
  fs.unlinkSync(alias)
  fs.symlinkSync('Versions/Current/runtime', alias)
  fs.writeFileSync(path.join(output, 'device/empty/stale'), '')
  await assert.rejects(verify(false), /helper-unavailable/)
  fs.unlinkSync(path.join(output, 'device/empty/stale'))
  fs.writeFileSync(path.join(output, 'WDA.ipa'), 'changed')
  await assert.rejects(verify(false), /helper-unavailable/)
})

const registry = 'vendor/ios-sign/registry'
const lockFile = 'native/ios-sign/Cargo.lock'
const registrySource = 'registry+https://github.com/rust-lang/crates.io-index'

function assertNoticeFailure(result, pattern, label) {
  assert.equal(result.status, 1, label)
  assert.match(result.stderr, pattern, label)
}

function registryBuild(t) {
  const fixture = provisioningBuild(t)
  const { root, write } = fixture
  fs.cpSync(registry, path.join(root, registry), { recursive: true })
  const pins = JSON.parse(fs.readFileSync(registry + '/manifest.json'))
  const lock = fs.readFileSync(lockFile, 'utf8')
  write(lockFile, lock)
  const packages = Object.entries(pins).map(([name, pin]) => {
    const dir = 'registry/' + name + '-' + pin.version
    write(dir + '/Cargo.toml', '')
    write(dir + '/.cargo_vcs_info.json', JSON.stringify({ git: { sha1: pin.revision }, path_in_vcs: pin.path }))
    return { name, version: pin.version, repository: pin.repository, license: pin.license,
      authors: pin.authors, source: registrySource, manifest_path: path.join(root, dir, 'Cargo.toml') }
  })
  for (const [name, version, license] of [
    ['apple-codesign-quick', '0.1.0', 'LGPL-2.1-or-later'],
    ['isideload', '0.5.2', 'MIT'],
    ['scrcpy-plus-plist', '0.1.0', 'MIT'],
  ]) {
    const dir = 'native/ios-sign/forks/' + name
    write(dir + '/LICENSE', fs.readFileSync(dir + '/LICENSE'))
    write(dir + '/Cargo.toml', '')
    packages.push({ name, version, license, source: null, manifest_path: path.join(root, dir, 'Cargo.toml') })
  }
  packages.push(fixture.signer)
  const metadata = () => write('metadata.json', JSON.stringify({ packages }))
  metadata()
  return { ...fixture, pins, lock, packages, metadata }
}

test('signer ships pinned crate notices in their own sections and preserves the root declaration', t => {
  const { build, output, pins, write, lock } = registryBuild(t)
  // Review both the text hashes and their package assignments on upgrades.
  assert.equal(hash(fs.readFileSync(registry + '/manifest.json')), 'bd6dc7e0589fbdee7294d3f10c7e4f723265baca5665e744c161ab529debf618')
  write(lockFile, lock.replace(/\r?\n/g, '\r\n'))
  write('registry/plist-1.10.4/NOTICE.extra', 'additional notice')
  const result = build()
  assert.equal(result.status, 0, result.stderr)
  const text = fs.readFileSync(path.join(output, 'THIRD_PARTY_NOTICES.txt'), 'utf8')
  const rust = text.split('\nRust signing component dependencies\n')[1].split('\nWDA\n')[0]
  assert.equal(rust.match(/^scrcpy-plus-ios-sign 0\.1\.0 — MIT$/gm)?.length, 1)
  assert.ok(rust.includes('scrcpy-plus-ios-sign 0.1.0 — MIT\n\n' + fs.readFileSync('LICENSES/MIT.txt', 'utf8')))
  const sections = rust.trimStart().split(/\n(?=[\w-]+ [\w.+-]+ — )/)
  assert.equal(sections.length, 14)
  for (const [name, pin] of Object.entries(pins)) {
    const section = sections.find(s => s.startsWith(name + ' ' + pin.version + ' — ' + pin.license + '\n'))
    assert.ok(section?.includes(pin.revision), name)
    if (pin.repository) assert.ok(section.includes(pin.repository))
    for (const author of pin.authors) assert.ok(section.includes(author), name)
    for (const [file, digest] of Object.entries(pin.files)) {
      const bytes = fs.readFileSync(registry + '/' + file)
      assert.equal(hash(bytes), digest)
      assert.ok(section.includes(bytes.toString()), name + ' ' + file)
    }
    if (['isideload-p12-keystore', 'isideload-vfs', 'linux-keyutils'].includes(name)) {
      assert.match(section, /https:\/\/www.apache.org\/licenses\/LICENSE-2.0.txt/)
      assert.match(section, /END OF TERMS AND CONDITIONS/)
      assert.doesNotMatch(section, /Permission is hereby granted/)
    } else {
      assert.match(section, /Permission is hereby granted/)
      assert.match(section, /Copyright \([cC]\)/)
      if (name === 'plist') assert.match(section, /additional notice/)
      else if (name !== 'r-efi') assert.match(section, /END OF TERMS AND CONDITIONS/)
    }
  }
})

test('signer rejects altered or missing notice bytes even with a valid warm cache', t => {
  const { build, write, root, pins, output } = registryBuild(t)
  const first = build()
  assert.equal(first.status, 0, first.stderr)
  assert.match(build().stdout, /already current/)
  const file = registry + '/plist-LICENCE'
  const original = fs.readFileSync(file, 'utf8')
  write(file, original.slice(0, -1))
  assertNoticeFailure(build(), /plist-LICENCE/)
  fs.unlinkSync(path.join(root, file))
  assertNoticeFailure(build(), /plist-LICENCE/)
  write(file, original)
  assert.match(build().stdout, /already current/)
  write(registry + '/manifest.json', JSON.stringify(pins))
  assert.match(build().stdout, /cargo invoked/)
  const changed = original + '\nfixture replacement\n'
  write(file, changed)
  pins.plist.files['plist-LICENCE'] = hash(changed)
  write(registry + '/manifest.json', JSON.stringify(pins))
  const rebuilt = build()
  assert.equal(rebuilt.status, 0, rebuilt.stderr)
  assert.ok(fs.readFileSync(path.join(output, 'THIRD_PARTY_NOTICES.txt'), 'utf8').includes(changed))
})

test('signer refuses mismatched registry metadata, lock entries or source revisions', t => {
  const { build, write, packages, pins, metadata, lock } = registryBuild(t)
  const pkg = packages.find(p => p.name === 'isideload-vfs')
  const original = { ...pkg }
  function rejected(label) {
    metadata()
    assertNoticeFailure(build(), /isideload-vfs/, label)
  }
  for (const [key, value] of Object.entries({ version: '0.0.2', repository: 'https://example.invalid',
    authors: ['someone else'], source: null, license: 'MIT' })) {
    pkg[key] = value
    rejected(key)
    Object.assign(pkg, original)
  }
  const pin = pins[pkg.name]
  packages.push({ ...pkg, source: null })
  rejected('duplicate package from another source')
  packages.pop()
  write(lockFile, lock.replace(pin.checksum, pins.jni.checksum))
  rejected('changed checksum')
  write(lockFile, lock.replace(pins.jni.checksum, 'placeholder').replace(pin.checksum, pins.jni.checksum).replace('placeholder', pin.checksum))
  rejected('checksum elsewhere')
  write(lockFile, lock)
  const vcs = 'registry/isideload-vfs-0.0.1/.cargo_vcs_info.json'
  for (const [git, dir] of [[{ sha1: pins.jni.revision }, pin.path], [{ sha1: pin.revision, dirty: true }, pin.path],
    [{ sha1: pin.revision }, 'other']]) {
    write(vcs, JSON.stringify({ git, path_in_vcs: dir }))
    rejected('changed VCS metadata')
  }
  packages.splice(packages.indexOf(pkg), 1)
  rejected('missing package')
})

test('signer rejects new gaps and a removed text mapping instead of emitting metadata alone', t => {
  const { build, write, root, pins, packages, metadata } = registryBuild(t)
  write('registry/new-crate/Cargo.toml', '')
  packages.push({ name: 'new-crate', version: '1.0.0', license: 'MIT', source: registrySource,
    manifest_path: path.join(root, 'registry/new-crate/Cargo.toml') })
  metadata()
  assertNoticeFailure(build(), /new-crate/)
  write('registry/new-crate/NOTICE', 'Acknowledgements only')
  write('registry/new-crate/LICENSE', ' \n')
  assertNoticeFailure(build(), /new-crate/)
  packages.pop()
  metadata()
  pins.jni.files = {}
  write(registry + '/manifest.json', JSON.stringify(pins))
  assertNoticeFailure(build(), /jni/)
})

test('the signer replaces plist-macro and rejects a return to the unverified crate before cache reuse', t => {
  const { build, write, lock, packages, metadata, output } = registryBuild(t)
  assert.doesNotMatch(lock, /"plist-macro"/)
  assert.match(lock, /name = "scrcpy-plus-plist"/)
  const dir = 'native/ios-sign/forks/scrcpy-plus-plist'
  const license = fs.readFileSync(dir + '/LICENSE', 'utf8')
  assert.equal(license, fs.readFileSync('LICENSES/MIT.txt', 'utf8'))
  const restored = lock + '\n[[package]]\nname = "plist-macro"\nversion = "0.1.6"\n'
  write(lockFile, restored)
  assertNoticeFailure(build(), /plist-macro 0\.1\.6/)
  write(lockFile, lock)
  const first = build()
  assert.equal(first.status, 0, first.stderr)
  const text = fs.readFileSync(path.join(output, 'THIRD_PARTY_NOTICES.txt'), 'utf8')
  assert.ok(text.includes('scrcpy-plus-plist 0.1.0 — MIT\n\n' + license))
  assert.doesNotMatch(text, /plist-macro/)
  assert.match(build().stdout, /already current/)
  write(lockFile, restored)
  assertNoticeFailure(build(), /plist-macro 0\.1\.6/)
  write(lockFile, lock)
  write(dir + '/LICENSE', '')
  assertNoticeFailure(build(), /scrcpy-plus-plist/)
  write(dir + '/LICENSE', license)
  const pkg = packages.find(p => p.name === 'scrcpy-plus-plist')
  pkg.source = registrySource
  metadata()
  write('input.ipa', 'new build')
  assertNoticeFailure(build(), /scrcpy-plus-plist/)
  packages.splice(packages.indexOf(pkg), 1)
  metadata()
  assertNoticeFailure(build(), /Missing Cargo packages for signer notices: scrcpy-plus-plist/)
})

test('a failed signer notice review preserves the last complete helper resources', t => {
  const { build, write, packages, metadata, output } = registryBuild(t)
  const first = build()
  assert.equal(first.status, 0, first.stderr)
  const previous = fs.readFileSync(path.join(output, 'manifest.json'))
  write('input.ipa', 'updated Runner')
  packages.find(pkg => pkg.name === 'jni').license = 'changed'
  metadata()
  assertNoticeFailure(build(), /bundled jni notice/)
  assert.deepEqual(fs.readFileSync(path.join(output, 'manifest.json')), previous)
  write('input.ipa', 'unsigned Runner')
  assert.match(build().stdout, /already current/)
})

test('provisioning excludes concurrent writers and keeps the previous output on late failure', async t => {
  const { default: lockfile } = await import('proper-lockfile')
  const { root, write, build, output, frozen } = provisioningBuild(t)
  const first = build()
  assert.equal(first.status, 0, first.stderr)
  const previous = fs.readFileSync(path.join(output, 'manifest.json'))
  const cache = path.join(root, 'build/ios-provisioning')
  const stages = () => fs.readdirSync(cache).filter(name => name.startsWith('publish-'))
  assert.deepEqual(stages(), [])
  const release = await lockfile.lock(cache, { lockfilePath: path.join(cache, 'build.lock') })
  write('input.ipa', 'different input')
  try {
    assertNoticeFailure(build(), /ELOCKED/)
    assert.equal(fs.readFileSync(path.join(cache, 'WDA.ipa'), 'utf8'), 'unsigned Runner')
  } finally {
    await release()
  }
  assertNoticeFailure(build({ FIXTURE_FAIL_FREEZE: '1' }), /python(\.exe)? failed/)
  assert.deepEqual(stages(), [])
  assert.deepEqual(fs.readFileSync(path.join(output, 'manifest.json')), previous)
  const helper = frozen + (process.platform === 'win32' ? '/ios-device.exe' : '/ios-device')
  fs.unlinkSync(path.join(root, helper))
  assertNoticeFailure(build(), /iOS helper resources incomplete/)
  assert.deepEqual(fs.readFileSync(path.join(output, 'manifest.json')), previous)
  write(helper, 'replacement')
  const next = build()
  assert.equal(next.status, 0, next.stderr)
  assert.equal(fs.readFileSync(path.join(output, 'WDA.ipa'), 'utf8'), 'different input')
  assert.match(build().stdout, /already current/)
})

test('provisioning restores the previous directory if the final rename fails', t => {
  const { build, write, root, output } = provisioningBuild(t)
  assert.equal(build().status, 0)
  const previous = fs.readFileSync(path.join(output, 'manifest.json'))
  const preload = path.join(root, 'preload.cjs')
  fs.appendFileSync(preload, `
    const fs = require('node:fs/promises')
    const rename = fs.rename
    fs.rename = async (from, to) => {
      if (require('node:path').basename(from) === 'next') throw Error('injected publish failure')
      return rename(from, to)
    }`)
  write('input.ipa', 'different input')
  assertNoticeFailure(build(), /injected publish failure/)
  assert.deepEqual(fs.readFileSync(path.join(output, 'manifest.json')), previous)
  write('input.ipa', 'unsigned Runner')
  assert.match(build().stdout, /already current/)
})
