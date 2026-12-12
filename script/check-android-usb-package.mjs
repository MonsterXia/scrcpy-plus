// SPDX-License-Identifier: MIT
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { readdir } from 'node:fs/promises'
import path from 'node:path'
import asar from '@electron/asar'
import { inspectAndroidServer } from './lib/android-server-delivery.mjs'
import { inspectAndroidUsbBindings, inspectAndroidUsbNotices, inspectAndroidUsbSources } from './lib/android-usb-sources.mjs'

const [resources, target, installer] = process.argv.slice(2)
const prebuilds = { 'win32-x64': 'win32-x64', 'darwin-arm64': 'darwin-x64+arm64', 'darwin-x64': 'darwin-x64+arm64' }
assert.ok(resources && Object.hasOwn(prebuilds, target), 'Usage: node script/check-android-usb-package.mjs <resources> <win32-x64|darwin-arm64|darwin-x64> [installer]')

const archive = path.join(resources, 'app.asar')
const server = await inspectAndroidServer(resources)
const unpacked = archive + '.unpacked'
const forbidden = /(?:^|[/\\])(?:ezusb\.c|ezusb\.h|fxload\.c)$/i
const usb = 'node_modules/usb'
const prebuildDir = `${usb}/prebuilds/`
const targetPrebuild = prebuildDir + prebuilds[target]
function excluded(file) {
  const relative = file.replaceAll('\\', '/').replace(/^\/+/, '')
  return forbidden.test(relative) || relative.startsWith(`${usb}/test/`) ||
    relative.startsWith(`${usb}/libusb/tests/`) ||
    (relative.startsWith(prebuildDir) && relative !== targetPrebuild && !relative.startsWith(targetPrebuild + '/'))
}
const hits = [
  ...asar.listPackage(archive).filter(excluded).map(file => 'app.asar' + file),
  ...(await readdir(unpacked, { recursive: true })).filter(excluded).map(file => path.join('app.asar.unpacked', file)),
]
assert.equal(hits.length, 0, 'Unexpected Android USB package entries:\n' + hits.join('\n'))

const licenses = inspectAndroidUsbNotices(archive)
const sources = await inspectAndroidUsbSources(resources)
const bindings = inspectAndroidUsbBindings(archive, prebuilds[target])
console.log(target + ' Android server metadata: ' + JSON.stringify(server))
console.log(target + ' Android USB package passed: ' + JSON.stringify({ licenses, sources, bindings }))
for (const file of [archive, installer].filter(Boolean)) {
  const sha256 = createHash('sha256')
  for await (const chunk of createReadStream(file)) sha256.update(chunk)
  console.log(`${target} SHA-256 ${sha256.digest('hex')}  ${path.basename(file)}`)
}
