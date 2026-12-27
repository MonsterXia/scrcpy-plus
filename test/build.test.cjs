const assert = require('node:assert/strict')
const { test } = require('node:test')
const { spawnSync } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const sourceLock = require('../package-lock.json').packages
const reviewed = require('../vendor/desktop-notices/reviewed.json')
const external = ['usb', ...Object.keys(sourceLock['node_modules/usb'].dependencies)]
const rendererInputs = {
  react: ['cjs/react-jsx-runtime.production.js', 'cjs/react.production.js'],
  'react-dom': ['cjs/react-dom-client.production.js', 'cjs/react-dom.production.js'],
  scheduler: ['cjs/scheduler.production.js'],
  mobx: ['dist/index.js'],
  'mobx-react-lite': ['dist/index.js'],
  'use-sync-external-store': ['cjs/use-sync-external-store-shim.production.js'],
  '@xterm/xterm': ['lib/xterm.js', 'css/xterm.css'],
  '@xterm/addon-fit': ['lib/addon-fit.js'],
  '@xterm/addon-unicode11': ['lib/addon-unicode11.js'],
  '@xterm/addon-webgl': ['lib/addon-webgl.js'],
  '@xterm/addon-canvas': ['lib/addon-canvas.js'],
}
const sources = {
  main: ['node_modules/cross-spawn/index.js', 'vendor/packages/hdc-client/src/index.ts'],
  preload: ['node_modules/custom-electron-titlebar/index.js'],
  renderer: Object.entries(rendererInputs).flatMap(([name, files]) => files.map(file => `node_modules/${name}/${file}`)),
}
const bundled = ['custom-electron-titlebar', 'cross-spawn', ...Object.keys(rendererInputs)]
const directories = ['vendor/packages/hdc-client', ...[...bundled, ...external].map(name => 'node_modules/' + name)]
const pins = Object.fromEntries(directories.map(dir => [dir, reviewed[dir]]))
const hdcClient = require('../vendor/manifest.json').packages.find(pkg => pkg.name === 'hdckit')

function fixture(t) {
  // Child process.cwd() resolves symlinks such as macOS /var -> /private/var.
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'scrcpy-harmony build & package ')))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  for (const dir of ['build', 'resources/hdc', 'resources/uitestkit_sdk']) {
    fs.mkdirSync(path.join(root, dir), { recursive: true })
    fs.writeFileSync(path.join(root, dir, 'fixture.txt'), dir)
  }
  const harmony = structuredClone(require('../vendor/harmony-host/members.json'))
  for (const members of Object.values(harmony)) {
    const group = Object.hasOwn(members, 'xdevice-devicetest-LICENSE') ? 'uitestkit_sdk' : 'hdc'
    for (const name of Object.keys(members)) {
      if (name === 'xdevice-devicetest-LICENSE') {
        fs.copyFileSync(path.resolve(__dirname, '../vendor/native-video', name), path.join(root, 'resources', group, name))
        continue
      }
      fs.writeFileSync(path.join(root, 'resources', group, name), name)
      members[name] = require('node:crypto').createHash('sha256').update(name).digest('hex')
    }
  }
  fs.mkdirSync(path.join(root, 'vendor/harmony-host'), { recursive: true })
  fs.writeFileSync(path.join(root, 'vendor/harmony-host/members.json'), JSON.stringify(harmony))
  const usb = require('../vendor/harmony-host/libusb/manifest.json')
  const fixtureUsb = structuredClone(usb)
  for (const files of [fixtureUsb.materials, fixtureUsb.targets['win-x64']]) {
    for (const name of Object.keys(files)) {
      fs.writeFileSync(path.join(root, 'resources/hdc', name), name)
      files[name] = require('node:crypto').createHash('sha256').update(name).digest('hex')
    }
  }
  fs.mkdirSync(path.join(root, 'vendor/harmony-host/libusb'))
  fs.writeFileSync(path.join(root, 'vendor/harmony-host/libusb/manifest.json'), JSON.stringify(fixtureUsb))
  const manifestPath = 'build/mac-icon/manifest.json'
  const iconManifest = require('../build/mac-icon/manifest.json')
  const licenseFixtures = [
    'LICENSES/MIT.txt',
    'LICENSES/AGPL-3.0.txt',
    'vendor/scrcpy-server/ATTRIBUTION.txt',
    'vendor/harmony-host/libusb-AUTHORS',
    'vendor/harmony-host/libusb-COPYING',
    'vendor/harmony-host/sdk.json',
    'vendor/harmony-host/sdk-notices.txt',
    'vendor/harmony-host/hdc-sdk-reference-notices.txt',
    'vendor/harmony-host/hdc-reference-notices.txt',
    'vendor/harmony-host/hdc-winpthreads-reference.txt',
    'vendor/harmony-host/hypium-cjson-LICENSE',
    'vendor/native-video/embedded-reference-notices.txt',
    'vendor/native-video/hoscrcpy-musl-COPYRIGHT',
    'vendor/native-video/xdevice-devicetest-LICENSE',
    'src/renderer/icon/LICENSE',
    'node_modules/usb/libusb/libusb/version.h',
    'node_modules/usb/libusb/AUTHORS',
    'node_modules/usb/libusb/COPYING',
    ...Object.values(sources).flat(),
    ...directories.flatMap(dir => [dir + '/package.json', dir + (dir === 'node_modules/node-addon-api' ? '/LICENSE.md' : '/LICENSE')]),
    ...Object.values(pins).flatMap(entry => Object.keys(entry).filter(file => file.startsWith('vendor/desktop-notices/'))),
  ]
  for (const file of [...licenseFixtures, manifestPath, ...Object.keys(iconManifest)]) {
    const destination = path.join(root, file)
    fs.mkdirSync(path.dirname(destination), { recursive: true })
    fs.copyFileSync(path.resolve(__dirname, '..', file), destination)
  }
  const server = Buffer.from('android source-built fixture')
  fs.mkdirSync(path.join(root, 'resources/android'), { recursive: true })
  fs.writeFileSync(path.join(root, 'resources/android/scrcpy-server'), server)
  fs.mkdirSync(path.join(root, 'vendor/scrcpy-server'), { recursive: true })
  for (const name of ['LICENSE', 'SOURCE.json']) {
    for (const directory of ['vendor/scrcpy-server', 'resources/android']) {
      fs.copyFileSync(path.join('vendor/scrcpy-server', name), path.join(root, directory, name))
    }
  }
  const platformManifest = { android: {
    version: '3.3.3', size: server.length,
    sha256: require('node:crypto').createHash('sha256').update(server).digest('hex'),
  } }
  fs.writeFileSync(path.join(root, 'resources/platform-backends.json'), JSON.stringify(platformManifest))
  const iosFiles = []
  const ext = process.platform === 'win32' ? '.exe' : ''
  const helpers = ['ios-sign' + ext, 'device/ios-device' + ext, 'WDA.ipa', 'THIRD_PARTY_NOTICES.txt']
  if (process.platform === 'darwin') helpers.push('device/_internal/libios_usb_stream.dylib')
  if (process.platform === 'win32') helpers.push('device/_internal/ios_usb_stream.dll')
  for (const file of helpers) {
    const full = path.join(root,'resources/ios-provisioning',file)
    fs.mkdirSync(path.dirname(full),{recursive:true});fs.writeFileSync(full,'ios fixture')
    iosFiles.push({file,sha256:require('node:crypto').createHash('sha256').update('ios fixture').digest('hex')})
  }
  fs.writeFileSync(path.join(root,'resources/ios-provisioning/manifest.json'),JSON.stringify({version:1,platform:process.platform,arch:process.arch,files:iosFiles}))
  fs.writeFileSync(path.join(root, 'LICENSE'), 'application license fixture')
  fs.mkdirSync(path.join(root, 'vendor/tango'), { recursive: true })
  fs.writeFileSync(path.join(root, 'vendor/tango/SOURCE.json'), '{"packages":[]}')
  fs.writeFileSync(path.join(root, 'vendor/desktop-notices/reviewed.json'), JSON.stringify(pins))
  fs.writeFileSync(path.join(root, 'vendor/manifest.json'), JSON.stringify({
    packages: [hdcClient],
    sharedSources: [{ path: 'retired.ts', scope: 'historical', repository: 'fixture', commit: 'id', license: 'original' }],
  }))
  fs.mkdirSync(path.join(root, 'vendor/native-video'), { recursive: true })
  fs.mkdirSync(path.join(root, 'resources/native-video'), { recursive: true })
  const native = Buffer.from('native fixture')
  const sha256 = bytes => require('node:crypto').createHash('sha256').update(bytes).digest('hex')
  const nativeManifest = JSON.stringify({
    url: 'https://example.test/sdk.jar', sha256: sha256('sdk'),
    wheel: require('../vendor/native-video/manifest.json').wheel,
    libraries: [{ file: 'fixture.so', entry: 'libscrcpy/fixture.so', size: native.length, sha256: sha256(native) }],
  })
  const noticeInputs = {
    ...require('../vendor/harmony-host/notice-inputs.json'),
    members: sha256(JSON.stringify(harmony)),
    videoManifest: sha256(nativeManifest),
    videoReadme: sha256('native origin fixture'),
    videoLicense: sha256('native upstream license fixture'),
  }
  fs.writeFileSync(path.join(root, 'vendor/harmony-host/notice-inputs.json'), JSON.stringify(noticeInputs))
  for (const base of ['vendor/native-video', 'resources/native-video']) {
    fs.writeFileSync(path.join(root, base, 'manifest.json'), nativeManifest)
    fs.writeFileSync(path.join(root, base, 'LICENSE'), 'native upstream license fixture')
    fs.writeFileSync(path.join(root, base, 'README.md'), 'native origin fixture')
  }
  fs.writeFileSync(path.join(root, 'resources/native-video/fixture.so'), native)
  fs.copyFileSync(path.join(root, 'vendor/native-video/xdevice-devicetest-LICENSE'),
    path.join(root, 'resources/native-video/xdevice-devicetest-LICENSE'))
  const manifest = {
    name: 'scrcpy-harmony', version: '1.0.1', main: 'dist/main/index.js',
    author: 'MonsterXia', license: 'MIT',
    scripts: { build: 'unused' },
    dependencies: { usb: '2.19.1' },
    devDependencies: Object.fromEntries(['electron', 'vite', '@scrcpy-plus/hdc-client', ...bundled].map(name =>
      [name, sourceLock[''].devDependencies[name]])),
  }
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify(manifest))
  const { name, version, dependencies, devDependencies } = manifest
  fs.writeFileSync(path.join(root, 'package-lock.json'), JSON.stringify({
    name, version, lockfileVersion: 3,
    packages: {
      '': { name, version, dependencies, devDependencies, license: manifest.license },
      ...Object.fromEntries([...directories, 'node_modules/@scrcpy-plus/hdc-client', 'node_modules/vite', 'node_modules/electron']
        .map(dir => [dir, sourceLock[dir]])),
    },
  }))
  const npmCli = path.join(root, 'npm fixture.cjs')
  fs.writeFileSync(npmCli, `
    const fs = require('node:fs')
    const path = require('node:path')
    const args = process.argv.slice(2)
    fs.appendFileSync(process.env.COMMAND_LOG, JSON.stringify({ args, cwd: process.cwd() }) + '\\n')
    if (args[1] === process.env.FAIL_TASK) process.exit(23)
    if (args[0] === 'run') {
      const target = args[1].split(':')[1]
      const dir = path.join('dist', target)
      fs.mkdirSync(dir, { recursive: true })
      fs.writeFileSync(path.join(dir, 'index.js'), 'built')
      const sources = ${JSON.stringify(sources)}
      if (sources[target]) {
        const outputs = [{ name: 'index.js', sha256: '${sha256('built')}', entry: true, sources: sources[target],
          runtime: target === 'main' ? ['usb'] : [] }]
        if (target === 'renderer') {
          fs.writeFileSync(path.join(dir, 'index.html'), 'html')
          outputs.push({ name: 'index.html', sha256: '${sha256('html')}', sources: ['index.html'] })
        }
        const graph = { target, vite: '${sourceLock['node_modules/vite'].version}', outputs, assets: [], removed: [] }
        fs.mkdirSync('dist/desktop-audit', { recursive: true })
        fs.writeFileSync('dist/desktop-audit/' + target + '.json', JSON.stringify(graph))
      }
    } else if (args[0] === 'ci') {
      // Only the production install makes the external modules visible to the audit.
      for (const name of ${JSON.stringify(external)}) {
        const dir = path.join('node_modules', name)
        fs.cpSync(path.join('..', dir), dir, { recursive: true })
      }
    }
  `)
  const log = path.join(root, 'commands.jsonl')
  return {
    root,
    run(failTask = '') {
      return spawnSync(process.execPath, [path.resolve(__dirname, '../script/build.mjs')], {
        cwd: root, encoding: 'utf8',
        env: { ...process.env, npm_execpath: npmCli, COMMAND_LOG: log, FAIL_TASK: failTask },
      })
    },
    commands() {
      return fs.readFileSync(log, 'utf8').trim().split('\n').map(JSON.parse)
    },
  }
}

test('desktop MIT license preserves Echo attribution, third-party terms and the original contribution grant', () => {
  assert.deepEqual(fs.readFileSync('LICENSE'), fs.readFileSync('LICENSES/MIT.txt'))
  const scope = fs.readFileSync('NOTICE.md', 'utf8').replace(/\s+/g, ' ')
  assert.match(scope, /MIT License also covers the original contributions by Zzzzzzzjk in MonsterXia\/scrcpy-plus pull requests #87 and #109\./)
  assert.ok(scope.includes('Echo by surunzi'))
  assert.ok(scope.includes('No trademark rights are granted.'))
  assert.equal(require('../package.json').license, 'MIT')
  assert.equal(sourceLock[''].license, 'MIT')
  assert.match(scope, /desktop candidate\]\([^)]+\) uses the \[MIT License\]\(LICENSE\) for original Scrcpy Plus work/)
  assert.doesNotMatch(scope, /combined desktop application remains under|桌面组合应用仍按/)
  for (const file of ['README.md', 'README_ZH.md']) {
    const readme = fs.readFileSync(file, 'utf8')
    for (const link of ['[MIT](LICENSE)', '](NOTICE.md)', '[AGPL-3.0](LICENSES/AGPL-3.0.txt)']) {
      assert.ok(readme.includes(link), file + ' missing ' + link)
    }
  }
})

test('build prepares a runnable distribution without requiring a shell', (t) => {
  const f = fixture(t)
  fs.writeFileSync(path.join(f.root, 'resources/native-video/unused-sdk.jar'), 'do not ship')
  fs.mkdirSync(path.join(f.root, 'dist/resources/native-video'), { recursive: true })
  fs.writeFileSync(path.join(f.root, 'dist/resources/native-video/stale-sdk.jar'), 'old build')
  for (const dir of ['resources/airplay', 'dist/resources/airplay']) {
    fs.mkdirSync(path.join(f.root, dir), { recursive: true })
    fs.writeFileSync(path.join(f.root, dir, 'plus_airplay.node'), 'old addon')
  }
  for (const group of ['hdc', 'uitestkit_sdk']) {
    fs.mkdirSync(path.join(f.root, 'dist/resources', group), { recursive: true })
    fs.writeFileSync(path.join(f.root, 'dist/resources', group, 'stale.txt'), 'old build')
  }
  const result = f.run()
  assert.equal(result.status, 0, result.stderr)
  const pkg = JSON.parse(fs.readFileSync(path.join(f.root, 'dist/package.json')))
  assert.equal(pkg.main, 'main/index.js')
  assert.equal(pkg.author, 'MonsterXia')
  assert.equal(pkg.license, 'MIT')
  assert.deepEqual(fs.readFileSync(path.join(f.root, 'dist/LICENSE')), fs.readFileSync('LICENSES/MIT.txt'))
  const resources = path.join(f.root, 'dist/resources')
  assert.ok(fs.statSync(path.join(resources, 'android-usb-source.tar.gz')).size > 0)
  assert.match(fs.readFileSync(path.join(resources, 'android-usb-NOTICE.txt'), 'utf8'), /android-usb-source\.tar\.gz/)
  const notices = fs.readFileSync(path.join(f.root, 'dist/THIRD_PARTY_NOTICES.txt'), 'utf8')
  const target = (process.platform === 'win32' ? 'win32-' : 'darwin-') + process.arch
  const audit = JSON.parse(fs.readFileSync(path.join(f.root, 'dist/desktop-audit', 'staged-' + target + '.json')))
  assert.equal(audit.summary.vite, sourceLock['node_modules/vite'].version)
  assert.equal(audit.summary.external, external.length)
  assert.deepEqual(audit.materials, pins)
  assert.ok(notices.includes(fs.readFileSync('vendor/packages/hdc-client/LICENSE', 'utf8')))
  assert.ok(notices.includes('Source commit: ' + hdcClient.gitHead))
  for (const file of ['harmony-host/sdk-notices.txt', 'harmony-host/hdc-reference-notices.txt', 'native-video/embedded-reference-notices.txt',
    'harmony-host/hdc-sdk-reference-notices.txt', 'native-video/hoscrcpy-musl-COPYRIGHT',
    'harmony-host/hypium-cjson-LICENSE', 'native-video/xdevice-devicetest-LICENSE']) {
    assert.ok(Buffer.from(notices).includes(fs.readFileSync(path.join(f.root, 'vendor', file))), file)
  }
  assert.ok(notices.includes('Hypium UITest device agent 1.1.3'))
  assert.ok(notices.includes('native-video/fixture.so SHA-256'))
  const hostUsbNotice = notices.slice(notices.indexOf('HDC host USB library')).split('='.repeat(72))[0]
  for (const name of ['libusb-AUTHORS', 'libusb-COPYING']) {
    assert.ok(hostUsbNotice.includes(fs.readFileSync(path.join(f.root, 'vendor/harmony-host', name), 'utf8')), name)
  }
  assert.ok(notices.includes('Echo by surunzi (AGPL-3.0)'))
  assert.ok(notices.includes('Application icon artwork: Scrcpy Plus (MIT, build/mac-icon/manifest.json). No trademark rights are granted.'))
  for (const file of ['src/share/main/lib/updater.ts', 'src/share/renderer/lib/hooks.ts']) {
    assert.ok(notices.includes(file))
  }
  assert.ok(notices.includes('Historical attribution for retired material: retired.ts\nfixture\nSource commit: id\noriginal'))
  const attribution = 'Original contributions by Zzzzzzzjk (MonsterXia/scrcpy-plus #87 and #109)'
  const sections = notices.split('\n\n' + '='.repeat(72) + '\n\n')
  const contributions = sections.filter(section => section.includes(attribution))
  assert.equal(contributions.length, 1)
  assert.ok(contributions[0].includes('Scrcpy Plus shared Electron preload'))
  assert.ok(contributions[0].includes(attribution + ' are licensed under MIT.'))
  assert.ok(contributions[0].includes('Third-party materials in these pull requests retain their own terms.'))
  const mit = fs.readFileSync(path.join(f.root, 'LICENSES/MIT.txt'), 'utf8')
  assert.ok(contributions[0].includes(mit))
  assert.ok(notices.includes('Scrcpy Plus desktop application — MIT'))
  assert.ok(notices.includes(fs.readFileSync('LICENSES/AGPL-3.0.txt', 'utf8')))
  assert.ok(!notices.includes('The desktop distribution remains under AGPL-3.0'))
  for (const file of ['vendor/scrcpy-server/LICENSE', 'vendor/scrcpy-server/ATTRIBUTION.txt']) {
    assert.ok(notices.includes(file + '\n\n' + fs.readFileSync(file, 'utf8')))
  }
  assert.ok(notices.includes('https://github.com/liriliri/echo/commit/2b1439ff9c97f7ae5e51b26fadac2ff7bfd7512b'))
  assert.ok(notices.includes('src/renderer/screencast/lib/pointerPosition.ts'))
  assert.ok(notices.includes('src/main/lib/hdc/bundleList.ts'))
  assert.ok(notices.includes('src/main/lib/hdc/processList.ts'))
  assert.ok(notices.includes('src/main/lib/hdc/hilogSessions.ts'))
  assert.ok(notices.includes('src/main/lib/menu.ts'))
  assert.ok(notices.includes('src/renderer/screencast/lib/util.ts'))
  assert.ok(notices.includes('src/share/renderer/dialog/'))
  assert.ok(notices.includes('src/share/main/lib/contextMenu.ts'))
  assert.ok(notices.includes('src/share/renderer/components/ToolbarIcon.tsx'))
  assert.ok(notices.includes('src/share/renderer/tool-window/ToolWindow.tsx'))
  assert.ok(notices.includes('src/share/main/window/process.ts'))
  assert.ok(notices.includes('src/share/main/window/about.ts'))
  assert.ok(notices.includes('src/share/main/window/video.ts'))
  assert.ok(notices.includes('src/share/renderer/components/FilePreview.tsx'))
  assert.ok(notices.includes('src/share/main/window/terminal.ts'))
  assert.ok(notices.includes('src/share/renderer/terminal/'))
  const css = fs.readFileSync(path.join(f.root, 'node_modules/@xterm/xterm/css/xterm.css'), 'utf8')
  const originalNotice = css.slice(0, css.indexOf('*/') + 2)
  assert.ok(originalNotice.includes('Fabrice Bellard'))
  assert.ok(notices.includes(originalNotice))
  for (const name of [...bundled, ...external]) {
    const { version, resolved } = sourceLock['node_modules/' + name]
    const file = name === 'node-addon-api' ? 'LICENSE.md' : 'LICENSE'
    const license = fs.readFileSync(path.join(f.root, 'node_modules', name, file), 'utf8')
    const matches = sections.filter(part => part.startsWith(name + ' ' + version + '\n' + resolved + '\n'))
    assert.equal(matches.length, 1, name)
    assert.ok(matches[0].includes(license), name)
  }
  assert.ok(notices.includes('src/main/index.ts'))
  assert.ok(notices.includes('src/main/lib/store.ts'))
  for (const entry of ['application', 'layout', 'process', 'panelPreferences']) {
    assert.ok(notices.includes(`src/renderer/main/store/${entry}.ts`))
  }
  assert.match(notices, /Scrcpy Plus shared Electron preload, window manager/)
  for (const file of ['index.ts', 'main.ts', 'deviceTools.ts']) {
    assert.ok(notices.includes('src/preload/' + file))
  }
  assert.deepEqual(pkg.devDependencies, { electron: '45.0.0' })
  assert.deepEqual(pkg.scripts, { start: 'electron main/index.js' })
  const lock = JSON.parse(fs.readFileSync(path.join(f.root, 'dist/package-lock.json')))
  assert.deepEqual(lock.packages[''].devDependencies, pkg.devDependencies)
  assert.deepEqual(lock.packages[''].dependencies, pkg.dependencies)
  assert.equal(lock.packages['node_modules/usb'].version, '2.19.1')
  for (const dir of ['main', 'preload', 'renderer']) {
    assert.equal(fs.readFileSync(path.join(f.root, 'dist', dir, 'index.js'), 'utf8'), 'built')
  }
  assert.equal(fs.readFileSync(path.join(f.root, 'dist/resources/android/scrcpy-server'), 'utf8'), 'android source-built fixture')
  assert.equal(fs.existsSync(path.join(f.root, 'dist/resources/airplay')), false)
  for (const group of ['hdc', 'uitestkit_sdk']) {
    assert.equal(fs.existsSync(path.join(f.root, 'dist/resources', group, 'fixture.txt')), false)
    assert.equal(fs.existsSync(path.join(f.root, 'dist/resources', group, 'stale.txt')), false)
  }
  const hdc = process.platform === 'win32' ? 'hdc.exe' : 'hdc'
  assert.equal(fs.readFileSync(path.join(f.root, 'dist/resources/hdc', hdc), 'utf8'), hdc)
  assert.deepEqual(fs.readdirSync(path.join(f.root, 'dist/resources/uitestkit_sdk')).sort(),
    ['uitest_agent_v1.1.3.so', 'xdevice-devicetest-LICENSE'])
  assert.equal(fs.readFileSync(path.join(f.root, 'dist/resources/native-video/fixture.so'), 'utf8'), 'native fixture')
  assert.match(fs.readFileSync(path.join(f.root, 'dist/THIRD_PARTY_NOTICES.txt'), 'utf8'), /native upstream license fixture/)
  assert.deepEqual(fs.readdirSync(path.join(f.root, 'dist/resources/native-video')).sort(),
    ['LICENSE', 'README.md', 'fixture.so', 'manifest.json', 'xdevice-devicetest-LICENSE'])
  assert.equal(fs.readFileSync(path.join(f.root, 'dist/build/fixture.txt'), 'utf8'), 'build')
  assert.equal(fs.readFileSync(path.join(f.root, 'dist/resources/ios-provisioning/WDA.ipa'), 'utf8'), 'ios fixture')
  assert.deepEqual(f.commands().at(-1), {
    args: ['ci', '--omit=dev', '--no-audit', '--no-fund'],
    cwd: path.join(f.root, 'dist'),
  })
})

test('desktop preflight refuses unknown resources, stale outputs and replaced loose notices', async t => {
  const { checkDesktopNotices } = await import('../script/lib/desktop-notice-check.mjs')
  const f = fixture(t)
  const result = f.run()
  assert.equal(result.status, 0, result.stderr)
  const stage = path.join(f.root, 'dist')
  const target = (process.platform === 'win32' ? 'win32-' : 'darwin-') + process.arch
  const check = () => checkDesktopNotices({ root: f.root, stage, target })
  const notices = path.join(stage, 'THIRD_PARTY_NOTICES.txt')
  const unreviewed = fs.readFileSync(notices, 'utf8')
  const stale = 'The Scrcpy Plus maintainer separately confirmed permission to extract and ship this agent with its embedded components, rename it, copy it to user devices and load it.'
  fs.writeFileSync(notices, unreviewed.replace('Permission to redistribute this build', stale + '\n$&'))
  await assert.rejects(check(), /scope for Hypium/)
  fs.writeFileSync(notices, unreviewed)
  const extra = path.join(stage, 'resources/untracked.ttf')
  fs.writeFileSync(extra, 'unknown font')
  await assert.rejects(check(), /Unknown or missing staged resources/)
  fs.unlinkSync(extra)
  for (const [name, expected] of [
    ['android-usb-NOTICE.txt', /Different android-usb-NOTICE/],
    ['uitestkit_sdk/xdevice-devicetest-LICENSE', /Invalid staged copy: uitestkit_sdk/],
  ]) {
    const file = path.join(stage, 'resources', name)
    const original = fs.readFileSync(file)
    fs.appendFileSync(file, 'changed')
    await assert.rejects(check(), expected)
    fs.writeFileSync(file, original)
  }
  fs.writeFileSync(path.join(stage, 'resources/ios-provisioning/THIRD_PARTY_NOTICES.txt'), 'wrong')
  await assert.rejects(check(), /Invalid staged copy: ios-provisioning/)
  fs.appendFileSync(path.join(stage, 'main/index.js'), 'stale')
  await assert.rejects(check(), /Stale Vite output: main/)
})

test('build fails when the production install lacks a transitive USB license', t => {
  const f = fixture(t)
  fs.unlinkSync(path.join(f.root, 'node_modules/node-gyp-build/LICENSE'))
  const result = f.run()
  assert.notEqual(result.status, 0)
  assert.equal(f.commands().at(-1).args[0], 'ci')
  const version = sourceLock['node_modules/node-gyp-build'].version
  assert.ok(result.stderr.includes(`node-gyp-build@${version} from node_modules/node-gyp-build: Missing LICENSE`), result.stderr)
  assert.equal(fs.existsSync(path.join(f.root, 'dist/THIRD_PARTY_NOTICES.txt')), false)
})

test('Harmony notices bind the reviewed references to each target and the exact video set', async () => {
  const { harmonyNativeNotices } = await import('../script/lib/harmony-native-notices.mjs')
  const { deviceArchives } = await import('../script/resources.mjs')
  const members = require('../vendor/harmony-host/members.json')
  const video = require('../vendor/native-video/manifest.json')
  for (const [platform, arch] of [['win32', 'x64'], ['darwin', 'arm64'], ['darwin', 'x64']]) {
    const notices = await harmonyNativeNotices(path.resolve(__dirname, '..'), platform, arch)
    const [hdc, agent] = deviceArchives(platform, arch)
    for (const archive of [hdc, agent, video, video.wheel]) {
      assert.ok(notices.includes(archive.url))
      assert.ok(notices.includes(archive.sha256))
    }
    assert.ok(notices.includes(members[hdc.sha256][platform === 'win32' ? 'hdc.exe' : 'hdc']))
    assert.ok(notices.includes(members[agent.sha256]['uitest_agent_v1.1.3.so']))
    const agentSection = notices.slice(notices.indexOf('Hypium UITest device agent')).split('='.repeat(72))[0]
    assert.ok(agentSection.includes('/data/local/tmp/agent.so'))
    assert.match(agentSection, /Scrcpy Plus maintainer separately confirmed permission to extract and ship this agent/)
    assert.ok(agentSection.includes(fs.readFileSync('vendor/harmony-host/hypium-cjson-LICENSE', 'utf8')))
    assert.match(agentSection, /Copyright \(c\) 2009-2017 Dave Gamble and cJSON contributors/)
    assert.ok(agentSection.includes('devicetest/res/prototype/native/uitest_agent_v1.1.3.so'))
    assert.ok(agentSection.includes('xdevice_devicetest-26.0.0.500.dist-info/licenses/LICENSE'))
    assert.ok(agentSection.includes(members[agent.sha256]['xdevice-devicetest-LICENSE']))
    assert.ok(agentSection.includes('version arguments 1.7.18'))
    assert.doesNotMatch(agentSection, /mirror ZIP|1\.1\.0|1\.7\.15/)
    assert.ok(notices.includes('OpenHarmony SDK Toolchains 26.0.0.38 (API 26, Release) — HDC 3.2.0f'))
    assert.ok(notices.includes('toolchains/NOTICE.txt SHA-256 ' + hdc.noticeSha256))
    assert.ok(notices.includes(fs.readFileSync('vendor/harmony-host/sdk-notices.txt', 'utf8')))
    assert.ok(notices.includes(fs.readFileSync('vendor/harmony-host/hdc-sdk-reference-notices.txt', 'utf8')))
    assert.ok(notices.includes('libuv 1.52.0') && notices.includes('LZ4 1.10.0 library'))
    assert.ok(notices.includes('libcrypto and libssl (OpenSSL 3.0.9)'))
    for (const [name, hash] of Object.entries(members[hdc.sha256])) {
      assert.ok(notices.includes('toolchains/' + name))
      assert.ok(notices.includes(hash))
    }
    assert.doesNotMatch(notices, /mirror executable|HDC reported 3\.1\./)
    assert.equal(notices.includes(fs.readFileSync('vendor/harmony-host/hdc-winpthreads-reference.txt', 'utf8')), platform === 'win32')
    assert.ok(notices.includes(fs.readFileSync('vendor/native-video/embedded-reference-notices.txt', 'utf8')))
    assert.ok(notices.includes(fs.readFileSync('vendor/native-video/hoscrcpy-musl-COPYRIGHT', 'utf8')))
    assert.ok(notices.includes('crt/linux/crtplus.c'))
    assert.ok(notices.includes('distribute the extracted HDC with its static components, replace libusb and re-sign HDC on macOS'))
    assert.ok(notices.includes('extract and ship these six libraries with their embedded components'))
    assert.doesNotMatch(notices, /remain[s]? unverified/)
    assert.match(notices, /LLVM Exceptions to the Apache 2.0 License/)
    assert.ok(notices.includes('/data/local/tmp/scrcpy_harmony_<session>.so'))
    for (const lib of video.libraries) {
      assert.ok(notices.includes(lib.file + ' SHA-256 ' + lib.sha256))
      assert.ok(notices.includes(`Wheel: ${video.wheel.prefix}${lib.file}  SDK: ${lib.entry}`))
    }
    assert.ok(notices.includes('xdevice_devicetest-26.0.0.500.dist-info/licenses/LICENSE'))
  }
})

test('Harmony notices refuse changed manifests or references and a missing wheel license', async t => {
  const { harmonyNativeNotices } = await import('../script/lib/harmony-native-notices.mjs')
  const f = fixture(t)
  const otherBuild = await harmonyNativeNotices(f.root)
  assert.doesNotMatch(otherBuild, /maintainer separately confirmed/)
  assert.match(otherBuild, /Redistribution and re-signing rights remain unverified/)
  for (const file of ['harmony-host/members.json', 'harmony-host/sdk.json', 'harmony-host/sdk-notices.txt',
    'harmony-host/hdc-sdk-reference-notices.txt', 'native-video/hoscrcpy-musl-COPYRIGHT',
    'harmony-host/hdc-reference-notices.txt', 'harmony-host/hypium-cjson-LICENSE', 'native-video/README.md',
    'native-video/manifest.json', 'native-video/LICENSE', 'native-video/xdevice-devicetest-LICENSE',
    'native-video/embedded-reference-notices.txt']) {
    const source = path.join(f.root, 'vendor', file)
    const original = fs.readFileSync(source)
    fs.appendFileSync(source, ' ')
    await assert.rejects(harmonyNativeNotices(f.root), /Harmony notice input changed/)
    fs.writeFileSync(source, original)
  }
  const threads = path.join(f.root, 'vendor/harmony-host/hdc-winpthreads-reference.txt')
  fs.appendFileSync(threads, 'changed')
  await assert.rejects(harmonyNativeNotices(f.root, 'win32', 'x64'), /hdc-winpthreads-reference/)
  await harmonyNativeNotices(f.root, 'darwin', 'arm64')
  fs.unlinkSync(path.join(f.root, 'vendor/native-video/xdevice-devicetest-LICENSE'))
  const result = f.run()
  assert.notEqual(result.status, 0)
  assert.match(result.stderr, /xdevice-devicetest-LICENSE/)
})

test('distribution build rejects missing or corrupted native video resources', (t) => {
  const f = fixture(t)
  fs.writeFileSync(path.join(f.root, 'resources/native-video/fixture.so'), 'corrupt')
  const result = f.run()
  assert.notEqual(result.status, 0)
  assert.equal(fs.existsSync(path.join(f.root, 'dist/package.json')), false)
})

test('distribution excludes WDA source and signing cache, including stale output', t => {
  const f = fixture(t)
  const excluded = ['ios-wda', 'ios-provisioning', 'ios-wda-input', 'loading-preview']
  for (const dir of excluded.flatMap(name => ['build/' + name, 'dist/build/' + name])) {
    fs.mkdirSync(path.join(f.root, dir), { recursive: true })
    fs.writeFileSync(path.join(f.root, dir, 'signing-fixture'), 'local signing cache')
  }
  const result = f.run()
  assert.equal(result.status, 0, result.stderr)
  for (const name of excluded) assert.equal(fs.existsSync(path.join(f.root, 'dist/build', name)), false, name)
  assert.equal(fs.readFileSync(path.join(f.root, 'build/ios-wda/signing-fixture'), 'utf8'), 'local signing cache')
})

test('build refuses a redirected resources directory before cleaning the old receiver', t => {
  const f = fixture(t)
  const other = fs.mkdtempSync(path.join(os.tmpdir(), 'old-receiver-'))
  t.after(() => fs.rmSync(other, { recursive: true, force: true }))
  fs.mkdirSync(path.join(other, 'airplay'))
  fs.writeFileSync(path.join(other, 'airplay/plus_airplay.node'), 'original')
  fs.mkdirSync(path.join(f.root, 'dist'))
  fs.symlinkSync(other, path.join(f.root, 'dist/resources'), 'junction')
  const result = f.run()
  assert.notEqual(result.status, 0)
  assert.match(result.stderr, /Staged resources must not be redirected/)
  assert.equal(fs.readFileSync(path.join(other, 'airplay/plus_airplay.node'), 'utf8'), 'original')
})

test('build refuses to stage desktop assets inside the source build directory', t => {
  const f = fixture(t)
  const source = path.join(f.root, 'build')
  fs.symlinkSync(source, path.join(f.root, 'dist'), 'junction')

  assert.notEqual(f.run().status, 0)
  assert.equal(fs.readFileSync(path.join(source, 'fixture.txt'), 'utf8'), 'build')
  assert.equal(fs.existsSync(path.join(source, 'build')), false)
  assert.equal(fs.existsSync(path.join(source, 'package.json')), false)
  assert.equal(f.commands().some(({ args }) => args[0] === 'install'), false)
})

test('a failed build stops before packaging incomplete output', (t) => {
  const f = fixture(t)
  const result = f.run('build:preload')
  assert.notEqual(result.status, 0)
  assert.deepEqual(f.commands().map(({ args }) => args), [
    ['run', 'build:ios'], ['run', 'build:backends'], ['run', 'build:main'], ['run', 'build:preload'],
  ])
  assert.equal(fs.existsSync(path.join(f.root, 'dist/package.json')), false)
})

test('incremental builds stage only verified Android files and reject subsequent changes', async t => {
  const f = fixture(t)
  const staged = path.join(f.root, 'dist/resources')
  const android = path.join(staged, 'android')
  const { validatePlatformBackends } = await import('../script/platform-backend-resources.mjs')
  for (const stale of [path.join(f.root, 'resources/android'), android]) {
    fs.mkdirSync(path.join(stale, 'obsolete'))
    fs.writeFileSync(path.join(stale, 'unused.txt'), 'stale')
    const result = f.run()
    assert.equal(result.status, 0, result.stderr)
    assert.deepEqual(fs.readdirSync(android).sort(), ['LICENSE', 'SOURCE.json', 'scrcpy-server'])
    await validatePlatformBackends(staged, f.root)
  }
  fs.mkdirSync(path.join(android, 'empty'))
  await assert.rejects(validatePlatformBackends(staged, f.root), /Unexpected staged Android/)
  fs.rmdirSync(path.join(android, 'empty'))
  for (const name of fs.readdirSync(android)) {
    const file = path.join(android, name)
    const original = fs.readFileSync(file)
    fs.writeFileSync(file, 'corrupt')
    await assert.rejects(validatePlatformBackends(staged, f.root), /differs from source|integrity failed/)
    fs.writeFileSync(file, original)
  }
})

test('distribution rejects corrupted or wrong-architecture platform backends', t => {
  const f = fixture(t)
  fs.writeFileSync(path.join(f.root, 'resources/android/scrcpy-server'), 'corrupted')
  assert.notEqual(f.run().status, 0)
  assert.equal(fs.existsSync(path.join(f.root, 'dist/package.json')), false)
})


test('distribution rejects icon files from a different generation', t => {
  const f = fixture(t)
  fs.writeFileSync(path.join(f.root, 'src/renderer/assets/icon-dark.png'), 'stale icon')
  const result = f.run()
  assert.notEqual(result.status, 0)
  assert.match(result.stderr, /Icon set mismatch: src\/renderer\/assets\/icon-dark\.png/)
  assert.equal(fs.existsSync(path.join(f.root, 'dist/package.json')), false)
})

test('distribution rejects tampered bundled WDA',t=>{const f=fixture(t);fs.writeFileSync(path.join(f.root,'resources/ios-provisioning/WDA.ipa'),'tampered');assert.notEqual(f.run().status,0)})

test('distribution rejects a changed Harmony library or missing SDK member', t => {
  const f = fixture(t)
  const file = path.join(f.root, 'resources/hdc', process.platform === 'win32' ? 'libusb_shared.dll' : 'libusb_shared.dylib')
  const original = fs.readFileSync(file)
  fs.writeFileSync(file, 'wrong host library')
  const corrupt = f.run()
  assert.notEqual(corrupt.status, 0)
  assert.match(corrupt.stderr, /Harmony resource checksum mismatch/)
  fs.writeFileSync(file, original)
  fs.unlinkSync(path.join(f.root, 'resources/uitestkit_sdk/xdevice-devicetest-LICENSE'))
  const missing = f.run()
  assert.notEqual(missing.status, 0)
  assert.match(missing.stderr, /xdevice-devicetest-LICENSE/)
  assert.equal(fs.existsSync(path.join(f.root, 'dist/package.json')), false)
})

test('pack input inspection rejects drift after a successful build', async t => {
  const { harmonyMembers, verifyStagedHarmonyResources } = await import('../script/lib/harmony-host-resources.mjs')
  const f = fixture(t)
  const built = f.run()
  assert.equal(built.status, 0, built.stderr)
  const staged = path.join(f.root, 'dist/resources')
  const members = await harmonyMembers(f.root)
  const verify = () => verifyStagedHarmonyResources(staged, members)
  await verify()
  const video = path.join(staged, 'native-video')
  for (const file of ['fixture.so', 'xdevice-devicetest-LICENSE']) {
    const original = fs.readFileSync(path.join(video, file))
    fs.appendFileSync(path.join(video, file), 'changed after staging')
    await assert.rejects(verify, /Harmony resource checksum mismatch/)
    fs.writeFileSync(path.join(video, file), original)
  }
  fs.writeFileSync(path.join(video, 'extra.so'), 'stale')
  await assert.rejects(verify, /Unexpected staged members/)
  fs.unlinkSync(path.join(video, 'extra.so'))
  const hdcDir = path.join(staged, 'hdc')
  fs.renameSync(hdcDir, path.join(staged, 'HDC'))
  await assert.rejects(verify, /Unexpected staged directory name/)
  fs.renameSync(path.join(staged, 'HDC'), hdcDir)
  const hdc = Object.keys(members.hdc)[0]
  fs.renameSync(path.join(hdcDir, hdc), path.join(hdcDir, hdc.toUpperCase()))
  await assert.rejects(verify, /Unexpected staged members/)
  fs.renameSync(path.join(hdcDir, hdc.toUpperCase()), path.join(hdcDir, hdc))
  const extra = path.join(staged, 'hdc', 'unexpected')
  fs.writeFileSync(extra, 'old build')
  await assert.rejects(verify, /Unexpected staged members/)
  fs.unlinkSync(extra)
  const agent = path.join(staged, 'uitestkit_sdk', 'uitest_agent_v1.1.3.so')
  fs.writeFileSync(agent, 'changed after staging')
  await assert.rejects(verify, /Harmony resource checksum mismatch/)
  fs.unlinkSync(agent)
  if (process.platform !== 'win32') {
    fs.symlinkSync(path.join(f.root, 'resources/uitestkit_sdk/uitest_agent_v1.1.3.so'), agent)
    await assert.rejects(verify, /Expected a regular file/)
  }
})

test('distribution rejects an unlisted iOS capability resource', t => {
  const f = fixture(t)
  fs.writeFileSync(path.join(f.root, 'resources/ios-provisioning/device/retired.txt'), 'old output')
  const result = f.run()
  assert.notEqual(result.status, 0)
  assert.match(result.stderr, /Unexpected iOS helper member: device\/retired\.txt/)
})
