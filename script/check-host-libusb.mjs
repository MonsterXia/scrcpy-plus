// SPDX-License-Identifier: MIT
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFile, mkdtemp, readFile, rm, stat } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { hostUsbInputs, inspectHostUsbNotices } from './lib/host-libusb.mjs'
import sdk from '../vendor/harmony-host/sdk.json' with { type: 'json' }

const directory = path.resolve(process.argv[2])
const windows = process.platform === 'win32'
const target = (windows ? 'win-' : 'mac-') + process.arch
const inputs = await hostUsbInputs(target)
for (const { name, sha256, source } of inputs) {
  const installed = path.join(directory, name)
  if (name.endsWith('.dylib')) {
    execFileSync('codesign', ['--verify', '--strict', installed])
    assert.equal(createHash('sha256').update(await readFile(source)).digest('hex'), sha256, name)
    const tmp = await mkdtemp(path.join(os.tmpdir(), 'hdc-libusb-signature-'))
    try {
      const expected = await unsignedCopy(source, path.join(tmp, 'reference'))
      const actual = await unsignedCopy(installed, path.join(tmp, 'installed'))
      const field = linkeditCommand(expected)
      const signedLength = (await stat(installed)).size
      const fileOffset = Number(expected.readBigUInt64LE(field + 40))
      const payloadSize = Number(expected.readBigUInt64LE(field + 48))
      // codesign can retain the signed extent or shrink it to the unsigned extent.
      const allowed = new Set([Number(expected.readBigUInt64LE(field + 32))])
      for (const page of [4096, 16384]) {
        for (const size of [payloadSize, signedLength - fileOffset]) allowed.add(Math.ceil(size / page) * page)
      }
      assert.ok(allowed.has(Number(actual.readBigUInt64LE(field + 32))), 'Unexpected __LINKEDIT virtual size')
      expected.copy(actual, field + 32, field + 32, field + 40)
      assert.ok(actual.equals(expected), 'Installed libusb differs after removing its signature')
    } finally {
      await rm(tmp, { recursive: true, force: true })
    }
  } else {
    assert.equal(createHash('sha256').update(await readFile(installed)).digest('hex'), sha256, name)
  }
}
// Standalone SDK checks have no desktop ASAR.
const archive = path.resolve(directory, '../app.asar')
const packaged = await stat(archive).catch(error => {
  if (error.code !== 'ENOENT') throw error
})
if (packaged) {
  const { default: asar } = await import('@electron/asar')
  const notices = asar.extractFile(archive, 'THIRD_PARTY_NOTICES.txt', false).toString()
  console.log('HDC libusb notices: ' + JSON.stringify(await inspectHostUsbNotices(directory, notices)))
}
const version = execFileSync(path.join(directory, windows ? 'hdc.exe' : 'hdc'), ['-v'], {
  encoding: 'utf8', timeout: 10000,
}).trim()
assert.equal(version, 'Ver: ' + sdk.hdcVersion)
console.log(`${target}: ${version}, rebuilt libusb and corresponding source materials verified`)

async function unsignedCopy(input, output) {
  await copyFile(input, output)
  execFileSync('codesign', ['--remove-signature', output])
  return readFile(output)
}

function linkeditCommand(bytes) {
  assert.equal(bytes.readUInt32LE(0), 0xfeedfacf, 'Expected thin 64-bit Mach-O')
  let offset = 32
  for (let i = 0; i < bytes.readUInt32LE(16); i++) {
    if (bytes.readUInt32LE(offset) === 0x19 &&
        bytes.toString('ascii', offset + 8, offset + 24).replace(/\0+$/, '') === '__LINKEDIT') return offset
    offset += bytes.readUInt32LE(offset + 4)
  }
  throw new Error('Missing __LINKEDIT segment')
}
