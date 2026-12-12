// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const asar = require('@electron/asar')
const { create, WriteEntry } = require('tar')
const sources = import('../script/lib/android-usb-sources.mjs')

function directory(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'Android USB kit '))
  t.after(() => fs.rmSync(root, { force: true, recursive: true }))
  return root
}

test('USB checks bind both ASAR prebuilds to npm and record the extra Mac binding separately', async t => {
  const { inspectAndroidUsbBindings } = await sources
  const root = directory(t)
  for (const variant of ['win32-x64', 'darwin-x64+arm64']) {
    const input = path.join(root, variant)
    const archive = input + '.asar'
    const binding = 'node_modules/usb/prebuilds/' + variant + '/node.napi.node'
    const compiled = 'node_modules/usb/build/Release/usb_bindings.node'
    const write = (file, bytes) => {
      fs.mkdirSync(path.dirname(file), { recursive: true })
      fs.writeFileSync(file, bytes)
    }
    write(path.join(input, binding), fs.readFileSync(binding))
    const mac = variant.startsWith('darwin')
    if (mac) write(path.join(input, compiled), 'Mac build')
    const pack = file => asar.createPackageWithOptions(input, file, { unpackDir: 'node_modules/usb' })
    await pack(archive)
    const inspect = () => inspectAndroidUsbBindings(archive, variant)
    const original = inspect()
    assert.equal(original.prebuild.indexed, original.prebuild.installed)
    assert.equal(Boolean(original.compiled), mac)
    const unpacked = archive + '.unpacked'
    if (mac) {
      fs.appendFileSync(path.join(unpacked, compiled), 'signature fixture')
      assert.notEqual(inspect().compiled.installed, original.compiled.indexed)
      fs.unlinkSync(path.join(unpacked, compiled))
    } else {
      write(path.join(unpacked, compiled), 'unexpected build')
    }
    assert.throws(inspect, /USB build and ASAR disagree/)
    fs.appendFileSync(path.join(input, binding), 'drift before packing')
    const wrong = input + '-wrong.asar'
    await pack(wrong)
    assert.throws(() => inspectAndroidUsbBindings(wrong, variant), /reviewed npm archive/)
    if (!mac) {
      fs.appendFileSync(path.join(unpacked, binding), 'drift on disk')
      assert.throws(inspect, /Windows USB binding differs/)
    }
  }
})

test('Android USB kit contains the native wrapper and both build configurations without unrelated payloads', async t => {
  const { stageAndroidUsbSources, inspectAndroidUsbSources } = await sources
  const root = directory(t)
  const unpacked = path.join(root, 'kit')
  await stageAndroidUsbSources(root)
  const verified = await inspectAndroidUsbSources(root, unpacked)
  assert.equal(verified.members, 61)
  const manifest = JSON.parse(fs.readFileSync(path.join(unpacked, 'SOURCES.json')))
  assert.equal(manifest.sources.usb.integrity, require('../package-lock.json').packages['node_modules/usb'].integrity)
  const paths = Object.keys(manifest.members)
  assert.equal(paths.filter(file => file.endsWith('.cc')).length, 5)
  for (const name of ['usb/binding.gyp', 'usb/libusb/Xcode/config.h', 'usb/libusb/msvc/config.h',
    'usb/libusb/libusb/os/windows_hotplug.c', 'usb/libusb/libusb/os/darwin_usb.c', 'usb/libusb/COPYING',
    'node-addon-api/napi.h', 'node-addon-api/LICENSE.md']) {
    const file = 'node_modules/' + name
    assert.ok(paths.includes(file), name)
    assert.deepEqual(fs.readFileSync(path.join(unpacked, file)), fs.readFileSync(file))
  }
  assert.ok(!paths.some(file => /examples|tests?|prebuilds|\.node$/.test(file)))
  assert.match(fs.readFileSync(path.join(unpacked, 'README.txt'), 'utf8'), /NODE_USB_PATH/)
  await stageAndroidUsbSources(root, unpacked)
  assert.deepEqual(await inspectAndroidUsbSources(root), verified)
  fs.appendFileSync(path.join(unpacked, 'node_modules/usb/src/device.cc'), ' ')
  await assert.rejects(stageAndroidUsbSources(root, unpacked), /Review the Android USB relink sources/)
})

test('Android USB kit verification rejects missing, extra, duplicate, linked and altered files before extraction', async t => {
  const { stageAndroidUsbSources, inspectAndroidUsbSources } = await sources
  const root = directory(t)
  const output = path.join(root, 'extract')
  await stageAndroidUsbSources(root)
  const readme = fs.readFileSync(path.join(root, 'android-usb-NOTICE.txt'))
  fs.appendFileSync(path.join(root, 'android-usb-NOTICE.txt'), ' ')
  await assert.rejects(inspectAndroidUsbSources(root), /Different android-usb-NOTICE/)
  fs.writeFileSync(path.join(root, 'android-usb-NOTICE.txt'), readme)
  const valid = () => new WriteEntry({ path: 'README.txt' }, readme)
  for (const [entries, error] of [
    [[valid()], /Incomplete/],
    [[new WriteEntry({ path: 'usb/test.c' }, 'x')], /Unexpected/],
    [[valid(), valid()], /duplicate/],
    [[new WriteEntry({ path: 'README.txt', type: 'SymbolicLink', linkpath: 'elsewhere' })], /README.txt/],
    [[new WriteEntry({ path: 'README.txt' }, Buffer.alloc(readme.length))], /Different USB source/],
  ]) {
    await create({ file: path.join(root, 'android-usb-source.tar.gz'), gzip: true }, entries)
    await assert.rejects(inspectAndroidUsbSources(root, output), error)
    assert.ok(!fs.existsSync(output))
  }
})

test('installed Android USB sources and the three named notices must match independent inputs', async t => {
  const { stageAndroidUsbSources, inspectAndroidUsbSources, inspectAndroidUsbNotices } = await sources
  const { vendorNotices } = await import('../script/lib/vendor-notices.mjs')
  const root = directory(t)
  const app = path.join(root, 'app')
  await stageAndroidUsbSources(root)
  await inspectAndroidUsbSources(root, app)
  for (const name of ['dist/index.js', 'dist/usb/bindings.js']) {
    const file = 'node_modules/usb/' + name
    fs.mkdirSync(path.dirname(path.join(app, file)), { recursive: true })
    fs.copyFileSync(file, path.join(app, file))
  }
  let id = 0
  async function audit(text) {
    const archive = path.join(root, (++id) + '.asar')
    fs.writeFileSync(path.join(app, 'THIRD_PARTY_NOTICES.txt'), text)
    await asar.createPackage(app, archive)
    return inspectAndroidUsbNotices(archive)
  }
  const lock = require('../package-lock.json').packages
  const groups = ['usb', 'node-addon-api'].map(name => {
    const dir = 'node_modules/' + name
    const pin = lock[dir]
    const primary = name === 'usb' ? 'LICENSE' : 'LICENSE.md'
    const texts = { [primary]: fs.readFileSync(dir + '/' + primary, 'utf8') }
    if (name === 'usb') texts['libusb 1.0.30 (LGPL-2.1-or-later) libusb/COPYING'] = fs.readFileSync(dir + '/libusb/COPYING', 'utf8')
    return { pkg: { name, version: pin.version, source: pin.resolved, license: pin.license, locations: [dir], via: ['external'] }, texts }
  })
  const notices = await vendorNotices(process.cwd(), { target: 'win32-x64', electron: lock['node_modules/electron'].version }, groups)
  const separator = '\n\n' + '='.repeat(72) + '\n\n'
  assert.equal(Object.keys(await audit(notices)).length, 3)
  const section = notices.split(separator).find(part => part.startsWith('usb '))
  const heading = 'libusb 1.0.30 (LGPL-2.1-or-later) libusb/COPYING'
  const duplicate = heading + '\n' + fs.readFileSync('node_modules/usb/libusb/COPYING')
  const missing = notices.replace(duplicate, '')
  assert.ok(missing.includes(fs.readFileSync('node_modules/usb/libusb/COPYING', 'utf8')), 'HDC still has the same LGPL text')
  await assert.rejects(audit(missing), /Missing or duplicate USB notice/)
  await assert.rejects(audit(notices + separator + section), /Missing or duplicate USB notice/)
  for (const [from, to] of [
    [heading, 'misplaced'],
    [heading + '\n', heading + '\nmodified'],
    ['Inputs: node_modules/usb', 'Inputs: node_modules/other'],
    ['Original text: LICENSE.md', 'Original text: wrong'],
    ['node-addon-api ' + lock['node_modules/node-addon-api'].version, 'node-addon-api 0.0.0'],
    [lock['node_modules/usb'].resolved, 'other source'],
  ]) {
    await assert.rejects(audit(notices.replace(from, to)), /USB notice/)
  }
  fs.appendFileSync(path.join(app, 'node_modules/usb/LICENSE'), 'modified')
  await assert.rejects(audit(notices.replace(section, section.replace('\n\n', '\n\nmodified'))), /Different USB notice/)
  await assert.rejects(audit(notices), /Different packaged USB source/)
})
