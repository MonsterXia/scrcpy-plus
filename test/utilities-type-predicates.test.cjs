// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { test } = require('node:test')
const { runInNewContext } = require('node:vm')

const names = [
  'isArgs', 'isArrBuffer', 'isAsyncFn', 'isBool', 'isDate', 'isErr', 'isFn',
  'isGeneratorFn', 'isMap', 'isNil', 'isNull', 'isNum', 'isObj', 'isPrimitive',
  'isRegExp', 'isSet', 'isStr', 'isSymbol', 'isUndef', 'isWeakMap', 'isWeakSet',
]
const predicates = Object.fromEntries(names.map(name => [name, require('@scrcpy-plus/utilities/' + name)]))

test('deep predicates preserve the primitive, boxed and cross-realm type contracts', () => {
  for (const [expression, matches] of [
    ['null', ['isNil', 'isNull', 'isPrimitive']],
    ['undefined', ['isNil', 'isPrimitive', 'isUndef']],
    ['false', ['isBool', 'isPrimitive']],
    ['Object(false)', ['isObj']],
    ['NaN', ['isNum', 'isPrimitive']],
    ['Object(Infinity)', ['isNum', 'isObj']],
    ['""', ['isPrimitive', 'isStr']],
    ['Object("x")', ['isObj', 'isStr']],
    ['Symbol()', ['isPrimitive', 'isSymbol']],
    ['Object(Symbol())', ['isObj']],
    ['0n', ['isPrimitive']],
    ['(function () { return arguments })()', ['isArgs', 'isObj']],
    ['new Uint8Array(2)', ['isObj']],
    ['new ArrayBuffer(2)', ['isArrBuffer', 'isObj']],
    ['new Date(NaN)', ['isDate', 'isObj']],
    ['/x/', ['isObj', 'isRegExp']],
    ['new TypeError()', ['isErr', 'isObj']],
    ['class Example {}', ['isFn', 'isObj']],
    ['async () => {}', ['isAsyncFn', 'isFn', 'isObj']],
    ['(function* () {})', ['isFn', 'isGeneratorFn', 'isObj']],
    ['(async function* () {})', ['isObj']],
    ['new Map()', ['isMap', 'isObj']],
    ['new Set()', ['isObj', 'isSet']],
    ['new WeakMap()', ['isObj', 'isWeakMap']],
    ['new WeakSet()', ['isObj', 'isWeakSet']],
  ]) {
    const value = runInNewContext('(' + expression + ')')
    assert.deepEqual(names.filter(name => predicates[name](value)), matches, expression)
  }
})

test('tag-based predicates read the tag once and preserve exceptions and Error ancestry', () => {
  for (const [name, tag] of [
    ['isArgs', 'Arguments'], ['isArrBuffer', 'ArrayBuffer'], ['isAsyncFn', 'AsyncFunction'],
    ['isDate', 'Date'], ['isErr', 'DOMException'], ['isFn', 'GeneratorFunction'],
    ['isGeneratorFn', 'GeneratorFunction'], ['isMap', 'Map'], ['isNum', 'Number'],
    ['isRegExp', 'RegExp'], ['isSet', 'Set'], ['isStr', 'String'],
    ['isWeakMap', 'WeakMap'], ['isWeakSet', 'WeakSet'],
  ]) {
    let reads = 0
    const error = new Error(name)
    const value = { get [Symbol.toStringTag]() { if (reads++) throw error; return tag } }
    assert.equal(predicates[name](value), true, name)
    assert.equal(reads, 1, name)
    assert.throws(() => predicates[name](value), err => err === error)
  }
  assert.equal(predicates.isErr(Object.create(Error.prototype)), true)
  assert.equal(predicates.isErr({ message: 'failed', name: 'Error' }), false)
})
