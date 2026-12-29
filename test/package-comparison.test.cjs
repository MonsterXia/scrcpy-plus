// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { mkdtemp, readFile, rm, writeFile } = require('node:fs/promises')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { zip } = require('./helpers/package-archive.cjs')
const { apkManifest } = require('./helpers/package-apk.cjs')
const { mach } = require('./helpers/package-mach.cjs')
const load = require('./helpers/load-automation.cjs')
const { analyzePackage } = load('src/main/lib/packageAnalysis/analyze.ts')
const { comparePackages } = load('src/renderer/main/components/packages/compare.ts')

const identifier = 'org.example.offline'
const app = 'Payload/Demo.app/'

async function scan(t, format, entries) {
  const dir = await mkdtemp(join(tmpdir(), 'package-comparison-'))
  t.after(() => rm(dir, { force: true, recursive: true }))
  const file = join(dir, 'private-source.' + format)
  const bytes = zip(entries)
  await writeFile(file, bytes)
  const { report } = await analyzePackage(file, new AbortController().signal)
  assert.deepEqual(await readFile(file), bytes)
  assert.equal(report.size, bytes.length)
  assert.equal(report.format, format)
  return report
}

function changes(items) {
  return Object.fromEntries(items.map(item => [item.name, item.change]))
}

function compare(before, after, unknown) {
  assert.ok(before.metadata.minimum && after.metadata.minimum)
  assert.notEqual(before.metadata.minimum, after.metadata.minimum)
  assert.notEqual(before.metadata.versionCode, after.metadata.versionCode)
  assert.equal(unknown.metadata.minimum, undefined)
  const same = comparePackages(before, structuredClone(before))
  assert.equal(same.delta, 0)
  assert.equal(same.packedDelta, 0)
  for (const key of ['files', 'duplicates', 'declarations', 'architectures']) assert.deepEqual(same[key], [])
  assert.equal(unknown.metadata.declarations, undefined)
  assert.equal(comparePackages(before, unknown).declarations, undefined)
  assert.equal(comparePackages(unknown, before).declarations, undefined)
  const original = structuredClone([before, after])
  const result = comparePackages(before, after)
  const packed = report => report.files.reduce((total, file) => total + file.compressed, 0)
  assert.equal(result.delta, after.size - before.size)
  assert.equal(result.packedDelta, packed(after) - packed(before))
  assert.equal(result.files.reduce((total, file) => total + file.delta, 0), result.packedDelta)
  assert.deepEqual([before, after], original)
  assert.doesNotMatch(JSON.stringify(result), /private-source|package-comparison-|private-payload|"bytes":/)
  return result
}

test('APK comparison retains permission qualifiers and attributes packed growth to library and duplicate resource paths', async t => {
  const camera = 'android.permission.CAMERA'
  const old = 'android.permission.READ_CONTACTS'
  const added = 'android.permission.RECORD_AUDIO'
  const payload = 'private-payload'.repeat(100)
  const release = (minimum, abi, extra, copy) => scan(t, 'apk', [
    ['AndroidManifest.xml', apkManifest({ minimum, version: String(minimum), versionCode: minimum,
      permissions: [{ name: camera, maxSdkVersion: minimum + 2 }, extra] })],
    ['lib/' + abi + '/lib.so', abi], ['res/raw/original', payload], [copy, payload, { deflate: true }],
    ['res/raw/repacked', 'sample'.repeat(64), { deflate: minimum === 26 }],
    ['res/raw/fixed', 'static'], ['res/raw/fixed-copy', 'static'],
  ])
  const before = await release(24, 'x86', old, 'res/raw/old')
  const after = await release(26, 'arm64-v8a', added, 'res/raw/copy')
  const partial = await scan(t, 'apk', [['AndroidManifest.xml', apkManifest({ permissions: [{}], minimum: null })]])
  const result = compare(before, after, partial)
  assert.deepEqual(changes(result.declarations), { [camera]: 'changed', [old]: 'removed', [added]: 'added' })
  const changed = result.declarations.find(item => item.name === camera)
  assert.deepEqual(changed.before, ['maxSdkVersion=26'])
  assert.deepEqual(changed.after, ['maxSdkVersion=28'])
  assert.deepEqual(changes(result.architectures), { x86: 'removed', 'arm64-v8a': 'added' })
  const files = new Map(result.files.map(file => [file.path, file]))
  assert.equal(files.get('lib/x86/lib.so').delta, -3)
  assert.equal(files.get('lib/arm64-v8a/lib.so').delta, 9)
  assert.equal(files.get('res/raw/old').change, 'removed')
  assert.equal(files.get('res/raw/copy').change, 'added')
  assert.ok(files.get('res/raw/copy').delta < payload.length)
  assert.equal(files.has('res/raw/original'), false)
  const repacked = files.get('res/raw/repacked')
  assert.equal(repacked.change, 'changed')
  assert.equal(repacked.before.digest, repacked.after.digest)
  assert.ok(repacked.delta < 0)
  assert.equal(result.duplicates.length, 1)
  assert.equal(result.duplicates[0].digest, files.get('res/raw/copy').after.digest)
  assert.equal(result.duplicates[0].delta, files.get('res/raw/copy').delta + files.get('res/raw/old').delta)
  assert.deepEqual([...result.duplicates[0].before].sort(), ['res/raw/old', 'res/raw/original'])
  assert.deepEqual([...result.duplicates[0].after].sort(), ['res/raw/copy', 'res/raw/original'])
})

function hap(app, module) {
  return ['module.json', JSON.stringify({ app: { bundleName: identifier, ...app }, module: { name: 'entry', ...module } })]
}

test('Stage HAP compares permission scope, ABI and same-size library edits while preserving missing evidence', async t => {
  const camera = 'ohos.permission.CAMERA'
  const release = (api, when, name, bytes) => scan(t, 'hap', [
    hap({ minAPIVersion: api, targetAPIVersion: api + 2, versionCode: api, versionName: String(api) },
      { requestPermissions: [{ name: camera, usedScene: { when } }, { name }] }),
    ['libs/arm64-v8a/lib.so', bytes], ['resources/rawfile/image', 'pixels'.repeat(api)],
    ...(api === 12 ? [['libs/x86_64/lib.so', 'extra library']] : []),
  ])
  const before = await release(11, 'inuse', 'ohos.permission.LOCATION', 'abcd')
  const after = await release(12, 'always', 'ohos.permission.MICROPHONE', 'abce')
  const partial = await scan(t, 'hap', [hap({}, {})])
  const result = compare(before, after, partial)
  assert.deepEqual(changes(result.declarations), {
    [camera]: 'changed', 'ohos.permission.LOCATION': 'removed', 'ohos.permission.MICROPHONE': 'added',
  })
  const changed = result.declarations.find(item => item.name === camera)
  assert.deepEqual(changed.before, ['when=inuse'])
  assert.deepEqual(changed.after, ['when=always'])
  assert.deepEqual(changes(result.architectures), { x86_64: 'added' })
  const library = result.files.find(item => item.path === 'libs/arm64-v8a/lib.so')
  assert.equal(library.change, 'changed')
  assert.equal(library.delta, 0)
  assert.equal(result.files.find(item => item.path === 'resources/rawfile/image').delta, 6)
  const empty = await scan(t, 'hap', [hap({}, { requestPermissions: [] })])
  assert.deepEqual(changes(comparePackages(before, empty).declarations), {
    [camera]: 'removed', 'ohos.permission.LOCATION': 'removed',
  })
})

test('IPA compares XML and binary plist purposes and does not infer removal from missing machine or purpose data', async t => {
  const { build, buildBinary } = await import('plist')
  const info = { CFBundleIdentifier: identifier, CFBundleExecutable: 'Demo' }
  const before = await scan(t, 'ipa', [
    [app + 'Info.plist', build({ ...info, MinimumOSVersion: '15', CFBundleVersion: '10',
      NSCameraUsageDescription: 'Photos', NSContactsUsageDescription: 'Friends' })],
    [app + 'Demo', mach('arm64')], [app + 'Frameworks/Foo.framework/Foo', mach('armv7')],
  ])
  const after = await scan(t, 'ipa', [
    [app + 'Info.plist', buildBinary({ ...info, MinimumOSVersion: '16', CFBundleVersion: '20',
      NSCameraUsageDescription: 'Video', NSMicrophoneUsageDescription: 'Audio' })],
    [app + 'Demo', mach('arm64e')], [app + 'Assets.car', 'pixels'],
  ])
  const partial = await scan(t, 'ipa', [[app + 'Info.plist', build({ ...info, NSCameraUsageDescription: 1 })]])
  const result = compare(before, after, partial)
  assert.deepEqual(changes(result.declarations), {
    NSCameraUsageDescription: 'changed', NSContactsUsageDescription: 'removed', NSMicrophoneUsageDescription: 'added',
  })
  const changed = result.declarations.find(item => item.name === 'NSCameraUsageDescription')
  assert.deepEqual(changed.before, ['Photos'])
  assert.deepEqual(changed.after, ['Video'])
  assert.deepEqual(changes(result.architectures), { arm64: 'removed', arm64e: 'added' })
  assert.equal(comparePackages(before, partial).architectures, undefined)
  assert.equal(comparePackages(partial, before).architectures, undefined)
  assert.deepEqual(changes(result.frameworks), { [app + 'Frameworks/Foo.framework']: 'removed' })
  assert.equal(result.files.find(item => item.path === app + 'Frameworks/Foo.framework/Foo').change, 'removed')
  assert.equal(result.files.find(item => item.path === app + 'Assets.car').change, 'added')
})

test('IPA extensions match by bundle identity and preserve unknown declarations for incomplete metadata', async t => {
  const { build } = await import('plist')
  const widget = identifier + '.widget'
  const release = (name, purpose) => scan(t, 'ipa', [
    [app + 'Info.plist', build({ CFBundleIdentifier: identifier, CFBundleExecutable: 'Demo' })],
    [app + 'Demo', mach()],
    [app + 'PlugIns/' + name + '.appex/Info.plist', build({
      CFBundleIdentifier: widget, NSCameraUsageDescription: purpose,
    })],
  ])
  const before = await release('Old', 'Scan a code')
  const after = await release('New', 'Take a photo')
  const unknown = await release('New', 1)
  const result = comparePackages(before, after)
  assert.deepEqual(result.declarations, [])
  assert.equal(result.extensions.length, 1)
  assert.equal(result.extensions[0].identifier, widget)
  assert.deepEqual(changes(result.extensions[0].declarations), { NSCameraUsageDescription: 'changed' })
  assert.equal(comparePackages(before, unknown).extensions[0].declarations, undefined)
})

test('comparison refuses platform, identity and HAP module mismatches before exposing any deltas', async t => {
  const apk = await scan(t, 'apk', [['AndroidManifest.xml', apkManifest({ identifier })]])
  const stage = await scan(t, 'hap', [hap({}, {})])
  const other = await scan(t, 'hap', [hap({ bundleName: 'org.example.other' }, {})])
  const missing = await scan(t, 'hap', [['config.json', '{}']])
  const feature = await scan(t, 'hap', [hap({}, { name: 'feature' })])
  assert.deepEqual(comparePackages(apk, stage), { error: 'format' })
  assert.deepEqual(comparePackages(stage, other), { error: 'identity' })
  assert.deepEqual(comparePackages(stage, missing), { error: 'identity' })
  assert.deepEqual(comparePackages(missing, missing), { error: 'identity' })
  assert.deepEqual(comparePackages(stage, feature), { error: 'module' })
})
