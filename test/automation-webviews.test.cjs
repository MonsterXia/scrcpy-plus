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
    '../hdc': {
      automationHostEndpoint: () => ({ host: '127.0.0.1', port: 8710, bin: 'fixture' }),
      automationShell: async (device, command) => {
        checkKey(device)
        assert.equal(command, 'cat /proc/net/unix')
        return unix
      },
    },
    './bundle': { getTopBundle: async device => { checkKey(device); return { pid } } },
    './base': { reserveWebviewPort: async () => ({ port, local: `tcp:${port}`, release() {} }) },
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

test('Harmony foreground selection never borrows the previous process PID', async () => {
  let dump = ''
  const { getTopBundle } = load('src/main/lib/hdc/bundle.ts', {
    'share/common/log': () => ({}), 'share/main/lib/util': {}, 'share/main/lib/window': {},
    './onlineBundleInfo': {}, './base': { shell: async (_key, cmd) => {
      assert.equal(cmd, 'aa dump -a')
      return dump
    } },
  })
  const previous = 'process name [previous]\npid #12\nstate #BACKGROUND\n'
  for (const missing of ['', 'pid #invalid\n']) {
    dump = previous + 'process name [active]\n' + missing + 'state #FOREGROUND'
    assert.equal((await getTopBundle('chosen')).pid, 0)
  }
  for (const process of ['process name [active]\npid #30', 'pid #30\nprocess name [active]']) {
    dump = previous + process + '\nstate #FOREGROUND'
    assert.deepEqual(await getTopBundle('chosen'), { pid: 30, name: 'active' })
  }
})
