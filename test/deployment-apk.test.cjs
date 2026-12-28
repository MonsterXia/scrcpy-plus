// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const { createZip, createManifest, createApk } = require('./fixtures/deployment-apk.cjs')
const { readApkMetadata } = require('./helpers/load-automation.cjs')('src/main/lib/deployment/apk.ts')

const identifier = 'io.scrcpyplus.verify.android'
const manifest = 'AndroidManifest.xml'
async function read(t, bytes) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'sp-apk-'))
  t.after(() => fs.rm(dir, { recursive: true, force: true }))
  const file = path.join(dir, 'unrelated.apk')
  await fs.writeFile(file, bytes)
  return readApkMetadata(file)
}

test('APK preview reads binary XML, both string encodings and ZIP compression methods', async t => {
  for (const options of [{ stored: true, utf8: false }, { descriptor: true }]) {
    const version = '1.2.3-' + '测'.repeat(130)
    assert.deepEqual(await read(t, createApk(identifier, version, options)), { identifier, version })
  }
})

test('APK preview keeps exact long version codes and falls back for resource references', async t => {
  const code = 123
  const major = 23456789
  for (const reference of [false, true]) {
    const bytes = createApk(identifier, '1.2.3', { reference, code, major })
    assert.deepEqual(await read(t, bytes), {
      identifier, version: reference ? '' : '1.2.3', versionCode: String(23456789n * 4294967296n + 123n),
    })
  }
  assert.deepEqual(await read(t, createApk(identifier, undefined, { code: 0 })),
    { identifier, version: '', versionCode: '0' })
})

test('APK preview rejects ambiguous identities, unsafe text and missing metadata', async t => {
  for (const bytes of [
    createApk(identifier, '1', { raw: 'io.other.app' }),
    createApk(identifier, '1', { namespace: 6 }),
    createApk(identifier, '1', { duplicate: true }),
    createApk('io.invalid name', '1'), createApk(identifier, '1\u202e3'),
    createApk(identifier), createApk(identifier, undefined, { reference: true }),
  ]) await assert.rejects(read(t, bytes), /manifest/)
})

test('APK preview checks chunk boundaries, pool references and the closing element', async t => {
  const xml = createManifest(identifier, '1')
  for (const [pos, value] of [
    [12, 0], [12, xml.length], [36 + 7 * 4, 0xfffffffe], [xml.length - 28, 4],
  ]) {
    const damaged = Buffer.from(xml)
    damaged.writeUInt32LE(value, pos)
    await assert.rejects(read(t, createZip([[manifest, damaged]])))
  }
  await assert.rejects(read(t, createZip([[manifest, Buffer.from('<manifest package="io.foo"/>')]])))
})

test('APK preview requires one exact root manifest and ignores other ZIP entries', async t => {
  const entry = [manifest, createManifest(identifier, '1')]
  const nested = ['other/' + manifest, createManifest('io.other.app', '2')]
  assert.deepEqual(await read(t, createZip([nested, entry])), { identifier, version: '1' })
  await assert.rejects(read(t, createZip([entry, entry])), /archive/)
  await assert.rejects(read(t, createZip([nested])), /archive/)
})

test('APK preview rejects damaged ZIP metadata, CRC errors and oversized members', async t => {
  const archive = createApk(identifier, '1', { stored: true })
  const directory = archive.readUInt32LE(archive.length - 6)
  for (const pos of [0, 30, directory - 1, directory, archive.length - 6]) {
    const damaged = Buffer.from(archive)
    damaged[pos] ^= 1
    await assert.rejects(read(t, damaged), /archive/)
  }
  const oversized = Buffer.from(archive)
  oversized.writeUInt32LE(4 * 1024 * 1024 + 1, directory + 24)
  oversized.writeUInt32LE(4 * 1024 * 1024 + 1, 22)
  await assert.rejects(read(t, oversized), /archive/)
  const compressed = createApk(identifier, '1', { descriptor: true })
  compressed.writeUInt32LE(32, compressed.readUInt32LE(compressed.length - 6) + 24)
  await assert.rejects(read(t, compressed), { code: 'ERR_BUFFER_TOO_LARGE' })
})
