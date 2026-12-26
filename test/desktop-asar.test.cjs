// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { mkdtemp, mkdir, rm, unlink, writeFile } = require('node:fs/promises')
const { tmpdir } = require('node:os')
const path = require('node:path')
const { Readable } = require('node:stream')
const { test } = require('node:test')
const asar = require('@electron/asar')

const notice = 'THIRD_PARTY_NOTICES.txt'
const usb = 'node_modules/usb'
const nested = usb + '/node_modules/@sample/helper'
const lazy = 'renderer/assets/lazy.js'

async function fixture(t, target = 'win32-x64') {
  const { inspectDesktopAsar } = await import('../script/lib/desktop-asar.mjs')
  const root = await mkdtemp(path.join(tmpdir(), 'desktop ASAR '))
  t.after(() => rm(root, { recursive: true, force: true }))
  const stage = path.join(root, 'dist')
  const resources = path.join(root, 'installed resources')
  const archive = path.join(resources, 'app.asar')
  t.after(() => asar.uncache(archive))
  const binding = usb + '/prebuilds/' + (target === 'win32-x64' ? 'win32-x64' : 'darwin-x64+arm64') + '/node.napi.node'
  const packages = {
    '': { name: 'example', version: '1.0.0', license: 'MIT', dependencies: { usb: '2.19.1' } },
    [usb]: { name: 'usb', version: '2.19.1', dependencies: { '@sample/helper': '2.0.0' } },
    [nested]: { name: '@sample/helper', version: '2.0.0' },
  }
  const files = {
    LICENSE: 'desktop license',
    [notice]: 'notices\n',
    'main/index.js': 'main',
    'cli/index.cjs': 'CLI',
    'cli/mcp.cjs': 'MCP',
    'cli/THIRD_PARTY_LICENSES.txt': 'MCP notices',
    'preload/index.js': 'preload',
    'renderer/index.html': 'renderer',
    [lazy]: 'dynamic',
    [usb + '/LICENSE']: 'USB license',
    [usb + '/dist/index.js']: 'USB entry',
    [binding]: 'binding',
    [nested + '/index.js']: 'nested JS',
    [nested + '/NOTICE']: 'notice',
  }
  async function write(directory, file, text) {
    const dest = path.join(directory, file)
    await mkdir(path.dirname(dest), { recursive: true })
    await writeFile(dest, text)
  }
  await write(root, 'LICENSES/MIT.txt', files.LICENSE)
  await write(root, 'package-lock.json', JSON.stringify({ packages }))
  for (const [file, text] of Object.entries(files)) await write(stage, file, text)
  for (const [directory, pkg] of Object.entries(packages)) {
    const file = path.posix.join(directory, 'package.json')
    await write(stage, file, JSON.stringify({ ...pkg, scripts: { test: 'unused' } }))
    files[file] = JSON.stringify(pkg, null, 2) // Cleaned by electron-builder.
  }
  for (const file of ['binding.gyp', 'README.md', 'libusb/tests/test.c', 'libusb/examples/fxload.c',
    'test/test.js', 'prebuilds/linux-x64/node.napi.node', 'dist/index.d.ts']) {
    await write(stage, usb + '/' + file, 'excluded')
  }
  return {
    files, binding,
    stageFile: (file, text) => write(stage, file, text),
    looseFile: (file, text) => write(archive + '.unpacked', file, text),
    removeLooseFile: file => unlink(path.join(archive + '.unpacked', file)),
    inspect: (packages = [usb, nested]) => inspectDesktopAsar({ root, stage, resources, target, packages }),
    async pack(unpack = file => file === binding) {
      await asar.createPackageFromStreams(archive, Object.entries(files).map(([file, text]) => ({
        type: 'file', path: file, unpacked: unpack(file),
        streamGenerator: () => Readable.from([Buffer.from(text)]),
        stat: { size: Buffer.byteLength(text), mode: 0o644 },
      })))
    },
  }
}

for (const target of ['win32-x64', 'darwin-arm64']) {
  test(target + ' ASAR includes the three builds, cleaned manifests, nested dependency and target binding', async t => {
    const f = await fixture(t, target)
    // The builder can unpack the entire native module.
    await f.pack(file => file.startsWith(usb + '/') && !file.startsWith(nested + '/'))
    const result = await f.inspect()
    assert.deepEqual(result.files, Object.keys(f.files).sort())
    assert.ok(result.unpacked.includes(f.binding))
    assert.ok(result.unpacked.includes(usb + '/LICENSE'))
    assert.deepEqual(result.notices, Buffer.from(f.files[notice]))
  })
}

test('ASAR rejects missing components, extra packages and build-only files', async t => {
  const f = await fixture(t)
  for (const file of ['node_modules/untracked/package.json', usb + '/libusb/examples/fxload.c', 'diagnostics/log']) {
    f.files[file] = 'unexpected'
    await f.pack()
    await assert.rejects(f.inspect(), error => error.message.includes('Unexpected ASAR file: ' + file))
    delete f.files[file]
  }
  for (const file of Object.keys(f.files)) if (file.startsWith(nested + '/')) delete f.files[file]
  await f.pack()
  await assert.rejects(f.inspect(), /Missing ASAR file: .*@sample\/helper\/package.json/)
  await assert.rejects(f.inspect([usb]), /Missing external dependency .*@sample\/helper@2.0.0/)
})

test('ASAR compares actual entry points, dynamic chunks, notices, licenses and external members', async t => {
  const f = await fixture(t)
  for (const file of [notice, 'main/index.js', 'preload/index.js', 'cli/index.cjs', 'cli/mcp.cjs', 'cli/THIRD_PARTY_LICENSES.txt', lazy, 'LICENSE', nested + '/NOTICE',
    nested + '/package.json', usb + '/dist/index.js']) {
    const original = f.files[file]
    f.files[file] = file.endsWith('package.json') ? '{"name":"@sample/helper","version":"3.0.0"}' : 'changed'
    await f.pack()
    await assert.rejects(f.inspect(), error => error.message.includes(file))
    f.files[file] = original
  }
})

test('ASAR rejects matching changes in the stage and package against the original license and lock', async t => {
  const f = await fixture(t)
  f.files.LICENSE = 'different license'
  await f.stageFile('LICENSE', f.files.LICENSE)
  await f.pack()
  await assert.rejects(f.inspect(), /Desktop LICENSE differs from original/)
  const metadata = nested + '/package.json'
  f.files[metadata] = '{"name":"@sample/helper","version":"3.0.0"}'
  await f.stageFile(metadata, f.files[metadata])
  await f.pack()
  await assert.rejects(f.inspect(), /Unexpected staged @sample\/helper@3.0.0.*expected 2.0.0/)
})

test('ASAR rejects a stale desktop declaration even if staging and the installed manifest agree', async t => {
  const f = await fixture(t)
  const pkg = JSON.parse(f.files['package.json'])
  f.files['package.json'] = JSON.stringify({ ...pkg, license: 'AGPL-3.0' })
  await f.stageFile('package.json', f.files['package.json'])
  await f.pack()
  await assert.rejects(f.inspect(), /Desktop package license/)
})

test('ASAR checks the unpacked tree in both directions and rejects misplaced files', async t => {
  const f = await fixture(t)
  await f.pack(() => false)
  await assert.rejects(f.inspect(), /Expected unpacked binding/)
  await f.pack(file => file === f.binding || file === notice)
  await assert.rejects(f.inspect(), /Expected inside app.asar: THIRD_PARTY_NOTICES/)
  await f.pack()
  await assert.rejects(f.inspect(), /Unexpected app.asar.unpacked file: THIRD_PARTY_NOTICES/)
})

test('ASAR rejects a modified or missing unpacked binding', async t => {
  const f = await fixture(t)
  await f.pack()
  await f.looseFile(f.binding, 'wrong binding')
  await assert.rejects(f.inspect(), /Wrong ASAR size: .*node.napi.node/)
  await f.looseFile(f.binding, 'changed')
  await assert.rejects(f.inspect(), /Wrong ASAR digest: .*node.napi.node/)
  await f.removeLooseFile(f.binding)
  await assert.rejects(f.inspect(), /Missing app.asar.unpacked file: .*node.napi.node/)
  delete f.files[f.binding]
  await f.pack()
  await assert.rejects(f.inspect(), /Missing ASAR file: .*node.napi.node/)
})
