// SPDX-License-Identifier: MIT
'use strict'

const assert = require('node:assert/strict')
const path = require('node:path')
const { test } = require('node:test')

const packageDir = process.env.UTILITIES_TEST_PACKAGE
const load = name => require(packageDir ? path.resolve(packageDir, `${name}.js`) : `@scrcpy-plus/utilities/${name}`)
const arities = {
  cloneDeep: 1, extendDeep: 1, freezeDeep: 1, isCyclic: 2, isEqual: 2,
  jsonClone: 1, invariant: 8, safeDel: 2, safeSet: 3, topoSort: 1,
}
const lib = Object.fromEntries(Object.keys(arities).map(name => [name, load(name)]))

test('CommonJS deep paths expose callable sloppy functions with legacy arities', () => {
  for (const [name, arity] of Object.entries(arities)) {
    assert.equal(typeof lib[name], 'function', name)
    assert.equal(lib[name].length, arity, name)
    assert.equal(Object.hasOwn(lib[name], 'caller'), true, name)
  }
})

test('cloneDeep preserves holes, receiver map/species, and function references', () => {
  let calls = 0
  class OtherArray extends Array {}
  class SparseArray extends Array {
    static get [Symbol.species]() { return OtherArray }
    map(callback) {
      calls++
      return super.map(callback)
    }
  }
  const input = new SparseArray(4)
  const shared = { nested: { count: 1 } }
  const fn = () => 1
  input[1] = shared
  input[2] = shared
  input[3] = fn
  input.extra = true

  const output = lib.cloneDeep(input)
  assert.equal(calls, 1)
  assert.ok(output instanceof OtherArray)
  assert.equal(output.length, 4)
  assert.equal(0 in output, false)
  assert.equal('extra' in output, false)
  assert.deepEqual(output[1], shared)
  assert.notEqual(output[1].nested, shared.nested)
  assert.notEqual(output[1], output[2])
  assert.equal(output[3], fn)
})

test('cloneDeep copies only enumerable own string keys on non-array objects', () => {
  const symbol = Symbol('ignored')
  const input = Object.create({ inherited: 1 })
  Object.defineProperty(input, 'hidden', { value: 2 })
  input[symbol] = 3
  input.own = { value: 4 }
  const output = lib.cloneDeep(input)
  assert.deepEqual(output, { own: { value: 4 } })
  assert.notEqual(output.own, input.own)
  assert.deepEqual(lib.cloneDeep(new Date(0)), {})
  assert.equal(lib.cloneDeep(null), null)
})

test('extendDeep merges plain objects in place and clones replacement sources', () => {
  const nested = { a: 1 }
  const destination = { nested, list: [0] }
  const source = { nested: { b: 2 }, list: [{ n: 3 }] }
  assert.equal(lib.extendDeep(destination, source, { nested: { c: 4 } }), destination)
  assert.equal(destination.nested, nested)
  assert.deepEqual(destination, { nested: { a: 1, b: 2, c: 4 }, list: [{ n: 3 }] })
  assert.notEqual(destination.list, source.list)
  assert.notEqual(destination.list[0], source.list[0])
  assert.equal(lib.extendDeep(destination), destination)
  assert.equal(lib.extendDeep(destination, null), null)
  assert.deepEqual(lib.extendDeep([], { n: 1 }, { m: 2 }), { n: 1, m: 2 })
})

test('extendDeep preserves accessor read/write order and sloppy assignments', () => {
  const trace = []
  const nested = { keep: true }
  let reads = 0
  const source = { get item() { trace.push('source'); return { read: ++reads } } }
  const destination = {
    get item() { trace.push('destination'); return nested },
    set item(value) { trace.push('set'); assert.equal(value, nested) },
  }
  assert.equal(lib.extendDeep(destination, source), destination)
  assert.deepEqual(trace, ['source', 'destination', 'source', 'set'])
  assert.deepEqual(nested, { keep: true, read: 2 })
  const frozen = Object.freeze({ a: 1 })
  assert.equal(lib.extendDeep(frozen, { a: 2, b: 3 }), frozen)
  assert.deepEqual(frozen, { a: 1 })
})

test('freezeDeep freezes before inspection, terminates cycles and skips frozen children', () => {
  const hidden = {}
  const untouched = {}
  const child = { value: 1 }
  const root = {
    get child() { assert.equal(Object.isFrozen(this), true); return child },
    frozen: Object.freeze({ untouched }),
  }
  child.root = root
  Object.defineProperty(root, 'hidden', { value: hidden })
  assert.equal(lib.freezeDeep(root), root)
  assert.equal(Object.isFrozen(child), true)
  assert.equal(Object.isFrozen(untouched), false)
  assert.equal(Object.isFrozen(hidden), false)
  const pending = {}
  lib.freezeDeep(Object.freeze({ pending }))
  assert.equal(Object.isFrozen(pending), true)
})

test('freezeDeep follows native and fallback key-enumeration behavior', () => {
  if (load('keys') === Object.keys) {
    assert.throws(() => lib.freezeDeep(undefined), TypeError)
  } else {
    assert.equal(lib.freezeDeep(undefined), undefined)
  }
  assert.equal(lib.freezeDeep(3), 3)
})

test('isCyclic checks the active path, not every previously visited object', () => {
  const shared = { n: 1 }
  const root = { left: shared, right: [shared] }
  Object.defineProperty(shared, 'hidden', { value: root })
  shared[Symbol('hidden')] = root
  assert.equal(lib.isCyclic(root), false)
  root.right.push(root)
  assert.equal(lib.isCyclic(root), true)
  const fn = () => undefined
  fn.edge = fn
  assert.equal(lib.isCyclic(fn), true)
  assert.equal(lib.isCyclic(null), false)
})

test('isCyclic still accepts an optional JavaScript ancestor lookup with its receiver', () => {
  const node = {}
  const ancestors = {
    contains(value) {
      assert.equal(this, ancestors)
      return value === node
    },
  }
  assert.equal(lib.isCyclic(node, ancestors), true)
  assert.equal(lib.isCyclic(1, ancestors), false)
})

test('isEqual preserves signed zero, NaN, boxed and constructor rules', () => {
  const equal = lib.isEqual
  assert.equal(equal(+0, -0), false)
  assert.equal(equal(NaN, NaN), true)
  assert.equal(equal(NaN, Object(NaN)), false)
  assert.equal(equal(Object(NaN), NaN), true)
  assert.equal(equal(Object(-0), +0), false)
  assert.equal(equal(Object('s'), 's'), true)
  assert.equal(equal(/a/gi, /a/gi), true)
  assert.equal(equal(/a/i, /a/g), false)
  assert.equal(equal(new Date(0), new Date(0)), true)
  assert.equal(equal(new Date(NaN), new Date(NaN)), false)
  class Left { constructor() { this.x = 1 } }
  class Right { constructor() { this.x = 1 } }
  assert.equal(equal(new Left(), new Left()), true)
  assert.equal(equal(new Left(), new Right()), false)
})

test('isEqual walks in reverse, pairs cycles, and ignores non-index array properties', () => {
  const equal = lib.isEqual
  const log = []
  const make = label => ({
    get first() { log.push(`${label}:first`); return 1 },
    get last() { log.push(`${label}:last`); return 2 },
  })
  assert.equal(equal(make('a'), make('b')), true)
  assert.deepEqual(log, ['a:last', 'b:last', 'a:first', 'b:first'])
  const left = [, 1]
  left.extra = true
  assert.equal(equal(left, [undefined, 1]), true)
  const a = {}, b = {}, c = {}, d = {}
  a.link = a
  b.link = b
  c.link = d
  d.link = d
  assert.equal(equal(a, b), true)
  assert.equal(equal(a, c), false)
  const shared = { n: 1 }
  assert.equal(equal({ x: shared, y: shared }, { x: { n: 1 }, y: { n: 1 } }), true)
  assert.equal(equal({ x: undefined }, { y: undefined }), false)
})

test('isEqual preserves repeated number coercion and the dynamic host tag lookup', () => {
  const reads = []
  const a = Object(7), b = Object(7)
  a.valueOf = () => { reads.push('a'); return 7 }
  b.valueOf = () => { reads.push('b'); return 7 }
  assert.equal(lib.isEqual(a, b), true)
  assert.deepEqual(reads, ['a', 'a', 'a', 'a', 'b'])

  const left = { x: 1 }, right = { x: 1 }
  const native = global.toString
  const original = Object.getOwnPropertyDescriptor(global, 'toString')
  const receivers = []
  let output
  try {
    global.toString = function () {
      receivers.push(this)
      return native.call(this)
    }
    output = lib.isEqual(left, right)
  } finally {
    if (original) Object.defineProperty(global, 'toString', original)
    else delete global.toString
  }
  assert.equal(output, true)
  assert.equal(receivers.length, 2)
  assert.equal(receivers[0], left)
  assert.equal(receivers[1], right)
})

test('jsonClone delegates JSON value normalization and errors', () => {
  const value = {
    date: new Date(0), missing: undefined, fn: () => {},
    values: [, undefined, Infinity, NaN, -0], custom: { toJSON: key => `key:${key}` },
  }
  assert.deepEqual(lib.jsonClone(value), {
    date: '1970-01-01T00:00:00.000Z', values: [null, null, null, null, 0], custom: 'key:custom',
  })
  assert.throws(() => lib.jsonClone(undefined), SyntaxError)
  const loop = {}
  loop.self = loop
  assert.throws(() => lib.jsonClone(loop), TypeError)
})

test('jsonClone resolves parse before serialization calls toJSON', () => {
  const parse = JSON.parse
  let output
  try {
    output = lib.jsonClone({ toJSON() { JSON.parse = () => 'replacement'; return 'original' } })
  } finally {
    JSON.parse = parse
  }
  assert.equal(output, 'original')
})

test('invariant uses the current environment, six slots and legacy error fields', () => {
  const prior = process.env.NODE_ENV
  try {
    process.env.NODE_ENV = 'development'
    assert.throws(() => lib.invariant(true), error =>
      error.message === 'invariant requires an error message argument' && !('framesToPop' in error))
    assert.equal(lib.invariant(true, 'ignored'), undefined)
    assert.throws(() => lib.invariant(false, '%s %s %s %s %s %s %s', 'a', 'b', 'c', 'd', 'e', 'f'), {
      name: 'Invariant Violation', message: 'a b c d e f undefined', framesToPop: 1,
    })
    process.env.NODE_ENV = 'production'
    assert.equal(lib.invariant(true), undefined)
    assert.throws(() => lib.invariant(false), {
      name: 'Error', message: 'Minified exception occurred; use the non-minified dev environment ' +
        'for the full error message and additional helpful warnings.', framesToPop: 1,
    })
    assert.throws(() => lib.invariant(false, ''), { name: 'Invariant Violation', message: '', framesToPop: 1 })
  } finally {
    if (prior === undefined) delete process.env.NODE_ENV
    else process.env.NODE_ENV = prior
  }
})

test('safeSet preserves literal keys, path-array consumption and legacy segment coercion', () => {
  const obj = { 'a.b': 1, item: 0 }
  assert.equal(lib.safeSet(obj, 'a.b', 2), undefined)
  const segments = ['item', 4, 'leaf']
  lib.safeSet(obj, segments, 3)
  assert.deepEqual(segments, [])
  assert.deepEqual(obj, { 'a.b': 2, item: { 4: { leaf: 3 } } })
  const symbol = Symbol('node')
  lib.safeSet(obj, [symbol, 'child'], true)
  assert.deepEqual(obj[symbol], { child: true })
  lib.safeSet(obj, [], 'empty')
  assert.equal(obj.undefined, 'empty')
})

test('safeDel returns the old value and consumes only segments actually visited', () => {
  const input = { 'a.b': 2, a: { child: 3 }, nil: null }
  assert.equal(lib.safeDel(input, 'a.b'), 2)
  assert.deepEqual(input.a, { child: 3 })
  const missing = ['missing', 'later']
  assert.equal(lib.safeDel(input, missing), undefined)
  assert.deepEqual(missing, ['later'])
  const stopped = ['a', '', 'child']
  assert.equal(lib.safeDel(input, stopped), input.a)
  assert.deepEqual(stopped, ['child'])
  assert.throws(() => lib.safeDel(input, 'nil.later'), TypeError)
  assert.equal(lib.safeDel(input, 'a.child'), 3)
  assert.deepEqual(input.a, {})
})

test('nested mutations leave shared inherited defaults intact', () => {
  const template = { settings: { title: 'shared' } }
  const item = Object.create(template)
  lib.safeSet(item, 'settings.title', 'other')
  assert.equal(lib.safeDel(item, 'settings.title'), undefined)
  assert.deepEqual(template.settings, { title: 'shared' })
  item.settings = { title: 'private' }
  lib.safeSet(item, 'settings.title', 'updated')
  assert.equal(lib.safeDel(item, 'settings.title'), 'updated')
})

test('safeSet and safeDel do not throw for writes and deletes that fail in sloppy mode', () => {
  const item = Object.freeze({ field: 1 })
  assert.equal(lib.safeSet(item, 'field', 2), undefined)
  assert.equal(lib.safeSet(item, 'absent', 3), undefined)
  assert.equal(lib.safeDel(item, 'field'), 1)
  assert.deepEqual(item, { field: 1 })
  assert.equal(lib.safeSet('text', [0], 'T'), undefined)
  assert.equal(lib.safeDel('text', ['0']), 't')
})

test('topoSort preserves deterministic ties, duplicates and endpoint identity', () => {
  const edges = [['a', 'c'], ['a', 'b'], ['d', 'e'], ['b', 'f'], ['c', 'f']]
  const expected = [['a', 'c'], ['a', 'b'], ['d', 'e'], ['b', 'f'], ['c', 'f']]
  assert.deepEqual(lib.topoSort(edges), ['a', 'c', 'b', 'd', 'e', 'f'])
  assert.deepEqual(edges, expected)
  assert.deepEqual(lib.topoSort([['a', 'b'], ['a', 'c'], ['a', 'b']]), ['a', 'b', 'c'])
  assert.deepEqual(lib.topoSort([]), [])
  const from = { id: 1 }, to = { id: 1 }
  const order = lib.topoSort([[from, to]])
  assert.equal(order[0], from)
  assert.equal(order[1], to)
  assert.deepEqual(lib.topoSort([[NaN, 'a'], [NaN, 'b']]), [NaN, 'a', NaN, 'b'])
})

test('topoSort reports the legacy cycle node and preserves array endpoint behavior', () => {
  assert.throws(() => lib.topoSort([['a', 'b'], ['b', 'a']]), { message: 'Cyclic dependency: "b"' })
  assert.throws(() => lib.topoSort([['a', 'a']]), { message: 'Cyclic dependency: "a"' })
  const endpoint = ['leaf']
  const order = lib.topoSort([[endpoint, endpoint]])
  assert.equal(order.length, 1)
  assert.equal(order[0], endpoint)
})
