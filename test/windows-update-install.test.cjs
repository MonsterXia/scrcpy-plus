const assert = require('node:assert/strict')
const { test } = require('node:test')
const { EventEmitter } = require('node:events')
const { createHash } = require('node:crypto')
const { readFileSync } = require('node:fs')
const { mkdtemp, rm, unlink, writeFile } = require('node:fs/promises')
const { tmpdir } = require('node:os')
const path = require('node:path')
const vm = require('node:vm')
const { transformSync } = require('esbuild')

async function fixture(t, { machineDirectory = '', registryError, physicalDirectories = {} } = {}) {
  const directory = await mkdtemp(path.join(tmpdir(), 'plus-windows-update-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const file = path.join(directory, 'Scrcpy Plus setup.exe')
  const contents = 'verified download'
  await writeFile(file, contents)
  const info = { size: contents.length, sha512: createHash('sha512').update(contents).digest('base64') }
  const app = new EventEmitter()
  let quits = 0, relaunches = 0
  app.quit = () => { quits++ }
  app.relaunch = () => { relaunches++ }
  const starts = []
  const registryQueries = []
  const installDirectory = 'C:\\Apps\\Scrcpy Plus'
  const children = []
  const nextChild = index => children[index] ??= Promise.withResolvers()
  const spawn = (...args) => {
    starts.push(args)
    const child = new EventEmitter()
    child.unref = () => { child.unreferenced = true }
    nextChild(starts.length - 1).resolve(child)
    return child
  }
  const module = { exports: {} }
  vm.runInNewContext(transformSync(readFileSync('src/main/lib/installWindowsUpdate.ts', 'utf8'), { loader: 'ts', format: 'cjs' }).code, {
    module, exports: module.exports, setImmediate, console,
    process: { resourcesPath: directory, execPath: path.win32.join(installDirectory, 'Scrcpy Plus.exe'), env: { SystemRoot: 'C:\\Windows' } },
    require(id) {
      if (id === 'electron') return { app }
      if (id.endsWith('/package.json')) return require('../package.json')
      if (id === 'node:fs/promises') return {
        stat: require(id).stat,
        realpath: async directory => physicalDirectories[directory] ?? directory,
      }
      if (id === 'node:child_process') return {
        spawn,
        execFile: (file, args, options, callback) => {
          registryQueries.push({ file, args, options })
          callback(registryError, machineDirectory)
        },
      }
      return require(id)
    },
  })
  function willQuit(prevented = false) {
    const event = { defaultPrevented: prevented, preventDefault() { this.defaultPrevented = true } }
    app.emit('will-quit', event)
    return event.defaultPrevented
  }
  return { file, info, app, spawned: nextChild(0).promise, child: index => nextChild(index).promise, starts, registryQueries, willQuit,
    quits: () => quits, relaunches: () => relaunches,
    start: () => module.exports.installWindowsUpdate(file, info) }
}

async function waitForShutdown(fixture) {
  for (let i = 0; !fixture.quits() && i < 100; i++) await new Promise(resolve => setTimeout(resolve, 5))
  assert.equal(fixture.quits(), 1)
}

test('Windows holds launch until cleanup has allowed will-quit and the installer process has started', async t => {
  const f = await fixture(t)
  const result = f.start()
  await waitForShutdown(f)
  assert.equal(f.willQuit(true), true)
  assert.deepEqual(f.starts, [])
  assert.equal(f.willQuit(), true)
  const child = await f.spawned
  assert.deepEqual(Array.from(f.starts[0][1]), ['--updated', '/S', '--force-run'])
  assert.equal(f.starts[0][0], f.file)
  assert.equal(f.quits(), 1)
  assert.equal(f.willQuit(), true)
  await new Promise(resolve => setTimeout(resolve, 20))
  assert.equal(f.starts.length, 1, 'a repeated quit must join the active installer launch')
  child.emit('spawn')
  await result
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(child.unreferenced, true)
  assert.equal(f.quits(), 2)
  assert.equal(f.relaunches(), 0)
})

test('Windows keeps the app open if the installer disappeared before confirmation', async t => {
  const f = await fixture(t)
  await unlink(f.file)
  await assert.rejects(f.start(), /ENOENT/)
  assert.equal(f.quits(), 0)
  assert.deepEqual(f.starts, [])
})

test('Windows checks the cached SHA-512 after cleanup before starting the installer', async t => {
  const f = await fixture(t)
  const result = f.start()
  await waitForShutdown(f)
  await writeFile(f.file, Buffer.alloc(f.info.size))
  f.willQuit()
  await assert.rejects(result, /checksum/)
  assert.deepEqual(f.starts, [])
  assert.equal(f.relaunches(), 1)
})

test('a failed Windows process launch reports the error and schedules the current version to reopen', async t => {
  const f = await fixture(t)
  const result = f.start()
  await waitForShutdown(f)
  f.willQuit()
  const child = await f.spawned
  child.emit('error', new Error('process could not start'))
  await assert.rejects(result, /process could not start/)
  assert.equal(f.quits(), 1)
  assert.equal(f.relaunches(), 1)
  f.app.emit('window-all-closed')
  assert.equal(f.quits(), 2, 'closing the recovery window quits so the relaunch can start')
})

test('Windows waits for the elevation result and recovers when the user declines', async t => {
  const f = await fixture(t)
  f.info.isAdminRightsRequired = true
  const result = f.start()
  const rejected = assert.rejects(result, /elevation.*1/i)
  await waitForShutdown(f)
  f.willQuit()
  const helper = await f.spawned
  assert.equal(f.starts[0][0], path.join(path.dirname(f.file), 'elevate.exe'))
  assert.deepEqual(Array.from(f.starts[0][1]), [f.file, '--updated', '/S', '--force-run', '/allusers'])
  helper.emit('spawn')
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(f.quits(), 1, 'the UAC prompt may still be open')
  helper.emit('exit', 1, null)
  await rejected
  assert.equal(f.relaunches(), 1)
  f.app.emit('window-all-closed')
  assert.equal(f.quits(), 2)
})

test('Windows quits after the elevated helper confirms the installer launch', async t => {
  const f = await fixture(t)
  const result = f.start()
  await waitForShutdown(f)
  f.willQuit()
  const direct = await f.spawned
  direct.emit('error', Object.assign(new Error('elevation required'), { code: 'EACCES' }))
  const helper = await f.child(1)
  helper.emit('spawn')
  assert.equal(f.quits(), 1)
  helper.emit('exit', 0, null)
  await result
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(f.quits(), 2)
  assert.equal(f.relaunches(), 0)
})

test('Windows pre-elevates an existing all-users install even when Windows uses a different path spelling', async t => {
  const f = await fixture(t, {
    machineDirectory: 'C:\\Apps\\SCRCPY~1',
    physicalDirectories: { 'C:\\Apps\\SCRCPY~1': 'c:\\apps\\scrcpy plus\\' },
  })
  const result = f.start()
  await waitForShutdown(f)
  f.willQuit()
  const helper = await f.spawned
  assert.equal(f.starts[0][0], path.join(path.dirname(f.file), 'elevate.exe'))
  assert.deepEqual(Array.from(f.starts[0][1]), [f.file, '--updated', '/S', '--force-run', '/allusers'])
  assert.equal(f.registryQueries.length, 1)
  assert.equal(f.registryQueries[0].file, 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe')
  assert.equal(f.registryQueries[0].options.env.SCRCPY_PLUS_NSIS_KEY, 'Software\\50b7e87b-9a19-5419-b823-3a256e4ae187')
  helper.emit('exit', 0, null)
  await result
})

test('Windows preserves the current-user install when another directory is registered for all users', async t => {
  const f = await fixture(t, { machineDirectory: 'C:\\Program Files\\Scrcpy Plus' })
  const result = f.start()
  await waitForShutdown(f)
  f.willQuit()
  const installer = await f.spawned
  assert.equal(f.starts[0][0], f.file)
  assert.deepEqual(Array.from(f.starts[0][1]), ['--updated', '/S', '--force-run', '/currentuser'])
  installer.emit('spawn')
  await result
})

test('Windows reports an install-scope lookup failure before starting shutdown', async t => {
  const f = await fixture(t, { registryError: new Error('registry unavailable') })
  await assert.rejects(f.start(), /registry unavailable/)
  assert.equal(f.quits(), 0)
  assert.equal(f.starts.length, 0)
})
