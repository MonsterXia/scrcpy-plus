// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const path = require('node:path')
const os = require('node:os')
const { test } = require('node:test')
const { buildSync } = require('esbuild')

const code = buildSync({
  stdin: {
    resolveDir: process.cwd(), loader: 'ts',
    contents: `export * from './src/main/lib/devices/deviceFileOperations'
export { UnconfirmedProcessCleanup } from './src/common/automation/protocol'`,
  },
  bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent',
}).outputFiles[0].text
const compiled = { exports: {} }
new Function('module', 'exports', 'require', code)(compiled, compiled.exports, require)
const { downloadDeviceFile, uploadDeviceFile, UnconfirmedProcessCleanup } = compiled.exports

test('an unconfirmed HDC upload returns its device staging location', async t => {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'scrcpy-transfer-recovery-'))
  t.after(() => fs.rm(folder, { recursive: true, force: true }))
  const local = path.join(folder, 'sample.bin')
  await fs.writeFile(local, 'sample')
  let staging
  const calls = []
  const backend = {
    signal: new AbortController().signal,
    async shell(command) { calls.push(command); return 'SCRCPY_FILES:ok' },
    async send(_from, remote) {
      staging = path.posix.dirname(remote)
      throw new UnconfirmedProcessCleanup('test transfer has not stopped')
    },
  }
  await assert.rejects(uploadDeviceFile(backend, '/docs', local), error =>
    error.code === 'publishRecovery' && error.recoveryPath === staging)
  assert.equal(calls.length, 1)
})

test('an unconfirmed HDC download retains and reports its local staging directory', async t => {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'scrcpy-transfer-recovery-'))
  t.after(() => fs.rm(folder, { recursive: true, force: true }))
  const local = path.join(folder, 'saved.bin')
  let payload
  const backend = {
    signal: new AbortController().signal,
    shell: async () => 'SCRCPY_FILES:af2bdbe1aa9b6ec1e2ade1d694f41fc71a831d0268e9891562113d8a62add1bf',
    async receive(_remote, temporary) {
      payload = temporary
      await fs.writeFile(temporary, 'sample')
      throw new UnconfirmedProcessCleanup('test transfer has not stopped')
    },
  }
  await assert.rejects(downloadDeviceFile(backend, '/docs/sample.bin', local), error =>
    error.code === 'downloadRecovery' && error.recoveryPath === path.dirname(payload))
  assert.equal(await fs.readFile(payload, 'utf8'), 'sample')
  await assert.rejects(fs.stat(local), { code: 'ENOENT' })
})

test('upload reports the staging path when device cleanup fails after publication', async t => {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'scrcpy-transfer-recovery-'))
  t.after(() => fs.rm(folder, { recursive: true, force: true }))
  const local = path.join(folder, 'sample.bin')
  await fs.writeFile(local, 'sample')
  let staging
  const backend = {
    signal: new AbortController().signal,
    async shell(command) {
      if (command.includes('mkdir')) return 'SCRCPY_FILES:ok'
      if (command.includes('sha256sum')) return 'SCRCPY_FILES:af2bdbe1aa9b6ec1e2ade1d694f41fc71a831d0268e9891562113d8a62add1bf'
      throw Error('connection lost before cleanup')
    },
    async send(_from, remote) { staging = path.posix.dirname(remote) },
    async moveWithoutReplacing() {},
  }
  await assert.rejects(uploadDeviceFile(backend, '/docs', local), error =>
    error.code === 'cleanupFailed' && error.recoveryPath === staging)
})

test('unsupported local publication leaves the verified download at the reported path', async t => {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'scrcpy-transfer-recovery-'))
  t.after(() => fs.rm(folder, { recursive: true, force: true }))
  const local = path.join(folder, 'saved.bin')
  const mockFs = {
    ...fs,
    async link() { throw Object.assign(new Error('No hard links'), { code: 'ENOTSUP' }) },
  }
  const localModule = { exports: {} }
  new Function('module', 'exports', 'require', code)(localModule, localModule.exports, id => {
    if (id === 'node:fs/promises') return mockFs
    if (id === 'node:child_process') return { ...require(id), execFile(_cmd, _args, _options, callback) {
      callback(Object.assign(new Error('No exclusive rename'), { code: 'ENOENT' }))
    } }
    return require(id)
  })
  let payload
  let admitted = false
  const backend = {
    signal: new AbortController().signal,
    shell: async () => 'SCRCPY_FILES:af2bdbe1aa9b6ec1e2ade1d694f41fc71a831d0268e9891562113d8a62add1bf',
    async receive(_remote, temporary) {
      assert.equal(admitted, false)
      payload = temporary
      await fs.writeFile(temporary, 'sample')
    },
  }
  await assert.rejects(localModule.exports.downloadDeviceFile(backend, '/docs/sample.bin', local, () => { admitted = true }),
    error => error.code === 'downloadSaveUnsupported' && error.recoveryPath === payload)
  assert.equal(admitted, true)
  assert.equal(await fs.readFile(payload, 'utf8'), 'sample')
  await assert.rejects(fs.stat(local), { code: 'ENOENT' })
})
