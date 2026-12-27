// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const fs = require('node:fs/promises')
const os = require('node:os')

// Capture native argv at the generated package's executable boundary.
const execaPath = require.resolve('execa', { paths: [path.dirname(require.resolve('@scrcpy-plus/hdc-client'))] })
const original = require(execaPath)
let execute
let Hdc, ExecCommand
try {
  require.cache[execaPath].exports = (...args) => execute(...args)
  Hdc = require('@scrcpy-plus/hdc-client').Hdc
  ExecCommand = require('@scrcpy-plus/hdc-client/dist/hdc/ExecCommand').default
} finally {
  require.cache[execaPath].exports = original
}

test('target native operations scope every argv to the selected endpoint and opaque key', async () => {
  const calls = []
  execute = async (bin, argv) => {
    calls.push([bin, ...argv])
    return { stdout: 'finish install bundle successfully uninstall bundle successfully' }
  }
  const key = 'usb:abc', prefix = ['configured-hdc', '-s', '127.0.0.9:29001', '-t', key]
  const target = Hdc.createClient({ host: '127.0.0.9', port: 29001, bin: prefix[0] }).getTarget(key)
  const local = 'dir with spaces/file', remote = '/data/local/tmp/test file'
  await target.sendFile(local, remote)
  await target.recvFile(remote, local)
  await target.install('bundle with spaces.hap')
  await target.uninstall('org.example.app')
  assert.deepEqual(calls, [
    [...prefix, 'file', 'send', path.resolve(local), remote],
    [...prefix, 'file', 'recv', remote, path.resolve(local)],
    [...prefix, 'install', '-r', path.resolve('bundle with spaces.hap')],
    [...prefix, 'uninstall', 'org.example.app'],
  ])
})

test('deep run retains argv mutation, process handle identity and caller options', () => {
  const input = ['list'], options = { timeout: 123 }, handle = {}
  execute = (bin, args, opts) => {
    assert.equal(bin, 'hdc')
    assert.equal(args, input)
    assert.equal(opts, options)
    return handle
  }
  class DirectCommand extends ExecCommand {}
  assert.equal(new DirectCommand('A').run(input, options), handle)
  assert.deepEqual(input, ['-t', 'A', 'list'])
})

test('native exit and non-confirming zero-exit text propagate the documented failures', async () => {
  const target = Hdc.createClient().getTarget('A')
  execute = async () => ({ stdout: 'not confirmed' })
  for (const [method, args, message] of [
    ['sendFile', ['a', 'b'], 'Send file failed'], ['recvFile', ['b', 'a'], 'Recv file failed'],
    ['install', ['a.hap'], 'not confirmed'], ['uninstall', ['a'], 'Uninstall bundle failed'],
  ]) await assert.rejects(target[method](...args), { message })
  for (const stdout of [undefined, Buffer.from('finish')]) {
    execute = async () => ({ stdout })
    await assert.rejects(target.recvFile('b', 'a'), { message: 'Recv file failed' })
  }
  const error = Error('process failed')
  execute = async () => { throw error }
  await assert.rejects(target.sendFile('a', 'b'), e => e === error)
})

test('concurrent mixed-case installations keep distinct temporary packages and release both', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'target-hap-'))
  t.after(() => fs.rm(dir, { recursive: true, force: true }))
  const source = path.join(dir, '.HaP')
  await fs.writeFile(source, 'fixture')
  const paths = []
  const both = Promise.withResolvers()
  execute = async (_bin, args) => {
    const staged = args.at(-1)
    paths.push(staged)
    if (paths.length === 2) both.resolve()
    await both.promise
    assert.equal(path.extname(staged), '.hap')
    assert.equal(await fs.readFile(staged, 'utf8'), 'fixture')
    return { stdout: 'install bundle successfully' }
  }
  const target = Hdc.createClient().getTarget('A')
  await Promise.all([target.install(source), target.install(source)])
  assert.equal(new Set(paths).size, 2)
  for (const staged of paths) await assert.rejects(fs.stat(staged), { code: 'ENOENT' })
  assert.equal(await fs.readFile(source, 'utf8'), 'fixture')
})
