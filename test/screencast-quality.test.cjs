const assert = require('node:assert/strict')
const { test } = require('node:test')
const fs = require('node:fs')
const vm = require('node:vm')
const { transformSync } = require('esbuild')

const code = transformSync(fs.readFileSync(require.resolve('../src/renderer/screencast/store.ts'), 'utf8'), {
  loader: 'ts', format: 'cjs',
}).code

function fixture(saved, overrides = {}) {
  const writes = []
  const reports = []
  let captureState
  let starts = 0, clients = 0, destroyed = 0
  const module = { exports: {} }
  vm.runInNewContext(code, {
    module, exports: module.exports,
    require(id) {
      if (id === './lib/ScreencastClient') return class {
        constructor(key, frames) { this.frames = frames; clients++ }
        destroy() { this.frames.dispose(); destroyed++ }
        start() { starts++ }
        subscribeState(listener) {
          captureState = listener
          listener('loading')
          return () => { captureState = undefined }
        }
      }
      if (id === '../lib/AutomationFrameSource') return require('./helpers/load-automation.cjs')('src/renderer/lib/AutomationFrameSource.ts')
      if (id === 'mobx') return require('mobx')
      throw Error(id)
    },
    main: {
      on() { return () => {} },
      automationFrameState: async () => {},
      automationFrameResult: async () => {},
      getScreencastStore: async key => key === 'scale' ? saved : false,
      getScreencastTarget: async () => ({ key: 'synthetic' }),
      reportScreencastState: async (...args) => { reports.push(args) },
      setScreencastStore: (...args) => writes.push(args),
      ...overrides,
    },
  })
  return { store: module.exports.default, writes, reports, captureState: state => captureState?.(state), get starts() { return starts },
    get clients() { return clients }, get destroyed() { return destroyed } }
}

test('Harmony mirror reports readiness after a frame and stops publishing when the document aborts', async () => {
  const f = fixture(1, { getScreencastTarget: async () => ({ key: 'fixture', documentGeneration: 15 }) })
  const lifetime = new AbortController()
  await f.store.open(lifetime.signal)
  f.captureState('ready')
  f.captureState('failed')
  lifetime.abort()
  f.captureState('ready')
  assert.deepEqual(f.reports, [[15, 'starting'], [15, 'running'], [15, 'error']])
})

async function load(saved) {
  const result = fixture(saved)
  await result.store.open(new AbortController().signal)
  return result
}

test('saved legacy ratios load into an available quality without restarting capture', async () => {
  for (const [saved, expected] of [[0.5, 0.5], [0.6, 0.5], [0.7, 1], [0.8, 1], [0.9, 1], [1, 1]]) {
    const f = await load(saved)
    assert.equal(f.store.scale, expected, `saved ${saved}`)
    assert.equal(f.clients, 1)
    assert.equal(f.starts, 0)
    assert.deepEqual(f.writes, [])
  }
})

test('missing or invalid saved quality defaults to original', async () => {
  for (const saved of [undefined, null, 0, -1, 2, NaN, '0.5']) {
    assert.equal((await load(saved)).store.scale, 1)
  }
})

test('quality changes restart once and persist canonical values; same quality is a no-op', async () => {
  const f = await load(0.9)
  f.store.setScale(1)
  assert.equal(f.starts, 0)
  f.store.setScale(0.5)
  assert.equal(f.starts, 1)
  f.store.setScale(0.6)
  assert.equal(f.starts, 1)
  f.store.setScale(1)
  assert.equal(f.starts, 2)
  assert.deepEqual(f.writes, [['scale', 0.5], ['scale', 1]])
})

test('a closed page ignores late settings and a later mount owns exactly one capture subscription', async () => {
  const pending = Promise.withResolvers()
  const pins = []
  const subscriptions = new Set()
  const f = fixture(0.6, {
    getScreencastTarget: () => pending.promise,
    getScreencastStore: key => key === 'scale' ? 0.6 : true,
    setScreencastAlwaysOnTop: value => pins.push(value),
    on(name, handler) {
      assert.equal(name, 'automationFrameRequest')
      subscriptions.add(handler)
      return () => subscriptions.delete(handler)
    },
  })
  const old = new AbortController()
  const previous = f.store.open(old.signal)
  old.abort()
  pending.resolve({ key: 'device-a' })
  await previous
  assert.deepEqual(pins, [])
  assert.equal(f.clients, 0)
  const current = new AbortController()
  await f.store.open(current.signal)
  assert.deepEqual(pins, [true])
  assert.equal(f.store.session.target.key, 'device-a')
  assert.equal(subscriptions.size, 1)
  current.abort()
  current.abort()
  assert.equal(f.destroyed, 1)
  assert.equal(f.store.session, null)
  assert.equal(subscriptions.size, 0)
})

test('missing window target requests close without opening a capture lease', async () => {
  let closes = 0
  const f = fixture(1, { getScreencastTarget: () => null, closeScreencast: () => { closes++ } })
  await f.store.open(new AbortController().signal)
  assert.equal(closes, 1)
  assert.equal(f.clients, 0)
})

test('failed target lookup can be retried by the next page effect', async () => {
  let attempts = 0
  const f = fixture(1, { async getScreencastTarget() {
    if (++attempts === 1) throw Error('fixture lookup failure')
    return { key: 'device-b' }
  } })
  const first = new AbortController()
  await f.store.open(first.signal)
  assert.equal(f.store.failed, true)
  assert.equal(f.store.session, null)
  first.abort()
  const retry = new AbortController()
  await f.store.open(retry.signal)
  assert.equal(f.store.failed, false)
  assert.equal(f.store.session.target.key, 'device-b')
  assert.equal(f.clients, 1)
  retry.abort()
})

test('an offline document waits without creating a capture client or reporting readiness', async () => {
  const h = fixture(1, { getScreencastTarget: async () => ({ state: 'offline', documentGeneration: 2 }) })
  await h.store.open(new AbortController().signal)
  assert.equal(h.store.disconnected, true)
  assert.equal(h.clients, 0)
  assert.deepEqual(h.reports, [])
})
