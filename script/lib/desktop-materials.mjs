// SPDX-License-Identifier: MIT
import assert from 'node:assert/strict'
import { existsSync, lstatSync, readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { localPackage } from './local-packages.mjs'
import { digest, readJson } from './desktop-inventory.mjs'

const licenseFile = /^(?:licen[cs]es?|copying)(?:[._-]|$)/i
const additional = /^(?:notices?|authors?|copyright|third[-_ ]party[-_ ](?:notices?|licenses?))(?:[._-]|$)/i
const heading = /^\/\*[\s\S]*?\*\//gm
const readmeLicenses = new Set(['bplist-parser@0.5.0', 'agent-base@6.0.2', 'https-proxy-agent@5.0.1'])

function original(root, file) {
  const source = path.join(root, file)
  assert.ok(lstatSync(source).isFile(), 'Expected regular file ' + file)
  const text = readFileSync(source, 'utf8')
  assert.ok(text.trim() && !text.includes('\uFFFD'), 'Empty or invalid text in ' + file)
  return text
}

function textsFor(root, stage, pkg) {
  const { name, version, directory, external, files } = pkg
  const id = name + '@' + version
  const texts = {}
  const folder = path.join(external ? stage : root, directory)
  const supplement = file => {
    const source = 'vendor/desktop-notices/' + file
    texts[source] = original(root, source)
  }
  const members = readdirSync(folder).sort()
  for (const file of members.filter(file => licenseFile.test(file) || additional.test(file))) {
    const bytes = original(folder, file)
    if (external) assert.equal(digest(bytes), digest(original(root, directory + '/' + file)), 'Deployed text differs: ' + file)
    if (name === 'vite') {
      // Only Vite's runtime helpers and its bundled CommonJS plugin contribute.
      // Do not attribute all of Vite's build-only dependencies to the desktop.
      const core = bytes.split('\n# Licenses of bundled dependencies')[0]
      const plugin = bytes.split(/\n(?=## )/).find(section => section.startsWith('## @rollup/') && section.includes('@rollup/plugin-commonjs'))
      assert.ok(plugin && core.length < bytes.length, 'Missing Vite helper licenses')
      texts[file + '#Vite core'] = core
      texts[file + '#@rollup/plugin-commonjs'] = plugin.trimEnd()
    } else texts[file] = bytes
  }
  if (readmeLicenses.has(id)) {
    const text = original(folder, 'README.md').match(/\(The MIT License\)[\s\S]*?THE SOFTWARE\./)?.[0]
    assert.ok(text, 'Missing README.md MIT license')
    texts['README.md#License'] = text
  } else assert.ok(members.some(file => licenseFile.test(file)), 'Missing LICENSE or reviewed substitute')

  // The collection license does not describe the terms of each brand mark.
  if (name === 'simple-icons') texts['DISCLAIMER.md'] = original(folder, 'DISCLAIMER.md')

  if (name === 'usb') {
    const versionHeader = original(folder, 'libusb/libusb/version.h')
    const release = ['MAJOR', 'MINOR', 'MICRO'].map(key => versionHeader.match(new RegExp('define LIBUSB_' + key + ' (\\d+)'))?.[1]).join('.')
    assert.equal(release, '1.0.30', 'Review bundled libusb version')
    for (const file of ['libusb/AUTHORS', 'libusb/COPYING']) {
      const text = original(folder, file)
      assert.equal(digest(text), digest(original(root, directory + '/' + file)), 'Deployed libusb text differs: ' + file)
      texts['libusb ' + release + ' (LGPL-2.1-or-later) ' + file] = text
    }
  }

  // Some distributed files carry independent terms absent from the package
  // license. Keep their actual comments, including the complete CSS header.
  for (const file of files) {
    if (!file.startsWith(directory + '/')) continue
    const relative = file.slice(directory.length + 1)
    const base = path.posix.basename(file)
    if (external && relative.includes('/') && (licenseFile.test(base) || additional.test(base)) &&
        !(name === 'usb' && ['libusb/AUTHORS', 'libusb/COPYING'].includes(relative))) {
      texts[relative] = original(folder, relative)
      assert.equal(digest(texts[relative]), digest(original(root, file)), 'Deployed text differs: ' + file)
    }
    if (!/\.(?:[cm]?js|css|scss|sass|less|ts|tsx)$/.test(file)) continue
    const code = readFileSync(path.join(folder, relative), 'utf8')
    const comments = [
      ...code.match(heading) ?? [],
      ...code.match(/(?:^[ \t]*\/\/[^\n]*\n)+/gm) ?? [],
    ]
    for (const comment of comments.filter(text => /copyright|@license|licensed under|@preserve/i.test(text))) {
      const key = relative + '#notice'
      texts[key] = (texts[key] ?? '') + comment
    }
  }
  if (name === 'fs-extra' && texts['lib/fs/index.js#notice']) {
    supplement('mz-LICENSE')
    texts['mz reference'] = 'Matching attribution from https://github.com/normalize/mz/blob/f3d4c7933ab03ad60353bacd70663614ab4482e9/LICENSE. The precise revision adapted by fs-extra is unspecified.'
  }
  if (directory === 'vendor/packages/utilities') {
    // Unused compatibility modules remain available in the public source tree.
    // A new group in the desktop graph requires a matching reviewed.json pin.
    const uses = (...names) => names.some(module => files.includes(directory + '/' + module + '.js'))
    if (uses('castPath', 'deburr')) supplement('licia-lodash.txt')
    if (uses('ini', 'isFullWidth', 'morphDom', 'slugify')) supplement('licia-utilities.txt')
    if (uses('cssPriority', 'easing', 'highlight', 'selector', 'wx')) supplement('licia-browser.txt')
  }
  const embedded = 'embedded/' + id.replace('/', '+') + '.txt'
  if (existsSync(path.join(root, 'vendor/desktop-notices', embedded))) supplement(embedded)
  return texts
}

// The review file pins inputs, never generated sections. A separate operation
// may write a candidate for review. Builds and checks never update the pins.
export function desktopMaterials(root, stage, inventory) {
  const local = readJson(root, 'vendor/manifest.json').packages.map(localPackage)
  const tango = readJson(root, 'vendor/tango/SOURCE.json')
  const records = []
  for (const pkg of inventory.packages) {
    const { directory, name, version } = pkg
    try {
      const source = local.find(item => directory === item.directory)
      const protocol = tango.packages.find(item => directory === 'vendor/tango/' + item.name.split('/').at(-1))
      if (source || protocol) {
        const upstream = source ?? protocol
        assert.ok(name === upstream.name && version === upstream.version, 'Local version differs from vendor source')
        pkg.source = source ? source.repository + '\nSource commit: ' + source.gitHead :
          protocol.repository.url + ' (' + (protocol.repository.directory || '.') + ')'
        pkg.modifications = source ? 'Upstream package: ' + source.upstreamName + '. Local implementations and adaptations. See the Scrcpy Plus implementation credits and vendor/README.md.' :
          'Compiled from vendored TypeScript. Local ADB changes include channel lifetime, flow control and shared device tracking. See vendor/README.md.'
        if (name === '@yume-chan/adb' && pkg.files.includes(directory + '/esm/daemon/crypto.js')) {
          // Stale Tango output can still contain the retired inline implementation.
          assert.ok(pkg.files.includes(directory + '/esm/daemon/mod-inverse.js'),
            'Missing local modInverse in the production graph. Rebuild Tango and the desktop bundles.')
          pkg.modifications += ' Scrcpy Plus implements modInverse in vendor/tango/adb/src/daemon/mod-inverse.ts under the Scrcpy Plus MIT license above.'
        }
      }
      const texts = textsFor(root, stage, pkg)
      records.push({ pkg, texts })
    } catch (error) {
      throw new Error(name + '@' + version + ' from ' + directory + ': ' + error.message, { cause: error })
    }
  }
  for (const source of [...local, ...tango.packages]) {
    assert.ok(records.some(({ pkg }) => pkg.name === source.name && pkg.version === source.version),
      'Review retired or missing vendor attribution: ' + source.name + '@' + source.version)
  }
  return records
}

export function materialPins(records) {
  const pins = {}
  for (const { pkg, texts } of records) {
    const { name, version, directory, source, integrity, license } = pkg
    const hashes = { resolution: digest(JSON.stringify([source, integrity, license])) }
    for (const [file, text] of Object.entries(texts)) hashes[file] = digest(text)
    pins[directory] = { id: name + '@' + version, ...hashes }
  }
  return pins
}

export function verifyMaterials(root, records) {
  const pins = readJson(root, 'vendor/desktop-notices/reviewed.json')
  const actual = materialPins(records)
  for (const [directory, entry] of Object.entries(actual)) {
    const label = entry.id + ' from ' + directory
    const expected = pins[directory]
    assert.ok(expected, 'Unreviewed desktop package ' + label)
    for (const key of new Set([...Object.keys(expected), ...Object.keys(entry)])) {
      assert.equal(entry[key], expected[key], label + ': missing, changed or unreviewed ' + key)
    }
  }
  for (const directory of Object.keys(pins)) {
    assert.ok(actual[directory], 'Reviewed component missing from desktop inventory: ' + pins[directory].id + ' from ' + directory)
  }
}
