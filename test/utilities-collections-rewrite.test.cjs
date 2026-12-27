// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const path = require('node:path')
const { test } = require('node:test')

// Never resolve the linked Utilities dependency from the main checkout.
const packageDir = path.resolve(process.env.UTILITIES_TEST_PACKAGE || path.join(__dirname, '../vendor/packages/utilities'))
const modules = ['compact', 'concat', 'difference', 'intersect', 'union', 'flatten', 'every', 'reject', 'reduce', 'reduceRight', 'mapObj', 'pluck', 'size']
const load = name => require(path.join(packageDir, `${name}.js`))
const { compact, concat, difference, intersect, union, flatten, every, reject, reduce, reduceRight, mapObj, pluck, size } =
  Object.fromEntries(modules.map(name => [name, load(name)]))

test('Utilities collection deep paths retain their Node/browser runtime and type entries', () => {
  for (const entry of ['node', 'browser']) {
    const runtime = readFileSync(path.join(packageDir, `${entry}.js`), 'utf8')
    const declarations = readFileSync(path.join(packageDir, `${entry}.d.ts`), 'utf8')
    for (const name of modules) {
      assert.ok(runtime.includes(`exports.${name} = require('./${name}');`), `${entry}: ${name}`)
      assert.ok(declarations.includes(`export import ${name} = require('./${name}');`), `${entry}.d.ts: ${name}`)
    }
  }
})

test('compact removes falsy values and visits inherited indices', () => {
  const original = [, , 0, -0, false, '', null, undefined, NaN, '0', true]
  const prototype = Object.create(Array.prototype, { 1: { value: 'inherited' } })
  Object.setPrototypeOf(original, prototype)
  assert.deepEqual(compact(original), ['inherited', '0', true])
  assert.equal(0 in original, false)
  assert.equal(Object.hasOwn(original, 1), false)
})

test('concat preserves native array holes and spreadability, but converts array-likes to dense arrays', () => {
  const spread = [1, , [2]]
  const atom = [3]
  atom[Symbol.isConcatSpreadable] = false
  const seen = []
  Object.defineProperty(spread, '0', { get() { seen.push('array'); return 1 } })
  const list = { get 1() { seen.push('list'); return 4 }, length: 2 }
  const output = concat(spread, list, undefined, false, 'xy', atom)
  assert.deepEqual(seen, ['array', 'list'])
  assert.deepEqual(output, [1, , [2], undefined, 4, 'xy', atom])
  assert.equal(output[2], spread[2])
  assert.equal(output.at(-1), atom)
  assert.equal(Object.hasOwn(output, 1), false)
  assert.equal(Object.hasOwn(output, 3), true)
  assert.deepEqual(concat(), [])
})

test('difference expands exclusions recursively without deduplicating or using SameValueZero', () => {
  const shared = { id: 1 }
  const other = { id: 1 }
  const output = difference([undefined, , NaN, -0, '0', shared, other, 1, 1], [[,], 0, [shared]])
  assert.deepEqual(output, [NaN, '0', other, 1, 1])
  assert.equal(output[2], other)
  assert.deepEqual(difference([, 4]), [undefined, 4])
})

test('intersect keeps first occurrences and uses strict peer membership, which skips holes', () => {
  const token = {}
  assert.deepEqual(intersect([3, 1, 3, -0, NaN, , token], [0, 3, 1, NaN, undefined, token], [token, undefined, 1, 0, 3]),
    [3, 1, -0, undefined, token])
  assert.deepEqual(intersect([,], [,]), [])
  assert.deepEqual(intersect([NaN, NaN, , undefined]), [NaN, NaN, undefined])
  const source = [0, 1]
  Object.defineProperty(source, 0, { get() { source.push(2); return 0 } })
  assert.deepEqual(intersect(source, [0, 1, 2]), [0, 1])
  assert.throws(() => intersect(), TypeError)
})

test('union flattens all inputs and orders strict matches by their last occurrence', () => {
  const first = {}
  const other = {}
  const output = union([-0, first, 'x', NaN, [other]], ['x', +0, NaN, first, ,])
  assert.deepEqual(output, [NaN, other, 'x', +0, NaN, first, undefined])
  assert.equal(output[1], other)
  assert.equal(output[5], first)
})

test('flatten is depth-first even with an extra shallow flag, and snapshots each entered length', () => {
  const reads = []
  const nested = [0, , 2]
  Object.defineProperty(nested, 0, { get() {
    reads.push('nested first')
    nested.push('too late')
    const leaf = []
    Object.defineProperty(leaf, 0, { get() { reads.push('leaf'); return 'a' } })
    return leaf
  } })
  Object.defineProperty(nested, 2, { get() { reads.push('nested last'); return 'b' } })
  const arrayLike = { 0: 'atomic', length: 1 }
  const source = {
    get length() { reads.push('length'); return 2 },
    get 0() { reads.push('first'); return nested },
    get 1() { reads.push('second'); return arrayLike },
  }
  const output = flatten(source, true)
  assert.deepEqual(output, ['a', undefined, 'b', arrayLike])
  assert.equal(output[3], arrayLike)
  assert.deepEqual(reads, ['length', 'first', 'nested first', 'leaf', 'nested last', 'second'])
  const tagged = { 0: 'tag only', length: 1, [Symbol.toStringTag]: 'Array' }
  // The original polyfill uses the array tag while production uses Array.isArray.
  assert.deepEqual(flatten([tagged]), load('isArr')(tagged) ? ['tag only'] : [tagged])
})

test('every visits holes, snapshots lengths and keys, and short-circuits with callback context', () => {
  const list = [, 2, 3]
  const context = {}
  const indices = []
  assert.equal(every(list, function (value, index, source) {
    assert.equal(this, context)
    assert.equal(source, list)
    indices.push([value, index])
    if (index === 0) list.push(4)
    return true
  }, context), true)
  assert.deepEqual(indices, [[undefined, 0], [2, 1], [3, 2]])
  const source = Object.assign(Object.create({ inherited: true }), { a: 1, b: 2, c: 3 })
  const calls = []
  assert.equal(every(source, function (value, key, actual) {
    'use strict'
    assert.equal(this, undefined)
    assert.equal(actual, source)
    calls.push([value, key])
    delete source.b
    source.d = 4
    return key !== 'b'
  }), false)
  assert.deepEqual(calls, [[1, 'a'], [undefined, 'b']])
  assert.equal(every([], null), true)
  assert.equal(every([1, , 3]), false)
  assert.equal(every([{ ok: 1 }, { ok: true }], 'ok'), true)
  assert.equal(every([{ ok: 1 }, { ok: true }], { ok: true }), false)
})

test('reject invokes only a callable predicate, forwarding source, legacy receiver and holes', () => {
  const source = [, 1, 2]
  const seen = []
  assert.deepEqual(reject(source, function (value, key, list) {
    'use strict'
    assert.equal(this, globalThis)
    assert.equal(list, source)
    seen.push([value, key])
    if (key === 0) source.push(3)
    return value === 1
  }), [undefined, 2])
  assert.deepEqual(seen, [[undefined, 0], [1, 1], [2, 2]])
  const context = { drop: 2 }
  assert.deepEqual(reject({ a: 2, b: 8 }, function (value) { return this.drop === value }, context), [8])
  assert.deepEqual(reject([], 'ok'), [])
  assert.throws(() => reject([{ ok: true }], 'ok'), TypeError)
})

test('reduce and reduceRight seed from the indexed slot and traverse the original extent', () => {
  for (const [run, source, expected] of [
    [reduce, [, 2, 3], [[undefined, 2, 1], ['step', undefined, 2]]],
    [reduceRight, [2, 3, ,], [[undefined, 3, 1], ['step', undefined, 0]]],
  ]) {
    const seen = []
    assert.equal(run(source, function (memo, value, index, list) {
      'use strict'
      assert.equal(this, undefined)
      assert.equal(list, source)
      seen.push([memo, value, index])
      source.push('later')
      delete source[0]
      delete source[2]
      return 'step'
    }, undefined), 'step')
    assert.deepEqual(seen, expected)
    assert.equal(run([], () => assert.fail('empty reduction')), undefined)
    assert.equal(run([], () => assert.fail('empty reduction'), null), null)
  }
  const empty = []
  empty[-1] = 'legacy right seed'
  assert.equal(reduceRight(empty, () => assert.fail('empty reduction')), 'legacy right seed')
  assert.equal(typeof reduce.create, 'function')
  assert.equal(reduce.create(2)([1, 2, 3, 4], (memo, value) => memo + value, 0), 4)
})

test('reductions snapshot object keys and a bound reducer gets only three arguments', () => {
  const context = {}
  for (const [run, order] of [[reduce, ['a', 'b', 'c']], [reduceRight, ['c', 'b', 'a']]]) {
    const input = { a: 1, b: 2, c: 3 }
    const seen = []
    const values = run(input, function (memo, value, key, source) {
      assert.equal(this, context)
      assert.equal(arguments.length, 3)
      assert.equal(source, undefined)
      delete input.b
      input.newKey = 'not visited'
      seen.push(key)
      return memo.concat(value)
    }, [], context)
    assert.deepEqual(seen, order)
    assert.deepEqual(values, run === reduce ? [1, undefined, 3] : [3, undefined, 1])
  }
})

test('mapObj always snapshots own string keys and returns a plain assignment target', () => {
  const symbol = Symbol('ignored')
  const source = Object.assign(Object.create({ inherited: 5 }), { 0: 1, length: 3, last: 4, [symbol]: 6 })
  const ctx = {}
  const keys = []
  const result = mapObj(source, function (value, key, actual) {
    assert.equal(this, ctx)
    assert.equal(actual, source)
    keys.push(key)
    source.newKey = 'not seen'
    delete source.last
    return value
  }, ctx)
  assert.deepEqual(keys, ['0', 'length', 'last'])
  assert.deepEqual(result, { 0: 1, length: 3, last: undefined })
  assert.equal(Object.getPrototypeOf(result), Object.prototype)
  const special = Object.create(null)
  const prototype = Object.defineProperty({}, 'readonly', { value: 7 })
  special.__proto__ = prototype
  special.readonly = 8
  const output = mapObj(special, value => value)
  assert.equal(Object.getPrototypeOf(output), prototype)
  assert.equal(output.readonly, 7)
  assert.equal(Object.hasOwn(output, 'readonly'), false)
})

test('pluck distinguishes literal dotted keys from array paths and passes holes through the mapper', () => {
  const first = { a: { b: 1 }, 'a.b': 10 }
  const second = { a: { b: 2 } }
  assert.deepEqual(pluck([first, second, , null], 'a.b'), [10, undefined, undefined, undefined])
  const segments = ['a', 'b']
  const values = pluck({ first, second }, segments)
  assert.deepEqual(segments, [])
  assert.equal(values[0], 1)
  assert.equal(values[1], second)
})

test('size uses list length even for sparse/array-like inputs, otherwise counts own string keys', () => {
  assert.equal(size(new Array(5)), 5)
  assert.equal(size('💡'), 2)
  let reads = 0
  assert.equal(size({ get length() { return ++reads } }), 2)
  assert.equal(reads, 2)
  const obj = Object.assign(Object.create({ inherited: true }), { a: 1, length: -1, [Symbol()]: 2 })
  assert.equal(size(obj), 2)
  function callable(a, b) {}
  callable.own = true
  assert.equal(size(callable), 1)
})

test('generated types retain the callable deep-path overloads and environment entries', () => {
  const ts = require('typescript')
  const fixture = path.join(packageDir, '__licia_collections_fixture__.cts')
  const code = `${modules.map(name => `import ${name} = require('./${name}');`).join('\n')}
import * as browser from './browser';
import * as node from './node';
const arrays: any[][] = [compact([0]), concat([1]), difference([2], 3), intersect([4]), union([5]), flatten([6])];
const listEvery: boolean = every([2], (value, key) => typeof (value + key) === 'number');
const objectEvery: boolean = every({ x: 1 }, (value, key) => value > 0 && key === 'x');
const identityEvery: boolean = every([1]);
const listReject: number[] = reject([1], (value, key) => value === key);
const objReject: string[] = reject({ a: 'a' }, (value, key) => value === key);
const listReduce: string = reduce([1], (memo, value, key) => memo + (value + key), '');
const objReduce: number = reduce({ a: 'hi' }, (memo, value, key) => memo + value.length + key.length, 0);
const rev: string = reduceRight<number, string>([1], (memo, value, index) => memo + (value + index), '');
const obj: Record<string, number> = mapObj({ a: 'hi' }, (value, key) => value.length + key.length);
const picked: number[] = pluck([{ a: 1 }], 'a');
const pathPicked: any[] = pluck({ a: { x: 1 } }, ['x']);
const n: number = size({ a: 1 });
const deep: typeof flatten = browser.flatten;
const forward: typeof reduce = node.reduce;
// @ts-expect-error runtime factory is not part of the published declaration
reduce.create(2);
// @ts-expect-error no shallow flag is declared
flatten([], true);
// @ts-expect-error reject requires an iterator
reject([]);
`
  const options = { noEmit: true, strict: true, skipLibCheck: true, types: [], lib: ['lib.es5.d.ts'], module: ts.ModuleKind.Node16 }
  const host = ts.createCompilerHost(options)
  const { readFile, fileExists } = host
  const matches = file => path.resolve(file) === fixture
  host.readFile = file => matches(file) ? code : readFile(file)
  host.fileExists = file => matches(file) || fileExists(file)
  const diagnostics = ts.getPreEmitDiagnostics(ts.createProgram([fixture], options, host))
  assert.equal(ts.formatDiagnostics(diagnostics, host), '')
})
