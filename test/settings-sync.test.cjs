const { test } = require('node:test')
const assert = require('node:assert/strict')
const { autorun } = require('mobx')
const { setup, load } = require('./helpers/workspace-renderer.cjs')
setup()
function fixture() {
  const reads = [],
    writes = [],
    listeners = {}
  const main = {
    on: (name, fn) => {
      listeners[name] = fn
      return () => {}
    },
    getSettingsStore: (key) =>
      new Promise((resolve, reject) =>
        reads.push({
          key,
          resolve,
          reject,
          subscribed: typeof listeners.changeSettingsStore === 'function',
        }),
      ),
    setSettingsStore: (key, value) =>
      new Promise((resolve, reject) =>
        writes.push({ key, value, resolve, reject }),
      ),
  }
  const Settings = load(
    'src/renderer/main/store/settings.ts',
    {
      'share/common/i18n': {
        resolveLocale: (value) =>
          ['en-US', 'zh-CN'].includes(value) ? value : undefined,
      },
    },
    { main },
  ).Settings
  return { settings: new Settings(), reads, writes, listeners }
}
test('settings receives external Beta changes and ignores an older initialization reply', async () => {
  const f = fixture()
  assert.equal(typeof f.listeners.changeSettingsStore, 'function')
  f.listeners.changeSettingsStore('betaUpdate', true)
  for (let i = 0; i < 6; i++) {
    const r = f.reads[i]
    if (r) {
      r.resolve(r.key === 'betaUpdate' ? false : undefined)
      await Promise.resolve()
      await Promise.resolve()
    }
  }
  assert.equal(f.settings.betaUpdate, true)
})
test('settings only publishes successful saves and newer external state wins', async () => {
  const f = fixture()
  const task = f.settings.set('theme', 'dark')
  f.writes[0].reject(new Error('disk'))
  await assert.rejects(task, /disk/)
  assert.equal(f.settings.theme, 'light')
  const save = f.settings.set('betaUpdate', true)
  f.listeners.changeSettingsStore('betaUpdate', false)
  f.writes[1].resolve()
  await save
  assert.equal(f.settings.betaUpdate, false)
})

test('settings can retry an initial read failure while newer writes protect only their own key', async (t) => {
  const { settings, reads, writes } = fixture()
  const preferenceKeys = [
    'language',
    'theme',
    'hdcPath',
    'killHdcWhenExit',
    'betaUpdate',
  ]
  assert.deepEqual(reads.map(({ key }) => key), preferenceKeys)
  assert.ok(reads.every(({ subscribed }) => subscribed))
  assert.deepEqual(
    preferenceKeys.map((key) => settings[key]),
    ['system', 'light', '', false, false],
  )
  const themes = []
  const stop = autorun(() => themes.push(settings.theme))
  t.after(stop)

  for (const read of reads) {
    if (read.key === 'theme') read.reject(new Error('unavailable'))
    else read.resolve(undefined)
  }
  await Promise.resolve()
  assert.equal(reads.length, 5)
  assert.equal(settings.theme, 'light')

  const retry = settings.init()
  const retryReads = reads.slice(5)
  assert.deepEqual(retryReads.map(({ key }) => key), preferenceKeys)
  const older = settings.set('theme', 'dark')
  const newer = settings.set('theme', 'system')
  assert.equal(settings.theme, 'light')
  writes[1].resolve()
  await newer
  writes[0].resolve()
  await older

  const diskValues = { theme: 'dark', hdcPath: '/retry/hdc' }
  for (const read of retryReads) read.resolve(diskValues[read.key])
  await retry
  assert.equal(settings.hdcPath, '/retry/hdc')
  assert.equal(settings.theme, 'system')
  assert.deepEqual(themes, ['light', 'system'])
})
test('main window forwards settings changes once and retains existing invoke handlers', () => {
  const handlers = new Map(),
    listeners = [],
    sent = [],
    writes = []
  const settings = {
    get: (key) => key === 'betaUpdate',
    set: (...args) => writes.push(args),
    on: (name, fn) => listeners.push(fn),
  }
  const api = load('src/main/window/main.ts', {
    electron: {
      app: { on() {}, quit() {} },
      session: { defaultSession: { webRequest: { onBeforeSendHeaders() {} } } },
    },
    '../lib/store': {
      getMainStore: () => ({ on() {}, get() {}, set() {} }),
      getSettingsStore: () => settings,
    },
    'share/main/lib/util': {
      handleEvent: (name, fn) => handlers.set(name, fn),
    },
    'share/main/lib/window': {
      create: () => ({ on() {}, focus() {}, isDestroyed: () => false, isMinimized: () => false, isVisible: () => true }),
      loadPage() {},
      sendAll: (...args) => sent.push(args),
    },
    '../lib/devices': { startSelected() {}, mirrorSessions: { list: () => [] } },
    './screencast': { showWin() {}, closeWin() {} },
    'share/common/log': () => ({ info() {} }),
  }, { process: { platform: process.platform } })
  api.showWin()
  api.showWin()
  assert.equal(listeners.length, 1)
  listeners[0]('betaUpdate', true)
  assert.deepEqual(sent, [['changeSettingsStore', 'betaUpdate', true]])
  assert.equal(handlers.get('getSettingsStore')('betaUpdate'), true)
  handlers.get('setSettingsStore')('theme', 'dark')
  assert.deepEqual(writes, [['theme', 'dark']])
})

test('newer settings reads take precedence over older overlapping reads', async () => {
  const { settings, reads } = fixture()
  const older = settings.init()
  const newer = settings.init()
  for (const read of reads.slice(10)) read.resolve(read.key === 'theme' ? 'system' : undefined)
  await newer
  for (const read of reads.slice(5, 10)) read.resolve(read.key === 'theme' ? 'dark' : undefined)
  await older
  assert.equal(settings.theme, 'system')
})

test('a settings snapshot taken during a save cannot restore the old value after acknowledgement', async () => {
  const { settings, reads, writes } = fixture()
  const save = settings.set('theme', 'dark')
  const pendingRead = settings.init()
  writes[0].resolve()
  await save
  for (const read of reads.slice(5)) read.resolve(read.key === 'theme' ? 'light' : undefined)
  await pendingRead
  assert.equal(settings.theme, 'dark')
})
