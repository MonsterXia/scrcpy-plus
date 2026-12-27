// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const path = require('node:path')
const { test } = require('node:test')

const packageDir = process.env.UTILITIES_TEST_PACKAGE
const load = name => require(packageDir ? path.resolve(packageDir, name) : `@scrcpy-plus/utilities/${name}`)
const [average, max, min, sum, precision, toInt, clamp, isClose, isEven, isOdd,
  isInt, isFinite, isNumeric, isPrime, fibonacci, gcd, isLeapYear, ordinal, range] =
  ('average max min sum precision toInt clamp isClose isEven isOdd isInt isFinite ' +
    'isNumeric isPrime fibonacci gcd isLeapYear ordinal range').split(' ').map(load)

function check(fn, cases) {
  for (const [args, expected] of cases) assert.deepEqual(fn(...args), expected, JSON.stringify(args))
}

function tracedNumber(value, trace, label) {
  return { [Symbol.toPrimitive](hint) { trace.push(`${label}:${hint}`); return value } }
}

test('sum and average fold arguments left to right, including JavaScript addition', () => {
  check(sum, [[[], 0], [[-0], 0], [[-4, 2, 6], 4], [[1e16, 1, -1e16], 0],
    [['2', 3], '023'], [[null, true, '3'], '13'], [[Infinity, -Infinity], NaN]])
  check(average, [[[], NaN], [[-0], 0], [[-4, 2, 6], 4 / 3], [[1e16, 1, -1e16], 0],
    [['2', 3], 11.5], [[undefined, 2], NaN], [[Infinity, 2], Infinity]])
  for (const pair of [[sum, 5], [average, 2.5]]) {
    const trace = []
    assert.equal(pair[0](tracedNumber(2, trace, 'a'), tracedNumber(3, trace, 'b')), pair[1])
    assert.deepEqual(trace, ['a:default', 'b:default'])
  }
  assert.throws(() => sum(1n), TypeError)
})

test('max and min keep argument identity on ties and only keep NaN if it starts as the winner', () => {
  for (const pick of [max, min]) {
    check(pick, [[[], undefined], [[NaN, 0, 1], NaN], [[0, NaN], 0], [[-0, 0], -0], [[0, -0], 0]])
    const trace = []
    const first = tracedNumber(3, trace, 'first')
    const second = tracedNumber(3, trace, 'second')
    assert.equal(pick(first, second), first)
    assert.deepEqual(trace, ['second:number', 'first:number'])
    assert.equal(pick(1, '1'), 1)
    assert.equal(pick('1', 1), '1')
  }
  check(max, [[[2, -6, 1.5, NaN, 9], 9], [[-Infinity, 3, Infinity], Infinity], [['10', '2'], '2']])
  check(min, [[[2, -6, 1.5, NaN, 9], -6], [[-Infinity, 3, Infinity], -Infinity], [['10', '2'], '10']])
})

test('precision uses the legacy exponential prefix and rejects non-exponential results', () => {
  check(precision, [[[0], 0], [[-123.456], 3], [[1.234e-8], 11], [[1.234e-20], 5],
    [[1e-10], 1], [[1e21], 0], [[Number.MIN_VALUE], 3]])
  assert.equal(precision(new Number(0.125)), 3)
  assert.equal(precision({ toExponential() { return '1.25e-2' } }), 4)
  for (const value of [undefined, null, '1.2', NaN, Infinity, -Infinity]) {
    assert.throws(() => precision(value), TypeError)
  }
})

test('toInt keeps Utilities conversion, truncation and signed-zero distinctions', () => {
  check(toInt, [[[], 0], [[null], 0], [[false], 0], [[true], 1], [[''], 0], [[NaN], 0],
    [[-0], -0], [['-0'], 0], [[-0.2], 0], [[-2.8], -2], [['-4.8'], -4], [['0x12'], 18],
    [[' 1e2 '], 100], [['7px'], NaN], [[Infinity], NaN], [[-Infinity], NaN]])
  const calls = []
  assert.equal(toInt({ valueOf() { calls.push('valueOf'); return '12.75' } }), 12)
  const boxed = new Number(10)
  boxed.valueOf = () => { calls.push('boxed'); return calls.length === 2 ? 3.5 : 8 }
  assert.equal(toInt(boxed), 7.5)
  assert.deepEqual(calls, ['valueOf', 'boxed', 'boxed'])
  assert.throws(() => toInt(Symbol('number')), TypeError)
  assert.throws(() => toInt(1n), TypeError)
})

test('clamp overloads apply lower before upper and return arguments without conversion', () => {
  check(clamp, [[[], undefined], [[-10, -5, 5], -5], [[-10, 5], -10], [[10, 5], 5],
    [[10, 5, undefined], 5], [[10, undefined, 5], 5], [[-1, 5, 0], 5], [[6, 5, 0], 0],
    [[5, 5, 0], 0], [[-0, 0, 3], -0], [[NaN, -1, 1], NaN], [[10, NaN], 10],
    [[10, null], null], [[10, '5'], '5']])
  const trace = []
  const lower = tracedNumber(1, trace, 'lower')
  const upper = tracedNumber(8, trace, 'upper')
  assert.equal(clamp(0, lower, upper), lower)
  assert.deepEqual(trace, ['lower:number'])
})

test('isClose uses tagged tolerances and retains arithmetic with infinities and NaN', () => {
  check(isClose, [[[1, 1 + 1e-10], true], [[1, 1 + 1e-8], false], [[10, 11, 0.1], true],
    [[0, 0.25, 0, 0.25], true], [[10, 11, '0.5'], false], [[10, 11, {}], false],
    [[10, 11, new Number(0.5)], true], [['10', '11', 0.1], true], [[0, -0, 0, 0], true],
    [[5, 5, -1, -1], false], [[1, 1, NaN], false], [[Infinity, Infinity], false],
    [[Infinity, 1], true], [[Infinity, 1, 0], false], [[NaN, 1, 1, 1], false]])
  const trace = []
  assert.equal(isClose(tracedNumber(3, trace, 'a'), tracedNumber(3, trace, 'b')), true)
  assert.deepEqual(trace, ['a:number', 'b:number', 'a:number', 'b:number'])
})

test('integer and parity checks share Utilities numeric tagging and remainder rules', () => {
  for (const [value, integer, even, odd] of [
    [0, true, true, false], [-0, true, true, false], [-3, true, false, true], [-4, true, true, false],
    [1.5, false, false, false], [Number.MAX_VALUE, true, true, false], [NaN, false, false, false],
    [Infinity, false, false, false], ['2', false, false, false], [null, false, false, false],
    [true, false, false, false], [1n, false, false, false], [new Number(5), true, false, true],
    [new Number(2.5), false, false, false],
  ]) {
    assert.equal(isInt(value), integer)
    assert.equal(isEven(value), even)
    assert.equal(isOdd(value), odd)
  }
  const trace = []
  const boxed = tracedNumber(3, trace, 'tagged')
  boxed[Symbol.toStringTag] = 'Number'
  assert.equal(isOdd(boxed), true)
  assert.deepEqual(trace, ['tagged:number', 'tagged:number'])
})

test('finite and numeric checks differ on commas and arrays and retain their coercion order', () => {
  for (const [value, finite, numeric] of [
    [3, true, true], [' -0x10 ', false, false], ['0x10', true, true], ['5e2', true, true],
    ['1,234.5', false, true], ['1,,2', false, true], [new String(',9'), false, true],
    [new Number(5), true, true], [['42'], true, false], [[], false, false], ['12px', false, false],
    ['', false, false], [' ', false, false], ['Infinity', false, false], [NaN, false, false],
    [true, false, false], [null, false, false], [undefined, false, false],
  ]) {
    assert.equal(isFinite(value), finite)
    assert.equal(isNumeric(value), numeric)
  }
  const trace = []
  const value = tracedNumber(42, trace, 'value')
  assert.equal(isFinite(value), true)
  assert.deepEqual(trace.splice(0), ['value:number', 'value:string'])
  assert.equal(isNumeric(value), true)
  assert.deepEqual(trace, ['value:string', 'value:number', 'value:string'])
  for (const unsupported of [1n, Symbol('number')]) {
    assert.throws(() => isFinite(unsupported), TypeError)
    assert.throws(() => isNumeric(unsupported), TypeError)
  }
})

test('isNumeric follows the array-detection fallback even when the native result differs', () => {
  const isArr = load('isArr')
  const objectWithArrayTag = { [Symbol.toStringTag]: 'Array', valueOf: () => 42, toString: () => '42' }
  const arrayWithoutArrayTag = ['42']
  arrayWithoutArrayTag[Symbol.toStringTag] = 'Object'
  for (const value of [objectWithArrayTag, arrayWithoutArrayTag]) {
    assert.equal(isFinite(value), true)
    assert.equal(isNumeric(value), !isArr(value))
  }
})

test('isPrime includes the square-root divisor and does not add an integer gate', () => {
  check(isPrime, [[[2], true], [[3], true], [[9], false], [[49], false], [[81], false],
    [[97], true], [[1], false], [[0], false], [[-3], false], [[2.5], true], [[4.5], true],
    [['11'], true], [[NaN], false], [[-Infinity], false], [[], false]])
  const trace = []
  assert.equal(isPrime(tracedNumber(49, trace, 'value')), false)
  assert.deepEqual(trace, Array(7).fill('value:number'))
})

test('fibonacci retains base cases, fraction recurrence and the replaceable cache', () => {
  const original = fibonacci.cache
  try {
    fibonacci.cache = {}
    assert.equal(fibonacci(10), 55)
    assert.equal(fibonacci.cache[8], 21)
    assert.equal(fibonacci(2.5), 2)
    assert.equal(fibonacci(-1.5), -1.5)
    fibonacci.cache = {}
    assert.equal(fibonacci(-0), -0)
    assert.equal(fibonacci(0), -0)
    fibonacci.cache = Object.assign(Object.create(null), { 2: 20 })
    assert.equal(fibonacci(4), 41)
    assert.equal(fibonacci(2), 20)
    assert.throws(() => fibonacci(NaN), RangeError)
  } finally {
    fibonacci.cache = original
  }
})

test('fibonacci cache callbacks observe recursive lookup and assignment in their original order', () => {
  const original = fibonacci.cache
  try {
    const trace = []
    fibonacci.cache = new Proxy({ 2: 20 }, {
      getOwnPropertyDescriptor(target, key) { trace.push(`has:${key}`); return Reflect.getOwnPropertyDescriptor(target, key) },
      get(target, key) { trace.push(`get:${key}`); return target[key] },
      set(target, key, value) { trace.push(`set:${key}=${value}`); return Reflect.set(target, key, value) },
    })
    assert.equal(fibonacci(4), 41)
    assert.deepEqual(trace, ['has:4', 'has:3', 'has:2', 'get:2', 'has:1', 'set:1=1', 'get:1',
      'set:3=21', 'get:3', 'has:2', 'get:2', 'set:4=41', 'get:4'])

    const first = Object.freeze({ 2: 5 })
    fibonacci.cache = first
    assert.equal(fibonacci(3), undefined) // Legacy non-strict writes to a frozen cache.
    const second = {}
    const callback = {
      [Symbol.toPrimitive](hint) {
        if (hint === 'default') { fibonacci.cache = second; return '2' }
        throw new Error('A cache hit must not evaluate the recurrence')
      },
    }
    assert.equal(fibonacci(callback), 5)
    assert.equal(fibonacci.cache, second)
  } finally {
    fibonacci.cache = original
  }
})

test('gcd preserves Euclidean remainder signs and the zero base case', () => {
  check(gcd, [[[121, 44], 11], [[44, 121], 11], [[0, -8], -8], [[-12, 8], -4],
    [[12, -8], 4], [[-12, -8], -4], [[-0, 0], -0], [[7.5, 2.5], 2.5], [['7', 0], '7']])
  for (const args of [[2, NaN], [Infinity, 2], [2, Infinity], [5, '0']]) {
    assert.throws(() => gcd(...args), RangeError)
  }
})

test('Gregorian leap year uses the 400, 4 and 100 checks in order', () => {
  check(isLeapYear, [[[1900], false], [[2000], true], [[2024], true], [[2025], false],
    [[0], true], [[-400], true], [[-100], false], [['2400'], true], [[2024.5], false], [[NaN], false]])
  const trace = []
  assert.equal(isLeapYear(tracedNumber(2004, trace, 'year')), true)
  assert.deepEqual(trace, Array(3).fill('year:number'))
  assert.throws(() => isLeapYear(2000n), TypeError)
})

test('ordinal handles teen exceptions, signed remainders and original-value formatting', () => {
  check(ordinal, [[[0], '0th'], [[1], '1st'], [[2], '2nd'], [[3], '3rd'], [[111], '111th'],
    [[112], '112th'], [[113], '113th'], [[121], '121st'], [[-21], '-21th'], [[1.1], '1.1th'],
    [['002'], '002nd'], [[NaN], 'NaNth'], [[], 'undefinedth']])
  const trace = []
  assert.equal(ordinal({
    [Symbol.toPrimitive](hint) { trace.push(hint); return hint === 'default' ? 'first' : 1 },
  }), 'firstst')
  assert.deepEqual(trace, ['number', 'number', 'default'])
})

test('range supports both forms, default descending steps and explicit incompatible directions', () => {
  check(range, [[[], []], [[0], []], [[4], [0, 1, 2, 3]], [[-4], [0, -1, -2, -3]],
    [[5, null, 2], [0, 2, 4]], [[7, 1, 0], [7, 6, 5, 4, 3, 2]], [[7, 1, -2], [7, 5, 3]],
    [[7, 1, 2], []], [[1, 7, -1], []], [[3, 3], []], [[-0, 2], [-0, 1]],
    [[0, 0.4, 0.1], [0, 0.1, 0.2, 0.30000000000000004]], [['2', 5], ['2', '21', '211']],
    [[0, 3, '1'], [0, '01', '011']], [[NaN], []], [[0, 3, NaN], [0, 1, 2]]])
  for (const args of [[0, NaN], [0, Infinity], [0, 2 ** 32]]) {
    assert.throws(() => range(...args), RangeError)
  }
})

test('sum and average do not need a native array reduction', () => {
  const reduce = Array.prototype.reduce
  let results
  try {
    Array.prototype.reduce = undefined
    results = [sum(2, 4), average(2, 4)]
  } finally {
    Array.prototype.reduce = reduce
  }
  assert.deepEqual(results, [6, 3])
})
