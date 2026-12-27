// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { test } = require('node:test')
const fs = require('node:fs')
const { join } = require('node:path')
const { tmpdir } = require('node:os')
const { createRequire } = require('node:module')
const { runInNewContext } = require('node:vm')
const prefix = process.env.UTILITIES_TEST_PACKAGE
const locate = name => require.resolve(prefix ? join(prefix, `${name}.js`) : `@scrcpy-plus/utilities/${name}`)
const load = name => require(locate(name))

function inject(name, imports, context = {}) {
  const entry = locate(name)
  const real = createRequire(entry)
  const module = { exports: {} }
  const setup = runInNewContext(`(function (require, module, exports) {\n${fs.readFileSync(entry, 'utf8')}\n})`, {
    Promise, ...context,
  })
  setup(id => Object.hasOwn(imports, id) ? imports[id] : real(id), module, module.exports)
  return module.exports
}

test('isDir uses the current host Promise and only maps ENOENT to false', async () => {
  class HostPromise extends Promise {}
  const issues = { absent: { code: 'ENOENT' }, denied: { code: 'EACCES' } }
  const isDir = inject('isDir', {
    './root': { Promise: HostPromise },
    fs: { stat(path, cb) { cb(issues[path], { isDirectory: () => path === 'dir' }) } },
  })
  const pending = isDir('dir')
  assert.ok(pending instanceof HostPromise)
  assert.equal(await pending, true)
  assert.equal(await isDir('file'), false)
  assert.equal(await isDir('absent'), false)
  await assert.rejects(isDir('denied'), error => error === issues.denied)
})

test('isDocker checks the marker and proc files in order and caches its answer', () => {
  const calls = []
  const isDocker = inject('isDocker', { fs: {
    statSync(file) { calls.push(file); throw new Error('absent') },
    readFileSync(file, encoding) {
      assert.equal(encoding, 'utf8')
      calls.push(file)
      if (file.includes('cgroup')) throw new Error('absent')
      return 'mount with docker data'
    },
  } })
  assert.equal(isDocker(), true)
  assert.equal(isDocker(), true)
  assert.deepEqual(calls, ['/.dockerenv', '/proc/self/cgroup', '/proc/self/mountinfo'])
})

test('port probing resolves after closing on success, and false on listen error', async () => {
  let decide, finish
  const calls = []
  const isPortFree = inject('isPortFree', { net: { createServer() {
    return {
      unref() { calls.push('unref') },
      on(event, cb) { assert.equal(event, 'error'); decide = cb },
      listen(options, cb) {
        calls.push(Object.fromEntries(Object.entries(options)))
        if (options.port > 0) decide()
        else cb()
      },
      close(cb) { calls.push('close'); finish = cb },
    }
  } } })
  assert.equal(await isPortFree(123, ''), false)
  let resolved = false
  const result = isPortFree(0, '127.0.0.1').then(value => (resolved = true, value))
  await Promise.resolve()
  assert.equal(resolved, false)
  finish()
  assert.equal(await result, true)
  assert.deepEqual(calls, ['unref', { port: 123 }, 'unref', { port: 0, host: '127.0.0.1' }, 'close'])
})

test('isRunning uses the process existence probe without terminating the process', () => {
  const calls = []
  const isRunning = inject('isRunning', {}, { process: { kill(pid, signal) {
    calls.push([pid, signal])
    if (pid === 1) return true
    throw { code: pid === 2 ? 'EPERM' : 'ESRCH' }
  } } })
  assert.equal(isRunning(1), true)
  assert.equal(isRunning(2), true)
  assert.equal(isRunning(3), false)
  assert.deepEqual(calls, [[1, 0], [2, 0], [3, 0]])
})

test('mkdir covers parent creation, directory re-entry and file collisions; rmdir removes only its target', async t => {
  const mkdir = load('mkdir'), rmdir = load('rmdir')
  assert.equal(mkdir.sync.length, 1)
  const root = fs.mkdtempSync(join(tmpdir(), 'utilities-io-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const invoke = (fn, name) => new Promise((resolve, reject) => fn(name, error => error ? reject(error) : resolve()))
  const target = join(root, 'one')
  const nested = join(target, 'two', 'three')
  await invoke(mkdir, nested)
  await invoke(mkdir, nested)
  mkdir.sync(nested)
  const file = join(nested, 'file')
  fs.writeFileSync(file, 'ok')
  assert.throws(() => mkdir.sync(file), { code: 'EEXIST' })
  await new Promise(resolve => mkdir(file, (...args) => { assert.deepEqual(args, [null]); resolve() }))
  await invoke(rmdir, target)
  assert.equal(fs.existsSync(target), false)
  assert.equal(fs.existsSync(root), true)
  await assert.rejects(invoke(rmdir, target), { code: 'ENOENT' })
})

test('shebang and path rooting are lexical and do not depend on the operating system', () => {
  const shebang = load('shebang'), isRelative = load('isRelative')
  for (const sep of ['\n', '\r', '\r\n', '\u2028', '\u2029']) {
    assert.equal(shebang(`#!  /usr/bin/env node  ${sep}after`), '/usr/bin/env node')
  }
  assert.equal(shebang(' #! value'), undefined)
  assert.equal(shebang('#!'), '')
  for (const rooted of ['/foo', '\\server', 'C:\\foo', 'http:/foo']) assert.equal(isRelative(rooted), false)
  for (const relative of ['c:file', '../file', '', './foo']) assert.equal(isRelative(relative), true)
})
