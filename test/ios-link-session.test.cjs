// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { test } = require('node:test')
const load = require('./helpers/load-automation.cjs')

const app = 'com.example.notes'
const url = 'https://example.test/notes?token=fixture-only'
const marker = 'Note details'
const request = { key: 'ios:fixture', platform: 'ios', connectionGeneration: 7, app, url, marker }
const active = { bundleId: app, pid: 123 }
const text = {
  type: 'StaticText', isVisible: '1', isEnabled: '1', label: marker,
  rect: { x: 8, y: 16, width: 120, height: 25 },
}
const page = (...children) => ({ type: 'Application', isVisible: '1', isEnabled: '1', children })
const info = '/wda/activeAppInfo'
const source = '/source?format=json'
class WdaRejected extends Error {}
class WdaLinkRejected extends Error {}

function fixture(t) {
  let now = 0
  t.mock.method(performance, 'now', () => now)
  const { runIosLinkSession } = load('src/main/lib/devices/iosLinkSession.ts', {
    './ios-wda': { WdaLinkRejected },
    'node:timers/promises': { setTimeout: async ms => { now += ms } },
  })
  const cancel = new AbortController()
  const calls = []
  const raw = { '/url': null, [info]: active, [source]: page(text) }
  const beforeDispatch = () => {
    cancel.signal.throwIfAborted()
    raw.guard?.()
    calls.push('dispatch')
  }
  async function send(method, path, body, dispatch) {
    assert.ok(Object.hasOwn(raw, path))
    if (path === '/url') {
      assert.equal(method, 'POST')
      assert.deepEqual(body, { url, bundleId: app })
      dispatch()
    } else {
      assert.equal(method, 'GET')
      assert.equal(body, undefined)
      assert.equal(dispatch, undefined)
    }
    calls.push(path)
    const reply = raw[path]
    return typeof reply === 'function' ? reply() : reply
  }
  return {
    raw, calls, cancel, advance: ms => { now += ms },
    run: changes => runIosLinkSession({ ...request, ...changes }, cancel.signal, send, beforeDispatch),
  }
}

test('only one targeted URL open, then exact visible text between identical WDA bundled process samples', async t => {
  const f = fixture(t)
  let samples = 0
  f.raw[info] = () => ++samples === 1 ? { bundleId: 'com.apple.mobilesafari', pid: 3 } : active
  let reads = 0
  f.raw[source] = () => ++reads === 1 ? page({ ...text, label: marker + ' loading' }) : page(text)
  assert.deepEqual(await f.run(), { receipt: 'accepted', state: 'matched', foreground: app })
  assert.deepEqual(f.calls, ['dispatch', '/url', info, info, source, info, source, info])
})

test('a WDA identifier without a visible label is never evidence for the marker', async t => {
  const f = fixture(t)
  f.raw[source] = {
    type: 'XCUIElementTypeApplication', bundleId: app, children: [
      { type: 'XCUIElementTypeButton', rect: text.rect, visible: true, enabled: true, name: marker },
      { ...text, type: 'Button', label: null, name: marker, rawIdentifier: marker },
    ],
  }
  assert.deepEqual(await f.run(), { receipt: 'accepted', state: 'timeout', foreground: app })
})

test('no Siri or default-app path, no invalid URL and no delivery after dispatch guard rejects', async t => {
  const f = fixture(t)
  for (const changes of [{ app: undefined }, { app: '' }, { app: 'not an app' },
    { platform: 'android' }, { url: 'file:///page' }, { marker: '' }]) {
    assert.deepEqual(await f.run(changes), { receipt: 'unsent', state: 'unavailable' })
  }
  f.raw.guard = () => { throw Error('USB generation changed') }
  await assert.rejects(f.run(), /USB generation changed/)
  assert.deepEqual(f.calls, [])
})

test('URL refusal, malformed receipts and transport failures never trigger a retry or a page read', async t => {
  const f = fixture(t)
  f.raw['/url'] = () => { throw new WdaLinkRejected(url) }
  assert.deepEqual(await f.run(), { receipt: 'rejected', state: 'rejected' })
  for (const value of [undefined, false, {}, { message: url }]) {
    f.raw['/url'] = value
    assert.deepEqual(await f.run(), { receipt: 'unknown', state: 'unavailable' })
  }
  f.raw['/url'] = () => { throw Error('lost transport') }
  await assert.rejects(f.run(), /lost transport/)
  assert.deepEqual(f.calls, Array(6).fill(['dispatch', '/url']).flat())
})

test('fallback to a stable browser is distinct from another app and neither is inspected', async t => {
  const f = fixture(t)
  const browsers = ['com.apple.mobilesafari', 'com.google.chrome.ios', 'org.mozilla.ios.Firefox',
    'com.microsoft.msedge', 'com.duckduckgo.mobile.ios']
  for (const foreground of [...browsers, 'com.apple.mobilesafari.fake', 'com.example.wrong']) {
    f.raw[info] = { bundleId: foreground, pid: 11, processArguments: { arguments: [url] } }
    assert.deepEqual(await f.run(), {
      receipt: 'accepted', state: browsers.includes(foreground) ? 'browser' : 'wrongApp', foreground,
    })
  }
  assert.ok(!f.calls.includes(source))
  assert.equal(f.calls.filter(path => path === '/url').length, browsers.length + 2)
})

test('hidden, secure, incomplete, foreign and invalid elements cannot attest a landing page', async t => {
  const f = fixture(t)
  f.raw[source] = page(
    { ...text, isVisible: '0' }, { ...text, isEnabled: '0' }, { ...text, visible: false },
    { ...text, isVisible: undefined }, { ...text, isVisible: 'unexpected' }, { ...text, enabled: false },
    { ...text, rect: { ...text.rect, width: 0 } }, { ...text, rect: { ...text.rect, x: -150 } },
    { ...text, type: 'SecureTextField' }, { ...text, type: 'XCUIElementTypeSecureTextField' },
    { ...text, bundleId: app + '.other' }, { ...text, name: marker, label: 'Different label' },
    { ...text, name: 'x'.repeat(513) }, { ...text, truncated: true },
    { type: 'Group', isVisible: '0', children: [text] },
    { type: 'SecureTextField', children: [text] },
    { type: 'Window', incomplete: true, children: [text] },
    { type: 'Group', bundleId: 'com.example.another', children: [text] },
    { type: 'Application', children: [text] },
  )
  assert.deepEqual(await f.run(), { receipt: 'accepted', state: 'timeout', foreground: app })
  assert.equal(f.calls.filter(path => path === '/url').length, 1)
})

test('PID churn, a different app after the snapshot, and a late match never succeed', async t => {
  const f = fixture(t)
  let reads = 0
  f.raw[info] = () => ({ bundleId: app, pid: ++reads })
  assert.equal((await f.run()).state, 'timeout')
  reads = 0
  f.raw[info] = () => ++reads % 2 ? active : { bundleId: 'com.example.another', pid: active.pid }
  assert.equal((await f.run()).state, 'timeout')
  reads = 0
  f.raw[info] = () => { if (++reads === 2) f.advance(11000); return active }
  assert.equal((await f.run()).state, 'timeout')
  assert.equal(f.calls.filter(path => path === '/url').length, 3)
})

test('invalid foreground evidence, corrupt hierarchy and service loss propagate without redispatch', async t => {
  const f = fixture(t)
  for (const value of [null, { bundleId: app, pid: 0 }, { bundleId: url, pid: 2 }]) {
    f.raw[info] = value
    await assert.rejects(f.run(), /Invalid WDA active application/)
  }
  f.raw[info] = active
  f.raw[source] = { type: 'Application', children: {} }
  await assert.rejects(f.run(), /Invalid XCTest element/)
  f.raw[source] = () => { throw new WdaRejected('session lost during read') }
  await assert.rejects(f.run(), /session lost during read/)
  assert.equal(f.calls.filter(path => path === '/url').length, 5)
})

test('an abort during a read discards late data and blocks later dispatch', async t => {
  const f = fixture(t)
  f.raw[source] = () => { f.cancel.abort(); return page(text) }
  await assert.rejects(f.run(), { name: 'AbortError' })
  await assert.rejects(f.run(), { name: 'AbortError' })
  assert.deepEqual(f.calls, ['dispatch', '/url', info, source])
})
