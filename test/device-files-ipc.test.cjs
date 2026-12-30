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
    AbortController, AbortSignal, process, TextEncoder,
  }, { filename: file })
  return compiled.exports
}

class DeviceFileFailure extends Error {
  constructor(code, recoveryPath) { super(code); this.code = code; this.recoveryPath = recoveryPath }
}

function fileWorkspace({ choose, find, connection, uploadDeviceFile, profile, recoveryFs, operations, transport, onEvent }) {
  const root = resolve('workspace')
  const events = []
  const contents = Object.assign(new EventEmitter(), {
    isDestroyed: () => false,
    mainFrame: {
      url: pathToFileURL(resolve(root, 'renderer/index.html')).href,
      send: (...args) => { events.push(args); onEvent?.(...args) },
    },
  })
  const handlers = new Map()
  const event = { sender: contents, senderFrame: contents.mainFrame }
  const common = load('src/common/deviceFiles.ts', {})
  const fileOperations = operations ?? {
    DeviceFileFailure,
    validateDeviceFileRequest: request => request,
    uploadDeviceFile,
  }
  const main = load('src/main/lib/devices/deviceFiles.ts', {
    electron: {
      BrowserWindow: { fromWebContents: () => ({}) },
      dialog: { showOpenDialog: choose, showSaveDialog: choose },
      ipcMain: { handle: (channel, handler) => handlers.set(channel, handler) },
    },
    'common/deviceFiles': common,
    'common/mirrorMedia': load('src/common/mirrorMedia.ts', { './deviceFiles': common }),
    'share/common/util': { isDev: () => false },
    '../JsonFileStore': profile ? load('src/main/lib/JsonFileStore.ts', { 'fs-extra': recoveryFs }).default : class { getForUpdate() { return [] } set() {} },
    'share/main/lib/util': { getUserDataPath: file => resolve(profile || root, file), resolve: file => resolve(root, file) },
    './androidShell': load('src/main/lib/devices/androidShell.ts', {}),
    './deviceFileOperations': fileOperations,
    './deviceFileBatch': load('src/main/lib/devices/deviceFileBatch.ts', {
      '../../../common/deviceFiles': common, './deviceFileOperations': fileOperations,
    }),
    './deviceFileTransport': transport ?? {
      withDeviceFileConnection: (target, _scope, work) => work(connection(target)),
    },
  })
  const dispose = main.initDeviceFiles(contents, find)
  return {
    events, dispose,
    list: () => handlers.get('listDeviceFileRecoveries')(event),
    dismiss: id => handlers.get('dismissDeviceFileRecovery')(event, id),
    run: (key, request, id, generation, drop) => handlers.get('runDeviceFiles')(event, key, request, id, generation, drop),
    confirm: id => handlers.get('confirmDeviceFileBatch')(event, id),
    upload: (key, id, generation) => handlers.get('runDeviceFiles')(event, key, { op: 'upload', path: '/' }, id, generation),
    cancel: id => handlers.get('cancelDeviceFiles')(event, id),
  }
}

const fileChoice = { canceled: false, filePaths: ['/test/source'] }

function queueFixture(t, platform, overrides = {}) {
  const root = fs.mkdtempSync(resolve(require('node:os').tmpdir(), 'scrcpy-file-queue-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const key = platform + ':fixture'
  const target = { key, connectionGeneration: 8, name: 'Fixture', platform, state: 'ready' }
  const controller = new AbortController()
  const plan = Promise.withResolvers()
  const calls = []
  const source = name => {
    const file = resolve(root, name)
    fs.writeFileSync(file, 'original')
    return file
  }
  const paths = ['first.apk', 'second.hap', 'third.txt'].map(source)
  let leases = 0
  const config = {
    profile: root,
    find: () => target,
    connection() {
      leases++
      return { signal: controller.signal, backend: ({ signal }) => ({ signal }) }
    },
    onEvent(channel, id, event) {
      if (channel === 'deviceFileBatch' && event.stage === 'confirm') plan.resolve(structuredClone(event.batch))
    },
    choose: async () => ({ filePaths: paths }),
    async uploadDeviceFile(_backend, dir, file, commit) { calls.push([dir, file]); commit() },
    ...overrides,
  }
  const workspace = fileWorkspace(config)
  t.after(() => workspace.dispose())
  const upload = dropped => workspace.run(key, { op: 'batchUpload', path: '/docs' }, 'queue', 8, dropped)
  return { root, key, paths, workspace, upload, plan: plan.promise, target, controller, calls, config,
    leases: () => leases, confirm: () => workspace.confirm('queue'), cancel: () => workspace.cancel('queue') }
}

for (const platform of ['android', 'harmony']) {
  test(platform + ' batch upload previews paths, skips unsafe items and retains each independent result', async t => {
    const calls = []
    const f = queueFixture(t, platform, {
      async choose(_win, options) {
        assert.deepEqual(Array.from(options.properties), ['openFile', 'multiSelections'])
        return { filePaths: [...f.paths, f.root, resolve(f.root, 'link'), ''] }
      },
      async uploadDeviceFile(_backend, dir, file, commit) {
        assert.equal(dir, '/docs')
        calls.push(file)
        if (file === f.paths[0]) throw new DeviceFileFailure('exists')
        commit()
        if (file === f.paths[1]) throw new DeviceFileFailure('publishRecovery', '/docs/staging')
      },
    })
    fs.symlinkSync(f.root, resolve(f.root, 'link'), 'junction')
    const result = f.upload()
    const plan = await f.plan
    assert.equal(plan.deviceKey, f.key)
    assert.equal(plan.path, '/docs')
    assert.equal(plan.items[0].local, f.paths[0])
    assert.deepEqual(plan.items.slice(3).map(row => row.error), ['notFile', 'notFile', 'invalid'])
    f.workspace.confirm('old-id')
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(calls.length, 0)
    f.confirm()
    const { batch } = await result
    assert.equal(f.leases(), 1)
    assert.deepEqual(calls, f.paths)
    assert.deepEqual(Array.from(batch.items, row => row.status), ['failed', 'recovery', 'done', 'skipped', 'skipped', 'skipped'])
    assert.equal(batch.items[0].error, 'exists')
    assert.equal(batch.items[1].recoveryPath, '/docs/staging')
    const restarted = fileWorkspace(f.config)
    assert.equal(restarted.list()[0].recoveryPath, '/docs/staging')
    const progress = f.workspace.events.filter(([channel, , event]) => channel === 'deviceFileBatch' && event.stage === 'progress')
    assert.deepEqual(progress.map(([, , event]) => event.item.status),
      ['transfer', 'failed', 'transfer', 'committing', 'recovery', 'transfer', 'committing', 'done'])
  })

  test(platform + ' batch download keeps the local destination, rejects links and never overwrites a conflict', async t => {
    const ops = require('./helpers/load-automation.cjs')('src/main/lib/devices/deviceFileOperations.ts')
    const crypto = require('node:crypto')
    const received = []
    const bytes = Buffer.from('fixture')
    const hash = crypto.createHash('sha256').update(bytes).digest('hex')
    const f = queueFixture(t, platform, {
      operations: { ...ops, listDeviceFiles: async () => [
        { name: 'first.apk', kind: 'file' }, { name: 'ok.txt', kind: 'file' },
        { name: 'folder', kind: 'directory' }, { name: 'alias', kind: 'symlink' },
      ] },
      choose: async (_win, options) => {
        assert.deepEqual(Array.from(options.properties), ['openDirectory'])
        return { filePaths: [f.root] }
      },
      connection: () => ({ signal: new AbortController().signal, backend: ({ signal }) => ({
        signal, shell: async () => 'SCRCPY_FILES:' + hash,
        async receive(remote, staged) { received.push(remote); await fs.promises.writeFile(staged, bytes) },
      }) }),
    })
    const names = ['folder', 'alias', '../escape', 'gone', 'first.apk', 'ok.txt']
    const result = f.workspace.run(f.key, { op: 'batchDownload', path: '/docs', names }, 'queue', 8)
    const plan = await f.plan
    assert.deepEqual(plan.items.slice(0, 4).map(row => row.error), ['notFile', 'notFile', 'invalid', 'missing'])
    assert.equal(plan.items.at(-1).local, resolve(f.root, 'ok.txt'))
    assert.deepEqual(received, [])
    f.confirm()
    const { batch } = await result
    assert.deepEqual(received, ['/docs/first.apk', '/docs/ok.txt'])
    assert.equal(batch.items[4].error, 'exists')
    assert.equal(batch.items[5].status, 'done')
    assert.equal(fs.readFileSync(f.paths[0], 'utf8'), 'original')
    assert.deepEqual(fs.readFileSync(resolve(f.root, 'ok.txt')), bytes)
  })
}

for (const swap of ['preview', 'remote hash', 'receive', 'staging']) {
  test('batch never publishes or removes a replacement folder during ' + swap, async t => {
    const ops = require('./helpers/load-automation.cjs')('src/main/lib/devices/deviceFileOperations.ts')
    const names = ['one', 'two']
    const received = []
    let marker
    const replace = dir => {
      fs.renameSync(dir, resolve(f.root, 'old'))
      fs.mkdirSync(dir)
    }
    const hash = require('node:crypto').createHash('sha256').update('fixture').digest('hex')
    const f = queueFixture(t, 'android', {
      operations: { ...ops, listDeviceFiles: async () => names.map(name => ({ name, kind: 'file' })) },
      choose: async () => ({ filePaths: [folder] }),
      connection: () => ({ signal: new AbortController().signal, backend: ({ signal }) => ({
        signal,
        async shell() {
          if (swap === 'remote hash') replace(folder)
          return 'SCRCPY_FILES:' + hash
        },
        async receive(remote, staged) {
          received.push(remote)
          const stage = require('node:path').dirname(staged)
          fs.writeFileSync(staged, 'fixture')
          if (remote === '/docs/two') return
          replace(swap === 'staging' ? stage : folder)
          fs.mkdirSync(stage, { recursive: true })
          fs.writeFileSync(staged, 'fixture')
          marker = resolve(stage, 'unrelated')
          fs.writeFileSync(marker, 'untouched')
        },
      }) }),
    })
    const folder = resolve(f.root, 'selected')
    fs.mkdirSync(folder)
    const result = f.workspace.run(f.key, { op: 'batchDownload', path: '/docs', names }, 'queue', 8)
    await f.plan
    if (swap === 'preview') replace(folder)
    f.confirm()
    const { batch } = await result
    assert.equal(fs.existsSync(resolve(folder, 'one')), false)
    if (swap === 'preview' || swap === 'remote hash') {
      assert.deepEqual(Array.from(batch.items, item => item.error), ['localFolderChanged', 'localFolderChanged'])
      assert.deepEqual(received, [])
      assert.deepEqual(fs.readdirSync(folder), [])
    } else {
      assert.equal(batch.items[0].status, 'recovery')
      assert.equal(batch.items[0].error, 'downloadRecovery')
      assert.equal(f.workspace.list()[0].recoveryPath, batch.items[0].recoveryPath)
      assert.equal(fs.readFileSync(marker, 'utf8'), 'untouched')
      if (swap === 'receive') assert.equal(batch.items[1].error, 'localFolderChanged')
      if (swap === 'staging') assert.equal(batch.items[1].status, 'done')
    }
  })
}

test('an ambiguous HDC directory is skipped before either direction can start', async t => {
  const ops = require('./helpers/load-automation.cjs')('src/main/lib/devices/deviceFileOperations.ts')
  const f = queueFixture(t, 'harmony', {
    operations: { ...ops, listDeviceFiles: async () => [{ name: 'one', kind: 'file' }] },
    choose: async () => ({ filePaths: [f.root] }),
  })
  for (const op of ['batchUpload', 'batchDownload']) {
    const { batch } = await f.workspace.run(f.key, { op, path: '/a"b', names: ['one'] }, 'queue', 8,
      op === 'batchUpload' ? f.paths : undefined)
    assert.ok(batch.items.every(item => item.status === 'skipped' && item.error === 'transferPath'))
  }
  assert.deepEqual(f.workspace.events, [])
})

for (const committing of [true, false]) {
  test('batch cancel ' + (committing ? 'waits for publication' : 'interrupts active transfer') + ' and skips remaining files', async t => {
    let starts = 0
    const entered = Promise.withResolvers()
    const finish = Promise.withResolvers()
    const f = queueFixture(t, 'android', {
      async uploadDeviceFile({ signal }, _dir, _file, beginCommit) {
        starts++
        if (committing) beginCommit()
        entered.resolve(signal)
        await finish.promise
        signal.throwIfAborted()
      },
    })
    const result = f.upload(f.paths)
    await f.plan
    f.confirm()
    const active = await entered.promise
    f.cancel()
    assert.equal(active.aborted, !committing)
    assert.equal((await f.workspace.run(f.key, { op: 'list', path: '/' }, 'busy', 8)).error, 'busy')
    finish.resolve()
    const { batch } = await result
    assert.equal(starts, 1)
    assert.equal(batch.items[0].status, committing ? 'done' : 'skipped')
    assert.deepEqual(Array.from(batch.items.slice(1), item => item.error), ['cancelled', 'cancelled'])
  })
}

test('a changed local source and a same-key reconnect cannot redirect queued uploads', async t => {
  let replaced = false
  const operations = require('./helpers/load-automation.cjs')('src/main/lib/devices/deviceFileOperations.ts', {
    'node:fs/promises': { ...fs.promises, async lstat(file, options) {
      // Swap the source at the single-file boundary, after any queue-side checks.
      if (file === f.paths[0] && !replaced) {
        replaced = true
        fs.renameSync(file, resolve(f.root, 'old'))
        fs.writeFileSync(file, 'replaced')
      }
      return fs.promises.lstat(file, options)
    } },
  })
  const hash = require('node:crypto').createHash('sha256').update('original').digest('hex')
  const entered = []
  const f = queueFixture(t, 'harmony', {
    operations,
    choose: () => assert.fail('drop must not invoke a file picker'),
    connection: () => ({ signal: new AbortController().signal, backend: ({ signal }) => ({
      signal,
      async shell(command) { return 'SCRCPY_FILES:' + (command.includes('sha256sum') ? hash : 'ok') },
      async send(file) { entered.push(file) },
      async moveWithoutReplacing() { f.target.connectionGeneration++ },
    }) }),
  })
  const result = f.upload(f.paths)
  await f.plan
  f.confirm()
  const { batch } = await result
  assert.equal(replaced, true)
  assert.deepEqual(entered, [f.paths[1]])
  assert.equal(batch.items[0].error, 'incomplete')
  assert.equal(batch.items[1].status, 'done')
  assert.equal(batch.items[2].error, 'unavailable')
})

test('a same-length local replacement while preparing remote staging is never sent', async t => {
  const operations = require('./helpers/load-automation.cjs')('src/main/lib/devices/deviceFileOperations.ts')
  const sent = []
  const f = queueFixture(t, 'android', {
    operations,
    connection: () => ({ signal: new AbortController().signal, backend: ({ signal }) => ({
      signal,
      async shell(command) {
        if (command.includes('mkdir')) {
          fs.renameSync(f.paths[0], resolve(f.root, 'old'))
          fs.writeFileSync(f.paths[0], 'replaced')
        }
        return 'SCRCPY_FILES:ok'
      },
      async send(file) { sent.push(file) },
    }) }),
  })
  const result = f.upload([f.paths[0]])
  await f.plan
  f.confirm()
  assert.equal((await result).batch.items[0].error, 'incomplete')
  assert.deepEqual(sent, [])
})

test('an unplug during confirmation retires the lease even if the user confirms afterwards', async t => {
  const f = queueFixture(t, 'android')
  const result = f.upload()
  await f.plan
  f.controller.abort()
  f.confirm()
  assert.equal((await result).error, 'unavailable')
  assert.deepEqual(f.calls, [])
})

test('a listed Android file stays bound to the original transport across a same-key reconnect', async t => {
  const f = require('./helpers/android-selection.cjs')()
  const bundle = require('./helpers/load-automation.cjs')
  const operations = bundle('src/main/lib/devices/deviceFileOperations.ts')
  const transport = bundle('src/main/lib/devices/deviceFileTransport.ts', {
    './android': f.android, './androidShell': f.shell, './deviceFileOperations': operations,
    '../hdc/base': {}, '../hdc/finiteShell': {}, '../hdc/hostCommand': {}, '@yume-chan/stream-extra': {},
  })
  const workspace = fileWorkspace({
    find: key => ({ key, platform: 'android', state: 'ready' }), operations, transport,
    choose: () => assert.fail('a stale request must not open the picker'),
  })
  t.after(() => workspace.dispose())
  const first = await f.android.acquireAndroidAdb(f.key)
  t.after(() => first.release())
  const list = () => workspace.run(f.key, { op: 'list', path: '/sdcard' }, 'list')
  const initial = await list()
  assert.equal(initial.status, 'listed')
  const remove = generation => workspace.run(f.key,
    { op: 'delete', path: '/sdcard', name: initial.entries[0].name }, 'remove', generation)
  await f.replace()
  assert.equal((await remove(initial.connectionGeneration)).error, 'unavailable')
  assert.deepEqual(f.opens, ['A'])
  const next = await f.android.acquireAndroidAdb(f.key)
  t.after(() => next.release())
  const fresh = await list()
  assert.notEqual(initial.connectionGeneration, fresh.connectionGeneration)
  for (const stale of [undefined, null, 0, '1', initial.connectionGeneration]) {
    assert.equal((await remove(stale)).error, 'unavailable')
    assert.equal((await workspace.upload(f.key, 'send', stale)).error, 'unavailable')
  }
  assert.deepEqual(f.writes, [])
  assert.equal((await remove(fresh.connectionGeneration)).status, 'done')
  assert.deepEqual(f.writes, [['B', 'file']])
})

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
    './android': { AndroidConnectionChanged: class extends Error {}, withAndroidAdb: (_key, work) => work({ sync }, { generation: 1 }) },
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

function recoveryFixture(t) {
  const profile = fs.mkdtempSync(resolve(require('node:os').tmpdir(), 'scrcpy-recovery-'))
  t.after(() => fs.rmSync(profile, { recursive: true, force: true }))
  const file = resolve(profile, 'data/device-file-recoveries.json')
  const old = {
    id: 'old', deviceKey: 'android:B', deviceLabel: 'Other', status: 'error',
    error: 'publishRecovery', recoveryPath: '/docs/original', future: true,
  }
  fs.mkdirSync(resolve(profile, 'data'))
  fs.writeFileSync(file, JSON.stringify({ records: [old], extra: 42 }))
  const extra = require('fs-extra')
  const denied = Object.assign(new Error('temporarily denied'), { code: 'EACCES' })
  const access = { read: false, write: true }
  const config = {
    profile,
    recoveryFs: {
      ...extra,
      readJsonSync(file) {
        if (!access.read) throw denied
        return extra.readJsonSync(file)
      },
      renameSync(from, to) {
        if (!access.write) throw denied
        extra.renameSync(from, to)
      },
    },
    choose: async () => fileChoice,
    find: key => ({ key, name: 'Phone', platform: 'android' }),
    connection: () => ({ signal: new AbortController().signal, backend: () => ({}) }),
    async uploadDeviceFile() { throw new DeviceFileFailure('publishRecovery', '/docs/staging') },
  }
  const open = () => {
    const workspace = fileWorkspace(config)
    t.after(() => workspace.dispose())
    return workspace
  }
  const read = () => JSON.parse(fs.readFileSync(file, 'utf8'))
  return { open, access, old, read, denied }
}

function recoveryIds(workspace) {
  return Array.from(workspace.list(), item => item.id)
}

test('an initially unreadable recovery list preserves old records on the first new transfer', async t => {
  const { open, access, old, read } = recoveryFixture(t)
  const workspace = open()
  assert.deepEqual(recoveryIds(workspace), [])
  access.read = true
  await workspace.upload('android:A', 'new', 1)
  assert.deepEqual(recoveryIds(workspace), ['old', 'new'])
  assert.deepEqual(read().records[0], old)
  assert.equal(read().extra, 42)
  assert.deepEqual(recoveryIds(open()), ['old', 'new'])
  assert.equal((await workspace.upload('android:A', 'old', 1)).error, 'invalid')
  workspace.dismiss('old')
  assert.deepEqual(recoveryIds(open()), ['new'])
})

test('unwritten recoveries stay visible and a retried acknowledgement only deletes its own record', async t => {
  const { open, access, old, read, denied } = recoveryFixture(t)
  const workspace = open()
  await workspace.upload('android:A', 'pending', 1)
  await workspace.upload('android:A', 'keep', 1)
  assert.deepEqual(recoveryIds(workspace), ['pending', 'keep'])
  assert.deepEqual(workspace.events.filter(([channel]) => channel === 'deviceFileRecovery').map(([, item]) => item.id),
    ['pending', 'keep'])
  assert.throws(() => workspace.dismiss('pending'), error => error === denied)
  assert.deepEqual(recoveryIds(workspace), ['pending', 'keep'])
  assert.deepEqual(read(), { records: [old], extra: 42 })

  access.read = true
  workspace.dismiss('pending')
  assert.deepEqual(read().records[0], old)
  assert.deepEqual(recoveryIds(workspace), ['old', 'keep'])
  assert.deepEqual(recoveryIds(open()), ['old', 'keep'])
})

test('an in-flight transfer cannot replace a recovery with an initially unreadable ID', async t => {
  const { open, access, old, read } = recoveryFixture(t)
  const workspace = open()
  const transfer = workspace.upload('android:A', old.id, 1)
  access.read = true
  const [restored] = workspace.list()
  assert.equal(restored.recoveryPath, old.recoveryPath)
  assert.notEqual(restored.id, old.id)
  await transfer
  assert.deepEqual(recoveryIds(workspace), [restored.id, old.id])
  workspace.dismiss(old.id)
  assert.deepEqual(read().records, [{ ...old, id: restored.id }])
  assert.deepEqual(recoveryIds(open()), [restored.id])
})

test('a failed recovery file replacement keeps both disk and pending entries until a successful write', async t => {
  const { open, access, old, read, denied } = recoveryFixture(t)
  access.read = true
  access.write = false
  const workspace = open()
  await workspace.upload('android:A', 'pending', 1)
  assert.throws(() => workspace.dismiss('old'), error => error === denied)
  assert.deepEqual(read(), { records: [old], extra: 42 })
  assert.deepEqual(recoveryIds(workspace), ['old', 'pending'])
  access.write = true
  await workspace.upload('android:A', 'new', 1)
  assert.deepEqual(recoveryIds(open()), ['old', 'pending', 'new'])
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
  assert.equal((await first.upload('android:A', 'transfer-1', 1)).recoveryPath, '/docs/staging')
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
    './androidSelection': {},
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
  let lease = await android.acquireAndroidAdb(key)
  const config = {
    profile, transport,
    async choose() {
      // The file operation now holds the last reference to this transport.
      await lease.release()
      return { ...fileChoice, filePath: '/host/output' }
    },
    find: key => ({ key, name: 'Phone', platform: 'android' }),
    operations: {
      ...operations,
      async uploadDeviceFile() { throw new operations.DeviceFileFailure('publishRecovery', '/sdcard/staging') },
      async downloadDeviceFile() { throw new operations.DeviceFileFailure('downloadRecovery', '/host/staging') },
    },
  }
  t.mock.method(console, 'warn', (...args) => failures.push(args))
  const workspace = fileWorkspace(config)
  const rename = await workspace.run(key, { op: 'rename', path: '/sdcard', name: 'a', newName: 'b' }, 'rename', lease.generation)
  assert.ok(released)
  assert.equal(rename.error, 'renameRecovery')
  assert.match(rename.recoveryPath, /^\/sdcard\/\.scrcpy-plus-rename-[\da-f-]+\/original$/)
  lease = await android.acquireAndroidAdb(key)
  assert.equal((await workspace.upload(key, 'upload', lease.generation)).error, 'publishRecovery')
  lease = await android.acquireAndroidAdb(key)
  assert.equal((await workspace.run(key, { op: 'download', path: '/sdcard', name: 'a' }, 'download', lease.generation)).error, 'downloadRecovery')
  await workspace.dispose()
  const next = fileWorkspace({ ...config, operations: { ...operations, async uploadDeviceFile() {} } })
  assert.deepEqual(Array.from(next.list(), item => item.recoveryPath), [rename.recoveryPath, '/sdcard/staging', '/host/staging'])
  lease = await android.acquireAndroidAdb(key)
  assert.equal((await next.upload(key, 'done', lease.generation)).status, 'done')
  assert.equal(opens, 4)
  assert.equal(closes, 7, 'a failed retirement is retried before another lease')
  assert.deepEqual(failures.map(args => args[1]?.message), Array(4).fill('lease close failed'))
  await next.dispose()
})
