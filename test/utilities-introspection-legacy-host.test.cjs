// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { isBuiltin } = require('node:module')
const path = require('node:path')
const { test } = require('node:test')
const vm = require('node:vm')

const packageDir = path.resolve(process.env.UTILITIES_TEST_PACKAGE || path.join(__dirname, '../vendor/packages/utilities'))
const entry = name => path.join(packageDir, name + '.js')

function legacyBrowser(missing) {
  const context = vm.createContext({ window: {}, document: { nodeType: 9 } }, {
    codeGeneration: { strings: false, wasm: false },
  })
  vm.runInContext(`Array.prototype.${missing} = undefined`, context)
  const modules = new Map()
  function load(name) {
    if (modules.has(name)) return modules.get(name).exports
    const module = { exports: {} }
    modules.set(name, module)
    const filename = entry(name)
    const run = vm.compileFunction(readFileSync(filename, 'utf8'), ['require', 'module', 'exports'], {
      filename, parsingContext: context,
    })
    run(specifier => {
      assert.match(specifier, /^\.\/[\w$]+$/)
      return load(specifier.slice(2))
    }, module, module.exports)
    return module.exports
  }
  return { load, window: context.window }
}

test('deprecate preserves Node util identity through Vite CommonJS on current and older hosts', async t => {
  const { build } = await import('vite')
  const [result] = await build({
    configFile: false,
    logLevel: 'silent',
    build: {
      write: false,
      minify: false,
      lib: { entry: entry('deprecate'), formats: ['cjs'], fileName: 'deprecate' },
      commonjsOptions: { include: [/node_modules/, /vendor[\\/]packages/] },
      rollupOptions: { external: isBuiltin },
    },
  })
  const code = result.output.find(item => item.type === 'chunk').code
  const native = require('node:util').deprecate
  const old = { [Symbol.toStringTag]: 'process' }
  const mainModule = {
    require(name) {
      assert.equal(this, mainModule)
      assert.equal(name, 'util')
      return { deprecate: native }
    },
  }
  for (const [name, host, allowEval] of [
    ['current built-in loader', process, false],
    ['older entry-module loader', { ...old, mainModule }, false],
    ['older enclosing CommonJS loader', old, true],
  ]) {
    await t.test(name, () => {
      const module = { exports: {} }
      vm.runInNewContext(code, { require, module, exports: module.exports, process: host }, {
        contextCodeGeneration: { strings: allowEval, wasm: false },
      })
      assert.equal(module.exports, native)
    })
  }
})

test('deprecate uses the local module loader on older direct CommonJS without eval', () => {
  const native = require('node:util').deprecate
  const owner = {
    exports: {},
    require(name) {
      assert.equal(this, owner)
      assert.equal(name, 'util')
      return { deprecate: native }
    },
  }
  const context = vm.createContext({ process: { [Symbol.toStringTag]: 'process' } }, {
    codeGeneration: { strings: false, wasm: false },
  })
  const run = vm.compileFunction(readFileSync(entry('deprecate'), 'utf8'), ['require', 'module', 'exports'], {
    parsingContext: context,
  })
  run(name => {
    if (name === './isNode') return true
    if (name === './root' || name === './memStorage') return {}
    assert.fail(`unexpected enclosing require(${name})`)
  }, owner, owner.exports)
  assert.equal(owner.exports, native)
})

test('detectMocha keeps hook order and short-circuits without Array#every', () => {
  const { load, window } = legacyBrowser('every')
  const calls = []
  const order = ['afterEach', 'after', 'beforeEach', 'before', 'describe', 'it']
  let missing = 'beforeEach'
  for (const hook of order) {
    Object.defineProperty(window, hook, {
      get() {
        calls.push(hook)
        return hook === missing ? undefined : () => {}
      },
    })
  }
  const detectMocha = load('detectMocha')
  assert.equal(detectMocha(), false)
  assert.deepEqual(calls.splice(0), order.slice(0, 3))
  missing = ''
  assert.equal(detectMocha(), true)
  assert.deepEqual(calls, order)
})

test('extractBlockCmts cleans both collection levels without Array#map', () => {
  const extract = legacyBrowser('map').load('extractBlockCmts')
  assert.deepEqual(Array.from(extract('x/** first\r\n ** second\r\n */y/* next *//*')), ['first\n second', 'next'])
  assert.deepEqual(Array.from(extract('without comments')), [])
})

test('fnArgs accepts unions and variadic values without Array#some', () => {
  const fnArgs = legacyBrowser('some').load('fnArgs')
  const rules = ['NUMBER|string', '?Object', '...boolean']
  assert.equal(fnArgs(rules, [1, () => {}, true, false]), undefined)
  assert.equal(JSON.stringify(rules), '[["NUMBER","string"],["Object"],["boolean"]]')
  assert.throws(() => fnArgs(['number', '...boolean'], [1, true, 0]), {
    name: 'TypeError', message: 'Argument 2 should be type boolean',
  })
})

test('stringifyAll exposes one named parameter', () => {
  assert.equal(require(entry('stringifyAll')).length, 1)
})

test('stringifyAll separates hidden from visible properties without Array#filter', () => {
  const stringifyAll = legacyBrowser('filter').load('stringifyAll')
  const value = Object.assign(Object.create(null), { visible: 1 })
  Object.defineProperty(value, 'hidden', { value: 2 })
  const encoded = stringifyAll(value, { unenumerable: true })
  assert.deepEqual(JSON.parse(encoded), {
    id: 1, type: 'Object', enumerable: { visible: 1 }, unenumerable: { hidden: 2 },
  })
  const restored = stringifyAll.parse(encoded)
  assert.equal(restored.hidden, 2)
  assert.equal(Object.getOwnPropertyDescriptor(restored, 'hidden').enumerable, false)
})

test('stringifyAll separates symbol keys without Array#filter', () => {
  const stringifyAll = legacyBrowser('filter').load('stringifyAll')
  const value = Object.assign(Object.create(null), { visible: 1 })
  value[Symbol('extra')] = 3
  assert.deepEqual(JSON.parse(stringifyAll(value, { symbol: true })), {
    id: 1, type: 'Object', enumerable: { visible: 1 }, symbol: { 'Symbol(extra)': 3 },
  })
})

test('bind prepends arguments and keeps the receiver without Array#slice', () => {
  const bind = legacyBrowser('slice').load('bind')
  const receiver = {}
  function record(...args) { this.args = args }
  const bound = bind(record, receiver, 1, 2)
  assert.equal(bind.length, 0)
  assert.equal(bound.length, 0)
  bound.call({}, 3, 4)
  assert.deepEqual(receiver.args, [1, 2, 3, 4])
  assert.equal(new bound(5) instanceof record, false)
  assert.deepEqual(receiver.args, [1, 2, 5])
})
