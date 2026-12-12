// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const { EventEmitter } = require('node:events')
const { pathToFileURL } = require('node:url')
const { resolve } = require('node:path')
const { transformSync } = require('esbuild')
const { test } = require('node:test')

function load(file, mocks) {
  const compiled = { exports: {} }
  vm.runInNewContext(transformSync(fs.readFileSync(file, 'utf8'), { loader: 'ts', format: 'cjs' }).code, {
    module: compiled, exports: compiled.exports, require: id => mocks[id] ?? require(id),
    AbortController, AbortSignal, process,
  }, { filename: file })
  return compiled.exports
}

class DeviceFileFailure extends Error {
  constructor(code, recoveryPath) { super(code); this.code = code; this.recoveryPath = recoveryPath }
}

function fileWorkspace({ choose, find, connection, uploadDeviceFile, profile, operations, transport }) {
  const root = resolve('workspace')
  const events = []
  const contents = Object.assign(new EventEmitter(), {
    isDestroyed: () => false,
    mainFrame: {
      url: pathToFileURL(resolve(root, 'renderer/index.html')).href,
      send: (...args) => events.push(args),
    },
  })
  const handlers = new Map()
  const event = { sender: contents, senderFrame: contents.mainFrame }
  const main = load('src/main/lib/devices/deviceFiles.ts', {
    electron: {
      BrowserWindow: { fromWebContents: () => ({}) },
      dialog: { showOpenDialog: choose, showSaveDialog: choose },
      ipcMain: { handle: (channel, handler) => handlers.set(channel, handler) },
    },
    'common/deviceFiles': load('src/common/deviceFiles.ts', {}),
    'share/common/util': { isDev: () => false },
    '../SettingsStore': profile ? load('src/main/lib/SettingsStore.ts', {}).default : class { get() { return [] } set() {} },
    'share/main/lib/util': { getUserDataPath: file => resolve(profile || root, file), resolve: file => resolve(root, file) },
    './androidShell': load('src/main/lib/devices/androidShell.ts', {}),
    './deviceFileOperations': operations ?? {
      DeviceFileFailure,
      validateDeviceFileRequest: request => request,
      uploadDeviceFile,
    },
    './deviceFileTransport': transport ?? {
      withDeviceFileConnection: (target, _scope, work) => work(connection(target)),
    },
  })
  const dispose = main.initDeviceFiles(contents, find)
  return {
    events, dispose,
    list: () => handlers.get('listDeviceFileRecoveries')(event),
    dismiss: id => handlers.get('dismissDeviceFileRecovery')(event, id),
    run: (key, request, id) => handlers.get('runDeviceFiles')(event, key, request, id),
    upload: (key, id, generation) => handlers.get('runDeviceFiles')(event, key, { op: 'upload', path: '/' }, id, generation),
    cancel: id => handlers.get('cancelDeviceFiles')(event, id),
  }
}

const fileChoice = { canceled: false, filePaths: ['/test/source'] }

test('the workspace rejects an old Harmony generation before binding a connection', async () => {
  const workspace = fileWorkspace({
    find: key => ({ key, platform: 'harmony', connectionGeneration: 2 }),
    connection: () => assert.fail('stale confirmation must not open the new device'),
  })
  const result = await workspace.upload('same-key', 'request', 1)
  assert.equal(result.error, 'unavailable')
})

test('a native picker cannot move a transfer to a replacement connection with the same key', async () => {
  const picker = Promise.withResolvers()
  const opened = Promise.withResolvers()
  const commands = []
  let generation = new AbortController()
  const workspace = fileWorkspace({
    choose() { opened.resolve(); return picker.promise },
    find: key => ({ key, platform: 'harmony', state: 'ready' }),
    connection: () => ({ signal: generation.signal, backend: () => ({}) }),
    uploadDeviceFile: () => { commands.push('upload') },
  })
  const request = workspace.upload('same-key', 'request')
  await opened.promise
  generation.abort()
  generation = new AbortController()
  picker.resolve(fileChoice)
  const result = await request
  assert.equal(result.status, 'error')
  assert.equal(result.error, 'unavailable')
  assert.deepEqual(commands, [])
  assert.deepEqual(workspace.events, [])
})

test('a cancelled request still owns its native picker until the picker closes', async () => {
  const picker = Promise.withResolvers()
  const opened = Promise.withResolvers()
  let count = 0
  const workspace = fileWorkspace({
    choose() {
      count += 1
      if (count !== 1) return Promise.resolve({ canceled: true })
      opened.resolve()
      return picker.promise
    },
    find: key => ({ key, platform: 'harmony' }),
    connection: () => ({ signal: new AbortController().signal }),
  })
  const first = workspace.upload('first', 'old')
  await opened.promise
  workspace.cancel('old')
  assert.equal((await first).status, 'cancelled')
  const second = await workspace.upload('second', 'new')
  assert.equal(second.status, 'error')
  assert.equal(second.error, 'busy')
  assert.equal(count, 1)
  picker.resolve({ canceled: true })
  await new Promise(resolve => setImmediate(resolve))
  assert.equal((await workspace.upload('second', 'next')).status, 'cancelled')
  assert.equal(count, 2)
  assert.deepEqual(workspace.events, [])
})

test('a transfer reports its phases and keeps an admitted publish alive during cancellation and shutdown', async () => {
  const picker = Promise.withResolvers()
  const started = Promise.withResolvers()
  const publish = Promise.withResolvers()
  const legacy = Promise.withResolvers()
  let platform
  const workspace = fileWorkspace({
    choose: () => picker.promise,
    find: key => ({ key, platform, state: 'ready' }),
    connection: target => {
      legacy.resolve(target.platform)
      return { signal: new AbortController().signal, backend: scope => scope }
    },
    async uploadDeviceFile(scope, _directory, _local, beginCommit) {
      started.resolve(scope.signal)
      beginCommit()
      await publish.promise
      scope.signal.throwIfAborted()
    },
  })
  const result = workspace.upload('legacy', 'publish')
  assert.equal(await Promise.race([legacy.promise, result.then(value => value.error)]), 'harmony')
  assert.deepEqual(workspace.events, [])
  platform = 'harmony'
  picker.resolve(fileChoice)
  const signal = await started.promise
  assert.deepEqual(workspace.events, [
    ['deviceFilePhase', 'publish', 'transfer'],
    ['deviceFilePhase', 'publish', 'committing'],
  ])
  workspace.cancel('publish')
  const closing = workspace.dispose()
  assert.equal(signal.aborted, false)
  publish.resolve()
  assert.equal((await result).status, 'done')
  await closing
})

test('a commit keeps its explicit failure if the connection signal ends', async () => {
  const connection = new AbortController()
  const committing = Promise.withResolvers()
  const settled = Promise.withResolvers()
  const workspace = fileWorkspace({
    choose: async () => fileChoice,
    find: key => ({ key, platform: 'harmony' }),
    connection: () => ({ signal: connection.signal, backend: scope => scope }),
    async uploadDeviceFile(_scope, _directory, _local, beginCommit) {
      beginCommit()
      committing.resolve()
      await settled.promise
      throw new DeviceFileFailure('exists')
    },
  })
  const pending = workspace.upload('phone', 'publish')
  await committing.promise
  connection.abort()
  settled.resolve()
  const result = await pending
  assert.equal(result.status, 'error')
  assert.equal(result.error, 'exists')
})

test('cancellation accepted during transfer prevents publication', async () => {
  const started = Promise.withResolvers()
  const received = Promise.withResolvers()
  const published = []
  const workspace = fileWorkspace({
    choose: async () => fileChoice,
    find: key => ({ key, platform: 'harmony' }),
    connection: () => ({ signal: new AbortController().signal, backend: scope => scope }),
    async uploadDeviceFile(scope, _directory, _local, beginCommit) {
      started.resolve(scope.signal)
      await received.promise
      beginCommit()
      published.push(true)
    },
  })
  const result = workspace.upload('phone', 'transfer')
  const signal = await started.promise
  assert.deepEqual(workspace.events, [['deviceFilePhase', 'transfer', 'transfer']])
  workspace.cancel('transfer')
  assert.equal(signal.aborted, true)
  received.resolve()
  assert.equal((await result).status, 'cancelled')
  assert.deepEqual(published, [])
})

test('HDC transfers reject paths with ambiguous double quotes or control whitespace before command dispatch', async () => {
  const signals = new AbortController()
  const commands = []
  const transport = load('src/main/lib/devices/deviceFileTransport.ts', {
    '@yume-chan/stream-extra': {},
    'common/automation/protocol': {},
    '../hdc/base': { bindHdcRoute: () => ({
      signal: signals.signal, assertCurrent() {},
    }) },
    '../hdc/finiteShell': {},
    '../hdc/hostCommand': { runHostCommand: async (_endpoint, _key, args) => {
      commands.push(args)
      return 'FileTransfer finish'
    } },
    './android': {},
    './androidShell': {},
    './androidDisconnect': {},
    './deviceFileOperations': { DeviceFileFailure, createDeviceFileBackend: backend => backend },
  })
  const target = { key: 'phone', platform: 'harmony' }
  const scope = { signal: signals.signal, deadline: Date.now() + 1000 }
  const work = async backend => {
    await assert.rejects(backend.receive('/device/report"draft"', '/host/safe'), { code: 'transferPath' })
    await assert.rejects(backend.send('/host/unsafe\tfile', '/device/safe'), { code: 'transferPath' })
    await backend.receive("/device/name with spaces and apostrophe's", '/host/safe')
  }
  await transport.withDeviceFileConnection(target, scope.signal, connection => work(connection.backend(scope)))
  assert.equal(commands.length, 1)
})

function androidTransfer(sync, closeAndroidChannel) {
  class UnconfirmedProcessCleanup extends Error {}
  const shell = load('src/main/lib/devices/androidShell.ts', {})
  const transport = load('src/main/lib/devices/deviceFileTransport.ts', {
    '@yume-chan/stream-extra': {},
    'common/automation/protocol': { UnconfirmedProcessCleanup },
    '../hdc/base': {},
    '../hdc/finiteShell': {},
    '../hdc/hostCommand': {},
    './android': { withAndroidAdb: (_key, work) => work({ sync }) },
    './androidShell': { ...shell, closeAndroidChannel },
    './androidDisconnect': { onAndroidDisconnect: () => () => {} },
    './deviceFileOperations': { createDeviceFileBackend: backend => backend },
  })
  const cancellation = new AbortController()
  const scope = { signal: cancellation.signal, deadline: Date.now() + 1000 }
  const result = transport.withDeviceFileConnection({ key: 'phone', platform: 'android' }, scope.signal,
    connection => connection.backend(scope).receive('/device/file', '/host/staging'))
  return { cancellation, result, UnconfirmedProcessCleanup }
}

test('Android cancellation reports unconfirmed cleanup when closing a late sync channel fails', async () => {
  const opening = Promise.withResolvers()
  let disposal = 0
  const { cancellation, result, UnconfirmedProcessCleanup } = androidTransfer(() => opening.promise,
    async close => close())
  cancellation.abort()
  opening.resolve({ read() { assert.fail('cancelled transfer must not start') }, dispose() {
    disposal++
    throw new Error('channel close not acknowledged')
  } })
  await assert.rejects(result, UnconfirmedProcessCleanup)
  assert.equal(disposal, 1)
})

test('an acknowledged Android sync failure keeps its original transfer error', async () => {
  let disposal = 0
  const expected = new Error('read failed')
  const { result } = androidTransfer(async () => ({
    read() { throw expected },
    dispose() { disposal++ },
  }), async close => close())
  await assert.rejects(result, expected)
  assert.equal(disposal, 1)
})

test('file recovery survives a new workspace and clears durably on acknowledgement', async t => {
  const profile = fs.mkdtempSync(resolve(require('node:os').tmpdir(), 'scrcpy-recovery-'))
  t.after(() => fs.rmSync(profile, { recursive: true, force: true }))
  const config = {
    profile,
    choose: async () => fileChoice,
    find: key => ({ key, name: 'Phone', platform: 'android' }),
    connection: () => ({ signal: new AbortController().signal, backend: () => ({}) }),
    async uploadDeviceFile() { throw new DeviceFileFailure('publishRecovery', '/docs/staging') },
  }
  const first = fileWorkspace(config)
  assert.equal((await first.upload('android:A', 'transfer-1')).recoveryPath, '/docs/staging')
  await first.dispose()
  const second = fileWorkspace(config)
  const [notice] = second.list()
  assert.equal(notice.deviceKey, 'android:A')
  assert.equal(notice.recoveryPath, '/docs/staging')
  assert.equal(notice.id, 'transfer-1')
  second.dismiss('transfer-1')
  assert.equal(fileWorkspace(config).list().length, 0)
})

test('the last ADB close failure cannot replace a file recovery or a completed commit', async t => {
  const bundle = require('./helpers/load-automation.cjs')
  const profile = fs.mkdtempSync(resolve(require('node:os').tmpdir(), 'scrcpy-dual-failure-'))
  t.after(() => fs.rmSync(profile, { recursive: true, force: true }))
  const failures = []
  let opens = 0, closes = 0, released = false
  const android = bundle('src/main/lib/devices/android.ts', {
    '@yume-chan/adb': { Adb: class {} }, '@yume-chan/adb-daemon-webusb': {}, '@yume-chan/adb-scrcpy': {},
    '@yume-chan/stream-extra': {}, 'share/main/lib/util': {}, './androidOverview': {},
    './androidServer': { async connectLocalAdb() {
      opens++
      let attempts = 0
      return {
        disconnected: new Promise(() => {}),
        async close() {
          closes++
          if (!attempts++) throw new Error('lease close failed')
        },
      }
    } },
  })
  const operations = bundle('src/main/lib/devices/deviceFileOperations.ts')
  const transport = bundle('src/main/lib/devices/deviceFileTransport.ts', {
    './android': android, './deviceFileOperations': operations,
    '../hdc/base': {}, '../hdc/finiteShell': {}, '../hdc/hostCommand': {},
    '@yume-chan/stream-extra': {},
    './androidShell': {
      async readAndroidShell() {
        await lease.release()
        released = true
        return 'SCRCPY_FILES:renameRecovery'
      },
    },
  })
  const key = 'android:A'
  const lease = await android.acquireAndroidAdb(key)
  const config = {
    profile, transport,
    choose: async () => ({ ...fileChoice, filePath: '/host/output' }),
    find: key => ({ key, name: 'Phone', platform: 'android' }),
    operations: {
      ...operations,
      async uploadDeviceFile() { throw new operations.DeviceFileFailure('publishRecovery', '/sdcard/staging') },
      async downloadDeviceFile() { throw new operations.DeviceFileFailure('downloadRecovery', '/host/staging') },
    },
  }
  t.mock.method(console, 'warn', (...args) => failures.push(args))
  const workspace = fileWorkspace(config)
  const rename = await workspace.run(key, { op: 'rename', path: '/sdcard', name: 'a', newName: 'b' }, 'rename')
  assert.ok(released)
  assert.equal(rename.error, 'renameRecovery')
  assert.match(rename.recoveryPath, /^\/sdcard\/\.scrcpy-plus-rename-[\da-f-]+\/original$/)
  assert.equal((await workspace.upload(key, 'upload')).error, 'publishRecovery')
  assert.equal((await workspace.run(key, { op: 'download', path: '/sdcard', name: 'a' }, 'download')).error, 'downloadRecovery')
  await workspace.dispose()
  const next = fileWorkspace({ ...config, operations: { ...operations, async uploadDeviceFile() {} } })
  assert.deepEqual(Array.from(next.list(), item => item.recoveryPath), [rename.recoveryPath, '/sdcard/staging', '/host/staging'])
  assert.equal((await next.upload(key, 'done')).status, 'done')
  assert.equal(opens, 4)
  assert.equal(closes, 7, 'a failed retirement is retried before another lease')
  assert.deepEqual(failures.map(args => args[1]?.message), Array(4).fill('lease close failed'))
  await next.dispose()
})
