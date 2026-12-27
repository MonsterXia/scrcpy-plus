// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { test } = require('node:test')
const Class = require('@scrcpy-plus/utilities/Class')
const Emitter = require('@scrcpy-plus/utilities/Emitter')
const Enum = require('@scrcpy-plus/utilities/Enum')
const FileStore = require('@scrcpy-plus/utilities/FileStore')
const Logger = require('@scrcpy-plus/utilities/Logger')
const Store = require('@scrcpy-plus/utilities/Store')
const SingleEmitter = require('@scrcpy-plus/utilities/SingleEmitter')

test('the factory keeps callable constructors, initializers, prototype chains and extension hooks', () => {
  const first = { className: 'Écran', initialize: function ignored(a, b) { this.args = [a, b] } }
  const Parent = Class(first).methods({ size() { return this.args.length } }).statics({ marker: true })
  const Child = Parent.extend({ initialize: function Child(a, b) {
    this.callSuper(Parent, 'initialize', arguments)
    this.child = true
  } })
  const instance = new Child(7, 8)
  assert.equal(Object.hasOwn(first, 'className'), false)
  assert.equal(Parent.name, 'Écran')
  assert.equal(Parent.length, 0)
  assert.equal(instance.constructor, Child)
  assert.ok(instance instanceof Parent && instance instanceof Class.Base)
  assert.deepEqual(instance.args, [7, 8])
  assert.equal(instance.size(), 2)
  assert.equal(instance.toString(), 'Child')
  assert.equal(Child.marker, undefined)
  const owned = Object.create(Child.prototype)
  assert.equal(Child.call(owned, 3, 4), owned)
  assert.deepEqual(owned.args, [3, 4])
  const replacement = { result: 1 }
  const Custom = Class({ initialize() { return replacement } })
  assert.equal(new Custom(), replacement)
  assert.equal(Class({}).name, '')
  assert.equal(Class({ className: 'invalid-name' }).name, 'ctor')
  const Reset = Class({ initialize() {}, stale: true })
  assert.equal(Reset.inherits(Parent), undefined)
  assert.ok(new Reset() instanceof Reset)
  assert.equal(new Reset().stale, undefined)
})

test('Store persists its data reference, preserves event ordering, and uses replaceable save', () => {
  const state = { theme: 'system' }
  const events = []
  const Memory = Store.extend({ save(data) { events.push(['save', data, this]) } })
  const store = new Memory(state)
  assert.ok(store instanceof Store && store instanceof Emitter)
  assert.equal(events[0][1], state)
  store.on('change', (key, value, previous) => events.push(['change', key, value, previous]))
  store.set(Object.assign(Object.create({ inherited: true }), { theme: 'dark', count: 1 }))
  assert.deepEqual(events.slice(1, 3), [['change', 'theme', 'dark', 'system'], ['change', 'count', 1, undefined]])
  assert.deepEqual(store.get(['theme', 'count', 'missing']), { theme: 'dark', count: 1, missing: undefined })
  assert.equal(store.get('inherited'), undefined)
  store.remove(['theme', 'count'])
  assert.deepEqual(state, {})
  store.clear()
  assert.notEqual(events.at(-1)[1], state)
  assert.equal(events.at(-1)[2], store)
})

test('FileStore loads defaults, debounces writes through the current path and unlinks empty state', async t => {
  const fs = require('node:fs')
  const os = require('node:os')
  const path = require('node:path')
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'utilities-store-contract-'))
  const from = path.join(temporary, 'from.json')
  const to = path.join(temporary, 'to.json')
  t.after(() => { for (const name of [from, to]) if (fs.existsSync(name)) fs.unlinkSync(name); fs.rmdirSync(temporary) })
  fs.writeFileSync(from, '{"value":0,"extra":false}')
  const store = new FileStore(from, { value: 10, add: 'default' })
  assert.ok(store instanceof Store)
  assert.deepEqual(store.get(['value','extra','add']), { value: 0, extra: false, add: 'default' })
  store.set('value', 2)
  store.set('value', 3)
  store._path = to
  async function until(condition) {
    for (let i = 0; i < 100; i++) {
      if (condition()) return
      await new Promise(resolve => setTimeout(resolve, 20))
    }
    assert.fail('FileStore save did not finish')
  }
  await until(() => {
    try { return JSON.parse(fs.readFileSync(to,'utf8')).value === 3 } catch { return false }
  })
  assert.equal(fs.readFileSync(from,'utf8'), '{"value":0,"extra":false}')
  assert.deepEqual(JSON.parse(fs.readFileSync(to,'utf8')), { value: 3, extra: false, add: 'default' })
  store.clear()
  await until(() => !fs.existsSync(to))
})

test('Enum keeps zero values, aliases, its enumerable size and shared instance freezing', () => {
  const list = new Enum(['start', 'start', 'end'])
  assert.deepEqual(Object.keys(list), ['size','start','end'])
  assert.equal(list.size, 3)
  assert.equal(list.start, 1)
  assert.equal(list.end, 2)
  assert.equal(Object.isFrozen(list), true)
  const map = new Enum(Object.assign(Object.create({ inherited: 'ignore' }), { zero: 0, two: 2 }))
  assert.equal(map.size, 2)
  assert.equal(map.zero, 0)
  assert.equal(map.inherited, undefined)
})

test('Logger publishes all before filtering, clones event arrays, and applies the formatter', t => {
  const output = t.mock.method(console, 'log', () => {})
  const logger = new Logger('suite', Logger.level.INFO)
  assert.ok(logger instanceof Emitter)
  const phases = []
  logger.on('all', (category, args) => { phases.push(category); args.push('ignored') })
  logger.on('debug', args => { phases.push([...args]); args.push('ignored') })
  logger.formatter = function (category, args) { return [this.name, category, ...args] }
  assert.equal(logger.debug('quiet'), logger)
  assert.deepEqual(phases, ['debug'])
  assert.equal(output.mock.callCount(), 0)
  assert.equal(logger.setLevel('trace').getLevel(), Logger.level.INFO)
  logger.setLevel(Logger.level.TRACE)
  assert.equal(logger.debug('visible'), logger)
  assert.deepEqual(phases, ['debug','debug',['visible']])
  assert.deepEqual(output.mock.calls[0].arguments, ['suite','debug','visible'])
  assert.equal(output.mock.calls[0].this, console)
})

test('SingleEmitter snapshots listeners, supports self-removal and mixes into an existing host', () => {
  const host = { _listeners: [] }
  SingleEmitter.mixin(host)
  const events = []
  function first(value) {
    assert.equal(this, host)
    events.push(['first', value])
    host.rmListener(last)
  }
  function last(value) { events.push(['last', value]) }
  host.addListener(first)
  host.addListener(last)
  host.emit('now')
  host.emit('later')
  assert.deepEqual(events, [['first','now'],['last','now'],['first','later']])
  host.rmAllListeners()
  assert.equal(host._listeners.length, 0)
})

test('Class uses names as metadata and can initialize without dynamic code generation', () => {
  const { runInNewContext } = require('node:vm')
  const { buildSync } = require('esbuild')
  const { text } = buildSync({
    entryPoints: [require.resolve('@scrcpy-plus/utilities/Class')],
    bundle: true, platform: 'browser', format: 'iife', globalName: 'Class', write: false,
  }).outputFiles[0]
  const expression = `const Named = Class({ className: 'CspSafe', initialize(value) { this.value = value } });
    new Named(7).value === 7 && Named.name === 'CspSafe' && new Named(0) instanceof Class.Base;`
  assert.equal(runInNewContext(`${text}\n${expression}`, {}, { contextCodeGeneration: { strings: false } }), true)
})

test('Class keeps Unicode names without property escapes and trims surrounding source whitespace', () => {
  const { runInNewContext } = require('node:vm')
  const { buildSync } = require('esbuild')
  const { text } = buildSync({
    entryPoints: [require.resolve('@scrcpy-plus/utilities/Class')],
    bundle: true, platform: 'browser', format: 'iife', globalName: 'Class', write: false,
  }).outputFiles[0]
  const host = `var NativeRegExp = RegExp;
    RegExp = function (source, flags) {
      if (flags === 'u') throw new SyntaxError('Unicode property escapes unavailable');
      return new NativeRegExp(source, flags);
    };`
  const exercise = `['Écran', '  Panel  ', '𐐀Option', '名é', 'bad-name', '😀', 'class'].map(className => {
      const Constructor = Class({ className });
      return [Constructor.name, new Constructor().toString()].join(':');
    }).join('|');`
  assert.equal(runInNewContext(`${host}\n${text}\n${exercise}`, {}, { contextCodeGeneration: { strings: false } }),
    'Écran:Écran|Panel:Panel|𐐀Option:𐐀Option|名é:名é|ctor:ctor|ctor:ctor|ctor:ctor')
})
