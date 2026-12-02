// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { test } = require('node:test')
const vm = require('node:vm')

const root = path.dirname(require.resolve('licia/node'))
const names = ['create', 'getProto', 'has', 'isArr', 'isPlainObj', 'keys']
function load(dir) {
  return Object.fromEntries(names.map(name => [name, require(path.join(dir, name))]))
}

function checkObjects(api) {
  const proto = { inherited: true }
  const object = api.create(proto)
  object.own = 1
  Object.defineProperty(object, 'hidden', { value: 2 })
  assert.equal(api.getProto(object), proto)
  assert.deepEqual(api.keys(object), ['own'])
  assert.equal(api.has(object, 'inherited'), false)
  assert.equal(api.has(object, 'hidden'), true)
  assert.equal(api.has({ hasOwnProperty: null, a: 1 }, 'a'), true)
  assert.equal(Object.getPrototypeOf(api.create(null)), Object.prototype)
  assert.equal(api.isPlainObj(vm.runInNewContext('({x: 1})')), true)
  assert.equal(api.isPlainObj(Object.create(null)), false)
  assert.equal(api.isArr(vm.runInNewContext('[]')), true)
  assert.throws(() => api.has(null, 'key'), TypeError)
}

test('production exports retain native function identity and prototype lookup', () => {
  const api = load(root)
  checkObjects(api)
  assert.equal(api.keys, Object.keys)
  assert.equal(api.isArr, Array.isArray)
  assert.throws(() => api.keys(null), TypeError)
  assert.equal(api.getProto(Object.create(null)), null)
  const tagged = { [Symbol.toStringTag]: 'Array' }
  assert.equal(api.isArr(tagged), false)
  assert.equal(api.isPlainObj(tagged), true)
})

test('fallback build selects the tag, enumerable-key and legacy prototype paths even on modern Node', async t => {
  const { buildLicia } = await import('../script/lib/licia-build.mjs')
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'licia-object-inspection-test-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  fs.mkdirSync(path.join(dir, 'src'))
  for (const name of [...names, 'isFn', 'isObj', 'objToStr']) {
    const file = name + '.ts'
    fs.copyFileSync(path.join(root, 'src', file), path.join(dir, 'src', file))
  }
  buildLicia(dir, { testMode: true })
  const api = load(dir)
  checkObjects(api)
  assert.notEqual(api.keys, Object.keys)
  assert.notEqual(api.isArr, Array.isArray)
  assert.deepEqual(api.keys(null), [])
  const tagged = { [Symbol.toStringTag]: 'Array' }
  assert.equal(api.isArr(tagged), true)
  assert.equal(api.isPlainObj(tagged), false)
  assert.equal(api.getProto(Object.create(null)), undefined)
  const ctor = function Example() {}
  assert.equal(api.getProto(Object.assign(Object.create(null), { constructor: ctor })), ctor.prototype)
  for (const entry of ['node', 'browser']) {
    const index = require(path.join(dir, entry))
    for (const name of names) assert.equal(index[name], api[name])
  }
})

test('production deep imports support hosts missing the optional native methods at load time', () => {
  const source = names.map(name => 'exports.' + name + ' = require("licia/' + name + '")').join('\n')
  const { text } = require('esbuild').buildSync({
    stdin: { contents: source, resolveDir: __dirname }, bundle: true, platform: 'browser',
    format: 'iife', globalName: 'api', write: false,
  }).outputFiles[0]
  const result = vm.runInNewContext(`
    const base = { inherited: true }
    Array.isArray = Object.keys = Object.create = Object.getPrototypeOf = undefined
    ${text}
    const item = api.create(base)
    item.own = 'ok'
    ;[api.getProto(item) === base, api.keys(item).join(), api.isArr([]), api.has(item, 'inherited')]
  `)
  assert.deepEqual(Array.from(result), [true, 'own', true, false])
})
