// SPDX-License-Identifier: MIT
'use strict'

const assert = require('node:assert/strict')
const path = require('node:path')
const { test } = require('node:test')

const packageDir = process.env.UTILITIES_TEST_PACKAGE
const load = name => require(packageDir ? path.resolve(packageDir, name) : `@scrcpy-plus/utilities/${name}`)
const { binarySearch, bubbleSort, heapSort, insertionSort, mergeSort, naturalSort, quickSort,
  selectionSort, shellSort, sortBy, sortKeys, isSorted, swap } = Object.fromEntries(
  ('binarySearch bubbleSort heapSort insertionSort mergeSort naturalSort quickSort selectionSort ' +
    'shellSort sortBy sortKeys isSorted swap').split(' ').map(name => [name, load(name)]))

const algorithms = [bubbleSort, heapSort, insertionSort, mergeSort, quickSort, selectionSort, shellSort]
const numericWithMissingLast = (a, b) => (a ?? Infinity) - (b ?? Infinity)

test('binarySearch uses the lower midpoint and calls again on misses without rereading the slot', () => {
  assert.equal(binarySearch([], 1, null), -1)
  assert.equal(binarySearch([3, 3, 3, 3], 3), 1)
  assert.equal(binarySearch([8, 5, 1], 5, (a, b) => b - a), 1)
  assert.equal(binarySearch([1], 1, () => '0'), -1)
  const calls = []
  const data = [1, 3, 5]
  Object.defineProperty(data, 1, { get() { calls.push('read'); return 3 } })
  assert.equal(binarySearch(data, 5, (a, b) => { calls.push([a, b]); return a - b }), 2)
  assert.deepEqual(calls, ['read', [3, 5], [3, 5], [5, 5]])
  let count = 0
  assert.equal(binarySearch([1, 3, 5], 5, () => [10, -10, 0][count++]), 2)
  assert.equal(count, 3)
  assert.equal(binarySearch(Array(1), 'missing'), 0)
})

test('isSorted visits adjacent pairs until the first positive comparison', () => {
  const pairs = []
  assert.equal(isSorted([1, , 0, -1], (a, b) => {
    pairs.push([a, b])
    return a === undefined ? 1 : NaN
  }), false)
  assert.deepEqual(pairs, [[1, undefined], [undefined, 0]])
  assert.equal(isSorted([3, 3, 2], (a, b) => b - a), true)
  assert.equal(isSorted(Array(1), null), true)
  assert.equal(isSorted([]), true)
  assert.equal(isSorted([3, , 1]), true)
})

test('isSorted exposes the live default used by searching and comparison sorts', () => {
  const original = isSorted.defComparator
  try {
    isSorted.defComparator = (a, b) => b - a
    assert.equal(isSorted([3, 2, 1]), true)
    assert.equal(binarySearch([9, 5, 3], 3, undefined), 2)
    assert.deepEqual(insertionSort([1, 3, 2]), [3, 2, 1])
    assert.deepEqual(mergeSort([1, 3, 2]), [3, 2, 1])
    // sortKeys snapshots the comparator at module load rather than per call.
    assert.deepEqual(Object.keys(sortKeys({ b: 0, a: 0 })), ['a', 'b'])
  } finally {
    isSorted.defComparator = original
  }
})

test('comparison sorts retain pair order and the in-place vs copy contract', () => {
  const traces = [
    [[1, 3], [4, 3], [3, 1], [2, 4], [2, 3], [2, 1]],
    [[3, 1], [1, 4], [3, 2], [1, 2], [undefined, 2], [3, 2], [4, 3]],
    [[1, 3], [4, 3], [2, 4], [2, 3], [2, 1]],
    [[3, 1], [4, 2], [1, 2], [3, 2], [3, 4]],
    [[3, 1], [2, 1], [4, 1], [1, 1], [3, 4], [4, 4], [2, 4], [3, 3], [2, 3]],
    [[1, 3], [4, 1], [2, 1], [4, 3], [2, 3], [3, 4]],
    [[4, 3], [1, 3], [4, 3], [2, 4], [2, 3], [2, 1]],
  ]
  algorithms.forEach((sort, index) => {
    const input = [3, 1, 4, 2]
    const seen = []
    const result = sort(input, (a, b) => { seen.push([a, b]); return numericWithMissingLast(a, b) })
    assert.deepEqual(result, [1, 2, 3, 4])
    assert.equal(result === input, sort !== mergeSort)
    if (sort === mergeSort) assert.deepEqual(input, [3, 1, 4, 2])
    assert.deepEqual(seen, traces[index])
    const empty = []
    assert.equal(sort(empty, null), empty)
  })
})

test('comparison sorts retain each algorithm’s writes to sparse arrays', () => {
  for (const sort of algorithms) {
    const input = Array(4)
    input[1] = 2
    input[3] = 1
    const expected = [1, 2, undefined, undefined]
    if (sort === selectionSort) delete expected[2]
    assert.deepEqual(sort(input, numericWithMissingLast), expected)
    if (sort === mergeSort) assert.deepEqual(Object.keys(input), ['1', '3'])
  }
  const onlyHole = Array(1)
  assert.equal(mergeSort(onlyHole, null), onlyHole)
  assert.equal(0 in onlyHole, false)
  const tied = ['a', 'b', 'c', 'd']
  assert.deepEqual(mergeSort(tied, () => 0), ['d', 'c', 'b', 'a'])
  assert.deepEqual(tied, ['a', 'b', 'c', 'd'])
})

test('shellSort can compare and exchange a negative predecessor property', () => {
  const input = [4, 3, 2, 1, 0]
  input[-1] = 5
  const expected = [0, 2, 3, 4, 5]
  expected[-1] = 1
  assert.equal(shellSort(input, numericWithMissingLast), input)
  assert.deepEqual(input, expected)
})

test('heapSort retains the heap receiver when adding and a bare comparison when polling', () => {
  const receivers = []
  const input = [3, 1, 2]
  assert.equal(heapSort(input, function (a, b) { receivers.push(this); return a - b }), input)
  const [adding, secondAdd, polling] = receivers
  assert.equal(adding, secondAdd)
  assert.equal(adding.constructor, load('Heap'))
  assert.equal(polling, undefined)
})

test('naturalSort keeps numeric chunks, underscore order, and the native treatment of holes', () => {
  const values = ['img12', '_img', undefined, 'img2', 'img002', null, 'img0', 'img00']
  values.length++
  const expected = [null, 'img0', 'img00', 'img002', 'img2', 'img12', '_img', undefined]
  expected.length++
  assert.equal(naturalSort(values), values)
  assert.deepEqual(values, expected)
  assert.equal(naturalSort.comparator('a10', 'a2'), 8)
  assert.equal(naturalSort.comparator(' ', 'z'), -1)
  assert.equal(naturalSort.comparator('  ', '0'), 1)
  assert.equal(naturalSort.comparator(null, undefined), 0)
})

test('naturalSort calls conversions left to right and uses its own comparator, not a replacement property', () => {
  const trace = []
  const comparator = naturalSort.comparator
  try {
    assert.equal(comparator(
      { toString() { trace.push('left'); return 'file02' } },
      { toString() { trace.push('right'); return 'file2' } },
    ), -1)
    assert.deepEqual(trace, ['left', 'right'])
    naturalSort.comparator = () => 0
    assert.deepEqual(naturalSort(['file9', 'file2']), ['file2', 'file9'])
    const input = ['file9', 'file2']
    const returned = ['custom sort result']
    input.sort = function (compare) {
      assert.equal(compare, comparator)
      assert.equal(this, input)
      return returned
    }
    assert.equal(naturalSort(input), returned)
  } finally {
    naturalSort.comparator = comparator
  }
})

test('sortBy evaluates every criterion once in collection order, including holes', () => {
  const first = { rank: 2 }
  const second = { rank: 1 }
  const tie = { rank: 1 }
  const values = [first, , second, tie]
  const context = {}
  const calls = []
  const sorted = sortBy(values, function (value, index, source) {
    assert.equal(this, context)
    assert.equal(source, values)
    calls.push([index, value])
    if (index === 0) source.push({ rank: -1 })
    return value?.rank
  }, context)
  assert.deepEqual(calls, [[0, first], [1, undefined], [2, second], [3, tie]])
  assert.deepEqual(sorted, [second, tie, first, undefined])
  assert.equal(1 in values, false)
  assert.deepEqual(sortBy([first, second, {}, tie], 'rank'), [second, tie, first, {}])
  assert.deepEqual(sortBy([2, 1, 1]), [1, 1, 2])
  const object = { b: 2, a: 1 }
  const keys = []
  assert.deepEqual(sortBy(object, (value, key) => { keys.push(key); return value }), [1, 2])
  assert.deepEqual(keys, ['b', 'a'])
})

test('sortKeys sorts key names before reading values, preserves sharing, and fills array holes', () => {
  const child = { b: 2, a: 1 }
  const list = [, child]
  list.extra = true
  const input = { z: child, b: list, a: child }
  input.self = input
  const options = { deep: true }
  const deep = sortKeys(input, options)
  assert.deepEqual(Object.keys(deep), ['a', 'b', 'self', 'z'])
  assert.notEqual(deep.a, child)
  assert.deepEqual(Object.keys(deep.a), ['a', 'b'])
  assert.equal(deep.a, deep.z)
  assert.equal(deep.b[1], deep.a)
  assert.equal(deep.self, deep)
  assert.equal(0 in deep.b, true)
  assert.equal('extra' in deep.b, false)
  assert.equal(options.comparator, isSorted.defComparator)
  const shallowOptions = {}
  assert.equal(sortKeys(input, shallowOptions).z, child)
  assert.equal(shallowOptions.deep, false)

  const order = []
  const fields = { get a() { order.push('a'); return 1 }, get b() { order.push('b'); return 2 } }
  const reversed = sortKeys(fields, { comparator(a, b) { order.push('compare'); return b.localeCompare(a) } })
  assert.deepEqual(Object.keys(reversed), ['b', 'a'])
  assert.deepEqual(order, ['compare', 'b', 'a'])
})

test('sortKeys follows native and fallback array detection without copying symbol keys', () => {
  const arrayTag = { 1: 'word', length: 3, [Symbol.toStringTag]: 'Array' }
  const result = sortKeys(arrayTag)
  if (load('isArr')(arrayTag)) assert.deepEqual(result, [undefined, 'word', undefined])
  else assert.deepEqual(result, { 1: 'word', length: 3 })
})

test('swap reads both properties before writing independently, including self-swaps', () => {
  const events = []
  const input = new Proxy([, 2], {
    get(target, key) { events.push(`get:${key}`); return target[key] },
    set(target, key, value) { events.push(`set:${key}:${value}`); target[key] = value; return true },
  })
  assert.equal(swap(input, 0, 1), input)
  assert.deepEqual(events.splice(0), ['get:0', 'get:1', 'set:0:2', 'set:1:undefined'])
  assert.equal(1 in input, true)
  swap(input, 1, 1)
  assert.deepEqual(events, ['get:1', 'get:1', 'set:1:undefined', 'set:1:undefined'])
  const frozen = Object.freeze([2, 1])
  assert.equal(swap(frozen, 0, 1), frozen)
  assert.equal(heapSort(frozen), frozen)
  assert.deepEqual(frozen, [2, 1])
})

test('quickSort retains the recursive error if an indexed getter prevents progress', () => {
  const { runInNewContext } = require('node:vm')
  // The timeout also guards the regression test against an iterative loop.
  const script = `
    const input = [0, 1];
    let index = 0;
    Object.defineProperty(input, '0', { get() { return [0, 1, 1][index++ % 3]; } });
    quickSort(input);
  `
  assert.throws(() => runInNewContext(script, { quickSort }, { timeout: 1000 }), { name: 'RangeError' })
})
