// SPDX-License-Identifier: MIT
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { hostUsbInputs } from './lib/host-libusb.mjs'

const directory = path.resolve(process.argv[2])
const windows = process.platform === 'win32'
const target = (windows ? 'win-' : 'mac-') + process.arch
const inputs = await hostUsbInputs(target)
for (const { name, sha256, source } of inputs) {
  const installed = path.join(directory, name)
  if (name.endsWith('.dylib')) {
    // The product signer rewrites Mach-O link-edit data. Check the machine code
    // against the pinned pre-sign input and verify the actual installed signature.
    const textSection = file => execFileSync('otool', ['-s', '__TEXT', '__text', file], {
      encoding: 'utf8', maxBuffer: 4 * 1024 * 1024,
    }).split('\n').slice(1).join('\n')
    const expected = textSection(source)
    assert.ok(/^\s*[a-f0-9]{16}\s+[a-f0-9]{8}/m.test(expected), 'Empty libusb text section')
    assert.ok(textSection(installed) === expected, 'Installed libusb code differs')
    execFileSync('codesign', ['--verify', '--strict', installed])
  } else {
    assert.equal(createHash('sha256').update(await readFile(installed)).digest('hex'), sha256, name)
  }
}
const version = execFileSync(path.join(directory, windows ? 'hdc.exe' : 'hdc'), ['-v'], {
  encoding: 'utf8', timeout: 10000,
}).trim()
assert.equal(version, 'Ver: ' + (target === 'mac-arm64' ? '3.1.0b' : '3.1.0e'))
console.log(`${target}: ${version}, rebuilt libusb and corresponding source materials verified`)
