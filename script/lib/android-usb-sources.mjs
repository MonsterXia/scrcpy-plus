// SPDX-License-Identifier: MIT
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { buffer } from 'node:stream/consumers'
import { create, list, WriteEntry } from 'tar'
import asar from '@electron/asar'
import lock from '../../package-lock.json' with { type: 'json' }

const repository = path.resolve(import.meta.dirname, '../..')
const archive = 'android-usb-source.tar.gz'
const notice = 'android-usb-NOTICE.txt'
const digest = bytes => createHash('sha256').update(bytes).digest('hex')

// electron-builder indexes the npm prebuild before signing the Mac bundle.
const prebuilds = {
  'win32-x64': '1c4231402fc718a65535c64c2ca032f53cb421b43c55bacfee2c756cc81c0b6d',
  'darwin-x64+arm64': 'f19b89ef3c491fb4b57473f931d12f84036c686e377ffceeeee5a54d72bdcdd9',
}

export function inspectAndroidUsbBindings(archive, variant) {
  assert.ok(Object.hasOwn(prebuilds, variant), 'Unknown USB prebuild')
  const usb = 'node_modules/usb/'
  const prebuild = usb + 'prebuilds/' + variant + '/node.napi.node'
  const compiled = usb + 'build/Release/usb_bindings.node'
  const names = new Set(asar.listPackage(archive).map(name => name.replaceAll('\\', '/').replace(/^\//, '')))
  function inspect(name) {
    const entry = asar.statFile(archive, path.normalize(name), false)
    assert.ok(entry.unpacked && !entry.link && entry.integrity?.algorithm === 'SHA256', 'Invalid USB entry: ' + name)
    const file = path.join(archive + '.unpacked', name)
    const info = fs.lstatSync(file)
    assert.ok(info.isFile() && info.size, 'Invalid unpacked USB binding: ' + name)
    const installed = digest(fs.readFileSync(file))
    const indexed = entry.integrity.hash
    if (variant === 'win32-x64') assert.equal(installed, indexed, 'Windows USB binding differs from ASAR')
    return { indexed, installed }
  }
  const binding = inspect(prebuild)
  assert.equal(binding.indexed, prebuilds[variant], 'Indexed USB prebuild differs from the reviewed npm archive')
  const hasBuild = names.has(compiled)
  assert.equal(fs.existsSync(path.join(archive + '.unpacked', compiled)), hasBuild, 'USB build and ASAR disagree')
  return { prebuild: binding, compiled: hasBuild ? inspect(compiled) : null }
}

// electron-builder strips binding.gyp and the five C++ wrapper files. Keep a
// separate source kit for both target backends without bringing back the GPL
// examples, tests, other prebuilds or files left behind by node-gyp.
const backends = ['darwin_usb', 'events_posix', 'threads_posix', 'events_windows', 'threads_windows',
  'windows_common', 'windows_hotplug', 'windows_usbdk', 'windows_winusb']
const inputs = {
  'node-addon-api': ['LICENSE.md', 'package.json', 'index.js', 'common.gypi', 'except.gypi', 'noexcept.gypi',
    'napi-inl.deprecated.h', 'napi-inl.h', 'napi.h', 'node_addon_api.gyp', 'node_api.gyp', 'nothing.c'],
  usb: ['LICENSE', 'package.json', 'binding.gyp', 'libusb.gypi', 'libusb_config/config.h'],
  'usb/src': ['device.cc', 'helpers.h', 'hotplug.cc', 'hotplug.h', 'node_usb.cc', 'node_usb.h',
    'thread_name.cc', 'thread_name.h', 'transfer.cc', 'uv_async_queue.h'],
  'usb/libusb': ['AUTHORS', 'COPYING', 'msvc/config.h', 'Xcode/config.h'],
  'usb/libusb/libusb': ['core.c', 'descriptor.c', 'hotplug.c', 'io.c', 'libusb.h', 'libusbi.h',
    'strerror.c', 'sync.c', 'version.h', 'version_nano.h'],
  'usb/libusb/libusb/os': backends.flatMap(name => [name + '.c', name + '.h']),
}

function kit(root = repository) {
  const paths = Object.entries(inputs).flatMap(([directory, names]) =>
    names.map(name => 'node_modules/' + directory + '/' + name)).sort()
  const files = new Map(paths.map(name => {
    const file = path.join(root, name)
    assert.ok(fs.lstatSync(file).isFile(), 'Expected a regular USB source file: ' + name)
    return [name, fs.readFileSync(file)]
  }))
  const members = Object.fromEntries([...files].map(([name, bytes]) => [name, digest(bytes)]))
  const sources = Object.fromEntries(['usb', 'node-addon-api', 'node-gyp', 'electron'].map(name => {
    const { version, resolved, integrity } = lock.packages['node_modules/' + name]
    return [name, { version, resolved, integrity }]
  }))
  const sourceSha256 = digest(JSON.stringify(members))
  assert.equal(sourceSha256, 'ebeae2e2ee3c0fed4a5232eb1cc52d298916df32da14d71b08bbff83bf828292',
    'Review the Android USB relink sources')
  for (const name of ['usb', 'node-addon-api']) {
    assert.equal(JSON.parse(files.get('node_modules/' + name + '/package.json')).version, sources[name].version)
  }
  const text = Buffer.from([
    'Android USB host bindings (node-usb ' + sources.usb.version + ', MIT)',
    'The native module statically links libusb 1.0.30.12037, covered by LGPL-2.1-or-later.',
    'See node_modules/usb/libusb/COPYING in ' + archive + ' and the application notices.',
    'The archive includes the library, native wrapper, node-addon-api headers, build files and licenses.',
    'Upstream libusb: https://github.com/libusb/libusb/tree/87a55632db62c9bdc58cd31d3ccfa673f1bb017f',
    '',
    'Extract the archive outside the installation. Edit the library under node_modules/usb/libusb.',
    'With Node.js, Python, node-gyp ' + sources['node-gyp'].version + ' and a native C/C++ toolchain,',
    'run this from node_modules/usb (MSVC and Windows SDK on Windows, Xcode tools on macOS):',
    'node-gyp rebuild --release --target=' + sources.electron.version + ' --dist-url=https://electronjs.org/headers',
    'You can use --nodedir=<Electron headers directory> instead of --dist-url.',
    'On Windows, --nodedir requires the matching x64 import library at Release/node.lib.',
    'Quit Scrcpy Plus. Set NODE_USB_PATH to the absolute path of this extracted node_modules/usb',
    'directory and launch the desktop executable from that environment. Unset it to restore the original.',
    'Keep the application bundle intact. Local signing requirements may apply on macOS.',
    '',
    files.get('node_modules/usb/libusb/AUTHORS').toString(),
  ].join('\n'))
  files.set('README.txt', text)
  files.set('SOURCES.json', Buffer.from(JSON.stringify({ sources, members }, null, 2) + '\n'))
  return { files, text, sourceSha256 }
}

export async function stageAndroidUsbSources(resources, root = repository) {
  const { files, text } = kit(root)
  const entries = [...files].map(([name, bytes]) => new WriteEntry({ path: name, mode: 0o644 }, bytes))
  const content = await buffer(create({ noMtime: true, portable: true, gzip: true }, entries))
  for (const [name, bytes] of [[notice, text], [archive, content]]) {
    const file = path.join(resources, name)
    fs.rmSync(file, { force: true })
    fs.writeFileSync(file, bytes, { flag: 'wx' })
  }
}

export async function inspectAndroidUsbSources(resources, output) {
  const { files, text, sourceSha256 } = kit()
  const read = name => {
    const file = path.join(resources, name)
    assert.ok(fs.lstatSync(file).isFile(), 'Expected a regular USB material: ' + name)
    return fs.readFileSync(file)
  }
  assert.ok(read(notice).equals(text), 'Different ' + notice)
  const tgz = read(archive)
  const seen = new Map()
  await list({ input: [tgz], strict: true, async onEntry(entry) {
    const name = entry.path
    const expected = files.get(name)
    assert.ok(expected && !seen.has(name), 'Unexpected or duplicate USB source: ' + name)
    assert.equal(entry.type, 'File', name)
    assert.equal(entry.size, expected.length, name)
    const bytes = await entry.bytes()
    assert.ok(expected.equals(bytes), 'Different USB source: ' + name)
    seen.set(name, bytes)
  } })
  assert.equal(seen.size, files.size, 'Incomplete Android USB source archive')
  if (output) {
    // Write only verified, known paths into the probe's new private directory.
    for (const [name, bytes] of seen) {
      const file = path.join(output, name)
      fs.mkdirSync(path.dirname(file), { recursive: true })
      fs.writeFileSync(file, bytes, { flag: 'wx' })
    }
  }
  return { members: seen.size, sourceSha256, archiveSha256: digest(tgz), noticeSha256: digest(text) }
}

export function inspectAndroidUsbNotices(app) {
  const { files } = kit()
  const extract = name => asar.extractFile(app, path.normalize(name), false)
  const sections = extract('THIRD_PARTY_NOTICES.txt').toString().split('\n\n' + '='.repeat(72) + '\n\n')
  const licenses = {}
  assert.equal(JSON.parse(extract('node_modules/usb/package.json')).version, lock.packages['node_modules/usb'].version)
  for (const file of ['dist/index.js', 'dist/usb/bindings.js']) {
    const name = 'node_modules/usb/' + file
    assert.ok(extract(name).equals(fs.readFileSync(path.join(repository, name))), 'Different USB entry: ' + name)
  }
  for (const [pkg, primary] of [['usb', 'LICENSE'], ['node-addon-api', 'LICENSE.md']]) {
    const directory = 'node_modules/' + pkg
    const { version, resolved } = lock.packages[directory]
    const heading = pkg + ' ' + version + '\n'
    const matches = sections.filter(section => section.startsWith(heading) &&
      section.split('\n').some(line => line.startsWith('Inputs: ') && line.slice(8).split(', ').includes(directory)))
    assert.equal(matches.length, 1, 'Missing or duplicate USB notice: ' + directory)
    const section = matches[0]
    const file = directory + '/' + primary
    const license = files.get(file)
    assert.ok(section.startsWith(heading + resolved + '\n\n' + license + '\nOriginal text: ' + primary + '\n'),
      'Different USB notice: ' + file)
    licenses[file] = digest(license)
    if (pkg === 'usb') {
      // HDC uses the same LGPL text, so require it under node-usb's own label.
      const copy = directory + '/libusb/COPYING'
      const label = '\nlibusb 1.0.30 (LGPL-2.1-or-later) libusb/COPYING\n'
      const parts = section.split(label)
      assert.equal(parts.length, 2, 'Missing or duplicate USB notice: ' + copy)
      assert.ok(parts[1].startsWith(files.get(copy) + '\n') || parts[1] === files.get(copy).toString(),
        'Different USB notice: ' + copy)
      licenses[copy] = digest(files.get(copy))
    }
  }
  for (const [name, bytes] of files) {
    if (name.startsWith('node_modules/usb/') && !/\.(?:json|cc|gyp)$/.test(name)) {
      assert.ok(extract(name).equals(bytes), 'Different packaged USB source: ' + name)
    }
  }
  return licenses
}
