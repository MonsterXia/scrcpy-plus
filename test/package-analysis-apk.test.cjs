// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createManifest } = require('./fixtures/deployment-apk.cjs')
const { apkManifest, apkResources } = require('./helpers/package-apk.cjs')
const { parseApk } = require('./helpers/load-automation.cjs')('src/main/lib/packageAnalysis/apk.ts')

test('APK analysis reads direct manifest fields and keeps restricted permission declarations', () => {
  const xml = apkManifest({ name: '示例', minimum: 'VanillaIceCream', permissions: [
    'android.permission.CAMERA',
    { name: 'android.permission.READ_EXTERNAL_STORAGE', maxSdkVersion: 32 },
    { tag: 'uses-permission-sdk-23', name: 'org.example.NEARBY', usesPermissionFlags: 65536 },
    { tag: 'permission', name: 'org.example.DEFINED' },
  ] })
  assert.deepEqual(parseApk(xml), {
    identifier: 'org.example.offline', name: '示例', version: '1.2', versionCode: '12', minimum: 'VanillaIceCream',
    declarations: [
      { name: 'android.permission.CAMERA' },
      { name: 'android.permission.READ_EXTERNAL_STORAGE', value: 'maxSdkVersion=32' },
      { name: 'org.example.NEARBY', value: 'uses-permission-sdk-23, usesPermissionFlags=65536' },
    ],
  })
  assert.equal(parseApk(apkManifest()).minimum, '24')
  assert.equal(parseApk(createManifest('org.example.long', '2', { code: 7, major: 12345678 })).versionCode,
    String((12345678n << 32n) + 7n))
})

test('APK analysis resolves default strings only, degrading unsupported or unavailable resources to unknown', () => {
  const reference = { id: 0x7f010000 }
  const xml = apkManifest({ name: reference, version: reference, minimum: null, permissions: [] })
  for (const compact of [false, true]) {
    const info = parseApk(xml, apkResources('示例', { compact }))
    assert.equal(info.name, '示例')
    assert.equal(info.version, '示例')
  }
  for (const data of [undefined, Buffer.alloc(3), apkResources('localized', { locale: 0x6e65 }),
    apkResources('hidden\u202etext'), apkResources('name').subarray(1)]) {
    const info = parseApk(xml, data)
    assert.equal(info.name, undefined)
    assert.equal(info.version, undefined)
    assert.equal(info.minimum, undefined)
    assert.equal(info.versionCode, '12')
    assert.deepEqual(info.declarations, [])
  }
  const incomplete = parseApk(apkManifest({ version: null, versionCode: null, permissions: [{ name: reference }] }))
  assert.equal(incomplete.version, undefined)
  assert.equal(incomplete.versionCode, undefined)
  assert.equal(incomplete.declarations, undefined)
})

test('APK analysis rejects malformed binary XML, mismatched child nodes and excessive metadata', () => {
  const valid = apkManifest()
  const invalid = Buffer.from(valid)
  // The closing application node precedes </manifest> and the end namespace node.
  invalid.writeUInt32LE(0xffffffff, invalid.length - 52)
  for (const xml of [invalid, valid.subarray(1), Buffer.from('<manifest/>'),
    createManifest('org.example.bad', '1', { duplicate: true }),
    apkManifest({ permissions: Array(1025).fill('android.permission.CAMERA') }),
    apkManifest({ name: 'a'.repeat(1025) })]) assert.throws(() => parseApk(xml))
})
