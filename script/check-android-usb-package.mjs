// SPDX-License-Identifier: MIT
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { readFile, readdir } from 'node:fs/promises'
import path from 'node:path'
import asar from '@electron/asar'

const [resources, target, installer] = process.argv.slice(2)
const prebuilds = { 'win32-x64': 'win32-x64', 'darwin-arm64': 'darwin-x64+arm64', 'darwin-x64': 'darwin-x64+arm64' }
assert.ok(resources && Object.hasOwn(prebuilds, target), 'Usage: node script/check-android-usb-package.mjs <resources> <win32-x64|darwin-arm64|darwin-x64> [installer]')

const archive = path.join(resources, 'app.asar')
const unpacked = archive + '.unpacked'
const forbidden = /(?:^|[/\\])(?:ezusb\.c|ezusb\.h|fxload\.c)$/i
const hits = [
  ...asar.listPackage(archive).filter(file => forbidden.test(file)).map(file => 'app.asar' + file),
  ...(await readdir(unpacked, { recursive: true })).filter(file => forbidden.test(file)).map(file => path.join('app.asar.unpacked', file)),
]
assert.equal(hits.length, 0, 'Packaged libusb examples:\n' + hits.join('\n'))

const usb = 'node_modules/usb'
for (const file of ['dist/index.js', 'libusb.gypi', 'libusb/libusb/core.c']) {
  assert.ok(asar.extractFile(archive, path.join(usb, file)).length, 'Empty ' + file)
}
const notices = asar.extractFile(archive, 'THIRD_PARTY_NOTICES.txt').toString()
for (const file of ['LICENSE', 'libusb/COPYING']) {
  const text = asar.extractFile(archive, path.join(usb, file)).toString().trim()
  assert.ok(text && notices.includes(text), 'Missing USB notice for ' + file)
}
const binding = path.join(usb, 'prebuilds', prebuilds[target], 'node.napi.node')
assert.equal(asar.statFile(archive, binding).unpacked, true, 'Missing unpacked binding entry for ' + target)
assert.ok((await readFile(path.join(unpacked, binding))).length, 'Empty ' + binding)
console.log(target + ' Android USB package passed: ASAR and unpacked clear, runtime, core and notices present')
for (const file of [archive, installer].filter(Boolean)) {
  const sha256 = createHash('sha256')
  for await (const chunk of createReadStream(file)) sha256.update(chunk)
  console.log(`${target} SHA-256 ${sha256.digest('hex')}  ${path.basename(file)}`)
}
