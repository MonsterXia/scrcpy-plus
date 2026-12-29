// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const { createZip } = require('./fixtures/deployment-apk.cjs')
const { readIpaMetadata } = require('./helpers/load-automation.cjs')('src/main/lib/deployment/ipa.ts')

// In-memory, unsigned fixtures with no executable, account or provisioning data.
const main = 'Payload/SP Check.app/Info.plist'
const identifier = 'io.scrcpyplus.verify.ios'
const info = { CFBundleIdentifier: identifier, CFBundleVersion: '42', CFBundleShortVersionString: '1.2.3' }
async function read(t, ...entries) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'sp-ipa-'))
  t.after(() => fs.rm(dir, { recursive: true, force: true }))
  const file = path.join(dir, 'sample.ipa')
  await fs.writeFile(file, createZip(entries))
  return readIpaMetadata(file)
}

test('IPA preview keeps the main app short version and build distinct without inventing a version', async t => {
  const { build, buildBinary } = await import('plist')
  for (const encode of [build, buildBinary]) {
    const other = Buffer.from(encode({ CFBundleIdentifier: 'io.other.widget', CFBundleVersion: '9' }))
    const bytes = Buffer.from(encode({ ...info, Nested: { CFBundleIdentifier: 'io.other.app' } }))
    assert.deepEqual(await read(t,
      ['Payload/SP Check.app/PlugIns/Widget.appex/Info.plist', other],
      ['Payload/SP Check.app/Watch/Watch.app/Info.plist', other],
      [main, bytes]), { identifier, version: '1.2.3', versionCode: '42' })
    const fallback = Buffer.from(encode({ CFBundleIdentifier: identifier, CFBundleVersion: '42' }))
    assert.deepEqual(await read(t, [main, fallback]), { identifier, version: '', versionCode: '42' })
  }
})

test('IPA preview handles extended binary dictionary counts, wide references and UTF-16BE', async t => {
  const { buildBinary } = await import('plist')
  const fields = Object.fromEntries(Array.from({ length: 130 }, (_, i) => ['key' + i, i]))
  const version = '1.2.3-测试'
  const bytes = Buffer.from(buildBinary({ ...fields, ...info, CFBundleShortVersionString: version }))
  assert.deepEqual(await read(t, [main, bytes]), { identifier, version, versionCode: '42' })
})

test('IPA preview rejects multiple or missing top-level app plists and unsafe paths', async t => {
  const bytes = Buffer.from((await import('plist')).build(info))
  await assert.rejects(read(t, [main, bytes], ['Payload/Other.app/Info.plist', bytes]))
  await assert.rejects(read(t, [main, bytes], [main, bytes]))
  await assert.rejects(read(t, [main, bytes], [main.toLowerCase(), bytes]))
  await assert.rejects(read(t, ['Payload/A.app/Watch/B.app/Info.plist', bytes]))
  await assert.rejects(read(t, ['Payload/../Payload/A.app/Info.plist', bytes], [main, bytes]))
})

test('IPA preview rejects ambiguous keys, unexpected types and unsafe metadata in both formats', async t => {
  const { build, buildBinary } = await import('plist')
  for (const encode of [build, buildBinary]) {
    for (const invalid of [
      [info], { Nested: info }, { CFBundleIdentifier: identifier }, { ...info, CFBundleIdentifier: 'io.other/app' },
      { ...info, CFBundleShortVersionString: 12 }, { ...info, CFBundleShortVersionString: '1\u202e2' },
      { ...info, CFBundleVersion: '4\u202e2' }, { ...info, CFBundleVersion: '4'.repeat(513) },
    ]) await assert.rejects(read(t, [main, Buffer.from(encode(invalid))]))
    const duplicate = Buffer.from(encode({ ...info, CFBundleIdentifieX: 'io.other.app' }))
    const index = duplicate.indexOf('CFBundleIdentifieX')
    assert.ok(index >= 0)
    duplicate.write('CFBundleIdentifier', index)
    await assert.rejects(read(t, [main, duplicate]))
  }
})

test('IPA preview fails closed on oversized, truncated or malformed plists', async t => {
  const { buildBinary } = await import('plist')
  const bytes = Buffer.from(buildBinary(info))
  const recursive = Buffer.from(bytes)
  // buildBinary places the 3-key dictionary at object 0 with one-byte references.
  assert.equal(recursive[8], 0xd3)
  recursive[12] = 0
  for (const invalid of [
    Buffer.alloc(512 * 1024 + 1), bytes.subarray(0, -1), recursive,
    Buffer.from('<plist><dict><key>CFBundleIdentifier</key></dict></plist>'),
  ]) await assert.rejects(read(t, [main, invalid]))
})
