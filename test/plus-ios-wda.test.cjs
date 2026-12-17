const { test } = require('node:test')
const assert = require('node:assert/strict')
const http = require('node:http')
const net = require('node:net')
const fs = require('node:fs')
const load = require('./helpers/load-ios.cjs')
async function fixture(t, handle) {
  const seen = [], sockets = new Set()
  const server = http.createServer(async (req, res) => {
    let body = ''; for await (const c of req) body += c
    seen.push({ method: req.method, path: req.url, body })
    handle(req, res, body)
  })
  server.on('connection', s => { sockets.add(s); s.on('close', () => sockets.delete(s)) })
  await new Promise(r => server.listen(0, '127.0.0.1', r))
  t.after(async () => { for (const s of sockets) s.destroy(); await new Promise(r => server.close(r)) })
  const selected = []
  const api = load('src/main/lib/devices/ios-wda.ts', { './ios-usbmux': { connectIos: async (udid, port) => {
    selected.push([udid, port]); const s = net.connect(server.address().port, '127.0.0.1'); s.pause(); return s
  } } })
  return { api, client: new api.WdaClient('01234567'), seen, selected }
}
test('WDA uses USB for bounded chunked JSON, preserving exact write bodies', async t => {
  assert.ok(fs.existsSync('src/main/lib/devices/ios-wda.ts'), 'WDA transport is implemented')
  const f = await fixture(t, (_q, r) => { r.writeHead(200, { 'content-type': 'application/json' }); r.write('{"value":'); r.end('{"ok":true}}') })
  const value = await f.client.request('POST', '/mobilerun/actions?scale=1', [{ type: 'pointerDown', x: 10, y: 20 }])
  assert.equal(value.value.ok, true)
  assert.deepEqual(f.selected, [['01234567', 8100]])
  assert.equal(f.seen[0].body, '[{"type":"pointerDown","x":10,"y":20}]')
})
test('a rejected dispatch guard sends no WDA bytes and leaves the session queue usable', async t => {
  const f = await fixture(t, (_req, res) => res.end('{"value":null}'))
  const route = '/session/ours/wda/keys'
  const stale = new Error('Presentation changed')
  await assert.rejects(f.client.request('POST', route, { value: ['old'] }, undefined, 1000,
    () => { throw stale }), error => error === stale)
  await f.client.request('POST', route, { value: ['new'] })
  assert.equal(f.selected.length, 2)
  assert.deepEqual(f.seen.map(request => JSON.parse(request.body)), [{ value: ['new'] }])
})
test('WDA timeout and remote errors never replay an input write', async t => {
  assert.ok(fs.existsSync('src/main/lib/devices/ios-wda.ts'), 'WDA transport is implemented')
  const f = await fixture(t, (_q, r) => { if (f.seen.length > 1) r.end('{"value":{"error":"invalid argument"}}') })
  await assert.rejects(f.client.request('POST', '/actions', [], undefined, 50), /timed out/)
  assert.equal(f.seen.length, 1)
  await assert.rejects(f.client.request('POST', '/actions', []), /invalid argument/)
  assert.equal(f.seen.length, 2)
})
test('WDA rejects redirects, malformed envelopes and oversized announced bodies', async t => {
  assert.ok(fs.existsSync('src/main/lib/devices/ios-wda.ts'), 'WDA transport is implemented')
  const f = await fixture(t, (q, r) => {
    if(q.url === '/redirect') { r.writeHead(302, { location: 'http://example.com' }); r.end() }
    else if(q.url === '/large') { r.writeHead(200, { 'content-length': '100000000' }); r.write('x') }
    else r.end('{}')
  })
  for (const p of ['/redirect','/large','/bad']) await assert.rejects(f.client.request('GET', p))
  assert.equal(f.seen.length, 3)
})
test('a mirror poll starts its deadline after the hierarchy command drains, even when its caller cancels', async t => {
  const source = '/session/ours/source?format=json', screen = '/session/ours/wda/screen'
  let finish, started
  const receiving = new Promise(resolve => { started = resolve })
  const f = await fixture(t, (req, res) => {
    if (req.url === source) { finish = () => res.end('{"value":{"error":"stale element"}}'); started() }
    else res.end('{"value":"ready"}')
  })
  const caller = new AbortController()
  const layout = f.client.request('GET', source, undefined, caller.signal, 5000)
  await receiving
  const poll = f.client.request('GET', screen, undefined, undefined, 500)
  caller.abort(Error('left panel'))
  await assert.rejects(layout, /left panel/)
  const closing = f.client.request('DELETE', '/session/ours', undefined, undefined, 500)
  // This is longer than the poll's own deadline. The phone is still processing XCTest.
  await new Promise(resolve => setTimeout(resolve, 650))
  assert.deepEqual(f.seen.map(item => item.path), [source])
  finish()
  assert.equal((await poll).value, 'ready')
  await closing
  assert.deepEqual(f.seen.map(item => item.path), [source, screen, '/session/ours'])
})

test('cancelling queued WDA input produces no dispatch while a later lost response is dispatched', async t => {
  const route = '/session/ours/actions'
  const reading = Promise.withResolvers()
  let finish, dispatched = 0
  const f = await fixture(t, (request, response) => {
    if (request.url.endsWith('/source?format=json')) {
      finish = () => response.end('{"value":null}')
      reading.resolve()
    }
  })
  const layout = f.client.request('GET', '/session/ours/source?format=json')
  await reading.promise
  const caller = new AbortController()
  const skipped = f.client.request('POST', route, [], caller.signal, 50, () => { dispatched++ })
  caller.abort(Error('before transport'))
  await assert.rejects(skipped, /before transport/)
  finish()
  await layout
  assert.equal(dispatched, 0)
  await assert.rejects(f.client.request('POST', route, [], undefined, 50, () => { dispatched++ }), /timed out/)
  assert.equal(dispatched, 1)
  assert.equal(f.seen.filter(request => request.path === route).length, 1)
})
