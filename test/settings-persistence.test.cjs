// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { before, after, test } = require('node:test')
const { buildSync } = require('esbuild')
const { execFileSync } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const moduleRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'scrcpy-store-module-'))
const modulePath = path.join(moduleRoot, 'store.cjs')
after(() => fs.rmSync(moduleRoot, { recursive: true, force: true }))
let Store
before(() => {
  buildSync({ entryPoints: ['src/main/lib/JsonFileStore.ts'], bundle: true, platform: 'node', format: 'cjs', outfile: modulePath })
  Store = require(modulePath).default
})

function profile(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'scrcpy-settings-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const file = path.join(root, 'data/settings.json')
  return { file, read: () => JSON.parse(fs.readFileSync(file, 'utf8')) }
}

test('language survives immediate process exit and preserves other settings and defaults', t => {
  const { file, read } = profile(t)
  fs.mkdirSync(path.dirname(file))
  fs.writeFileSync(file, JSON.stringify({ language: 'en-US', hdcPath: '/fixture/hdc', betaUpdate: true, futureOption: { custom: 42 } }))
  execFileSync(process.execPath, ['-e', `
    const Store = require(process.argv[1]).default
    const store = new Store(process.argv[2], { language: 'system', theme: 'system' })
    store.set('language', 'zh-CN')
    process.exit(0)
  `, modulePath, file])
  assert.deepEqual(read(), { language: 'zh-CN', hdcPath: '/fixture/hdc', betaUpdate: true, futureOption: { custom: 42 }, theme: 'system' })
  const reloaded = new Store(file, { language: 'system' })
  assert.equal(reloaded.get('language'), 'zh-CN')
  const events = []
  reloaded.on('change', (key, value, previous) => {
    assert.equal(read()[key], value)
    assert.equal(reloaded.get(key), value)
    events.push([key, value, previous])
  })
  reloaded.set('language', 'en-US')
  assert.deepEqual(events, [['language', 'en-US', 'zh-CN']])
  assert.deepEqual(fs.readdirSync(path.dirname(file)), ['settings.json'])
  fs.writeFileSync(file, '{broken')
  assert.equal(new Store(file, { language: 'system' }).get('language'), 'system')
})

test('defaults, writes, reads, iteration and change listeners cannot mutate committed objects', t => {
  const { file, read } = profile(t)
  const initial = { names: ['default'] }
  const store = new Store(file, { groups: initial })
  initial.names.push('outside')
  assert.deepEqual(store.get('groups'), { names: ['default'] })

  const changes = []
  store.on('change', (key, value, previous) => {
    if (key !== 'groups') return
    value.names.push('listener')
    previous.names.push('listener')
  })
  store.on('change', (key, value, previous) => {
    if (key !== 'groups') return
    assert.deepEqual(read().groups, value)
    assert.deepEqual(store.get(key), value)
    changes.push([value, previous])
  })
  const input = { names: ['saved'] }
  store.set('groups', input)
  assert.deepEqual(changes, [[{ names: ['saved'] }, { names: ['default'] }]])
  input.names.push('writer')
  store.get('groups').names.push('reader')
  store.getForUpdate('groups').names.push('editor')
  const selected = store.get(['groups', 'missing'])
  assert.deepEqual(selected, { groups: { names: ['saved'] }, missing: undefined })
  selected.groups.names.push('selection')
  store.each((value, key) => {
    assert.equal(key, 'groups')
    value.names.push('iteration')
  })
  changes[0][0].names.push('later')
  assert.deepEqual(store.get('groups'), { names: ['saved'] })
  store.set('theme', 'dark')
  assert.deepEqual(read(), { groups: { names: ['saved'] }, theme: 'dark' })
  assert.deepEqual(new Store(file).get('groups'), { names: ['saved'] })
})

test('failed serialization or replacement leaves the last snapshot and notifications intact', t => {
  const { file, read } = profile(t)
  const store = new Store(file)
  store.set('mcp', { tools: ['saved'] })
  const events = []
  store.on('change', (...args) => events.push(args))
  const next = store.get('mcp')
  next.tools.push('unsaved')
  const circular = {}
  circular.self = circular
  assert.throws(() => store.set('mcp', circular))
  assert.throws(() => store.set('mcp', undefined))
  assert.deepEqual(read(), { mcp: { tools: ['saved'] } })

  const original = file + '.original'
  fs.renameSync(file, original)
  fs.mkdirSync(file)
  assert.throws(() => store.set('mcp', next))
  assert.deepEqual(fs.readdirSync(path.dirname(file)).sort(), ['settings.json', 'settings.json.original'])
  assert.deepEqual(store.get('mcp'), { tools: ['saved'] })
  assert.deepEqual(events, [])
  fs.rmdirSync(file)
  fs.renameSync(original, file)
  store.set('language', 'zh-CN')
  assert.deepEqual(events, [['language', 'zh-CN', undefined]])
  assert.deepEqual(read(), { mcp: { tools: ['saved'] }, language: 'zh-CN' })
})

test('profile storage has no public mutation or notification bypasses', t => {
  const { file } = profile(t)
  const store = new Store(file)
  for (const name of ['remove', 'clear', 'save', 'emit', '_data']) {
    assert.equal(name in store, false, name)
  }
})

test('legacy JSON keys remain own properties and notifications match the reloaded value', t => {
  const { file, read } = profile(t)
  fs.mkdirSync(path.dirname(file))
  fs.writeFileSync(file, '\uFEFF{"__proto__":{"future":true},"constructor":42}')
  const store = new Store(file)
  assert.deepEqual(store.get(['__proto__', 'constructor']), { ['__proto__']: { future: true }, constructor: 42 })
  assert.equal(store.get('toString'), undefined)
  const changes = []
  store.on('change', (...args) => changes.push(args))
  store.set('options', { name: 'saved', optional: undefined })
  assert.deepEqual(changes, [['options', { name: 'saved' }, undefined]])
  assert.deepEqual(read(), { ['__proto__']: { future: true }, constructor: 42, options: { name: 'saved' } })
  assert.deepEqual(store.get('options'), new Store(file).get('options'))
})
