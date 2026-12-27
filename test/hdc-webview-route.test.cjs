const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const { test } = require('node:test')
const load = require('./helpers/load-automation.cjs')

const key = 'synthetic-device'
const pid = 42
const socket = '00: 02 00 00010000 0001 01 3 @webview_devtools_remote_42'
const unix = 'Num RefCount Protocol Flags Type St Inode Path\n' + socket
const dump = 'process name [fixture.app]\npid #42\nstate #FOREGROUND\n'
const remote = 'localabstract:webview_devtools_remote_42'
const context = () => ({ clientId: 'fixture', deadline: Date.now() + 5000, signal: new AbortController().signal })

async function promptly(request) {
  let timer
  const stalled = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('Retired desktop request did not settle')), 1000)
  })
  try {
    await Promise.race([request, stalled])
  } finally {
    clearTimeout(timer)
  }
}

function page(id) {
  return { type: 'page', id, webSocketDebuggerUrl: 'ws://127.0.0.1/devtools/page/' + id }
}

async function fixture() {
  const handlers = new Map()
  const calls = []
  const windows = []
  const hooks = {}
  const inventory = new Map()
  let selected = { host: '127.0.0.1', port: 8710, bin: 'old-hdc' }
  let nextPort = 44000
  const util = { handleEvent: (channel, fn) => handlers.set(channel, fn) }
  const base = load('src/main/lib/hdc/base.ts', {
    'share/main/lib/util': util,
    'share/common/log': () => ({ debug() {} }),
    '@scrcpy-plus/utilities/getPort': async () => hooks.allocate ? hooks.allocate() : nextPort++,
  })
  await base.init({
    get options() { return selected },
    getTarget(device) {
      assert.ok(device === key || device === 'healthy-peer')
      const authority = selected
      return {
        async shell(command) {
          calls.push(['desktop-shell', authority.bin, command])
          await hooks.shell?.(authority, command)
          return { readAll: async () => Buffer.from(command === 'aa dump -a' ? hooks.abilities ?? dump :
            command === 'aa dump -r' ? dump : unix) }
        },
        async listForwards() {
          calls.push(['desktop-list', authority.bin])
          if (hooks.desktopInventory) return hooks.desktopInventory(authority)
          return [{ target: key, local: authority.port === 8710 ? 'tcp:43000' : 'tcp:43001', remote }]
        },
        async removeForward(local, address, beforeDispatch) {
          beforeDispatch?.()
          calls.push(['desktop-remove', authority.bin, local, address])
          await hooks.desktopRemove?.(authority, local, address)
        },
        transport() {
          if (hooks.desktopTransport) return hooks.desktopTransport(authority)
          assert.fail('the fixture has a reusable desktop forward')
        },
      }
    },
  })
  const webviewTargets = load('src/main/lib/hdc/webviewTargets.ts', {
    axios: { async get(url, options) {
      assert.match(url, /^http:\/\/127\.0\.0\.1:\d+\/json$/)
      assert.equal(options.proxy, false)
      assert.equal(options.maxRedirects, 0)
      options.signal.throwIfAborted()
      const port = Number(new URL(url).port)
      calls.push(['http', port])
      await hooks.http?.(port)
      return { data: [page('page-' + port)] }
    } },
  })
  const webview = load('src/main/lib/hdc/webview.ts', {
    './base': base,
    'share/main/lib/util': util,
    'share/main/lib/window': { create() {
      const record = Object.assign(new EventEmitter(), {
        urls: [],
        destroyed: false,
        async loadURL(url) { this.urls.push(url) },
        isDestroyed() { return this.destroyed },
        destroy() { this.destroyed = true; this.emit('closed') },
      })
      windows.push(record)
      return record
    } },
    './webviewTargets': webviewTargets,
  })
  webview.init()
  const automation = load('src/main/lib/hdc/webviewInspection.ts', {
    './base': base,
    './webviewTargets': webviewTargets,
    './bundle': { async getTopBundle(_key, ctx) {
      assert.equal(await ctx.shell('aa dump -a'), dump)
      return { pid, name: 'fixture.app' }
    } },
    './finiteShell': { async runFiniteShell(device, command, options) {
      assert.equal(device, key)
      assert.equal(options.host, '127.0.0.1')
      assert.ok(options.timeoutMs > 0 && options.timeoutMs <= 5000)
      options.signal.throwIfAborted()
      calls.push(['finite-shell', options.bin, command])
      return command === 'aa dump -a' ? dump : unix
    } },
    './hostCommand': { async runHostCommand(endpoint, device, args, ctx) {
      assert.equal(device, key)
      ctx.signal.throwIfAborted()
      const [, verb, local, destination] = args
      calls.push(['host', endpoint.bin, ...args])
      if (verb === 'ls') return inventory.get(endpoint.bin) ?? '[Empty]'
      if (verb === 'rm') {
        assert.equal(inventory.get(endpoint.bin), key + ' ' + local + ' ' + destination + ' [Forward]')
        inventory.delete(endpoint.bin)
        return hooks.removeReply ?? 'success'
      }
      await hooks.beforeAdd?.()
      if (hooks.failAdd) throw new Error('unconfirmed fixture forward')
      if (hooks.rejectAdd) return '[Fail] refused'
      inventory.set(endpoint.bin, key + ' ' + verb + ' ' + local + ' [Forward]')
      return 'OK'
    } },
    './port': load('src/main/lib/hdc/port.ts', { 'share/main/lib/util': util }),
    '../devices/webviewDom': {
      webviewPages: pages => pages,
      publicWebviewPage: entry => entry,
      async readWebviewDom(entry, port, signal) {
        calls.push(['dom', port, entry.id])
        return hooks.dom?.(signal)
      },
    },
  })
  return {
    base, calls, hooks, inventory, windows,
    replace(port = 8711, bin = 'new-hdc') { selected = { ...selected, port, bin } },
    desktop: generation => handlers.get('getWebviews')(key, pid, generation),
    foreground: (device = key) => handlers.get('getHarmonyWebviewBundle')(device),
    inspect: (id, generation, device = key) => handlers.get('inspectHarmonyWebview')(device, pid, id, generation),
    list: () => automation.harmonyGetWebviews(key, context()),
    dom: id => automation.harmonyReadWebviewDom(key, id, context()),
  }
}

test('a replacement service starts its own desktop lookup while the old shell is pending', async () => {
  const f = await fixture()
  const started = Promise.withResolvers()
  const oldShell = Promise.withResolvers()
  f.hooks.shell = options => {
    if (options.bin === 'old-hdc') {
      started.resolve()
      return oldShell.promise
    }
  }
  const old = assert.rejects(f.desktop(), /HDC endpoint changed/)
  await started.promise
  f.replace()
  const pages = await f.desktop()
  await promptly(old)
  assert.equal(pages[0].id, 'page-43001')
  assert.deepEqual(f.calls, [
    ['desktop-shell', 'old-hdc', 'cat /proc/net/unix'],
    ['desktop-shell', 'new-hdc', 'cat /proc/net/unix'],
    ['desktop-list', 'new-hdc'],
    ['http', 43001],
  ])
})

test('retiring the target settles stalled foreground and inspector IPC before the shell rejects', async () => {
  const f = await fixture()
  const { generation } = await f.foreground()
  const ready = Promise.withResolvers()
  const shell = Promise.withResolvers()
  let started = 0
  f.hooks.shell = (_options, command) => {
    assert.equal(command, 'aa dump -a')
    if (++started === 2) ready.resolve()
    return shell.promise
  }
  const foreground = assert.rejects(f.foreground(), /HDC device lifetime changed/)
  const inspector = assert.rejects(f.inspect('page-43000', generation), /HDC device lifetime changed/)
  await ready.promise
  f.base.invalidateHdcTarget(key)
  await promptly(Promise.all([foreground, inspector]))
  shell.reject(new Error('late shell failure'))
  await new Promise(setImmediate)
  assert.deepEqual(f.windows, [])
  assert.ok(f.calls.every(([kind]) => kind === 'desktop-shell'))
})

test('desktop WebView retires its pending forward inventory without waiting for a reply', async () => {
  const f = await fixture()
  const started = Promise.withResolvers()
  const inventory = Promise.withResolvers()
  f.hooks.desktopInventory = async authority => {
    if (authority.bin !== 'old-hdc') return [{ local: 'tcp:43001', remote }]
    started.resolve()
    return inventory.promise
  }
  const obsolete = assert.rejects(f.desktop(), /HDC endpoint changed/)
  await started.promise
  f.replace()
  assert.equal((await f.desktop())[0].id, 'page-43001')
  await promptly(obsolete)
  inventory.reject(new Error('fixture stale forward inventory'))
  await new Promise(setImmediate)
  assert.deepEqual(f.calls.filter(([operation]) => operation === 'http'), [['http', 43001]])
})

test('desktop WebView retires before a forward acknowledgement while observing its outcome', async () => {
  const f = await fixture()
  const dispatched = Promise.withResolvers()
  const reply = Promise.withResolvers()
  const closed = Promise.withResolvers()
  f.hooks.desktopInventory = async authority => authority.bin === 'old-hdc' ? [] : [{ local: 'tcp:43001', remote }]
  f.hooks.desktopTransport = async () => ({
    async send(bytes) {
      assert.equal(bytes.toString(), 'fport tcp:44000 ' + remote)
      dispatched.resolve()
    },
    readValue: () => reply.promise,
    end: closed.resolve,
  })
  const obsolete = assert.rejects(f.desktop(), /HDC device lifetime changed/)
  await dispatched.promise
  f.base.invalidateHdcTarget(key)
  await promptly(obsolete)
  reply.resolve(Buffer.from('OK'))
  await closed.promise
  f.hooks.desktopInventory = async () => [{ local: 'tcp:44000', remote }]
  await assert.rejects(f.desktop(), /HDC forward is awaiting confirmation/)
  assert.ok(!f.calls.some(([kind]) => kind === 'desktop-remove'))
})

test('a cached selection cannot open after same-address replacement and an open inspector is retired', async () => {
  const f = await fixture()
  const old = await f.foreground()
  assert.equal((await f.desktop(old.generation))[0].id, 'page-43000')
  f.replace(8710)
  const oldCalls = f.calls.length
  await assert.rejects(f.desktop(old.generation), /HDC endpoint changed/)
  await assert.rejects(f.inspect('page-43000', old.generation), /HDC endpoint changed/)
  assert.equal(f.calls.length, oldCalls)
  assert.deepEqual(f.windows, [])

  const current = await f.foreground()
  await f.inspect('page-43000', current.generation)
  assert.deepEqual(f.windows[0].urls, ['devtools://devtools/bundled/inspector.html?ws=127.0.0.1:43000/devtools/page/page-43000'])
  f.base.invalidateHdcRoutes()
  assert.equal(f.windows[0].destroyed, true)
})

test('device removal retires its WebView without interrupting a peer on the same service', async () => {
  const f = await fixture()
  const gone = await f.foreground()
  const peer = await f.foreground('healthy-peer')
  await f.inspect('page-43000', gone.generation)
  await f.inspect('page-43000', peer.generation, 'healthy-peer')

  f.base.invalidateHdcTarget(key)
  assert.equal(f.windows[0].destroyed, true)
  assert.equal(f.windows[1].destroyed, false)
  await assert.rejects(f.desktop(gone.generation), /HDC endpoint changed/)
  const reconnected = await f.foreground()
  assert.notEqual(reconnected.generation, gone.generation)
  assert.equal((await f.desktop(reconnected.generation))[0].id, 'page-43000')
  assert.equal((await f.foreground('healthy-peer')).generation, peer.generation)
})

test('mission-only Harmony firmware uses the same live route for its process query', async () => {
  const f = await fixture()
  f.hooks.abilities = '  AbilityRecord ID #45\n    bundle name [older.app]\n    state #FOREGROUND  start time [10]'
  const active = await f.foreground()
  assert.equal(active.name, 'fixture.app')
  assert.equal(active.pid, pid)
  assert.deepEqual(f.calls, [
    ['desktop-shell', 'old-hdc', 'aa dump -a'],
    ['desktop-shell', 'old-hdc', 'aa dump -r'],
  ])
  f.hooks.shell = (_options, command) => {
    if (command === 'aa dump -r') f.base.invalidateHdcTarget(key)
  }
  await assert.rejects(f.foreground(), /HDC device lifetime changed/)
})

test('switching during inspector discovery cannot open a DevTools window', async () => {
  const f = await fixture()
  const { generation } = await f.foreground()
  f.hooks.http = () => f.replace()
  await assert.rejects(f.inspect('page-43000', generation), /HDC endpoint changed/)
  assert.equal(f.windows.length, 0)
})

test('automation discards pages after a service switch and reconciles only its old exact mapping', async () => {
  const f = await fixture()
  f.hooks.http = () => f.replace()
  await assert.rejects(f.list(), /HDC endpoint changed/)
  assert.deepEqual(f.calls, [
    ['finite-shell', 'old-hdc', 'aa dump -a'],
    ['finite-shell', 'old-hdc', 'cat /proc/net/unix'],
    ['host', 'old-hdc', 'fport', 'tcp:44000', remote],
    ['http', 44000],
    ['host', 'old-hdc', 'fport', 'ls'],
    ['host', 'old-hdc', 'fport', 'rm', 'tcp:44000', remote],
  ])
  assert.equal(f.inventory.size, 0)

  f.hooks.http = undefined
  assert.deepEqual(await f.list(), [page('page-44001')])
  assert.deepEqual(f.calls.slice(-3), [
    ['http', 44001],
    ['finite-shell', 'new-hdc', 'aa dump -a'],
    ['host', 'new-hdc', 'fport', 'rm', 'tcp:44001', remote],
  ])
})

test('a DOM result from a replaced generation is discarded and its unresolved lease stays reserved', async () => {
  const f = await fixture()
  f.hooks.dom = signal => {
    f.replace(8710)
    f.base.bindHdcRoute(key)
    assert.equal(signal.aborted, true)
    return { bytes: Buffer.from('obsolete'), truncated: false }
  }
  await assert.rejects(f.dom('page-44000'), /HDC endpoint changed/)
  assert.deepEqual(f.calls.slice(-2), [
    ['finite-shell', 'old-hdc', 'aa dump -a'],
    ['dom', 44000, 'page-44000'],
  ])
  const proposals = [44000, 44001]
  f.hooks.allocate = () => proposals.shift()
  const another = await f.base.reserveWebviewPort()
  assert.equal(another.port, 44001)
  another.release()
})

test('an empty inventory after an unacknowledged temporary write leaves the lease reserved', async () => {
  const f = await fixture()
  f.hooks.failAdd = true
  await assert.rejects(f.list(), /unconfirmed fixture forward/)
  assert.deepEqual(f.calls.slice(-2), [
    ['host', 'old-hdc', 'fport', 'tcp:44000', remote],
    ['host', 'old-hdc', 'fport', 'ls'],
  ])
  const proposals = [44000, 44001]
  f.hooks.allocate = () => proposals.shift()
  const another = await f.base.reserveWebviewPort()
  assert.equal(another.port, 44001)
  another.release()
})

test('an unacknowledged forward blocks retries until the original mapping appears and is removed', async () => {
  const f = await fixture()
  f.hooks.failAdd = true
  await assert.rejects(f.list(), /unconfirmed fixture forward/)
  f.hooks.failAdd = false
  const first = ['host', 'old-hdc', 'fport', 'tcp:44000', remote]
  const writes = () => f.calls.filter(call => call[0] === 'host' && call[3].startsWith('tcp:'))
  await assert.rejects(f.list(), { code: 'BUSY' })
  const unrelated = [
    key + ' tcp:44000 localabstract:unrelated [Forward]',
    key + ' tcp:44001 ' + remote + ' [Forward]',
    'healthy-peer tcp:44000 ' + remote + ' [Forward]',
  ].join('\n')
  f.inventory.set('old-hdc', unrelated)
  await assert.rejects(f.dom('page-44000'), { code: 'BUSY' })
  assert.equal(f.inventory.get('old-hdc'), unrelated)
  assert.deepEqual(writes(), [first])
  assert.ok(f.calls.every(([kind]) => kind !== 'http'))

  f.inventory.set('old-hdc', key + ' tcp:44000 ' + remote + ' [Forward]')
  assert.deepEqual(await f.list(), [page('page-44001')])
  assert.deepEqual(f.calls.filter(([kind]) => kind === 'host').slice(-4), [
    ['host', 'old-hdc', 'fport', 'ls'],
    ['host', 'old-hdc', 'fport', 'rm', 'tcp:44000', remote],
    ['host', 'old-hdc', 'fport', 'tcp:44001', remote],
    ['host', 'old-hdc', 'fport', 'rm', 'tcp:44001', remote],
  ])
})

test('verified same-address daemon replacement retires an unresolved automation reservation', async () => {
  const f = await fixture()
  f.base.observeHdcDaemon('127.0.0.1', 8710, 'pid-old')
  f.hooks.failAdd = true
  await assert.rejects(f.list(), /unconfirmed fixture forward/)
  f.hooks.failAdd = false
  f.replace(8710)
  assert.equal(f.base.observeHdcDaemon('127.0.0.1', 8710, 'pid-new'), true)
  assert.deepEqual(await f.list(), [page('page-44001')])
  assert.ok(f.calls.every(call => !(call[0] === 'host' && call[3] === 'rm' && call[4] === 'tcp:44000')))
})

test('desktop releases its own forward when the last inspector closes', async () => {
  const f = await fixture()
  let live
  const removed = Promise.withResolvers()
  f.hooks.desktopInventory = () => live ? [{ local: live, remote }] : []
  f.hooks.desktopTransport = async () => ({
    async send(bytes) { [, live] = bytes.toString().split(' ') },
    async readValue() { return Buffer.from('Forwardport result:OK') },
    end() {},
  })
  f.hooks.desktopRemove = (_options, local) => {
    assert.equal(live, local)
    live = undefined
    removed.resolve()
  }
  const foreground = await f.foreground()
  await f.inspect('page-44000', foreground.generation)
  await f.inspect('page-44000', foreground.generation)
  f.windows[0].destroy()
  await new Promise(setImmediate)
  assert.equal(live, 'tcp:44000')
  f.windows[1].destroy()
  await promptly(removed.promise)
  assert.equal(live, undefined)
  assert.equal(f.calls.filter(call => call[0] === 'desktop-remove').length, 1)
})

test('reselecting the original service address keeps its unresolved remote fenced', async () => {
  const f = await fixture()
  f.hooks.failAdd = true
  await assert.rejects(f.list(), /unconfirmed fixture forward/)
  f.hooks.failAdd = false
  f.replace(8711)
  assert.deepEqual(await f.list(), [page('page-44001')])

  f.replace(8710, 'reselected-hdc')
  const foreign = key + ' tcp:44000 ' + remote + ' [Forward]'
  f.inventory.set('reselected-hdc', foreign)
  const calls = f.calls.length
  await assert.rejects(f.list(), { code: 'BUSY' })
  assert.deepEqual(f.calls.slice(calls), [
    ['finite-shell', 'reselected-hdc', 'aa dump -a'],
    ['finite-shell', 'reselected-hdc', 'cat /proc/net/unix'],
  ])
  assert.equal(f.inventory.get('reselected-hdc'), foreign)
})

test('a second discovery cannot write while a temporary forward is awaiting its first reply', async () => {
  const f = await fixture()
  const reached = Promise.withResolvers()
  const reply = Promise.withResolvers()
  f.hooks.beforeAdd = () => {
    reached.resolve()
    return reply.promise
  }
  const pending = f.list()
  await reached.promise
  const duplicate = assert.rejects(f.list(), { code: 'BUSY' })
  try {
    await promptly(duplicate)
  } finally {
    reply.resolve()
    await pending
  }
  assert.equal(f.calls.filter(call => call[0] === 'host' && call[3].startsWith('tcp:')).length, 1)
})

test('a definitive WebView forward rejection releases the unused lease', async () => {
  const f = await fixture()
  f.hooks.rejectAdd = true
  await assert.rejects(f.list(), /Port operation success was not confirmed/)
  assert.deepEqual(f.calls.at(-1), ['host', 'old-hdc', 'fport', 'tcp:44000', remote])
  f.hooks.allocate = () => 44000
  const next = await f.base.reserveWebviewPort()
  assert.equal(next.port, 44000)
  next.release()
})

test('a silent inventory cannot release a confirmed forward after a lost removal reply', async () => {
  const f = await fixture()
  f.hooks.removeReply = ''
  await assert.rejects(f.list(), /Port operation success was not confirmed/)
  f.inventory.set('old-hdc', '')
  await assert.rejects(f.list(), { code: 'BUSY' })
  assert.deepEqual(f.calls.at(-1), ['host', 'old-hdc', 'fport', 'ls'])
  const proposals = [44000, 44001]
  f.hooks.allocate = () => proposals.shift()
  const reserved = await f.base.reserveWebviewPort()
  assert.equal(reserved.port, 44001)
  reserved.release()
  f.hooks.removeReply = undefined
  f.hooks.allocate = () => 44000
  f.inventory.set('old-hdc', '[Empty]')
  assert.deepEqual(await f.list(), [page('page-44000')])
})
