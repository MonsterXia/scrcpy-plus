// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { test } = require('node:test')
const vm = require('node:vm')

const packageDir = process.env.UTILITIES_TEST_PACKAGE
const resolveUtilities = name => require.resolve(packageDir ? path.resolve(packageDir, name) : `@scrcpy-plus/utilities/${name}`)
const fallback = process.env.UTILITIES_TEST_FALLBACK === '1'

function browser() {
  const requests = [], scripts = [], sockets = []
  const timers = new Map()
  let nextTimer = 0
  const window = { Promise }
  class Xhr {
    constructor() { this.headers = []; requests.push(this) }
    open(...args) { this.opened = args }
    setRequestHeader(...args) { this.headers.push(args) }
    send(body) { this.body = body }
    abort() { this.aborted = true; this.finish(0, '') }
    finish(status, responseText, responseXML = null) {
      Object.assign(this, { status, responseText, responseXML, readyState: 4 })
      this.onreadystatechange?.()
    }
    getAllResponseHeaders() { return this.rawHeaders || '' }
  }
  class Ws {
    constructor(...args) { this.opened = args; sockets.push(this) }
    send(message) { this.sent = message }
    close(...args) { this.closed = args }
  }
  const context = vm.createContext({
    window,
    document: { nodeType: 9, createElement: tag => ({ tag }), body: { appendChild: el => scripts.push(el) } },
    XMLHttpRequest: Xhr,
    WebSocket: Ws,
    Blob,
    setTimeout(fn, ms) { timers.set(++nextTimer, { fn, ms }); return nextTimer },
    clearTimeout(id) { timers.delete(id) },
  })
  const modules = new Map()
  function load(request) {
    const file = resolveUtilities(request.replace(/^\.\//, ''))
    if (modules.has(file)) return modules.get(file).exports
    const module = { exports: {} }
    modules.set(file, module)
    const code = fs.readFileSync(file, 'utf8')
    vm.runInContext('(function (require, module, exports) {\n' + code + '\n})', context, { filename: file })(load, module, module.exports)
    return module.exports
  }
  function tick() {
    for (const [id, { fn }] of [...timers]) if (timers.delete(id)) fn()
  }
  return { load, window, requests, scripts, sockets, timers, tick }
}

test('ajax GET shorthand, headers, JSON fallback and callback ordering', () => {
  const env = browser(), ajax = env.load('ajax'), calls = []
  assert.equal(ajax.get('/route?old=1', { a: ['x y', 'z'] }, (...args) => calls.push(args)), env.requests[0])
  const xhr = env.requests[0]
  assert.deepEqual(xhr.opened, ['GET', '/route?old=1&a=x%20y&a=z', true])
  assert.deepEqual(xhr.headers, [['Content-Type', 'application/x-www-form-urlencoded']])
  assert.equal(xhr.body, null)
  xhr.finish(304, '{bad json')
  assert.deepEqual(calls, [['{bad json', xhr]])
  const doc = {}
  const xml = ajax.get('/xml', value => calls.push(value), 'xml')
  xml.finish(200, '<x/>', doc)
  assert.equal(calls[1], doc)
  const post = ajax.post('/post', { x: 'a b' }, () => {})
  assert.deepEqual(post.opened, ['POST', '/post', true])
  assert.equal(post.body, 'x=a%20b')
})

test('ajax mutates defaults and supports an XHR factory; timeout replaces the ready handler before abort', () => {
  const env = browser(), ajax = env.load('ajax'), order = []
  const construct = ajax.setting.xhr
  const options = { url: '/now', type: 'get', contentType: 'application/json', data: { x: 1 }, timeout: 12,
    error(...args) { order.push(['error', ...args]) }, complete(...args) { order.push(['complete', ...args]) } }
  ajax.setting = { ...ajax.setting, xhr() { assert.equal(this, options); return construct() } }
  const xhr = ajax(options)
  assert.equal(options.dataType, 'json')
  assert.deepEqual(xhr.opened, ['get', '/now', true])
  assert.equal(xhr.body, '{"x":1}')
  assert.equal([...env.timers.values()][0].ms, 12)
  env.tick()
  xhr.finish(200, 'fresh')
  assert.equal(xhr.aborted, true)
  assert.deepEqual(order, [['error', xhr, 'timeout'], ['complete', xhr]])
})

test('ajax reads contentType separately for form, JSON and the request header', () => {
  const ajax = browser().load('ajax')
  for (const [data, expectedBody] of [[{ x: 1 }, '{"x":1}'], ['literal body', 'literal body']]) {
    const types = ['text/plain', 'text/plain', 'application/json', 'application/example+json']
    const xhr = ajax({
      type: 'POST', url: '/post', data,
      get contentType() {
        assert.ok(types.length, 'unexpected contentType read')
        return types.shift()
      },
    })
    assert.equal(xhr.body, expectedBody)
    assert.deepEqual(xhr.headers, [['Content-Type', 'application/example+json']])
    assert.deepEqual(types, [])
  }
})

test('fetch keeps response/header shape, duplicate values, cloning and delayed body reads', async () => {
  const env = browser(), fetch = env.load('fetch')
  const options = { method: 'POST', headers: { 'X-Client': 'local' }, credentials: 'include', body: 'local data' }
  const promise = fetch('/fetch', options)
  const xhr = env.requests[0]
  assert.equal(xhr.withCredentials, true)
  assert.deepEqual(xhr.opened, ['POST', '/fetch', true])
  assert.deepEqual(xhr.headers, [['X-Client', 'local']])
  assert.equal(xhr.body, 'local data')
  const doc = {}
  Object.assign(xhr, { rawHeaders: 'ETag: first\r\nETAG: second\r\nX-Mix: AbC\r\n', status: 302,
    statusText: 'Found', responseURL: '/elsewhere', responseText: '{"x":1}', responseXML: doc, response: 'raw body' })
  xhr.onload()
  const result = await promise
  assert.equal(result.ok, true)
  assert.equal(result.status, 302)
  assert.equal(result.statusText, 'Found')
  assert.equal(result.url, '/elsewhere')
  assert.deepEqual(Array.from(result.headers.keys()), ['etag', 'etag', 'x-mix'])
  assert.deepEqual(Array.from(result.headers.entries(), entry => Array.from(entry)), [['etag','first'], ['etag','second'], ['x-mix','AbC']])
  assert.equal(result.headers.get('ETag'), 'first,second')
  assert.equal(result.headers.get('missing'), undefined)
  assert.equal(result.headers.has('ETag'), false)
  assert.equal(result.headers.has('etag'), true)
  assert.equal(await result.text(), '{"x":1}')
  assert.equal((await result.json()).x, 1)
  assert.equal(await result.xml(), doc)
  assert.equal(await (await result.blob()).text(), 'raw body')
  xhr.rawHeaders = 'X-Other: latest\n'
  xhr.responseText = 'not JSON'
  assert.equal(result.clone().headers.get('X-Other'), 'latest')
  assert.equal(result.headers.get('X-Other'), undefined)
  await assert.rejects(result.json(), { name: 'SyntaxError' })
})

test('fetch onload throws for null response headers and leaves the request pending', async () => {
  const env = browser(), fetch = env.load('fetch')
  const promise = fetch('/null-headers')
  const xhr = env.requests[0]
  xhr.status = 200
  xhr.getAllResponseHeaders = () => null
  let outcome = 'pending'
  promise.then(() => { outcome = 'fulfilled' }, () => { outcome = 'rejected' })
  assert.throws(() => xhr.onload(), { name: 'TypeError' })
  await Promise.resolve()
  assert.equal(outcome, 'pending')
})

test('fetch rejects transport events or timeout, and the historical timer still runs after onload', async () => {
  const env = browser(), fetch = env.load('fetch')
  const timed = fetch('/timeout', { timeout: 7 })
  const first = env.requests[0]
  env.tick()
  await assert.rejects(timed, /timeout/)
  assert.equal(first.aborted, true)
  const failing = fetch('/error')
  const failure = {}
  env.requests[1].onerror(failure)
  await assert.rejects(failing, error => error === failure)
  const settled = fetch('/settled', { timeout: 7 })
  const third = env.requests[2]
  third.status = 400
  third.onload()
  assert.equal((await settled).ok, false)
  assert.equal(env.timers.size, 1)
  env.tick()
  assert.equal(third.aborted, true)
})

test('jsonp configures a script locally and keeps the mode-specific query and global callback behavior', () => {
  const env = browser(), jsonp = env.load('jsonp'), calls = []
  const options = { url: '/script?x=1', data: { key: 'x y' }, name: 'localCallback', param: 'cb', timeout: 5,
    success(value) { calls.push(value) }, complete() { calls.push('complete') } }
  assert.equal(jsonp(options), undefined)
  const script = env.scripts[0]
  assert.equal(script.tag, 'script')
  assert.equal(script.src, fallback ? '/script?x=1' : '/script?x=1&key=x%20y&cb=localCallback')
  assert.equal(options.data.cb, fallback ? undefined : 'localCallback')
  env.window.localCallback('response')
  assert.equal(env.timers.size, 1)
  env.window.localCallback('ignored')
  script.onload()
  assert.equal(env.timers.size, 0)
  assert.deepEqual(calls, ['response','complete'])
})

test('jsonp distinguishes failed script and timeout, retaining late callback behavior', () => {
  const env = browser(), jsonp = env.load('jsonp'), order = []
  const callbacks = { error: e => order.push(e.message), complete: () => order.push('complete'), success: v => order.push(v) }
  jsonp({ url: '/fail', name: 'failure', timeout: 8, ...callbacks })
  env.scripts[0].onerror()
  env.tick()
  assert.deepEqual(order, ['', 'complete'])
  jsonp({ url: '/slow', name: 'slow', timeout: 9, ...callbacks })
  env.tick()
  env.scripts[1].onerror()
  env.window.slow('late')
  assert.deepEqual(order, ['', 'complete', 'Timeout', 'complete', 'late', 'complete'])
})

test('Socket delegates to WebSocket and reconnects before close listeners, without a server', () => {
  const env = browser(), Socket = env.load('Socket'), order = []
  const options = { protocols: ['example'] }
  const socket = new Socket('ws://local.invalid', options)
  assert.ok(socket instanceof env.load('Emitter'))
  assert.equal(options.reconnect, true)
  const first = env.sockets[0]
  assert.deepEqual(first.opened, ['ws://local.invalid', options.protocols])
  socket.on('open', () => socket.send('message'))
  socket.on('message', event => order.push(event.data))
  socket.on('close', event => order.push([event.code, env.sockets.length]))
  socket.on('error', event => order.push(event.code))
  first.onopen({})
  first.onmessage({ data: 'received' })
  assert.equal(first.sent, 'message')
  socket.close(0, 'requested')
  assert.deepEqual(first.closed, [1000, 'requested'])
  for (const code of [1000, 1001, 1005, 3001]) first.onclose({ code })
  assert.deepEqual(order, ['received', [1000, 1], [1001, 1], [1005, 1], [3001, 2]])
  env.sockets[1].onerror({ code: 'ECONNREFUSED' })
  assert.equal(env.sockets.length, 3)
  env.sockets[1].onclose({ code: 1006 })
  env.sockets[1].onmessage({ data: 'stale' })
  assert.equal(env.sockets.length, 3)
  assert.deepEqual(order.at(-1), [3001, 2])
  options.reconnect = false
  env.sockets[2].onerror({ code: 'ECONNREFUSED' })
  assert.equal(order.at(-1), 'ECONNREFUSED')
  assert.equal(env.sockets.length, 3)
})

test('normalizeHeader preserves acronym exceptions and does not trim or flatten hyphens', () => {
  const normalize = require(resolveUtilities('normalizeHeader'))
  assert.equal(normalize('CONTENT-md5'), 'Content-MD5')
  assert.equal(normalize('x-dnsprefetch-control'), 'X-DNSPrefetch-Control')
  assert.equal(normalize('last-EVENT-id'), 'Last-Event-ID')
  assert.equal(normalize(' eTAG'), ' etag')
  assert.equal(normalize('-x--API-'), '-X--Api-')
})

test('isIp accepts only legacy address forms and keeps its mutable family predicates', t => {
  const isIp = require(resolveUtilities('isIp'))
  for (const text of ['::', '::1%eth0', '1:2:3:4:5:6:7::', '::ffff:192.0.2.1', '1:2:3:4:5:6:192.0.2.1']) assert.equal(isIp.v6(text), true, text)
  for (const text of ['1:2:3::4:5:6:7:8', '::1%en-1', '::1%', '1:::2', '[::1]', '::ffff:192.00.2.1', '::1\n']) assert.equal(isIp.v6(text), false, text)
  for (const text of ['01.2.3.4', '256.0.0.1', '1.2.3.4%zone', '1.2.3.4\n']) assert.equal(isIp.v4(text), false, text)
  assert.equal(isIp.v4({ toString: () => '192.0.2.1' }), true)
  assert.throws(() => isIp(Symbol('not text')), TypeError)
  const mock = t.mock.method(isIp, 'v4', () => true)
  assert.equal(isIp('not an address'), true)
  assert.equal(mock.mock.calls[0].this, isIp)
})
