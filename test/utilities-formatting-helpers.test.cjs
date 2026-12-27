// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { test } = require('node:test')
const { runInNewContext } = require('node:vm')
const { buildSync } = require('esbuild')
const load = name => require(`@scrcpy-plus/utilities/${name}`)

function browser(name, expression, setup = '') {
  const { text } = buildSync({
    entryPoints: [require.resolve(`@scrcpy-plus/utilities/${name}`)], bundle: true,
    platform: 'browser', format: 'iife', globalName: 'entry', write: false,
  }).outputFiles[0]
  return runInNewContext(`${setup}\n${text}\n${expression}`)
}

test('date tokens retain milliseconds, ordinals, timezone and literal wording', () => {
  const dateFormat = load('dateFormat')
  const date = new Date('2020-01-21T17:08:09.995Z')
  assert.equal(dateFormat(date, `UTC:dddd, ddS mmmm yyyy hh:MM:ss.l TT Z o 'literal WN' W N`),
    'Tuesday, 21st January 2020 05:08:09.995 PM UTC +0000 literal WN  ')
  assert.equal(dateFormat(date, 'GMT:yy mmm d H M s L t Z o'), '20 Jan 21 17 8 9 100 p GMT +0000')
  assert.equal(dateFormat(date, 'isoUtcDateTime'), '2020-01-21T17:08:09Z')
  assert.equal(dateFormat(new Date('2020-02-12T00:00:00Z'), 'UTC:dS'), '12th')
  assert.equal(dateFormat(new Date(NaN), 'UTC:yyyy|dd|Z'), 'NaN|NaN|UTC')
  const overridden = new Date(0)
  let hour = 10
  overridden.getUTCHours = () => ({ valueOf: () => ++hour, toString: () => '00' })
  assert.equal(dateFormat(overridden, 'UTC:h hh t tt T TT'), '11 12 p pm P PM')
})

test('date aliases and locale names remain replaceable at runtime', () => {
  const dateFormat = load('dateFormat')
  const masks = dateFormat.masks
  const i18n = dateFormat.i18n
  const date = new Date('2020-01-21T00:00:00Z')
  try {
    dateFormat.masks = { report: 'UTC:dddd/mmmm', default: 'UTC:yyyy' }
    dateFormat.i18n = { dayNames: { 9: 'DayTwo' }, monthNames: { 12: 'MonthOne' } }
    assert.equal(dateFormat(date, 'report'), 'DayTwo/MonthOne')
    assert.equal(dateFormat(date), '2020')
  } finally {
    dateFormat.masks = masks
    dateFormat.i18n = i18n
  }
})

test('text utilities preserve acronym splitting, case and left padding', () => {
  for (const [input, parts, camel, kebab] of [
    ['  HTTP_server.XML ', ['h', 't', 't', 'p', 'server', 'x', 'm', 'l'], 'hTTPServerXML', 'h-t-t-p-server-x-m-l'],
    ['a_éclair', ['a', 'éclair'], 'aéClair', 'a-éclair'],
    ['---', [''], '', ''],
  ]) {
    assert.deepEqual(load('splitCase')(input), parts)
    assert.equal(load('camelCase')(input), camel)
    assert.equal(load('kebabCase')(input), kebab)
  }
  assert.equal(load('upperFirst')('ßeta'), 'SSeta')
  assert.equal(load('lowerCase')('ÁBC'), 'ábc')
  assert.equal(load('lowerCase')(null), '')
  assert.equal(load('lpad')('猫', 4, 'ab'), 'bab猫')
  assert.equal(load('lpad')('x', 3, ''), '  x')
  assert.equal(load('lpad')('abc', 1), 'abc')
})

test('array conversion, reverse search and uniqueness preserve legacy coercion', () => {
  const list = Object.assign(Object.create({ 1: 'inherited' }), { 0: 'first', length: 3 })
  assert.deepEqual(load('toArr')(list), ['first', 'inherited', undefined])
  const source = [1, 2, 1]
  assert.equal(load('toArr')(source), source)
  assert.deepEqual(load('toArr')('ab'), ['ab'])
  assert.deepEqual(load('toArr')(0), [])
  assert.equal(load('toBool')(new String('FALSE')), false)
  assert.equal(load('toBool')(' false '), true)
  assert.equal(load('toBool')('00'), true)
  const ctx = {}
  assert.equal(load('findLastIdx')(source, function (value, index, array) {
    assert.equal(this, ctx)
    assert.equal(array, source)
    return value === 1 && index >= 0
  }, ctx), 2)
  assert.equal(load('findLastIdx')(Array(3), val => val === undefined), 2)
  assert.deepEqual(load('unique')([1, NaN, 2, 1, NaN, 2]), [NaN, 1, NaN, 2])
  const compared = []
  assert.deepEqual(load('unique')(['A', 'a', 'B'], (a, b) => {
    compared.push([a, b])
    return a.toLowerCase() === b.toLowerCase()
  }), ['a', 'B'])
  assert.deepEqual(compared, [['A', 'a'], ['a', 'B']])
  const legacyList = new Proxy(['x', 'x'], {
    get: (target, key) => key === 'length' ? '2' : target[key],
  })
  assert.deepEqual(load('unique')(legacyList), ['x'])
})

test('rest collection preserves explicit and default offsets, including legacy receiver coercion', () => {
  function collect(a, b, rest) { 'use strict'; return [this, a, b, rest] }
  const restArgs = load('restArgs')
  const contextual = restArgs(collect)
  assert.equal(contextual.length, 0)
  const receiver = {}
  assert.deepEqual(contextual.call(receiver, 1, 2, 3, 4), [receiver, 1, 2, [3, 4]])
  assert.equal(contextual(0)[0], global)
  assert.deepEqual(contextual.call(receiver, 1), [receiver, 1, undefined, []])
  assert.deepEqual(restArgs(function (rest) { return rest }, '0')(1, 2), [1, 2])
  assert.deepEqual(restArgs(function () { return [...arguments] }, 3)(1, 2, 3, 4, 5), [1, 2, 3, [4, 5]])
  assert.throws(() => restArgs(collect, 1.5)(1, 2, 3), RangeError)
})

test('array-like merging mutates only its destination and revisits holes as undefined', () => {
  const mergeArr = load('mergeArr')
  const destination = { 0: 'original', length: 1 }
  const flags = Object.assign(Object.create({ 1: 'inherited' }), { length: 2 })
  assert.equal(mergeArr(destination, flags, ['last']), destination)
  assert.deepEqual(destination, { 0: 'original', 1: undefined, 2: 'inherited', 3: 'last', length: 4 })
  const frozen = Object.freeze(['a'])
  assert.equal(mergeArr(frozen, ['b']), frozen)
  assert.equal(frozen.length, 1)
})

test('prototype and clone helpers keep own, inherited, sparse and null-prototype behavior', () => {
  const getProto = load('getProto')
  const create = load('create')
  const proto = { inherited: 1 }
  const derived = create(proto)
  assert.equal(getProto(derived), proto)
  assert.equal(getProto(Object.create(null)), null)
  assert.equal(getProto(1), undefined)
  assert.equal(getProto(create(null)), Object.prototype)
  function Parent() {}
  Parent.prototype.name = 'parent'
  function Child() {}
  load('inherits')(Child, Parent)
  assert.equal(new Child().name, 'parent')
  const nested = { content: 2 }
  derived.nested = nested
  assert.deepEqual(load('clone')(derived), { inherited: 1, nested })
  const sparse = Array(2)
  const copy = load('clone')(sparse)
  assert.notEqual(copy, sparse)
  assert.equal(0 in copy, false)
  assert.deepEqual(load('invert')({ first: 'same', second: 'same', other: 3 }), { same: 'second', 3: 'other' })
})

test('missing native prototype and freeze helpers exercise independent fallbacks', () => {
  assert.equal(browser('create', 'var p = {x: 1}; var a = entry(p); a.x === 1 && !a.hasOwnProperty("x")', 'Object.create = undefined;'), true)
  assert.equal(browser('getProto', 'var p = {}; entry({__proto__: p}) === p && entry(0) === undefined', 'Object.getPrototypeOf = undefined;'), true)
  assert.equal(browser('freeze', `var a = { x: 1, nested: { count: 2 } }; var f = entry(a);
    a.x = 4; a.nested.count = 3; a.y = 2; a === f && a.x === 1 && a.nested.count === 3 && a.y === 2`, 'Object.freeze = undefined;'), true)
})

test('type labels retain boxed and buffer-like behavior and browser-only tags', () => {
  assert.equal(load('isNaN')(new Number(1)), true)
  assert.equal(load('isNaN')('NaN'), false)
  assert.equal(load('isBuffer')(Object.create(null)), undefined)
  assert.equal(load('isBuffer')(Buffer.from('x')), true)
  assert.equal(load('isBuffer')({ _isBuffer: 'yes' }), true)
  assert.equal(load('type').length, 1)
  assert.equal(load('type')({ _isBuffer: 1 }, false), 'Buffer')
  assert.equal(load('type')(new Number(1), false), 'NaN')
  assert.equal(load('type')({ [Symbol.toStringTag]: 'Custom' }), 'custom')
  assert.equal(load('isBlob')(new Blob([])), true)
  assert.equal(load('isFile')(new File([], 'file')), true)
  assert.equal(load('isEl')({ nodeType: 1 }), true)
  assert.equal(load('isEl')({ nodeType: '1' }), false)
})

test('platform selectors preserve the host reference and detect mini-program capability', () => {
  assert.equal(load('root'), global)
  assert.equal(load('isMiniProgram'), false)
  assert.equal(browser('isMiniProgram', 'entry', 'var wx = { openLocation: function () {} };'), true)
  assert.equal(browser('isMiniProgram', 'entry', 'var wx = { openLocation: true };'), false)
  assert.equal(browser('root', 'entry === window', 'var document = { nodeType: 9 }; var window = { document };'), true)
  const uniqId = load('uniqId')
  const previous = Number(uniqId())
  assert.equal(uniqId('node-'), `node-${previous + 1}`)
  assert.equal(uniqId(0), `${previous + 2}`)
})

test('stringify differentiates cycles from shared references and describes special values', () => {
  const stringify = load('stringify')
  const leaf = { missing: undefined, regexp: /x/gi }
  const root = { left: leaf, right: leaf }
  leaf.self = leaf
  leaf.root = root
  const data = JSON.parse(stringify(root, 2))
  assert.deepEqual(data, {
    left: { missing: null, regexp: '[Regexp /x/gi]', self: '[Circular ~.left]', root: '[Circular ~]' },
    right: { missing: null, regexp: '[Regexp /x/gi]', self: '[Circular ~.right]', root: '[Circular ~]' },
  })
  function f() { return 1 }
  assert.equal(JSON.parse(stringify(f)), `[Function ${f}]`)
  assert.equal(stringify(undefined), 'null')
  assert.equal(stringify({ x: { toJSON: () => 'value' } }), '{"x":"value"}')
})
