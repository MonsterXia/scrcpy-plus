// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { mkdtemp, readFile, readdir, rm, writeFile } = require('node:fs/promises')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { zip } = require('./helpers/package-archive.cjs')
const { apkManifest } = require('./helpers/package-apk.cjs')
const load = require('./helpers/load-automation.cjs')
const { analyzePackage } = load('src/main/lib/packageAnalysis/analyze.ts')
const { summarize } = load('src/renderer/main/components/packages/summary.ts')

async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), 'private-hap-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  return async (entries, extension = 'HAP', signal = new AbortController().signal) => {
    const basename = 'private-source.' + extension
    const file = join(dir, basename)
    const archive = zip(entries)
    await writeFile(file, archive)
    const result = await analyzePackage(file, signal)
    assert.deepEqual(await readFile(file), archive)
    assert.deepEqual(await readdir(dir), [basename])
    await rm(file)
    assert.doesNotMatch(JSON.stringify(result), /private-hap-|private-source|private-payload|private-extra|("bytes":)/)
    if (result.report) assert.equal(result.report.size, archive.length)
    return result
  }
}

const app = {
  bundleName: 'org.example.stage', versionName: '1.5', versionCode: 15, label: 'Stage Demo',
  minAPIVersion: 11, targetAPIVersion: 13, vendor: 'private-extra',
}
const camera = {
  name: 'ohos.permission.CAMERA', reason: 'Photo preview',
  usedScene: { abilities: ['EntryAbility', 'PreviewAbility'], when: 'inuse' },
}
const entry = { name: 'entry', type: 'entry', deviceTypes: ['phone', 'tablet'], requestPermissions: [camera] }
const manifest = (info = app, module = entry) =>
  ['module.json', JSON.stringify({ app: info, module }), { deflate: true }]

test('Stage HAP reports version, API requirements, module and declared permission scope from the root profile', async t => {
  const scan = await fixture(t)
  const { report } = await scan([manifest(), ['resources/rawfile/module.json', '{"app":{"bundleName":"org.decoy"}}']])
  assert.equal(report.format, 'hap')
  assert.equal(report.notice, undefined)
  const meta = report.metadata
  assert.equal(meta.identifier, app.bundleName)
  assert.equal(meta.name, app.label)
  assert.equal(meta.version, '1.5')
  assert.equal(meta.versionCode, '15')
  assert.equal(meta.minimum, '11')
  assert.equal(meta.target, '13')
  assert.equal(meta.module, 'entry')
  assert.equal(meta.moduleType, 'entry')
  assert.deepEqual(meta.devices, ['phone', 'tablet'])
  assert.deepEqual(meta.declarations.map(item => item.name), [camera.name])
  for (const detail of ['Photo preview', 'EntryAbility', 'PreviewAbility', 'inuse'])
    assert.ok(meta.declarations[0].value.includes(detail))
  const updated = await scan([manifest({ ...app, minAPIVersion: 12, targetAPIVersion: 14 },
    { ...entry, requestPermissions: [{ ...camera, reason: 'Video preview' }] })])
  assert.equal(updated.report.metadata.minimum, '12')
  assert.equal(updated.report.metadata.target, '14')
  assert.match(updated.report.metadata.declarations[0].value, /Video preview/)
  assert.doesNotMatch(updated.report.metadata.declarations[0].value, /Photo preview/)
})

test('HAP files retain exact categories, large members and equal content across compression methods', async t => {
  const scan = await fixture(t)
  const payload = 'private-payload'.repeat(512)
  const { report } = await scan([
    manifest(), ['libs/arm64-v8a/lib.so', 'native'], ['resources.index', 'index'],
    ['resources/rawfile/a.bin', payload], ['resources/rawfile/b.bin', payload, { deflate: true }],
    ['resources/rawfile/c.bin', 'c'.repeat(payload.length)], ['ets/modules.abc', 'code'],
  ])
  assert.deepEqual(report.architectures, ['arm64-v8a'])
  const summary = summarize(report.files)
  assert.deepEqual(summary.libraries.map(item => item.path), ['libs/arm64-v8a/lib.so'])
  assert.equal(report.files.find(item => item.path === 'module.json').category, 'metadata')
  assert.equal(report.files.find(item => item.path === 'ets/modules.abc').category, 'code')
  const resources = new Map(summary.categories).get('resources')
  assert.equal(resources.count, 4)
  assert.equal(resources.size, 3 * payload.length + 5)
  assert.ok(resources.compressed < resources.size)
  assert.equal(summary.largest[0].size, payload.length)
  assert.deepEqual(summary.duplicates.map(item => item.file.path), ['resources/rawfile/a.bin', 'resources/rawfile/b.bin'])
})

test('Stage metadata distinguishes missing or unreadable declarations from an explicitly empty list', async t => {
  const scan = await fixture(t)
  const sparse = { bundleName: app.bundleName, label: '$string:app_name' }
  for (const requestPermissions of [undefined, 'unknown', [camera, {}], [{ ...camera, usedScene: { abilities: 'bad' } }]]) {
    const { report } = await scan([manifest(sparse, { name: 'feature', requestPermissions })])
    assert.equal(report.metadata.identifier, app.bundleName)
    assert.equal(report.metadata.module, 'feature')
    for (const key of ['version', 'versionCode', 'name', 'minimum', 'target', 'devices', 'declarations'])
      assert.equal(report.metadata[key], undefined, key)
  }
  const empty = await scan([manifest(app, { ...entry, requestPermissions: [] })])
  assert.deepEqual(empty.report.metadata.declarations, [])
  const incomplete = await scan([manifest({ bundleName: 'bad/name', minAPIVersion: '11', versionCode: -1 })])
  assert.equal(incomplete.report.notice, 'incomplete')
  assert.equal(incomplete.report.metadata.identifier, undefined)
  assert.equal(incomplete.report.metadata.versionCode, undefined)
  assert.equal(incomplete.report.metadata.minimum, '11')
  assert.equal(incomplete.report.metadata.module, 'entry')
})

test('legacy and missing HAP profiles permit file analysis without inferring metadata from lookalikes', async t => {
  const scan = await fixture(t)
  for (const [name, notice] of [['config.json', 'legacy'], ['assets/module.json', 'missing']]) {
    const { report } = await scan([[name, JSON.stringify({ app, module: entry })], ['libs/arm64-v8a/lib.so', 'data']])
    assert.equal(report.format, 'hap')
    assert.equal(report.notice, notice)
    assert.ok(Object.values(report.metadata).every(value => value === undefined))
    assert.equal(report.files.length, 2)
    assert.deepEqual(report.architectures, ['arm64-v8a'])
  }
})

test('invalid, conflicting, oversized and cancelled HAP input never yields partial metadata or a host path', async t => {
  const scan = await fixture(t)
  for (const bad of ['{', '', Buffer.from([0xff, 0xfe]), '{"app":{},"app":{}}',
    '{"app":{"bundleName":"org.a","bundle\\u004eame":"org.b"},"module":{}}']) {
    assert.deepEqual(await scan([['module.json', bad]]), { error: 'invalid' })
  }
  assert.deepEqual(await scan([manifest(), manifest({ ...app, bundleName: 'org.decoy' })]), { error: 'invalid' })
  assert.deepEqual(await scan([['module.json', Buffer.alloc(4 * 1024 * 1024 + 1), { deflate: true }]]), { error: 'limit' })
  const many = Array.from({ length: 1025 }, (_, i) => ({ name: 'ohos.permission.TEST' + i }))
  assert.deepEqual(await scan([manifest(app, { ...entry, requestPermissions: many })]), { error: 'limit' })
  assert.deepEqual(await scan([manifest()], 'hap', AbortSignal.abort()), { error: 'cancelled' })
})

test('APK analysis still selects the Android manifest, native library layout and API level', async t => {
  const scan = await fixture(t)
  const { report } = await scan([manifest(), ['AndroidManifest.xml', apkManifest()], ['lib/x86/lib.so', 'test']], 'apk')
  assert.equal(report.format, 'apk')
  assert.equal(report.metadata.identifier, 'org.example.offline')
  assert.equal(report.metadata.minimum, '24')
  assert.deepEqual(report.metadata.declarations.map(item => item.name), ['android.permission.CAMERA'])
  assert.deepEqual(report.architectures, ['x86'])
})
