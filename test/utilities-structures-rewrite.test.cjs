// SPDX-License-Identifier: MIT
'use strict'

const assert = require('node:assert/strict')
const path = require('node:path')
const { test } = require('node:test')

const packageDir = process.env.UTILITIES_TEST_PACKAGE
const load = name => require(packageDir ? path.resolve(packageDir, name) : `@scrcpy-plus/utilities/${name}`)
const names = 'BloomFilter Caseless HashTable Heap LinkedList Lru PriorityQueue PseudoMap Queue QuickLru Stack Trie Wrr'.split(' ')
const { BloomFilter, Caseless, HashTable, Heap, LinkedList, Lru, PriorityQueue, PseudoMap,
  Queue, QuickLru, Stack, Trie, Wrr } = Object.fromEntries(names.map(name => [name, load(name)]))

test('deep paths export the historical Class constructors and allow subclass hooks', () => {
  const Class = load('Class')
  for (const name of names) {
    const ctor = load(name)
    if (ctor === Map) continue
    assert.equal(ctor.length, 0)
    assert.equal(ctor.prototype.constructor, ctor)
    assert.equal(Object.getPrototypeOf(ctor.prototype), Class.Base.prototype)
    assert.deepEqual(Object.keys(ctor), name === 'LinkedList'
      ? ['extend', 'inherits', 'methods', 'statics', 'Node']
      : ['extend', 'inherits', 'methods', 'statics'])
  }
  const Derived = Queue.extend({
    className: 'TestQueue',
    initialize(item) {
      this.callSuper(Queue, 'initialize', [])
      this.enqueue(item)
    },
  })
  const queue = new Derived(42)
  assert.equal(queue instanceof Queue, true)
  assert.equal(queue.toString(), 'TestQueue')
  assert.equal(queue.dequeue(), 42)
})

test('BloomFilter preserves membership, collisions and degenerate bucket counts', () => {
  const filter = new BloomFilter(256, 3)
  assert.equal(filter.test('where'), false)
  filter.add('where')
  filter.add('')
  filter.add('🍀')
  for (const value of ['where', '', '🍀']) assert.equal(filter.test(value), true)
  assert.throws(() => filter.add(null), TypeError)
  const oneBucket = new BloomFilter(1, 4)
  assert.equal(oneBucket.test('other'), false)
  oneBucket.add('one')
  assert.equal(oneBucket.test('other'), true)
  assert.equal(new BloomFilter(0, 3).test('anything'), true)
  assert.equal(new BloomFilter(32, 0).test('anything'), true)
  assert.throws(() => new BloomFilter(-1), RangeError)
})

test('Caseless scans the current own keys and preserves the first spelling', () => {
  const original = Object.assign(Object.create({ inherited: 12 }), { ETag: 1, etag: 2, '': 3, undefined: 4 })
  const values = new Caseless(original)
  assert.equal(values.getKey('eTAG'), 'ETag')
  values.set('eTAG', 8)
  assert.equal(original.ETag, 8)
  assert.equal(original.etag, 2)
  assert.equal(values.has('inherited'), false)
  assert.equal(values.getKey(''), '')
  assert.equal(values.has(''), false)
  values.remove('no match')
  assert.equal(Object.hasOwn(original, 'undefined'), false)
  delete original.ETag
  assert.equal(values.get('ETAG'), 2)
})

test('HashTable handles colliding keys, present undefined, and marker-key quirks', () => {
  const table = new HashTable(1)
  table.set('alpha', undefined)
  table.set('beta', 2)
  table.set('alpha', 3)
  table.set('gamma', undefined)
  assert.equal(table.get('alpha'), 3)
  assert.equal(table.has('gamma'), true)
  assert.equal(table.get('gamma'), undefined)
  assert.equal(table.has('constructor'), false)
  table.set('__proto__', 9)
  assert.equal(table.get('__proto__'), 9)
  assert.equal(table.has('__proto__'), false)
  table.delete('alpha')
  table.delete('not stored')
  assert.equal(table.has('alpha'), false)
  assert.equal(table.get('beta'), 2)
  assert.throws(() => new HashTable(0).get('alpha'), TypeError)
})

test('Heap retains comparator receiver, argument order, and poll size transitions', () => {
  const trace = []
  const heap = new Heap(function (a, b) {
    trace.push([a, b, this === heap ? 'heap' : this])
    return (a ?? Infinity) - (b ?? Infinity)
  })
  assert.deepEqual([3, 1, 4, 2].map(value => heap.add(value)), [1, 2, 3, 4])
  assert.equal(heap.peek(), 1)
  assert.equal(heap.size, 4)
  assert.deepEqual(Array.from({ length: 5 }, () => heap.poll()), [1, 2, 3, 4, undefined])
  assert.deepEqual(trace, [
    [3, 1, 'heap'], [1, 4, 'heap'], [3, 2, 'heap'], [1, 2, 'heap'],
    [undefined, 2, undefined], [3, 2, undefined], [4, 3, undefined],
  ])
  heap.clear()
  assert.equal(heap.size, 0)
  assert.equal(heap.peek(), undefined)
})

test('LinkedList keeps public node identity and explicit removal clears links', () => {
  const list = new LinkedList()
  list.push(2)
  const middle = list.head
  list.unshift(1)
  list.push(3)
  assert.equal(middle instanceof LinkedList.Node, true)
  assert.equal(list.head.next, middle)
  assert.equal(list.tail.prev, middle)
  assert.equal(list.find(value => value === 2), middle)
  assert.throws(() => new LinkedList().rmNode(middle), /does not belong/)
  list.rmNode(middle)
  assert.deepEqual([middle.list, middle.prev, middle.next], [null, null, null])
  assert.equal(list.head.next, list.tail)
  const tail = list.tail
  assert.equal(list.pop(), 3)
  assert.equal(tail.list, list)
  assert.equal(tail.prev, list.head)
  assert.equal(list.shift(), 1)
  assert.equal(list.head, null)
  assert.equal(list.tail, null)
  assert.equal(list.size, 0)
})

test('LinkedList forEach follows live links and distinguishes omitted context', () => {
  const list = new LinkedList()
  list.push('a')
  const seen = []
  list.forEach(function (value, index, listArg) {
    assert.equal(this, list)
    assert.equal(listArg, list)
    seen.push([value, index])
    if (index === 0) list.push('b')
  })
  assert.deepEqual(seen, [['a', 0], ['b', 1]])
  list.forEach(function () { assert.equal(this, undefined) }, undefined)
  assert.deepEqual(list.toArr(), ['a', 'b'])
})

test('Lru promotes on get and set, not on has, and evicts only after insertion', () => {
  const cache = new Lru(2)
  cache.set('a', undefined)
  cache.set('b', 2)
  assert.equal(cache.has('a'), true)
  assert.equal(cache.get('a'), undefined)
  cache.set('c', 3)
  assert.equal(cache.has('a'), true)
  assert.equal(cache.has('b'), false)
  cache.set('a', 4)
  assert.equal(cache.has('c'), true)
  cache.set('d', 5)
  assert.equal(cache.has('c'), false)
  assert.equal(cache.get('a'), 4)
  cache.remove('a')
  assert.equal(cache.has('a'), false)
  cache.clear()
  assert.equal(cache.has('d'), false)
  const empty = new Lru(0)
  empty.set('x', 1)
  assert.equal(empty.has('x'), false)
})

test('PriorityQueue reverses comparator results but retains the historical falsy dequeue rule', () => {
  const seen = []
  const queue = new PriorityQueue(function (a, b) {
    seen.push([a.weight, b.weight, this])
    return a.weight - b.weight
  })
  const low = { weight: 1 }
  const high = { weight: 4 }
  queue.enqueue(low)
  queue.enqueue(high)
  assert.equal(queue.peek(), high)
  assert.equal(queue.dequeue(), high)
  assert.equal(queue.dequeue(), low)
  assert.deepEqual(seen, [[1, 4, undefined]])
  const zeros = new PriorityQueue()
  zeros.enqueue(0)
  assert.equal(zeros.peek(), 0)
  assert.equal(zeros.dequeue(), undefined)
  assert.equal(zeros.size, 1)
  assert.equal(zeros.peek(), undefined)
  zeros.clear()
  assert.equal(zeros.size, 0)
})

test('PseudoMap keeps native Map identity or the legacy coercing fallback', () => {
  const map = new PseudoMap([['2', 'two'], ['1', 'one']])
  const keyA = {}
  const keyB = {}
  const context = {}
  const seen = []
  map.forEach(function (value, key, source) {
    assert.equal(this, context)
    seen.push([key, value, source])
  }, context)
  const result = map.set(keyA, undefined)
  if (PseudoMap === Map) {
    assert.equal(result, map)
    assert.equal(map.has(keyA), true)
    assert.deepEqual(seen, [['2', 'two', map], ['1', 'one', map]])
    map.set(keyB, 12)
    assert.equal(map.get(keyA), undefined)
    assert.equal(map.size, 4)
    assert.equal(map.delete(keyA), true)
  } else {
    assert.equal(result, undefined)
    assert.equal(map.has(keyA), false)
    assert.deepEqual(seen, [['1', 'one', undefined], ['2', 'two', undefined]])
    assert.equal(map.has('toString'), true)
    map.set(keyB, 12)
    assert.equal(map.get(keyA), 12)
    assert.equal(map.size, 3)
    assert.equal(map.delete(keyA), undefined)
    map.size = 99
    assert.equal(map.size, 2)
  }
  const copy = new PseudoMap(map)
  map.clear()
  assert.equal(map.size, 0)
  assert.equal(copy.get('2'), 'two')
})

test('Queue and Stack expose snapshots without losing their distinct traversal order', () => {
  for (const [Ctor, put, take, order] of [[Queue, 'enqueue', 'dequeue', [0, 2]], [Stack, 'push', 'pop', [2, 0]]]) {
    const container = new Ctor()
    assert.equal(container[put](0), 1)
    assert.equal(container[put](2), 2)
    const snapshot = container.toArr()
    assert.deepEqual(snapshot, order)
    snapshot[0] = 'outside'
    assert.equal(container.peek(), order[0])
    const observed = []
    container.forEach(function (item, index, source) {
      assert.equal(this, container)
      assert.equal(source, container)
      observed.push([item, index])
      if (index === 0) source.clear()
    })
    assert.deepEqual(observed, order.map((item, index) => [item, index]))
    assert.equal(container[take](), undefined)
    container[put](false)
    container.forEach(function () { assert.equal(this, undefined) }, undefined)
    assert.equal(container[take](), false)
    assert.equal(container.size, 0)
  }
})

test('QuickLru promotes old entries and preserves the generation counter across clear', () => {
  const cache = new QuickLru(1)
  cache.set('a', 1)
  cache.set('b', 2)
  assert.equal(cache.get('a'), 1)
  cache.set('c', 3)
  assert.equal(cache.has('a'), true)
  assert.equal(cache.has('b'), false)
  cache.remove('a')
  assert.equal(cache.get('a'), undefined)
  cache.set('undef', undefined)
  assert.equal(cache.has('undef'), false)

  const reused = new QuickLru(2)
  reused.set('a', 1)
  reused.set('b', 2)
  reused.clear()
  for (const key of ['c', 'd', 'e', 'f']) reused.set(key, key)
  assert.equal(reused.has('c'), false)
  assert.equal(reused.has('d'), true)
})

test('Trie preserves empty words, duplicate removal, traversal order and node reuse', () => {
  const trie = new Trie()
  for (const key of ['', 'cat', 'car', 'cab', 'c2', 'c1', '🍀x', '🍀y', 'cat']) trie.add(key)
  assert.deepEqual(trie.words(''), ['', 'c1', 'c2', 'cat', 'car', 'cab', '🍀x', '🍀y'])
  trie.remove('cat')
  assert.equal(trie.has('cat'), false)
  assert.deepEqual(trie.words('cat'), [])
  trie.remove('not added')
  trie.remove('cab')
  trie.add('caz')
  assert.deepEqual(trie.words('c'), ['c1', 'c2', 'car', 'caz'])
  trie.remove('')
  assert.equal(trie.has(''), false)
  trie.clear()
  assert.deepEqual(trie.words(''), [])
})

test('Wrr preserves weighted sequence, resets on updates, and distinguishes initial from cleared state', () => {
  const scheduler = new Wrr()
  assert.equal(scheduler.size, undefined)
  assert.throws(() => scheduler.next(), TypeError)
  scheduler.set('a', 4)
  for (const weight of [NaN, Infinity, -1]) {
    assert.throws(() => scheduler.set('a', weight), RangeError)
    assert.equal(scheduler.get('a'), 4)
    assert.equal(scheduler.next(), 'a')
  }
  scheduler.set('b', 2)
  scheduler.set('zero', 0)
  assert.equal(scheduler.size, 3)
  assert.deepEqual(Array.from({ length: 6 }, () => scheduler.next()), ['a', 'a', 'b', 'a', 'a', 'b'])
  scheduler.set('b', 4)
  assert.equal(scheduler.get('b'), 4)
  assert.deepEqual(Array.from({ length: 6 }, () => scheduler.next()), ['a', 'b', 'a', 'b', 'a', 'b'])
  scheduler.remove('a')
  assert.equal(scheduler.next(), 'b')
  scheduler.clear()
  assert.equal(scheduler.size, 0)
  assert.equal(scheduler.next(), undefined)
})

test('Wrr schedules decimal weights in exact units and rejects unrepresentable changes atomically', () => {
  const scheduler = new Wrr()
  scheduler.set('zero', 0)
  assert.equal(scheduler.next(), undefined)
  scheduler.set('a', 0.1)
  scheduler.set('b', 0.7)
  assert.equal(scheduler.get('a'), 0.1)
  assert.equal(scheduler.next(), 'b')
  for (const weight of [0.0000001, Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => scheduler.set('a', weight), RangeError)
    assert.equal(scheduler.get('a'), 0.1)
  }
  assert.deepEqual(Array.from({ length: 7 }, () => scheduler.next()), ['b', 'b', 'b', 'b', 'b', 'a', 'b'])
  const counts = { a: 0, b: 0, zero: 0 }
  for (let i = 0; i < 10000; i++) counts[scheduler.next()]++
  assert.deepEqual(counts, { a: 1250, b: 8750, zero: 0 })
  scheduler.remove('b')
  scheduler.set('a', Number.MAX_SAFE_INTEGER)
  assert.equal(scheduler.next(), 'a')
  assert.throws(() => scheduler.set('b', 0.5), RangeError)
  assert.equal(scheduler.size, 2)
})

test('missing constructor arguments ignore inherited argument slots', () => {
  let filter, table, heap, priority
  Object.defineProperties(Object.prototype, {
    0: { value: (a, b) => b - a, writable: true, configurable: true },
    1: { value: 7, writable: true, configurable: true },
  })
  try {
    filter = new BloomFilter()
    table = new HashTable()
    heap = new Heap()
    priority = new PriorityQueue()
  } finally {
    delete Object.prototype[0]
    delete Object.prototype[1]
  }
  assert.equal(filter._k, 3)
  assert.equal(table._buckets.length, 32)
  heap.add(2); heap.add(1)
  priority.enqueue(1); priority.enqueue(2)
  assert.equal(heap.peek(), 1)
  assert.equal(priority.peek(), 2)
})
