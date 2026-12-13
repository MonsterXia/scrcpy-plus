// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const path = require('node:path')
const { test } = require('node:test')

// Real producer digest, independent of the project's hexadecimal pins.
const file = 'xdevice_devicetest-26.0.0.500.dist-info/licenses/LICENSE'
const bytes = readFileSync(path.resolve(__dirname, '../vendor/native-video/xdevice-devicetest-LICENSE'))
const row = file + ',sha256=DVQuDIgE45qn836wDaWnYhSdxoLXgpRRKH4RuTjpRZQ,10174'
const entries = [{ file, bytes }]

test('Hypium RECORD accepts the upstream unpadded URL-safe digest and byte count', async () => {
  const { verifyWheelRecord } = await import('../script/verify-hypium-wheel.mjs')
  verifyWheelRecord(Buffer.from(row + '\n'), entries)
  verifyWheelRecord(Buffer.from(row + '\r\n'), entries)
})

test('Hypium RECORD requires one matching line for every selected member', async () => {
  const { verifyWheelRecord } = await import('../script/verify-hypium-wheel.mjs')
  for (const record of [
    row.replace('licenses/LICENSE', 'other/LICENSE'), row + '\n' + row,
    row.replace('DVQu', 'AVQu'), row.replace('10174', '10173'), row.replace('sha256=', 'sha1='),
  ]) {
    assert.throws(() => verifyWheelRecord(record, entries), /RECORD entry/)
  }
  assert.throws(() => verifyWheelRecord(row, [...entries, { file: 'agent.so', bytes }]), /agent\.so/)
})
