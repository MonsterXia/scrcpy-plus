// SPDX-License-Identifier: MIT

const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { test } = require('node:test')
const { setTimeout: delay } = require('node:timers/promises')
const load = require('./helpers/load-ios.cjs')

const entry = path.resolve(__dirname, '../src/main/lib/store.ts')

function openProfile(profile) {
  return load(entry, {
    'share/main/lib/util': { getUserDataPath: suffix => path.join(profile, suffix) },
  })
}

function profiles(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'scrcpy-profile-stores-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  return root
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'))
}

async function eventually(check) {
  const deadline = performance.now() + 5000
  for (;;) {
    try {
      return check()
    } catch (error) {
      if (performance.now() >= deadline) throw error
      await delay(25)
    }
  }
}

function readInFreshProcess(profile) {
  return JSON.parse(execFileSync(process.execPath, ['-e', `
    const path = require('node:path')
    const load = require(process.argv[1])
    const profile = process.argv[3]
    const stores = load(process.argv[2], {
      'share/main/lib/util': { getUserDataPath: suffix => path.join(profile, suffix) },
    })
    process.stdout.write(JSON.stringify([
      stores.getMainStore().get('panel'),
      stores.getScreencastStore().get('scale'),
      stores.getSettingsStore().get('language'),
    ]))
  `, require.resolve('./helpers/load-ios.cjs'), entry, profile], { encoding: 'utf8' }))
}

test('import creates an empty data directory and accessors preserve store identity', async t => {
  const profile = profiles(t)
  const data = path.join(profile, 'data')
  const stores = openProfile(profile)
  await eventually(() => assert.deepEqual(fs.readdirSync(data), []))

  const main = stores.getMainStore()
  const keys = []
  main.each((_, key) => keys.push(key))
  assert.deepEqual(keys, [])

  fs.writeFileSync(path.join(data, 'settings.json'), '{"theme":"dark"}')
  const settings = stores.getSettingsStore()
  assert.deepEqual(structuredClone(settings.get([
    'language', 'theme', 'hdcPath', 'killHdcWhenExit', 'betaUpdate',
  ])), { language: 'system', theme: 'dark', hdcPath: '', killHdcWhenExit: false, betaUpdate: false })

  const screencast = stores.getScreencastStore()
  assert.equal(screencast.get('scale'), 1)
  assert.equal(screencast.get('alwaysOnTop'), false)
  assert.strictEqual(stores.getMainStore(), main)
  assert.strictEqual(stores.getScreencastStore(), screencast)
  assert.strictEqual(stores.getSettingsStore(), settings)
  assert.notStrictEqual(main, screencast)
  assert.deepEqual(fs.readdirSync(data), ['settings.json'])
})

test('device playback is private to its own store across restarts and generic main-store writes', t => {
  const profile = profiles(t)
  const stores = openProfile(profile), main = stores.getMainStore()
  const broadcasts = [], id = 'android/android:fixture'
  main.on('change', key => broadcasts.push(key))
  const saved = { muted: true, volume: 21 }
  stores.getAndroidPlaybackStore().set(id, saved)
  assert.equal(main.get(id), undefined)
  assert.deepEqual(broadcasts, [])
  main.set(id, { muted: false, volume: 100 })
  assert.deepEqual(broadcasts, [id])
  assert.deepEqual(structuredClone(openProfile(profile).getAndroidPlaybackStore().get(id)), saved)
})

test('legacy files retain stored values and unknown keys through normal persistence', async t => {
  const profile = profiles(t)
  const data = path.join(profile, 'data')
  const files = {
    'main.json': '{ "panel": "overview", "unknown": 7 }\n',
    'screencast.json': '{ "scale": 0.5, "unknown": 8 }\n',
    'settings.json': '{ "language": "zh-CN", "unknown": 9 }\n',
  }
  fs.mkdirSync(data)
  for (const [name, raw] of Object.entries(files)) fs.writeFileSync(path.join(data, name), raw)

  const { getMainStore, getScreencastStore, getSettingsStore } = openProfile(profile)
  assert.equal(getMainStore().get('panel'), 'overview')
  assert.equal(getMainStore().get('unknown'), 7)
  assert.equal(getScreencastStore().get('scale'), 0.5)
  assert.equal(getScreencastStore().get('alwaysOnTop'), false)
  assert.equal(getScreencastStore().get('unknown'), 8)
  assert.equal(getSettingsStore().get('language'), 'zh-CN')
  assert.equal(getSettingsStore().get('theme'), 'system')
  assert.equal(getSettingsStore().get('unknown'), 9)
  getScreencastStore().set('scale', 1)
  getMainStore().set('panel', 'files')
  assert.deepEqual(readJson(path.join(data, 'screencast.json')), { scale: 1, unknown: 8, alwaysOnTop: false })
  assert.deepEqual(readJson(path.join(data, 'main.json')), { panel: 'files', unknown: 7 })
  assert.equal(fs.readFileSync(path.join(data, 'settings.json'), 'utf8'), files['settings.json'])
})

test('settings emits only after persistence and workspace stores survive immediate exit', async t => {
  const root = profiles(t)
  const profile = path.join(root, 'first')
  fs.mkdirSync(profile)
  const data = path.join(profile, 'data')
  const settingsPath = path.join(data, 'settings.json')
  const { getMainStore, getScreencastStore, getSettingsStore } = openProfile(profile)
  await eventually(() => assert.ok(fs.statSync(data).isDirectory()))
  const settings = getSettingsStore()
  const events = []
  settings.on('change', (key, current, previous) => {
    assert.equal(readJson(settingsPath)[key], current)
    assert.equal(settings.get(key), current)
    events.push([key, current, previous])
  })

  fs.mkdirSync(settingsPath)
  assert.throws(() => settings.set('language', 'en-US'))
  assert.equal(settings.get('language'), 'system')
  assert.deepEqual(events, [])
  fs.rmdirSync(settingsPath)

  settings.set('language', 'en-US')
  assert.deepEqual(events, [['language', 'en-US', 'system']])
  assert.equal(readJson(settingsPath).language, 'en-US')

  const mainPath = path.join(data, 'main.json')
  const screencastPath = path.join(data, 'screencast.json')
  getMainStore().set('panel', 'overview')
  getScreencastStore().set('scale', 0.75)
  assert.deepEqual(readJson(mainPath), { panel: 'overview' })
  assert.deepEqual(readJson(screencastPath), { scale: 0.75, alwaysOnTop: false })

  const second = path.join(root, 'second')
  fs.mkdirSync(second)
  assert.deepEqual(readInFreshProcess(profile), ['overview', 0.75, 'en-US'])
  assert.deepEqual(readInFreshProcess(second), [null, 1, 'system'])
  assert.deepEqual(fs.readdirSync(path.join(second, 'data')), [])
  assert.deepEqual(fs.readdirSync(data).sort(), ['main.json', 'screencast.json', 'settings.json'])
})

test('malformed files fall back to defaults on read', async t => {
  const profile = profiles(t)
  const data = path.join(profile, 'data')
  fs.mkdirSync(data)
  for (const file of ['main', 'screencast', 'settings']) {
    fs.writeFileSync(path.join(data, file + '.json'), '{')
  }

  const { getMainStore, getScreencastStore, getSettingsStore } = openProfile(profile)
  assert.equal(getMainStore().get('panel'), undefined)
  assert.equal(getScreencastStore().get('scale'), 1)
  assert.equal(getSettingsStore().get('language'), 'system')
  getMainStore().set('panel', 'files')
  getScreencastStore().set('scale', 0.5)
  assert.deepEqual(readJson(path.join(data, 'main.json')), { panel: 'files' })
  assert.deepEqual(readJson(path.join(data, 'screencast.json')), { scale: 0.5, alwaysOnTop: false })
})

test('an occupied data path preserves the file and permits reads with defaults', t => {
  const profile = profiles(t)
  const data = path.join(profile, 'data')
  fs.writeFileSync(data, 'existing profile file')
  assert.deepEqual(readInFreshProcess(profile), [null, 1, 'system'])

  const settings = openProfile(profile).getSettingsStore()
  const events = []
  settings.on('change', (...args) => events.push(args))
  assert.throws(() => settings.set('theme', 'dark'))
  assert.equal(settings.get('theme'), 'system')
  assert.deepEqual(events, [])
  assert.equal(fs.readFileSync(data, 'utf8'), 'existing profile file')
})

function unreadableProfile(t, code) {
  const profile = profiles(t)
  const extra = require('fs-extra')
  const error = Object.assign(new Error('temporarily unreadable'), { code })
  let blocked = true
  const stores = load(entry, {
    'share/main/lib/util': { getUserDataPath: suffix => path.join(profile, suffix) },
    'fs-extra': {
      ...extra,
      readJsonSync(file) {
        if (blocked) throw error
        return extra.readJsonSync(file)
      },
    },
  })
  return { profile, stores, error, recover() { blocked = false } }
}

test('a profile read error blocks writes until the original document can be merged', t => {
  const { profile, stores, error, recover } = unreadableProfile(t, 'EACCES')
  const file = path.join(profile, 'data/settings.json')
  const original = { language: 'zh-CN', futureOption: { nested: [42] }, betaUpdate: true }
  fs.writeFileSync(file, JSON.stringify(original))
  const settings = stores.getSettingsStore()
  const events = []
  settings.on('change', (...args) => events.push(args))
  assert.equal(settings.get('language'), 'system')
  assert.throws(() => settings.set('language', 'en-US'), caught => caught === error)
  assert.deepEqual(events, [])
  assert.deepEqual(readJson(file), original)
  assert.deepEqual(fs.readdirSync(path.dirname(file)), ['settings.json'])

  recover()
  settings.set('language', 'en-US')
  assert.deepEqual(events, [['language', 'en-US', 'zh-CN']])
  assert.equal(settings.get('betaUpdate'), true)
  assert.deepEqual(readJson(file), { ...original, language: 'en-US', theme: 'system', hdcPath: '', killHdcWhenExit: false })
  assert.deepEqual(structuredClone(openProfile(profile).getSettingsStore().get('futureOption')), original.futureOption)
})

test('reads and iteration recover on the same store after a temporary I/O error', t => {
  const { profile, stores, recover } = unreadableProfile(t, 'EIO')
  fs.writeFileSync(path.join(profile, 'data/main.json'), '{"panel":"files"}')
  fs.writeFileSync(path.join(profile, 'data/screencast.json'), '{"scale":0.5}')
  const main = stores.getMainStore()
  const screencast = stores.getScreencastStore()
  assert.equal(main.get('panel'), undefined)
  assert.equal(screencast.get('scale'), 1)
  recover()
  const values = []
  main.each((value, key) => values.push([key, value]))
  assert.deepEqual(values, [['panel', 'files']])
  assert.deepEqual(structuredClone(screencast.get(['scale', 'alwaysOnTop'])), { scale: 0.5, alwaysOnTop: false })
})

test('temporary directory permission failures allow startup and retry on write', t => {
  const profile = profiles(t)
  const util = { getUserDataPath: suffix => path.join(profile, suffix) }
  const mocks = {
    'share/main/lib/util': util, './util': util,
    'node:fs': { mkdirSync() { throw Object.assign(new Error('denied'), { code: 'EACCES' }) } },
  }
  const settings = load(entry, mocks).getSettingsStore()
  const windows = load(path.resolve(__dirname, '../src/share/main/lib/store.ts'), mocks).getWindowStore()
  assert.equal(settings.get('theme'), 'system')
  assert.equal(windows.get('main'), undefined)
  settings.set('theme', 'dark')
  windows.set('main', { maximized: true })
  assert.equal(readJson(path.join(profile, 'data/settings.json')).theme, 'dark')
  assert.equal(readJson(path.join(profile, 'data/window.json')).main.maximized, true)
})
