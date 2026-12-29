// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { mkdtemp, readFile, readdir, rm, writeFile } = require('node:fs/promises')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { zip } = require('./helpers/package-archive.cjs')
const { mach } = require('./helpers/package-mach.cjs')
const { analyzePackage } = require('./helpers/load-automation.cjs')('src/main/lib/packageAnalysis/analyze.ts')

const app = 'Payload/Test.app'
const widget = app + '/PlugIns/Widget.appex'
const fields = {
  CFBundleIdentifier: 'io.example.app', CFBundleDisplayName: 'Offline',
  CFBundleShortVersionString: '2.0', CFBundleVersion: '20', CFBundleExecutable: 'Test',
  MinimumOSVersion: '15.1', NSCameraUsageDescription: 'Scan a QR code', Unrelated: 'private-note',
}

async function scanner(t) {
  const dir = await mkdtemp(join(tmpdir(), 'offline-ipa-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const file = join(dir, 'private.IPA')
  return async (entries, signal = new AbortController().signal) => {
    const original = zip(entries)
    await writeFile(file, original)
    const result = await analyzePackage(file, signal)
    assert.deepEqual(await readFile(file), original)
    assert.deepEqual(await readdir(dir), ['private.IPA'])
    assert.doesNotMatch(JSON.stringify(result), /offline-ipa-|private\.|private-note|"bytes":/)
    return result
  }
}

test('main app, extension, framework and library keep separate metadata and architectures in either plist encoding', async t => {
  const scan = await scanner(t)
  const { build, buildBinary } = await import('plist')
  for (const encode of [build, buildBinary]) {
    const { report } = await scan([
      [widget + '/Widget', mach('x86_64')],
      [widget + '/Info.plist', encode({
        CFBundleIdentifier: 'io.example.widget', CFBundleExecutable: 'Widget',
        CFBundleShortVersionString: '1.9', CFBundleVersion: '19', MinimumOSVersion: '16.0',
        NSLocationWhenInUseUsageDescription: 'Nearby events',
      })],
      [app + '/Test', mach('arm64'), { deflate: true }],
      [app + '/Frameworks/Foo.framework/Foo', mach('arm64e')],
      [app + '/Frameworks/Foo.framework/Info.plist', encode({ CFBundleIdentifier: 'io.example.foo' })],
      [app + '/Frameworks/extra.dylib', 'not a readable Mach-O'],
      [app + '/Assets.car', 'resources'],
      [app + '/Info.plist', encode(fields)],
    ])
    assert.equal(report.format, 'ipa')
    assert.equal(report.notice, undefined)
    assert.equal(report.appPath, app)
    assert.deepEqual(report.architectures, ['arm64'])
    assert.equal(report.metadata.identifier, fields.CFBundleIdentifier)
    assert.equal(report.metadata.minimum, '15.1')
    assert.deepEqual(report.metadata.declarations, [{ name: 'NSCameraUsageDescription', value: 'Scan a QR code' }])
    assert.equal(report.extensions.length, 1)
    const extension = report.extensions[0]
    assert.equal(extension.path, widget)
    assert.deepEqual(extension.architectures, ['x86_64'])
    assert.equal(extension.metadata.identifier, 'io.example.widget')
    assert.equal(extension.metadata.minimum, '16.0')
    assert.equal(extension.metadata.version, '1.9')
    assert.equal(extension.metadata.versionCode, '19')
    assert.equal(extension.metadata.declarations[0].value, 'Nearby events')
    assert.deepEqual(report.frameworks, [app + '/Frameworks/Foo.framework'])
    const files = new Map(report.files.map(file => [file.path, file]))
    assert.equal(files.get(app + '/Test').category, 'code')
    assert.equal(files.get(app + '/Assets.car').category, 'resources')
    assert.equal(files.get(app + '/Frameworks/Foo.framework/Foo').category, 'library')
    assert.deepEqual(files.get(app + '/Frameworks/Foo.framework/Foo').architectures, ['arm64e'])
    assert.equal(files.get(app + '/Frameworks/extra.dylib').architectures, undefined)
  }
})

test('ambiguous IPA candidates and incomplete apps never inherit another binary or extension identity', async t => {
  const scan = await scanner(t)
  const { build } = await import('plist')
  const info = [app + '/Info.plist', build(fields)]
  for (const alternate of [['Payload/Other.app/Info.plist', build(fields)], ['Payload/Other.app/Only.bin', 'x']]) {
    const { report } = await scan([info, alternate, [app + '/Test', mach()]])
    assert.equal(report.notice, 'ambiguous')
    assert.deepEqual(report.metadata, {})
    assert.deepEqual(report.architectures, [])
    assert.equal(report.extensions, undefined)
  }
  const missing = await scan([['Other.app/Info.plist', build(fields)]])
  assert.equal(missing.report.notice, 'missing')
  const unreadable = await scan([[app + '/Info.plist', 'broken'], [widget + '/Info.plist', build(fields)]])
  assert.equal(unreadable.report.notice, 'incomplete')
  assert.equal(unreadable.report.metadata.identifier, undefined)
  assert.equal(unreadable.report.metadata.declarations, undefined)
  assert.equal(unreadable.report.extensions[0].metadata.identifier, fields.CFBundleIdentifier)
  const incomplete = await scan([info, [app + '/Wrong', mach('arm64')]])
  assert.equal(incomplete.report.notice, 'incomplete')
  assert.equal(incomplete.report.metadata.versionCode, '20')
  assert.deepEqual(incomplete.report.architectures, [])
  const oversized = await scan([[app + '/Info.plist', Buffer.alloc(524289)]])
  assert.equal(oversized.report.notice, 'incomplete')
  assert.deepEqual(await scan([info, info]), { error: 'invalid' })
  assert.deepEqual(await scan([info], AbortSignal.abort()), { error: 'cancelled' })
})
