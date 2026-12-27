// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { test } = require('node:test')
const { buildSync } = require('esbuild')
const { runInNewContext } = require('node:vm')
const names = ('isArr has keys allKeys values identity noop optimizeCb safeCb each map filter find ' +
  'findKey findIdx isEmpty contain matcher isMatch property safeGet castPath toStr strTpl createAssigner ' +
  'defaults extend extendOwn rpad repeat').split(' ')
const lib = Object.fromEntries(names.map(name => [name, require(`@scrcpy-plus/utilities/${name}`)]))

test('maintains all 30 deep imports and their Node index references', () => {
  const node = require('@scrcpy-plus/utilities')
  for (const name of names) assert.equal(node[name], lib[name], name)
  assert.equal(lib.isArr, Array.isArray)
  assert.equal(lib.keys, Object.keys)
  assert.equal(lib.isArr(runInNewContext('[]')), true)
  assert.equal(lib.isArr({ [Symbol.toStringTag]: 'Array' }), false)
})

test('native method fallbacks work in a separate browser realm', () => {
  for (const [name, expression] of [
    ['isArr', `f([]) && f({ [Symbol.toStringTag]: 'Array' }) && !f({ length: 0 })`],
    ['keys', `f(Object.assign(Object.create({ inherited: true }), { own: 1 })).join() === 'own' && f(null).length === 0`],
  ]) {
    const { text } = buildSync({
      entryPoints: [require.resolve(`@scrcpy-plus/utilities/${name}`)], bundle: true,
      platform: 'browser', format: 'iife', globalName: 'f', write: false,
    }).outputFiles[0]
    assert.equal(runInNewContext('Array.isArray = undefined; Object.keys = undefined;\n' + text + '\n' + expression), true)
  }
})

test('key enumeration distinguishes own, inherited, hidden and symbol keys', () => {
  const symbol = Symbol('shared')
  const other = Symbol('other')
  const inherited = { shadow: 'parent', last: 2, [symbol]: 'parent' }
  const value = Object.assign(Object.create(inherited), { shadow: 'own', own: 3, [symbol]: 'own', [other]: 4 })
  Object.defineProperty(value, 'hidden', { value: 5 })
  assert.equal(lib.has(value, 'hidden'), true)
  assert.equal(lib.has(value, 'last'), false)
  assert.equal(lib.has(value, other), true)
  assert.throws(() => lib.has(null, 'name'), TypeError)
  assert.deepEqual(lib.keys(value), ['shadow', 'own'])
  assert.deepEqual(lib.allKeys(value), ['shadow', 'own', 'last'])
  assert.deepEqual(lib.allKeys(value, { prototype: false, unenumerable: true }), ['shadow', 'own', 'hidden'])
  assert.deepEqual(lib.allKeys(value, { symbol: true }), ['own', other, 'shadow', 'last', symbol])
  assert.throws(() => lib.allKeys(value, null), TypeError)
})

test('emptiness distinguishes real array-like values from plain flag objects', () => {
  const withNoArgs = (function () { return arguments })()
  for (const value of [withNoArgs, new String(''), {}, null, undefined, Array(0)]) assert.equal(lib.isEmpty(value), true)
  for (const value of [Array(2), { length: 0 }, 'x']) assert.equal(lib.isEmpty(value), false)
  const inheritedOnly = Object.create({ inherited: 1 })
  assert.equal(lib.isEmpty(inheritedOnly), true)
  assert.equal(lib.contain('hello 42', 42), true)
  assert.equal(lib.contain({ key: 42 }, 42), true)
  assert.equal(lib.contain({ key: 42 }, 'key'), false)
  assert.equal(lib.contain([NaN], NaN), false)
})

test('context binding preserves callback identity, arity and receiver', () => {
  const ctx = {}
  // An ordinary function is used below so its own receiver is observable.
  function capture() { 'use strict'; return [this, Array.from(arguments)] }
  assert.equal(lib.optimizeCb(capture, undefined, 4), capture)
  for (const [count, forwarded] of [[null, 3], [1, 1], [3, 3], [4, 4], [8, 5]]) {
    const wrapped = lib.optimizeCb(capture, ctx, count)
    assert.deepEqual(wrapped(1, 2, 3, 4, 5), [ctx, [1, 2, 3, 4, 5].slice(0, forwarded)])
    assert.equal(wrapped.length, count === 8 ? 0 : forwarded)
  }
  assert.deepEqual(lib.optimizeCb(capture, null, 4)(1), [null, [1, undefined, undefined, undefined]])
  assert.equal(lib.identity(ctx), ctx)
  assert.equal(lib.noop(ctx), undefined)
  assert.equal(lib.safeCb(), lib.identity)
})

test('collection callbacks visit holes and inherited indexes with the original list', () => {
  const list = Object.assign(Object.create({ 1: 4 }), { 0: 2, length: 3 })
  const seen = []
  const ctx = {}
  assert.equal(lib.each(list, function (value, key, source) {
    assert.equal(this, ctx)
    assert.equal(source, list)
    seen.push([value, key])
    list.length = 1
  }, ctx), list)
  assert.deepEqual(seen, [[2, 0], [4, 1], [undefined, 2]])
  list.length = 3
  assert.deepEqual(lib.values(list), [2, 4, undefined])
  assert.deepEqual(lib.map(list), [2, 4, undefined])
  assert.deepEqual(lib.filter(list), [2, 4])
  assert.throws(() => lib.map({ 0: 'a', length: 0.5 }), RangeError)
})

test('object traversal snapshots keys and does not pick up inherited or newly inserted entries', () => {
  const record = Object.assign(Object.create({ inherited: 1 }), { alpha: 2, beta: 3 })
  const mapped = lib.map(record, (value, key, source) => {
    source.newKey = 4
    delete source.beta
    return [key, value]
  })
  assert.deepEqual(mapped, [['alpha', 2], ['beta', undefined]])
  assert.deepEqual(lib.values(record), [2, 4])
  assert.equal(lib.findKey(record, value => value === 4), 'newKey')
  assert.equal(lib.findIdx([1, 2, 1], value => value === 1, undefined, -1), 2)
  assert.equal(lib.findIdx(Array(3), value => value === undefined), 0)
  assert.equal(lib.findIdx([1], () => false), -1)
  let reads = 0
  assert.equal(lib.find({ get key() { return ++reads } }, () => true), 2)
  assert.equal(lib.find({}, () => true), undefined)
})

test('matcher snapshots own keys and distinguishes missing properties from inherited undefined', () => {
  const flags = Object.assign(Object.create({ ignored: true }), { enabled: undefined })
  const matches = lib.matcher(flags)
  flags.enabled = false
  assert.equal(matches(Object.create({ enabled: undefined })), true)
  assert.equal(matches({}), false)
  assert.equal(lib.isMatch(null, {}), true)
  assert.equal(lib.isMatch({ n: NaN }, { n: NaN }), false)
  assert.deepEqual(lib.filter([{ v: false }, { v: true }], { v: true }), [{ v: true }])
  assert.deepEqual(lib.map([{ v: 1 }, { v: 2 }], 'v'), [1, 2])
})

test('property paths retain literal keys, empty fields, quotes and escapes', () => {
  const samples = [
    ['.a', ['a']], ['a..b', ['a', '', 'b']], ['a.', ['a', '']],
    ['a[]', ['a', '']], ['a.[]', ['a', '', '']], ['..', ['', '']],
    ['root["x.y"][01][-0.1]', ['root', 'x.y', '01', '-0.1']],
    [String.raw`root['a\'b']["c\\d"]`, ['root', "a'b", 'c\\d']],
    ['a[1.2x]', ['a', '1', '2x']], ['a["unfinished]', ['a', '"unfinished']],
  ]
  for (const [input, expected] of samples) assert.deepEqual(lib.castPath(input), expected, input)
  assert.deepEqual(lib.castPath('a.b', { 'a.b': undefined }), ['a.b'])
  assert.deepEqual(lib.castPath('a.b', Object.create({ 'a.b': 1 })), ['a', 'b'])
  const path = ['a', 'b', 'c']
  assert.equal(lib.castPath(path), path)
  assert.equal(lib.safeGet({ a: null }, path), undefined)
  assert.deepEqual(path, ['b', 'c'])
  assert.equal(lib.safeGet({ a: { b: 2 } }, ['a', 'b']), 2)
  assert.throws(() => lib.safeGet(null, 'a'), TypeError)
  assert.equal(lib.property('a.b')({ a: { b: 1 }, 'a.b': 2 }), 2)
  const get = lib.property(['a', 'b'])
  assert.equal(get({ a: { b: 1 } }), 1)
  const untouched = {}
  assert.equal(get(untouched), untouched)
})

test('assigners retain source traversal, undefined-only defaults and legacy writes', () => {
  const from = Object.assign(Object.create({ inherited: 4 }), { own: 3, nil: 1, absent: 8 })
  const target = { own: 0, nil: null, absent: undefined }
  assert.equal(lib.defaults(target, from, { absent: 9 }), target)
  assert.deepEqual(target, { own: 0, nil: null, absent: 8, inherited: 4 })
  assert.deepEqual(lib.extend({}, from, { own: 2 }), { own: 2, nil: 1, absent: 8, inherited: 4 })
  assert.deepEqual(lib.extendOwn({}, from), { own: 3, nil: 1, absent: 8 })
  const readonly = Object.freeze({ a: 1 })
  assert.equal(lib.extendOwn(readonly, { a: 2, b: 3 }), readonly)
  assert.deepEqual(readonly, { a: 1 })
  const fromList = lib.createAssigner(() => ({ 0: 'own', length: 1 }), false)
  assert.deepEqual(fromList({}, from), { own: 3 })
  const failure = new Error('setter failure')
  assert.throws(() => lib.extend({ set own(_value) { throw failure } }, from), e => e === failure)
})

test('template resolution and right padding retain string coercion and token rules', () => {
  assert.equal(lib.toStr(null), '')
  assert.equal(lib.toStr({ toString: () => 3 }), 3)
  const data = { 'profile.name': '<Ana>', profile: { name: 'ignored' }, nil: null }
  assert.equal(lib.strTpl('Hello, {{profile.name}}! {{nil}}/{{missing}}/{{profile\n.name}}', data), 'Hello, <Ana>! //{{profile\n.name}}')
  assert.equal(lib.rpad('猫', 4, 'ab'), '猫aba')
  assert.equal(lib.rpad('abc', 2), 'abc')
  assert.equal(lib.rpad('x', 3, ''), 'x  ')
  assert.equal(lib.repeat('ab', 2.9), 'abab')
  assert.equal(lib.repeat('x', 2 ** 32 + 3), 'xxx')
  assert.equal(lib.repeat('x', Infinity), '')
})
