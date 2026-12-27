// SPDX-License-Identifier: MIT
// Run from the repository root after installing locked npm dependencies.
// Compare the reviewed source inputs, not a newly generated notice file.
import { localPackage } from '../../../script/lib/local-packages.mjs'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'

const read = file => readFileSync(file, 'utf8')
const json = file => JSON.parse(read(file))
const sha = data => createHash('sha256').update(data).digest('hex')
const blob = data => createHash('sha1').update('blob ' + Buffer.byteLength(data) + '\0').update(data).digest('hex')
const reviewed = json('vendor/desktop-notices/reviewed.json')
// The two source-only groups do not belong in the desktop delivery pins.
const sourceOnly = {
  'vendor/desktop-notices/licia-browser.txt': '3af6b12136a06c0998ea25876718ac687bac9752bcacd0a20709619a0228a2c9',
  'vendor/desktop-notices/licia-utilities.txt': 'c9a1802898e3ed267e7eed5171be996e193f43cf8ab87da74d7b1d87fe7e8b88',
}
for (const [file, hash] of Object.entries(sourceOnly)) assert.equal(sha(readFileSync(file)), hash, file)
const upstreamLicenses = {
  'vendor/scrcpy-server/LICENSE': '1196b3dae0a3b16c21457f7a923417a3ee6fbc58',
  'native/ios-sign/forks/idevice/LICENSE.txt': 'bae7492bb13eb7f6dca5da07ccd86ef306bb4db9',
  'native/ios-sign/forks/isideload/LICENSE': '78a8b6b5590d0df1d0f9e30a475a88e7069c3df7',
}
for (const [file, id] of Object.entries(upstreamLicenses)) {
  assert.equal(blob(read(file).replaceAll('\r\n', '\n')), id, file)
}
const modules = 'node_modules/'
const inputs = {
  'fs-extra/lib/fs/index.js': '2dae81843a0d0b89ab5dd2b23488ed2a825a48a9',
  'electron-updater/node_modules/fs-extra/lib/fs/index.js': '7b025e294cedd546371a5b98fc30c1ae91e4bb00',
  'ws/lib/limiter.js': '3fd35784ea9ea59cff8c112b6556a89cde7f7b6f',
  'ws/lib/permessage-deflate.js': '6bcd7beebf71c2fd140e6cf89a32804c4df7aa82',
}
for (const [file, id] of Object.entries(inputs)) assert.equal(blob(read(modules + file)), id, file)
for (const format of ['mjs', 'cjs']) {
  const map = json(modules + 'bplist-parser/dist/index.' + format + '.map')
  assert.deepEqual(map.sources, ['../bplistParser.ts'])
  assert.equal(blob(map.sourcesContent[0]), '38fcbe8e4fce75ee4e6ea19f34d04a9c38b7cd16')
}
const credits = new Set()
let headers = 0
for (const [directory, pin] of Object.entries(reviewed)) {
  for (const [file, hash] of Object.entries(pin)) {
    if (file.startsWith('vendor/desktop-notices/')) assert.equal(sha(read(file)), hash, file)
  }
  if (!pin.id.startsWith('@xterm/') && !pin.id.startsWith('custom-electron-titlebar@')) continue
  const name = json(directory + '/package.json').name
  const entries = name.startsWith('@xterm/') ? ['lib/' + name.split('/')[1] + '.js'] : ['main/index.mjs', 'index.mjs']
  const notice = read('vendor/desktop-notices/embedded/' + pin.id.replace('/', '+') + '.txt')
  for (const entry of entries) {
    const map = json(directory + '/' + entry + '.map')
    for (const [i, source] of map.sourcesContent.entries()) {
      if (!/copyright.*Microsoft Corporation/i.test(source)) continue
      const file = map.sources[i].match(/src\/.+$/)?.[0]
      assert.ok(file && notice.includes(file), entry + ': ' + file)
      credits.add(file + ' ' + blob(source))
      headers++
    }
  }
}
assert.equal(headers, 25)
assert.equal(credits.size, 21)
assert.equal(sha([...credits].sort().join('\n') + '\n'), '8cbdf561466fed6feb346b02139fab8fb564adaf379ab4c6a43f62883d25fe10')

const vendor = json('vendor/manifest.json').packages.map(localPackage)
const tango = json('vendor/tango/SOURCE.json').packages
assert.deepEqual([vendor.length, tango.length], [18, 9])
for (const item of [...vendor, ...tango]) {
  const directory = item.directory ?? 'vendor/tango/' + item.name.split('/')[1]
  const pkg = json(directory + '/package.json')
  assert.deepEqual([pkg.name, pkg.version, pkg.license], [item.name, item.version, 'MIT'], directory)
  const license = read(directory + '/LICENSE')
  assert.equal(sha(license), reviewed[directory].LICENSE, directory)
  if (item.importedFiles) {
    const extra = 'Copyright (c) 2026 Scrcpy Plus contributors (replacement implementation)\n'
    const original = ['luna-modal', 'luna-toolbar'].includes(item.upstreamName) ? license.replace(extra, '') : license
    assert.equal(sha(original), item.importedFiles.LICENSE, directory + ' upstream attribution')
  }
}
const patches = {
  'vendor/electron-runtime/link_with_loader_path.patch': 'e2f63a2036ffa803db9a50dfec74c4f5628abc476cb44a5ede9d7e775bc7b238',
  'vendor/ios-wda/session-ownership.patch': 'ba434647517297cb1d242983c53122d8a888188b48b09ab001041e4a8778af24',
  'vendor/nsis/nsis7z-local-rebuild.patch': '23a2f686ce29d7e0caeb3ee262e018accc22ad4e955c4466d4a0e328476002d8',
}
const paths = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '--', '*.patch', '*.diff'], { encoding: 'utf8' })
assert.deepEqual(paths.trim().split(/\r?\n/), Object.keys(patches))
for (const [file, hash] of Object.entries(patches)) assert.equal(sha(readFileSync(file)), hash, file)
console.log('Verified four adaptations, %d local package licenses and %d source patches.',
  vendor.length + tango.length, Object.keys(patches).length)
