// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { parseInfo } = require('./helpers/load-automation.cjs')('src/main/lib/packageAnalysis/plist.ts')

const info = {
  CFBundleIdentifier: 'org.example.camera', CFBundleName: 'Camera', CFBundleDisplayName: '示例 & Camera',
  CFBundleShortVersionString: '2.1', CFBundleVersion: '108', MinimumOSVersion: '16.1',
  CFBundleExecutable: 'Camera Demo', NSCameraUsageDescription: 'Scan <code>',
  'NSMicrophoneUsageDescription-iphoneos~ipad': '拍摄视频', NFCReaderUsageDescription: 'Read tags',
  Ignored: [{ NSLocationAlwaysUsageDescription: 'private', CFBundleIdentifier: 'other.id' }],
}

test('IPA projection reads XML and binary top-level fields, qualified purposes and UTF-16 text', async () => {
  const { build, buildBinary } = await import('plist')
  for (const encode of [build, buildBinary]) {
    const data = Buffer.from(encode(info))
    const initial = Buffer.from(data)
    assert.deepEqual(parseInfo(data), {
      identifier: 'org.example.camera', version: '2.1', versionCode: '108', minimum: '16.1',
      executable: 'Camera Demo', name: '示例 & Camera',
      declarations: [
        { name: 'NSCameraUsageDescription', value: 'Scan <code>' },
        { name: 'NSMicrophoneUsageDescription-iphoneos~ipad', value: '拍摄视频' },
        { name: 'NFCReaderUsageDescription', value: 'Read tags' },
      ],
    })
    assert.deepEqual(data, initial)
    const partial = parseInfo(Buffer.from(encode({ CFBundleName: 'Demo', CFBundleVersion: '1' })))
    assert.equal(partial.name, 'Demo')
    assert.equal(partial.versionCode, '1')
    assert.equal(partial.version, undefined)
    assert.equal(partial.identifier, undefined)
    assert.equal(partial.minimum, undefined)
    assert.deepEqual(partial.declarations, [])
  }
})

test('multiline privacy descriptions keep whitespace without losing other declared purposes', async () => {
  const { build, buildBinary } = await import('plist')
  for (const encode of [build, buildBinary]) {
    const value = ' Scan\nQR\tcode '
    const result = parseInfo(Buffer.from(encode({ ...info, NSCameraUsageDescription: value })))
    assert.equal(result.declarations.length, 3)
    assert.equal(result.declarations[0].value, value)
    for (const field of ['  \n', 'Scan\u202eQR']) {
      assert.equal(parseInfo(Buffer.from(encode({ NSCameraUsageDescription: field }))).declarations, undefined)
    }
  }
})

test('IPA projection keeps an unreadable purpose unknown and refuses path-like executable names', async () => {
  const { build, buildBinary } = await import('plist')
  for (const encode of [build, buildBinary]) {
    for (const name of ['.', '..', '../Other', 'A\\B', '/absolute', 'C:relative', 'a\u202eb']) {
      const result = parseInfo(Buffer.from(encode({
        CFBundleExecutable: name, CFBundleIdentifier: 'invalid..bundle', CFBundleVersion: 33,
        CFBundleDisplayName: '', CFBundleName: 'Fallback', NSCameraUsageDescription: ['wrong type'],
      })))
      assert.equal(result.executable, undefined)
      assert.equal(result.identifier, undefined)
      assert.equal(result.versionCode, undefined)
      assert.equal(result.name, 'Fallback')
      assert.equal(result.declarations, undefined)
    }
  }
})

test('IPA projection rejects duplicate keys, recursive references and damaged or unbounded input', async () => {
  const { build, buildBinary } = await import('plist')
  for (const encode of [build, buildBinary]) {
    const duplicate = Buffer.from(encode({ CFBundleName: 'Demo', CFBundleNamX: 'Other' }))
    const index = duplicate.indexOf('CFBundleNamX')
    assert.ok(index >= 0)
    duplicate.write('CFBundleName', index)
    assert.throws(() => parseInfo(duplicate))
    const repeated = Object.fromEntries(Array.from({ length: 33 }, (_, i) =>
      ['NSTest' + i + 'UsageDescription', 'x'.repeat(4096)]))
    assert.throws(() => parseInfo(Buffer.from(encode(repeated))), /limit/)
    assert.throws(() => parseInfo(Buffer.from(encode({ NSCameraUsageDescription: 'x'.repeat(4097) }))), /limit/)
  }
  const recursive = Buffer.from(buildBinary({ Ignored: ['child'] }))
  // The first dictionary has one key and value. Redirect the value to itself.
  assert.equal(recursive[8], 0xd1)
  recursive[10] = 0
  for (const input of [
    recursive, recursive.subarray(0, -2), Buffer.alloc(512 * 1024 + 1),
    Buffer.from('<plist><dict>broken</dict></plist>'),
    Buffer.from('<!DOCTYPE plist [<!ENTITY x "text">]><plist><dict/></plist>'),
    Buffer.from('<plist><dict><key>Name</key>' + '<array>'.repeat(128) + '</array>'.repeat(128) + '</dict></plist>'),
    Buffer.from('<plist><dict><key>CFBundleName</key></dict></plist>'),
  ]) assert.throws(() => parseInfo(input))
})
