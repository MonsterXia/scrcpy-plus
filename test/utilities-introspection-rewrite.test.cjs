// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { test } = require('node:test')
const vm = require('node:vm')
const { buildSync } = require('esbuild')

const output = path.resolve(process.env.UTILITIES_TEST_PACKAGE || path.join(__dirname, '../vendor/packages/utilities'))
const load = name => require(path.join(output, name + '.js'))

function browserModules(window = {}) {
  const logs = []
  const context = vm.createContext({
    window,
    document: { nodeType: 9 },
    console: { log: (...args) => logs.push(args), warn: (...args) => logs.push(args) },
  })
  const cache = new Map()
  function importModule(name) {
    if (cache.has(name)) return cache.get(name).exports
    const module = { exports: {} }
    cache.set(name, module)
    const filename = path.join(output, name + '.js')
    const source = fs.readFileSync(filename, 'utf8')
    const run = vm.compileFunction(source, ['module', 'exports', 'require'], { filename, parsingContext: context })
    run(module, module.exports, dependency => {
      assert.match(dependency, /^\.\/[\w$]+$/)
      return importModule(dependency.slice(2))
    })
    return module.exports
  }
  return { load: importModule, logs, run: source => vm.runInContext(source, context) }
}

test('bind fixes the receiver and prepends arguments even when used with new', () => {
  const receiver = {}
  function record(...args) {
    this.args = args
  }
  const bind = load('bind')
  const bound = bind(record, receiver, 1)
  bound.call({}, 2, 3)
  assert.deepEqual(receiver.args, [1, 2, 3])
  const instance = new bound(4)
  assert.deepEqual(receiver.args, [1, 4])
  assert.equal(instance instanceof record, false)
  assert.equal(bind.length, 0)
  assert.equal(bound.length, 0)
})

test('debug decorates terminal logs and skips disabled calls', t => {
  const debug = load('debug')
  const log = t.mock.method(console, 'log', () => {})
  const first = debug('first')
  const second = debug('second')
  first.color = 'red'
  second.color = 'blue'
  first('item %s', 'one')
  second('ready')
  first.enabled = false
  first('hidden')
  assert.equal(log.mock.calls.length, 2)
  assert.deepEqual(log.mock.calls[0].arguments, ['\x1b[31mfirst\x1b[39m: item one\x1b[31m +0ms\x1b[39m'])
  assert.deepEqual(log.mock.calls[1].arguments, ['\x1b[34msecond\x1b[39m: ready\x1b[34m +0ms\x1b[39m'])
})

test('debug preserves browser palette, CSS arguments and elapsed active time', () => {
  const browser = browserModules()
  browser.run('var clock = 1000; Date = function () { this.getTime = function () { return clock; }; }; Date.now = function () { return clock; };')
  const debug = browser.load('debug')
  const log = debug('test')
  assert.equal(log.color, '#9933FF')
  log('start')
  browser.run('clock = 1300')
  log.enabled = false
  log('hidden')
  browser.run('clock = 2500')
  log.enabled = true
  log('value %d', 2)
  assert.deepEqual(browser.logs, [
    ['%ctest %cstart %c+0ms', 'color:#9933FF', 'color:inherit', 'color:#9933FF'],
    ['%ctest %cvalue 2 %c+1.5s', 'color:#9933FF', 'color:inherit', 'color:#9933FF'],
  ])
})

test('define registers factories lazily for use and supports both overloads', () => {
  const define = load('define')
  const use = load('use')
  let calls = 0
  define('wave29Seed', () => ({ count: ++calls }))
  define('wave29Consumer', ['wave29Seed'], ({ count }) => ({ count: count + 1 }))
  assert.equal(calls, 0)
  for (let attempt = 0; attempt < 2; attempt++) {
    use(['wave29Consumer'], result => assert.deepEqual(result, { count: 2 }))
  }
  assert.equal(calls, 1)
})

test('defineProp returns the receiver and recognizes literal keys and nested paths', () => {
  const defineProp = load('defineProp')
  const obj = { 'a.b': 1 }
  assert.equal(defineProp(obj, 'a.b', { value: 2 }), obj)
  assert.equal(defineProp(obj, {
    'group[0].leaf': { get() { return this.extra } },
    'group[0].extra': { value: 4 },
  }), obj)
  assert.equal(obj['a.b'], 2)
  assert.equal(obj.group[0].leaf, 4)
  assert.deepEqual(Object.keys(obj.group[0]), [])
  assert.equal(defineProp(obj), obj)
})

test('deprecate uses the native Node entry and warns once in the browser', () => {
  assert.equal(load('deprecate'), require('node:util').deprecate)
  const browser = browserModules()
  function original(value) {
    return this.base + value
  }
  original.label = 'sample'
  const wrapped = browser.load('deprecate')(original, 'sample warning')
  assert.equal(wrapped.call({ base: 3 }, 4), 7)
  assert.equal(wrapped.call({ base: 6 }, 2), 8)
  assert.deepEqual(browser.logs, [['sample warning']])
  assert.equal(wrapped.prototype, original.prototype)
  assert.equal(wrapped.label, 'sample')
})

test('deprecate returns the original function when browser storage opts out', () => {
  const browser = browserModules({ localStorage: { getItem: key => key === 'noDeprecation' ? '1' : null } })
  const original = () => 42
  assert.equal(browser.load('deprecate')(original, 'unused'), original)
  assert.deepEqual(browser.logs, [])
})

test('deprecate resolves the native function in a Node bundle and runs in a browser bundle', () => {
  const entryPoints = [path.join(output, 'deprecate.js')]
  const bundle = options => buildSync({
    entryPoints, bundle: true, write: false, logLevel: 'silent', ...options,
  }).outputFiles[0].text
  const module = { exports: {} }
  vm.compileFunction(bundle({ platform: 'node', format: 'cjs' }), ['module', 'require'])(
    module, require,
  )
  assert.equal(module.exports, require('node:util').deprecate)

  const calls = []
  const context = vm.createContext({
    window: {},
    document: { nodeType: 9 },
    console: { warn: message => calls.push(message) },
  })
  vm.runInContext(bundle({ platform: 'browser', format: 'iife', globalName: 'deprecate' }), context)
  const wrapped = context.deprecate(() => 5, 'bundled warning')
  assert.equal(wrapped(), 5)
  assert.deepEqual(calls, ['bundled warning'])
})

test('detectMocha checks each hook against the current host', () => {
  const hook = () => {}
  const window = { afterEach: hook, after: hook, beforeEach: hook, before: hook, describe: hook }
  const detectMocha = browserModules(window).load('detectMocha')
  assert.equal(detectMocha(), false)
  window.it = hook
  assert.equal(detectMocha(), true)
  window.afterEach = true
  assert.equal(detectMocha(), false)
})

test('evalJs preserves expression, statement and receiver semantics with synthetic values', () => {
  const evalJs = load('evalJs')
  const receiver = { total: 3 }
  assert.deepEqual(evalJs('({ total: this.total + 2 })', receiver), { total: 5 })
  assert.equal(evalJs('this.total += 4;', receiver), 7)
  assert.equal(evalJs('var amount = 2; this.total += amount;', receiver), undefined)
  assert.equal(receiver.total, 9)
  assert.equal(evalJs('this.attempts++ === 0 ? this.fail() : this.total', {
    attempts: 0,
    total: 12,
    fail() { throw new Error('synthetic retry') },
  }), 12)
  assert.throws(() => evalJs('return (', receiver), SyntaxError)
  const browser = browserModules({ value: 6 })
  assert.equal(browser.load('evalJs')('this.value * 2'), 12)
})

test('extractBlockCmts preserves line cleanup, order and unmatched tails', () => {
  const extract = load('extractBlockCmts')
  assert.deepEqual(extract('x/** first\r\n ** second\r\n */y/* next *//*'), ['first\n second', 'next'])
  assert.deepEqual(extract('nothing to extract'), [])
})

test('fnArgs preserves union, optional and variadic validation including the legacy type-list mutation', () => {
  const fnArgs = load('fnArgs')
  const types = ['NUMBER|string', '?Object', '...boolean']
  assert.equal(fnArgs(types, [1, () => {}, true, false]), undefined)
  assert.deepEqual(types, [['NUMBER', 'string'], ['Object'], ['boolean']])
  assert.throws(() => fnArgs(['number', '?null'], []), { message: 'Expected at least 1 args but got 0' })
  assert.throws(() => fnArgs(['number'], [1, 2]), { message: 'Expected at most 1 args but got 2' })
  assert.throws(() => fnArgs(['number', '...boolean'], [1, true, 0]), {
    name: 'TypeError', message: 'Argument 2 should be type boolean',
  })
})

test('fnParams tokenizes source strings and function objects in the legacy forms', () => {
  const fnParams = load('fnParams')
  assert.deepEqual(fnParams('function (first, /* synthetic */ second) {}'), ['first', 'second'])
  assert.deepEqual(fnParams(' name => name '), ['name'])
  assert.deepEqual(fnParams(async (first, ...rest) => [first, rest]), ['first', '...rest'])
  assert.deepEqual(fnParams('function demo(a = 1, { b }) {}'), ['a', '=', '1', '{', 'b', '}'])
})

test('golangify keeps the receiver, argument list, rejected value and synchronous throw', async () => {
  const golangify = load('golangify')
  const wrapped = golangify(function (a, b) { return Promise.resolve(this.base + a + b) })
  assert.deepEqual(await wrapped.call({ base: 4 }, 2, 3), [9, null])
  const rejection = { code: 'fixture' }
  assert.deepEqual(await golangify(Promise.reject(rejection)), [undefined, rejection])
  const thrown = new Error('synchronous fixture')
  assert.throws(() => golangify(() => { throw thrown })(), error => error === thrown)
})

test('stackTrace returns the caller frame and restores the V8 formatter', () => {
  const stackTrace = load('stackTrace')
  const previous = Object.getOwnPropertyDescriptor(Error, 'prepareStackTrace')
  const formatter = () => 'custom'
  try {
    Error.prepareStackTrace = formatter
    function sampleCaller() { return stackTrace() }
    const frames = sampleCaller()
    assert.equal(frames[0].getFunctionName(), 'sampleCaller')
    assert.equal(Error.prepareStackTrace, formatter)
  } finally {
    if (previous) Object.defineProperty(Error, 'prepareStackTrace', previous)
    else delete Error.prepareStackTrace
  }
})

test('stringifyAll assigns stable graph IDs and reads inherited data with the instance receiver', () => {
  const stringifyAll = load('stringifyAll')
  const shared = Object.create(null)
  const proto = { get inherited() { return this.label } }
  const sample = Object.assign(Object.create(proto), { label: 'sample', first: shared, second: shared })
  sample.self = sample
  const options = { accessGetter: true, ignore: [Object.prototype] }
  const encoded = stringifyAll(sample, options)
  const identified = JSON.parse(encoded)
  assert.deepEqual(identified, {
    id: 1, type: 'Object',
    enumerable: {
      label: 'sample', first: { id: 2, type: 'Object' },
      second: { reference: 2, type: 'Object' }, self: { reference: 1, type: 'Object' },
    },
    proto: { id: 3, type: 'Object', enumerable: { inherited: 'sample' } },
  })
  const parsed = stringifyAll.parse(encoded)
  assert.equal(parsed.first, parsed.second)
  assert.equal(parsed.self, parsed)
  assert.equal(parsed.inherited, 'sample')
})

test('stringifyAll marks skipped getters, summarizes getter failures, and links hidden references', () => {
  const stringifyAll = load('stringifyAll')
  const sample = Object.create(null)
  const shared = Object.create(null)
  let reads = 0
  sample.visible = shared
  Object.defineProperties(sample, {
    hidden: { value: shared },
    computed: { enumerable: true, get() { reads++; throw new Error('sample failure') } },
  })
  const options = { unenumerable: true, ignore: [Function.prototype] }
  const encoded = stringifyAll(sample, options)
  assert.equal(reads, 0)
  const wire = JSON.parse(encoded)
  assert.equal(wire.enumerable.computed, '(...)')
  assert.equal(wire.enumerable['get computed'].type, 'Function')
  assert.equal(wire.unenumerable.hidden.reference, wire.enumerable.visible.id)
  const parsed = stringifyAll.parse(encoded)
  assert.equal(parsed.hidden, parsed.visible)
  assert.equal(Object.getOwnPropertyDescriptor(parsed, 'hidden').enumerable, false)
  assert.equal(JSON.parse(stringifyAll(sample, { ...options, accessGetter: true })).enumerable.computed, 'sample failure')
  assert.equal(reads, 1)
})

test('stringifyAll restores tagged placeholders in Node and in the Mini Program branch', () => {
  const encoded = JSON.stringify({ id: 1, type: 'Sample', enumerable: { label: 'fixture' } })
  const output = load('stringifyAll').parse(encoded)
  assert.equal(output.label, 'fixture')
  assert.equal(output.constructor.length, 1)

  const browser = browserModules()
  browser.run('var wx = { openLocation: function () {} }; Object.create = undefined')
  const placeholder = browser.load('stringifyAll').parse(encoded)
  assert.equal(placeholder.label, 'fixture')
  assert.equal(placeholder.constructor.length, 0)
})

test('stringifyAll uses the same timeout budget for nested values', () => {
  const browser = browserModules()
  browser.run('var clock = 1000; Date = function () { this.getTime = function () { return clock; }; }; Date.now = function () { return clock; };')
  const sample = browser.run(`({
    get first() { clock = 1010; return {}; },
    second: {},
    count: 3,
  })`)
  const result = JSON.parse(browser.load('stringifyAll')(sample, { timeout: 5, accessGetter: true }))
  assert.deepEqual(result.enumerable, { first: 'Timeout', 'get first': 'Timeout', second: 'Timeout', count: 3 })
})

test('toSrc bypasses a function override and falls back on coercion for other values', () => {
  const toSrc = load('toSrc')
  function sample() {}
  sample.toString = () => 'overridden'
  assert.equal(toSrc(sample), 'function sample() {}')
  assert.equal(toSrc({ valueOf: () => 'fixture' }), 'fixture')
  assert.equal(toSrc(Object.create(null)), '')
  assert.equal(toSrc(null), '')
})
