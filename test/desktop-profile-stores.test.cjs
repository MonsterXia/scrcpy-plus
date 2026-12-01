// SPDX-License-Identifier: MIT

const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { test } = require('node:test')
const { setTimeout: delay } = require('node:timers/promises')
const FileStore = require('licia/FileStore')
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
  assert.ok(main instanceof FileStore)
  const keys = []
  main.each((_, key) => keys.push(key))
  assert.deepEqual(keys, [])

  fs.writeFileSync(path.join(data, 'settings.json'), '{"theme":"dark"}')
  const settings = stores.getSettingsStore()
  assert.deepEqual(settings.get([
    'language', 'theme', 'hdcPath', 'killHdcWhenExit', 'betaUpdate',
  ]), { language: 'system', theme: 'dark', hdcPath: '', killHdcWhenExit: false, betaUpdate: false })

  const screencast = stores.getScreencastStore()
  assert.ok(screencast instanceof FileStore)
  assert.equal(screencast.get('scale'), 1)
  assert.equal(screencast.get('alwaysOnTop'), false)
  assert.strictEqual(stores.getMainStore(), main)
  assert.strictEqual(stores.getScreencastStore(), screencast)
  assert.strictEqual(stores.getSettingsStore(), settings)
  assert.notStrictEqual(main, screencast)
  await eventually(() => assert.deepEqual(readJson(path.join(data, 'screencast.json')), {
    scale: 1, alwaysOnTop: false,
  }))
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
  await eventually(() => {
    assert.deepEqual(readJson(path.join(data, 'screencast.json')), { scale: 0.5, unknown: 8, alwaysOnTop: false })
    assert.deepEqual(readJson(path.join(data, 'main.json')), { panel: 'overview', unknown: 7 })
  })
  assert.equal(fs.readFileSync(path.join(data, 'settings.json'), 'utf8'), files['settings.json'])
})

test('settings emits only after persistence and window stores write on their normal debounce', async t => {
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
  assert.equal(fs.existsSync(mainPath), false)
  assert.equal(fs.existsSync(screencastPath), false)
  await eventually(() => {
    assert.deepEqual(readJson(mainPath), { panel: 'overview' })
    assert.deepEqual(readJson(screencastPath), { scale: 0.75, alwaysOnTop: false })
  })

  const second = path.join(root, 'second')
  fs.mkdirSync(second)
  assert.deepEqual(readInFreshProcess(profile), ['overview', 0.75, 'en-US'])
  assert.deepEqual(readInFreshProcess(second), [null, 1, 'system'])
  assert.deepEqual(readJson(path.join(second, 'data/screencast.json')), { scale: 1, alwaysOnTop: false })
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
  await eventually(() => {
    assert.equal(fs.existsSync(path.join(data, 'main.json')), false)
    assert.deepEqual(readJson(path.join(data, 'screencast.json')), { scale: 1, alwaysOnTop: false })
  })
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
