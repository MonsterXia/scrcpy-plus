const assert = require('node:assert/strict')
const { test } = require('node:test')
const fs = require('node:fs')
const vm = require('node:vm')
const { transformSync } = require('esbuild')
const { screencastMain } = require('./helpers/screencast-main.cjs')
const loadAutomation = require('./helpers/load-automation.cjs')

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
      harmonyQuality: async (generation, scale) => {
        if (scale !== undefined) writes.push([generation, scale])
        return { scale: scale ?? saved, status: 'saved' }
      },
      getScreencastTarget: async () => ({ key: 'synthetic', documentGeneration: 23 }),
      reportScreencastState: async (...args) => { reports.push(args) },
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
  await f.store.setScale(1)
  assert.equal(f.starts, 0)
  await f.store.setScale(0.5)
  assert.equal(f.starts, 1)
  await f.store.setScale(0.6)
  assert.equal(f.starts, 1)
  await f.store.setScale(1)
  assert.equal(f.starts, 2)
  assert.deepEqual(f.writes, [[23, 0.5], [23, 1]])
})

test('a closed page ignores late settings and a later mount owns exactly one capture subscription', async () => {
  const pending = Promise.withResolvers()
  const settings = []
  const subscriptions = new Set()
  const f = fixture(0.6, {
    getScreencastTarget: () => pending.promise,
    harmonyQuality: generation => { settings.push(generation); return { scale: 0.6, status: 'saved' } },
    on(name, handler) {
      assert.equal(name, 'automationFrameRequest')
      subscriptions.add(handler)
      return () => subscriptions.delete(handler)
    },
  })
  const old = new AbortController()
  const previous = f.store.open(old.signal)
  old.abort()
  pending.resolve({ key: 'device-a', documentGeneration: 3 })
  await previous
  assert.deepEqual(settings, [])
  assert.equal(f.clients, 0)
  const current = new AbortController()
  await f.store.open(current.signal)
  assert.deepEqual(settings, [3])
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

function application(t, saved, legacy) {
  const live = new Map()
  const mirrorPreferences = loadAutomation('src/main/window/mirrorPreferences.ts', {
    '../lib/store': { getMirrorPreferenceStore: () => saved },
  })
  mirrorPreferences.initMirrorPreferences(key => live.get(key))
  const h = screencastMain(undefined, { screencastStore: legacy, mirrorPreferences })
  t.after(() => h.close())
  async function open(key, connectionGeneration, extra = {}) {
    const target = { key, platform: 'harmony', name: 'Same', state: 'ready', connectionGeneration, ...extra }
    live.set(key, target)
    h.show(target)
    const win = h.current()
    const f = fixture(undefined, {
      getScreencastTarget: () => h.invoke('getScreencastTarget', [], win),
      harmonyQuality: (...args) => h.invoke('harmonyQuality', args, win),
    })
    const lifetime = new AbortController()
    await f.store.open(lifetime.signal)
    assert.equal(f.clients, 1)
    return { store: f.store, win, close() { lifetime.abort(); win.close() } }
  }
  return { live, open }
}

test('same-name Harmony windows restore distinct quality across restart and reset only the selected tile', async t => {
  const legacy = new Map([['scale', 0.6], ['alwaysOnTop', true]])
  const saved = new Map()
  const before = application(t, saved, legacy)
  const first = await before.open('A', 3)
  const second = await before.open('B', 1)
  assert.equal(first.store.scale, 0.5)
  await first.store.setScale(1)
  await second.store.setScale(1)
  await second.store.setScale(0.5)
  assert.deepEqual([...saved], [['harmony/A', 1], ['harmony/B', 0.5]])
  first.close()
  second.close()
  const after = application(t, saved, legacy)
  const other = await after.open('B', 2)
  const reopened = await after.open('A', 4)
  assert.equal(reopened.store.scale, 1)
  assert.equal(other.store.scale, 0.5)
  reopened.win.mirrorHost = other.win.mirrorHost = {}
  await reopened.store.setScale(null)
  assert.equal(reopened.store.scale, 0.5)
  assert.equal(saved.get('harmony/A'), null)
  assert.equal(saved.get('harmony/B'), 0.5)
  assert.deepEqual([...legacy], [['scale', 0.6], ['alwaysOnTop', true]])
  reopened.close()
  other.close()
})

test('temporary or conflicting Harmony identities and obsolete connections cannot replace a saved quality', async t => {
  const saved = new Map([['harmony/A', 0.5]])
  const app = application(t, saved)
  for (const extra of [{ transientIdentity: true }, { ambiguousIdentity: true }]) {
    const temporary = await app.open('A', 1, extra)
    assert.equal(temporary.store.scale, 1)
    assert.equal(temporary.store.scaleStatus, 'temporary')
    await temporary.store.setScale(0.5)
    assert.equal(temporary.store.scale, 0.5)
    await temporary.store.setScale(null)
    assert.equal(temporary.store.scale, 1)
    assert.equal(saved.get('harmony/A'), 0.5)
    temporary.close()
  }
  const old = await app.open('A', 2)
  app.live.set('A', { ...app.live.get('A'), connectionGeneration: 3 })
  await old.store.setScale(1)
  assert.equal(old.store.scaleStatus, 'temporary')
  await old.store.setScale(null)
  assert.equal(saved.get('harmony/A'), 0.5)
  old.close()
})

test('Harmony quality rejects a foreign frame, invalid scale, waiting window and retired document after reconnect', async t => {
  const writes = []
  const h = screencastMain(undefined, {
    mirrorPreferences: { writeMirrorPreference(target, value) {
      writes.push([target.connectionGeneration, value])
      return 'saved'
    } },
  })
  t.after(() => h.close())
  const first = { key: 'A', platform: 'harmony', name: 'Phone', connectionGeneration: 1, state: 'ready' }
  h.show(first)
  const win = h.current()
  const generation = async () => (await h.invoke('getScreencastTarget', [], win)).documentGeneration
  const original = await generation()
  const change = (gen, value, frame) => h.invoke('harmonyQuality', [gen, value], win, frame)
  for (const invalid of [0, '0.5', 0.6, 2, NaN, { key: 'B', scale: 1 }]) {
    await assert.rejects(change(original, invalid), /Invalid capture quality/)
  }
  await assert.rejects(change(original, 1, {}), /Invalid capture document/)
  h.reconcileConnection(first.key)
  await assert.rejects(change(await generation(), 1), /Invalid capture document/)
  const fresh = { ...first, connectionGeneration: 2 }
  h.reconcileConnection(first.key, fresh)
  h.reconcileConnection(first.key, fresh)
  await assert.rejects(change(original, null), /Invalid capture document generation/)
  await assert.rejects(change(original, undefined), /Invalid capture document generation/)
  await change(await generation(), 0.5)
  assert.deepEqual(writes, [[2, 0.5]])
})

test('failed Harmony writes preserve the active quality, and a reset retries even at the default after capture failure', async () => {
  const f = fixture(1, {
    harmonyQuality: async (_, scale) => {
      if (scale === 0.5) return { scale, status: 'failed' }
      return { scale: 1, status: 'saved' }
    },
  })
  await f.store.open(new AbortController().signal)
  await f.store.setScale(0.5)
  assert.equal(f.store.scale, 1)
  assert.equal(f.store.scaleStatus, 'failed')
  assert.equal(f.starts, 0)
  f.captureState('failed')
  await f.store.setScale(null)
  assert.equal(f.starts, 1)
  assert.equal(f.store.scaleStatus, 'saved')
})

test('a late Harmony reset cannot restart a replacement session or clear its pending save', async () => {
  const reset = Promise.withResolvers()
  const save = Promise.withResolvers()
  let generation = 1
  const f = fixture(1, {
    getScreencastTarget: () => ({ key: 'same', documentGeneration: generation }),
    harmonyQuality: (id, scale) => {
      if (scale === undefined) return { scale: 1, status: 'saved' }
      return id === 1 ? reset.promise : save.promise
    },
  })
  const old = new AbortController()
  await f.store.open(old.signal)
  const previous = f.store.setScale(null)
  old.abort()
  generation++
  await f.store.open(new AbortController().signal)
  const pending = f.store.setScale(0.5)
  reset.resolve({ scale: 0.6, status: 'temporary' })
  await previous
  assert.equal(f.store.scale, 1)
  assert.equal(f.store.savingScale, true)
  assert.equal(f.store.scaleStatus, 'saved')
  assert.equal(f.starts, 0)
  save.reject(Error('Retired document'))
  await pending
  assert.equal(f.store.savingScale, false)
  assert.equal(f.store.scaleStatus, 'failed')
  assert.equal(f.starts, 0)
})
