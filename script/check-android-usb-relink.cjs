// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const { createHash } = require('node:crypto')
const fs = require('node:fs')
const os = require('node:os')
const asar = require('@electron/asar')
const path = require('node:path')
const pkg = require(path.resolve('package.json'))
const lock = require(path.resolve('package-lock.json'))
const gyp = require.resolve('node-gyp/bin/node-gyp.js', { paths: [process.cwd()] })
const [resourcesArg, executableArg, headers] = process.argv.slice(2)
assert.ok(resourcesArg && executableArg, 'Usage: node script/check-android-usb-relink.cjs <resources> <desktop executable> [Electron headers directory]')
const resources = fs.realpathSync(resourcesArg)
const executable = fs.realpathSync(executableArg)
const version = pkg.devDependencies.electron
const keepIn = process.env.SCRCPY_PLUS_USB_RELINK_OUTPUT
const temporary = fs.mkdtempSync(path.join(fs.realpathSync(keepIn || os.tmpdir()), 'plus-usb-relink-'))
const archive = path.join(resources, 'app.asar')
const packaged = {}
const modules = path.join(temporary, 'node_modules')
const usb = path.join(modules, 'usb')
const release = path.join(usb, 'build', 'Release')
const digest = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex')

function probe(override, prebuild, expected) {
  const env = { ...process.env, ELECTRON_RUN_AS_NODE: '1', NODE_USB_PATH: override, PREBUILDS_ONLY: prebuild ? '1' : '' }
  const result = JSON.parse(execFileSync(executable, ['-e', `
    const {createRequire} = require('node:module')
    const fromApp = createRequire(process.argv[1])
    const usb = fromApp('usb')
    const binding = Object.keys(require.cache).find(p => p.endsWith('.node'))
    console.log(JSON.stringify({ version: process.versions.electron, usbVersion: fromApp('usb/package.json').version, binding,
      marker: usb.usb._getLibusbCapability(0x7153), count: usb.getDeviceList().length }))
  `, path.join(resources, 'app.asar', 'main', 'index.js')], { env, encoding: 'utf8', timeout: 30000 }))
  assert.equal(result.version, version)
  assert.equal(result.usbVersion, lock.packages['node_modules/usb'].version)
  assert.equal(result.marker, expected)
  assert.ok(Number.isInteger(result.count) && result.count >= 0)
  if (override) assert.equal(path.relative(release, result.binding), 'usb_bindings.node')
  else {
    const relative = path.relative(resources, result.binding).split(path.sep).join('/')
    assert.match(relative, /^app\.asar(?:\.unpacked)?\/node_modules\/usb\//)
    if (prebuild) assert.match(relative, /\/prebuilds\//)
    const entry = relative.slice(relative.indexOf('/') + 1)
    packaged[entry] = createHash('sha256').update(asar.extractFile(archive, path.normalize(entry))).digest('hex')
  }
  console.log(JSON.stringify({ binding: path.basename(result.binding), marker: result.marker, usbDeviceCount: result.count }))
}

function build(...args) {
  execFileSync(process.execPath, [gyp, ...args], { cwd: usb, stdio: 'inherit', timeout: 240000 })
}

function wrapperObjects() {
  const extension = process.platform === 'win32' ? '.obj' : '.o'
  const names = new Set(['node_usb', 'device', 'transfer', 'thread_name', 'hotplug'])
  const wrapperDir = path.join(release, process.platform === 'win32' ? 'obj' : 'obj.target', 'usb_bindings')
  const objects = fs.readdirSync(wrapperDir, { recursive: true }).filter(file =>
    path.extname(file) === extension && names.has(path.basename(file, extension)))
  assert.deepEqual(new Set(objects.map(file => path.basename(file, extension))), names, 'Missing compiled node-usb wrapper')
  return Object.fromEntries(objects.map(file => [file, digest(path.join(wrapperDir, file))]))
}

async function verify() {
  const { inspectAndroidUsbNotices, inspectAndroidUsbSources } = await import('./lib/android-usb-sources.mjs')
  const licenses = inspectAndroidUsbNotices(archive)
  const kit = await inspectAndroidUsbSources(resources, temporary)
  probe('', false, 0)
  probe('', true, 0)
  const args = ['configure', '--release', '--target=' + version]
  if (headers) args.push('--nodedir=' + fs.realpathSync(headers))
  else args.push('--dist-url=https://electronjs.org/headers', '--devdir=' + path.join(temporary, 'headers'))
  build(...args)
  build('build', '--release')
  const control = wrapperObjects()
  probe(usb, false, 0)
  const binary = path.join(release, 'usb_bindings.node')
  const before = digest(binary)
  if (keepIn) fs.copyFileSync(binary, path.join(temporary, 'stock.node'))
  const core = path.join(usb, 'libusb/libusb/core.c')
  const source = fs.readFileSync(core, 'utf8')
  if (keepIn) fs.writeFileSync(path.join(temporary, 'stock-core.c'), source)
  const signature = /int API_EXPORTED libusb_has_capability\(uint32_t capability\)\r?\n\{/g
  assert.equal([...source.matchAll(signature)].length, 1)
  const date = new Date().toISOString().slice(0, 10)
  fs.writeFileSync(core, source.replace(signature,
    '$&\n\t/* Scrcpy Plus ' + date + ': local relink probe. */\n\tif (capability == 0x7153) return 1;'))
  if (process.platform === 'darwin') {
    // macOS make can miss changes within one second. Invalidate just the probe's
    // edited translation unit and its link outputs, keeping the C++ objects.
    fs.unlinkSync(path.join(release, 'obj.target/libusb/libusb/libusb/core.o'))
    fs.unlinkSync(path.join(release, 'usb.a'))
    fs.unlinkSync(binary)
  }
  build('build', '--release')
  assert.deepEqual(wrapperObjects(), control, 'node-usb wrapper objects changed')
  const after = digest(binary)
  assert.notEqual(after, before)
  probe(usb, false, 1)
  const report = {
    electron: version, platform: process.platform, arch: process.arch, asarSha256: digest(archive),
    sources: Object.fromEntries(['usb', 'node-addon-api', 'node-gyp'].map(name => {
      const { version, resolved, integrity } = lock.packages['node_modules/' + name]
      return [name, { version, resolved, integrity }]
    })),
    licenses, kit, packaged, wrapperObjects: control, before, after,
  }
  console.log(JSON.stringify(report, null, 2))
  if (keepIn) fs.writeFileSync(path.join(temporary, 'verified.json'), JSON.stringify(report, null, 2) + '\n')
}

verify().finally(() => {
  if (keepIn) console.log('Retained USB build directory: ' + temporary)
  else fs.rmSync(temporary, { recursive: true, force: true })
})
