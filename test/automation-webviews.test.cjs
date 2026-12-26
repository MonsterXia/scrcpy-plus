const assert = require('node:assert/strict')
const { test } = require('node:test')
const { once } = require('node:events')
const http = require('node:http')
const net = require('node:net')
const { Duplex } = require('node:stream')
const { WebSocketServer } = require('ws')
const load = require('./helpers/load-automation.cjs')

const adapter = 'src/main/automation/adapters/webTools.ts'
const header = 'Num RefCount Protocol Flags Type St Inode Path'
const row = pid => `00: 02 00 00010000 0001 01 3 @webview_devtools_remote_${pid}`
const page = id => ({ type: 'page', id, title: 'Fixture', url: 'https://example.invalid',
  webSocketDebuggerUrl: `ws://advertised-host.invalid/devtools/page/${id}` })
const context = signal => ({ clientId: 'fixture', deadline: Date.now() + 3000, signal: signal ?? new AbortController().signal })

async function fixture(t) {
  const state = {
    pages: [page('good'), { ...page('bad'), webSocketDebuggerUrl: 'ws://localhost/devtools/browser/bad' },
      { ...page('worker'), type: 'worker' }], html: '<script>fixture()</script>',
    calls: [], requests: [], waiting: Promise.withResolvers(),
  }
  const server = http.createServer((req, res) => {
    state.requests.push(req.url)
    state.onList?.()
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(state.pages))
  })
  const ws = new WebSocketServer({ noServer: true })
  server.on('upgrade', (req, socket, head) => {
    state.requests.push(req.url)
    if (state.redirect) {
      socket.end('HTTP/1.1 302 Found\r\nLocation: /unexpected\r\nContent-Length: 0\r\n\r\n')
      return
    }
    ws.handleUpgrade(req, socket, head, client => {
      client.on('message', data => {
        const message = JSON.parse(data)
        state.calls.push(message)
        if (message.id === 1) {
          client.send(JSON.stringify({ method: 'DOM.documentUpdated' }))
          client.send(JSON.stringify({ id: 1, result: { root: { nodeId: 123 } } }))
        } else if (state.silent) state.waiting.resolve()
        else client.send(JSON.stringify({ id: 2, result: { outerHTML: state.html } }))
      })
    })
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => {
    for (const client of ws.clients) client.terminate()
    ws.close()
    server.closeAllConnections()
    server.close()
  })
  return { state, port: server.address().port }
}

function harmonyFixture(state, port) {
  let unix = [header, row(12)].join('\n'), pid = 12
  const mappings = new Map()
  const cleanups = []
  const key = 'chosen'
  const checkKey = actual => assert.equal(actual, key)
  const mocks = {
    '../../lib/devices/androidInspection': {}, '../../lib/devices/androidWebviews': {},
    'share/main/lib/util': {},
    './finiteShell': {
      runFiniteShell: async (device, command) => {
        checkKey(device)
        assert.equal(command, 'cat /proc/net/unix')
        return unix
      },
    },
    './bundle': { getTopBundle: async device => { checkKey(device); return { pid } } },
    './base': { bindHdcRoute: () => ({
      endpoint: { host: '127.0.0.1', port: 8710, bin: 'fixture' },
      signal: new AbortController().signal, authoritySignal: new AbortController().signal,
      assertCurrent() {}, canCleanUp: () => true,
    }), reserveWebviewPort: async () => ({ port, local: `tcp:${port}`, release() {} }) },
    './hostCommand': { runHostCommand: async (_endpoint, device, args, request) => {
      checkKey(device)
      const [cmd, verb, arg, remote] = args
      assert.equal(cmd, 'fport')
      if (verb === 'ls') return [...mappings].map(([local, dest]) => `${key} ${local} ${dest} [Forward]`).join('\n')
      if (verb === 'rm') {
        assert.equal(request.signal.aborted, false)
        assert.equal(mappings.get(arg), remote)
        mappings.delete(arg)
        cleanups.push(arg)
        state.cleaned?.resolve()
        return 'success'
      }
      assert.equal(verb, `tcp:${port}`)
      assert.equal(arg, 'localabstract:webview_devtools_remote_12')
      mappings.set(verb, arg)
      if (state.failAfterAdd) throw new Error('Unconfirmed registration')
      return 'OK'
    } },
  }
  const { harmonyWebTools: tools } = load(adapter, mocks)
  return {
    list: () => tools['webviews.list']({}, context(), { key }),
    dom: (id, signal) => tools['webviews.dom']({ targetId: id }, context(signal), { key }),
    setForeground: value => { pid = value },
    setSockets: value => { unix = value },
    cleanups, mappings,
  }
}

test('the desktop bundle sends both DOM requests without optional native WebSocket helpers', async t => {
  const { build } = await import('vite')
  const { compileFunction } = require('node:vm')
  const { resolve } = require('node:path')
  const output = await build({
    configFile: resolve('vite.main.ts'), logLevel: 'silent',
    build: { write: false, lib: { entry: resolve('src/main/lib/devices/webviewDom.ts') } },
  })
  const [entry] = [output].flat().flatMap(bundle => bundle.output)
  const mod = { exports: {} }
  const run = compileFunction(entry.code, ['module', 'exports', 'require', '__filename', '__dirname'])
  // Electron may lack the new Node HTTP masking functions, even when the test host has them.
  const legacyHttp = { ...http, websocketMask: undefined, websocketUnmask: undefined }
  run(mod, mod.exports, id => id === 'http' || id === 'node:http' ? legacyHttp : require(id), __filename, __dirname)
  const { state, port } = await fixture(t)
  state.html = '<main>中文页面</main>'
  const [target] = mod.exports.webviewPages(state.pages, 12)
  for (const direct of [false, true]) {
    const endpoint = direct ? net.connect(port, '127.0.0.1') : port
    const dom = await mod.exports.readWebviewDom(target, endpoint, AbortSignal.timeout(3000))
    assert.equal(dom.bytes.toString(), state.html)
    assert.deepEqual(state.calls.splice(0).map(call => call.method), ['DOM.getDocument', 'DOM.getOuterHTML'])
  }
})

test('a synchronous failure sending the first DOM request rejects the read and closes the socket', async () => {
  const { EventEmitter } = require('node:events')
  let closed = false
  class Socket extends EventEmitter {
    constructor() { super(); queueMicrotask(() => this.emit('open')) }
    send() { throw new Error('failed to send') }
    terminate() { closed = true; this.emit('close') }
  }
  const { readWebviewDom } = load('src/main/lib/devices/webviewDom.ts', { ws: Socket })
  await assert.rejects(readWebviewDom({ path: '/devtools/page/good' }, 1, AbortSignal.timeout(1000)), /failed to send/)
  assert.equal(closed, true)
})

test('Harmony lists and reads only currently advertised pages of the foreground listening socket', async t => {
  const { state, port } = await fixture(t)
  const h = harmonyFixture(state, port)
  h.setSockets([header, row(123), row(12).replace('00010000', '00000000')].join('\n'))
  assert.deepEqual(await h.list(), [])
  h.setSockets([header, row(12)].join('\n'))
  h.setForeground(0)
  assert.deepEqual(await h.list(), [])
  assert.deepEqual(state.requests, [])
  h.setForeground(12)
  assert.deepEqual(await h.list(), [{ id: '12:good', type: 'page', title: 'Fixture', url: 'https://example.invalid' }])
  for (const id of ['123:good', '12:worker', '12:bad', 'ws://127.0.0.1:80/private']) {
    await assert.rejects(h.dom(id), { code: 'NOT_FOUND' })
  }
  const html = await h.dom('12:good')
  assert.equal(html.artifact.mimeType, 'text/html')
  assert.equal(html.artifact.truncated, false)
  assert.equal(html.bytes.toString(), state.html)
  assert.deepEqual(state.calls, [
    { id: 1, method: 'DOM.getDocument', params: { depth: 0 } },
    { id: 2, method: 'DOM.getOuterHTML', params: { nodeId: 123 } },
  ])
  assert.deepEqual(state.requests, [...Array(6).fill('/json'), '/devtools/page/good'])
  state.onList = () => h.setForeground(30)
  await assert.rejects(h.dom('12:good'), { code: 'NOT_FOUND' })
  assert.equal(state.calls.length, 2)
  assert.equal(h.cleanups.length, 7)
  assert.equal(h.mappings.size, 0)
})

test('Harmony accepts both Unix socket header spellings and still requires a listening foreground socket', async t => {
  const { state, port } = await fixture(t)
  const h = harmonyFixture(state, port)
  for (const protocol of ['Proto', 'Protocol']) {
    for (const status of ['State', 'St']) {
      const heading = `  Num RefCount ${protocol} Flags Type ${status} Inode Path  \r\n`
      h.setSockets(heading + row(12))
      assert.equal((await h.list())[0].id, '12:good')
      assert.equal((await h.dom('12:good')).bytes.toString(), state.html)
      h.setSockets(heading + row(12).replace('00010000', '00000000'))
      assert.deepEqual(await h.list(), [])
      assert.equal(h.mappings.size, 0)
    }
  }
  h.setSockets(header.replace('Flags', 'Unknown') + '\n' + row(12))
  await assert.rejects(h.list())
  assert.equal(h.cleanups.length, 8)
})

test('WebView reads bound UTF-8 output and protocol input, reject redirects and release forwards on errors or cancellation', async t => {
  const { state, port } = await fixture(t)
  const h = harmonyFixture(state, port)
  const cap = 1024 * 1024
  state.html = 'a'.repeat(cap - 1) + '界'
  const partial = await h.dom('12:good')
  assert.equal(partial.artifact.truncated, true)
  assert.equal(partial.bytes.length, cap - 1)
  assert.ok(partial.bytes.equals(Buffer.alloc(cap - 1, 'a')))
  state.html = 'b'.repeat(8 * cap)
  await assert.rejects(h.dom('12:good'))
  state.redirect = true
  await assert.rejects(h.dom('12:good'))
  assert.ok(!state.requests.includes('/unexpected'))
  state.redirect = false
  state.failAfterAdd = true
  await assert.rejects(h.list(), /Unconfirmed registration/)
  assert.equal(h.mappings.size, 0)
  state.failAfterAdd = false
  state.silent = true
  state.cleaned = Promise.withResolvers()
  const abort = new AbortController()
  const pending = h.dom('12:good', abort.signal)
  await state.waiting.promise
  abort.abort()
  await assert.rejects(pending, { code: 'CANCELLED' })
  await state.cleaned.promise
  assert.equal(h.mappings.size, 0)
  assert.equal(h.cleanups.length, 5)
})

test('Android reads the validated page over direct ADB streams and closes each socket', async t => {
  const { state, port } = await fixture(t)
  const opened = [], closed = []
  let foregroundPids = [12]
  const adb = { createSocket: async name => {
    opened.push(name)
    const socket = net.connect(port, '127.0.0.1')
    await once(socket, 'connect')
    return { ...Duplex.toWeb(socket), closed: Promise.resolve(), close() { closed.push(name); socket.destroy() } }
  } }
  const key = 'android:chosen'
  const { androidWebTools: tools } = load(adapter, {
    '../../lib/hdc/webviewInspection': {}, electron: {},
    './android': { withAndroidAdb: async (device, run) => { assert.equal(device, key); return run(adb) } },
    '../../lib/devices/androidInspection': { androidGetTopBundle: async () => ({ pid: 12 }) },
    './androidInspection': { foregroundProcesses: async () => ({ pids: foregroundPids }) },
    './androidShell': { readAndroidShellOutput: async (_adb, command) => {
      assert.equal(command, 'cat /proc/net/unix')
      return Buffer.from([header, row(12), row(123)].join('\n'))
    } },
  })
  assert.deepEqual(await tools['webviews.list']({}, context(), { key }),
    [{ id: '12:good', type: 'page', title: 'Fixture', url: 'https://example.invalid' }])
  await assert.rejects(tools['webviews.dom']({ targetId: '123:good' }, context(), { key }), { code: 'NOT_FOUND' })
  const result = await tools['webviews.dom']({ targetId: '12:good' }, context(), { key })
  assert.equal(result.bytes.toString(), state.html)
  assert.equal(result.artifact.truncated, false)
  assert.deepEqual(opened, Array(4).fill('localabstract:webview_devtools_remote_12'))
  assert.deepEqual(opened, closed)
  assert.deepEqual(state.requests, ['/json/list', '/json/list', '/json/list', '/devtools/page/good'])
  state.onList = () => { foregroundPids = [30] }
  await assert.rejects(tools['webviews.dom']({ targetId: '12:good' }, context(), { key }), { code: 'NOT_FOUND' })
  foregroundPids = [12]
  assert.deepEqual(await tools['webviews.list']({}, context(), { key }), [])
  foregroundPids = [12, 123]
  state.onList = () => { foregroundPids = [12] }
  await assert.rejects(tools['webviews.dom']({ targetId: '123:good' }, context(), { key }), { code: 'NOT_FOUND' })
  assert.equal(state.requests.filter(path => path.startsWith('/devtools/')).length, 1)
  assert.deepEqual([...opened].sort(), [...closed].sort())
})

function harmonyForegroundFixture() {
  let dump = ''
  const calls = []
  async function readShell(...args) {
    calls.push(args)
    return dump
  }
  const { getTopBundle } = load('src/main/lib/hdc/bundle.ts', {
    'share/common/log': () => ({}), 'share/main/lib/util': {}, 'share/main/lib/window': {},
    './onlineBundleInfo': {}, './base': {
      bindHdcRoute: key => ({ shell: command => readShell(key, command) }),
      shell: readShell,
    },
  })
  return {
    calls,
    read(output, scope) {
      dump = output
      return getTopBundle('chosen', scope)
    },
  }
}

test('Harmony foreground selection keeps the name without borrowing the previous process PID', async () => {
  const f = harmonyForegroundFixture()
  const previous = 'process name [previous]\npid #12\nstate #BACKGROUND\n'
  for (const missing of ['', 'pid #invalid\n']) {
    const dump = previous + 'process name [active]\n' + missing + 'state #FOREGROUND'
    assert.deepEqual(await f.read(dump), { name: 'active', pid: 0 })
  }
  for (const process of ['process name [active]\npid #30', 'pid #30\nprocess name [active]']) {
    assert.deepEqual(await f.read(previous + process + '\nstate #FOREGROUND'), { name: 'active', pid: 30 })
  }
})

test('Harmony foreground selection prefers a complete user record and preserves the shell context', async () => {
  const f = harmonyForegroundFixture()
  const scope = { deviceKey: 'chosen' }
  const dump = [
    'AppRunningRecords:',
    'AppRunningRecord ID #1',
    '  process name [example.incomplete]',
    '  state #FOREGROUND',
    'AppRunningRecord ID #2',
    '  process name [com.ohos.system]',
    '  pid #20 uid #20005',
    '  state #FOREGROUND',
    'AppRunningRecord ID #3',
    '  process name [com.usb.right]',
    '  pid #25',
    '  state #FOREGROUND',
    'AppRunningRecord ID #4',
    '  pid #30 uid #20006',
    '  process name [example.active:worker]',
    '  state #FOREGROUND',
    'AppRunningRecord ID #5',
    '  process name [example.later]',
    '  pid #40',
    '  state #FOREGROUND',
  ].join('\r\n')
  assert.deepEqual(await f.read(dump, scope), { name: 'example.active:worker', pid: 30 })
  assert.deepEqual(f.calls, [['chosen', 'aa dump -a', scope]])
  assert.equal(f.calls[0][2], scope)
})

test('Harmony foreground selection separates unfinished records and ignores trailing child PIDs', async () => {
  const f = harmonyForegroundFixture()
  const dump = [
    'AppRunningRecords:',
    'AppRunningRecord ID #1',
    '  process name [example.truncated]',
    '  pid #11',
    'AppRunningRecord ID #2',
    '  process name [example.foreground]',
    '  state #FOREGROUND',
    '  uiextension provider #0',
    '  pid #22',
    'AppRunningRecord ID #3',
    '  process name [example.other]',
    '  state #FOREGROUND',
  ].join('\n')
  assert.deepEqual(await f.read(dump), { name: 'example.foreground', pid: 0 })
  assert.deepEqual(await f.read(dump.replace('state #FOREGROUND', 'state #BACKGROUND')), {
    name: 'example.other', pid: 0,
  })
  const malformedHeading = 'AppRunningRecord ID #1\npid #99\nAppRunningRecord [broken]\n' +
    'process name [example.foreground]\nstate #FOREGROUND'
  assert.deepEqual(await f.read(malformedHeading), { name: 'example.foreground', pid: 0 })
  const unframed = 'process name [old]\npid #99\nprocess name [new]\nstate #FOREGROUND'
  assert.deepEqual(await f.read(unframed), { name: 'new', pid: 0 })
})

test('Harmony foreground selection isolates provider PIDs in headerless dumps', async () => {
  const f = harmonyForegroundFixture()
  const background = ['process name [example.background]', 'pid #12', 'state #BACKGROUND']
  const active = 'process name [example.active]'
  const foreground = 'state #FOREGROUND'
  const flatProvider = ['uiextension provider #0', 'pid #22']
  const nestedProvider = [
    '  uiextension provider #0',
    '    process name [example.extension]',
    '    pid #22',
    '    state #FOREGROUND',
  ]
  const providerWithoutPid = nestedProvider.filter(line => !line.trimStart().startsWith('pid '))
  for (const lineEnd of ['\n', '\r\n']) {
    for (const [tail, expectedPid] of [
      [[...flatProvider, active, foreground], 0],
      [[...flatProvider, 'uiextension provider #1', 'pid #23', active, 'pid #30', foreground], 30],
      [[...nestedProvider, active, foreground], 0],
      [[...nestedProvider, 'pid #30 uid #20006', active, foreground], 30],
      [[...providerWithoutPid, active, foreground], 0],
      [[...providerWithoutPid, 'pid #30 uid #20006', active, foreground], 30],
      [['pid #30 uid #20006', active, foreground], 30],
    ]) {
      const dump = [...background, ...tail].join(lineEnd)
      assert.deepEqual(await f.read(dump), { name: 'example.active', pid: expectedPid }, dump)
    }
  }
})

test('Harmony foreground selection rejects malformed fields and keeps only a known foreground name', async () => {
  const f = harmonyForegroundFixture()
  for (const invalid of ['-1', '0', '12.5', '12junk', '9007199254740992', '12\npid #13']) {
    const dump = 'process name [example.label]\npid #' + invalid + '\nstate #FOREGROUND'
    assert.deepEqual(await f.read(dump), { name: 'example.label', pid: 0 }, invalid)
  }
  for (const dump of [
    '',
    'process name [missing-bracket\npid #12\nstate #FOREGROUND',
    'process name [   ]\npid #12\nstate #FOREGROUND',
    'process name [example.label]\npid #12\nstate #FOREGROUND-extra',
    'process name [example.label]\npid #12',
    'process name [com.ohos.system]\npid #12\nstate #FOREGROUND',
  ]) {
    assert.deepEqual(await f.read(dump), { name: '', pid: 0 }, dump)
  }
})
