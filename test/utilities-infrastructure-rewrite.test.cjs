// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { test } = require('node:test')
const { compileFunction, createContext, runInContext } = require('node:vm')
const { Worker } = require('node:worker_threads')

const packageDir = path.resolve(process.env.UTILITIES_TEST_PACKAGE || path.join(__dirname, '../vendor/packages/utilities'))
const load = name => require(path.join(packageDir, name + '.js'))
const modules = ['Benchmark', 'Channel', 'HeapSnapshot', 'Promise', 'Semaphore', 'Trace', 'Tracing']

function withHost(name, dependencies, globals = {}, hostRequire = load) {
  const filename = path.join(packageDir, name + '.js')
  const local = { exports: {}, require: hostRequire }
  const evaluate = compileFunction(fs.readFileSync(filename, 'utf8'),
    ['require', 'module', 'exports', ...Object.keys(globals)], { filename })
  evaluate(id => Object.hasOwn(dependencies, id) ? dependencies[id] : hostRequire(id),
    local, local.exports, ...Object.values(globals))
  return local.exports
}

function withoutArrayMethod(method) {
  const context = createContext({ window: {}, document: { nodeType: 9 } })
  assert.equal(runInContext(`delete Array.prototype.${method}; typeof Array.prototype.${method}`, context), 'undefined')
  const cache = new Map()
  function loadLocal(name) {
    if (cache.has(name)) return cache.get(name).exports
    const filename = path.join(packageDir, name + '.js')
    const module = { exports: {} }
    cache.set(name, module)
    const evaluate = compileFunction(fs.readFileSync(filename, 'utf8'), ['require', 'module', 'exports'],
      { filename, parsingContext: context })
    evaluate(id => {
      assert.match(id, /^\.\/[\w$]+$/)
      return loadLocal(id.slice(2))
    }, module, module.exports)
    return module.exports
  }
  return loadLocal
}

test('all seven CommonJS deep imports match the Node and browser indexes', () => {
  const node = load('node')
  // Load only the selected browser entries. Unrelated index entries need a DOM.
  const source = fs.readFileSync(path.join(packageDir, 'browser.js'), 'utf8')
  const browser = {}
  const entries = source.split('\n').filter(line => modules.some(name => line.startsWith(`exports.${name} = `)))
  compileFunction(entries.join('\n'), ['exports', 'require'])(browser, load)
  for (const name of modules) {
    assert.equal(typeof load(name), 'function')
    assert.equal(node[name], load(name))
    assert.equal(browser[name], load(name))
    assert.equal(load(name).name, name)
  }
})

test('Benchmark calibrates a sample, retains run identity, and formats statistics', async () => {
  let now = 0
  let calls = 0
  const delays = []
  const Benchmark = withHost('Benchmark', {
    './perfNow': () => now,
    './delay': (fn, ms) => { delays.push(ms); now += ms; setImmediate(fn) },
  })
  const options = { minTime: 5, maxTime: 18, minSamples: 3, delay: 2 }
  const bench = new Benchmark(function work() { calls++; now += 3 }, options)
  const pending = bench.run()
  assert.equal(bench.run(), pending)
  assert.ok(pending instanceof load('Promise'))
  const result = await pending
  assert.equal(calls, 7)
  assert.deepEqual(delays, Array(7).fill(2))
  assert.deepEqual({ ...result, toString: String(result) }, {
    sample: [3, 3, 3], name: 'work', mean: 3, variance: 0, deviation: 0,
    sem: 0, moe: 0, rme: 0, hz: 1000 / 3, toString: 'work x 333 ops/sec ±0.00% (3 runs sampled)',
  })
  assert.equal(options.name, '')
  await new Promise(setImmediate)
  assert.equal(bench.run(), pending)
  assert.equal(await bench.run(), result)
})

test('Benchmark keeps sample variance, ordered mixed batches, and rejected run identity', async () => {
  let now = 0
  const Benchmark = withHost('Benchmark', {
    './perfNow': () => now,
    './delay': (fn, ms) => { now += ms; setImmediate(fn) },
  })
  const opts = { minTime: 1, maxTime: 1, minSamples: 2, delay: 1 }
  let cost = 2
  const bench = new Benchmark(() => { now += cost; cost += 2 }, { ...opts, name: 'varied' })
  const result = await bench.run()
  assert.deepEqual(result.sample, [2, 4])
  assert.equal(result.variance, 2)
  assert.equal(result.sem, 1)
  assert.equal(result.moe, 12.706)
  const failure = new Error('work failed')
  const failed = new Benchmark(() => { throw failure }, opts)
  const rejected = failed.run()
  assert.equal(failed.run(), rejected)
  await assert.rejects(async () => rejected, error => error === failure)
  await new Promise(setImmediate)
  assert.equal(failed.run(), rejected)
  const results = await Benchmark.all([bench, function other() { now += 2 }], opts)
  assert.deepEqual(results.map(r => r.name), ['varied', 'other'])
  assert.match(String(results), /index.*name.*ops\/sec.*rme.*sampled/)
  assert.equal((await Benchmark.all([])).length, 0)
})

test('Benchmark grows the batch when the fallback clock cannot resolve a single call', async () => {
  let now = 60
  let calls = 0
  let delays = 0
  const perfNow = withHost('perfNow', { './root': {}, './now': () => now })
  const Benchmark = withHost('Benchmark', {
    './perfNow': perfNow,
    './delay': (fn, ms) => { assert.equal(ms, 0); delays++; setImmediate(fn) },
  })
  const options = { minTime: 1, maxTime: 0, minSamples: 1, delay: 0 }
  const result = await new Benchmark(() => { if (++calls > 1) now++ }, options).run()
  assert.deepEqual(result.sample, [1])
  assert.equal(calls, 101)
  assert.equal(delays, 3)
})

test('Channel connects in both directions and sends synchronously to direct peers', () => {
  const Channel = load('Channel')
  const [a, b, c] = [new Channel(), new Channel(), new Channel()]
  const deliveries = []
  for (const peer of [a, b, c]) {
    peer.on('message', function (message, source) { deliveries.push([this, message, source]) })
  }
  assert.ok(a instanceof load('Emitter'))
  assert.throws(() => a.isConnected(a), /cannot be connected to itself/)
  assert.throws(() => a.connect(a), /cannot be connected to itself/)
  assert.throws(() => a.disconnect(a), /cannot be connected to itself/)
  a.connect(b)
  a.connect(b)
  b.connect(c)
  const payload = {}
  a.send(payload)
  b.send('back')
  assert.deepEqual(deliveries, [[b, payload, a], [a, 'back', b], [c, 'back', b]])
  a.destroy()
  a.disconnect(b)
  assert.equal(a.isConnected(b), false)
  assert.equal(b.isConnected(a), false)
  assert.equal(b.isConnected(c), true)
  a.connect(c)
  c.send(42)
  assert.deepEqual(deliveries.slice(-2), [[b, 42, c], [a, 42, c]])
})

test('Channel observes a live peer list during synchronous delivery', () => {
  const Channel = load('Channel')
  const [source, first, second] = [new Channel(), new Channel(), new Channel()]
  const seen = []
  source.connect(first)
  source.connect(second)
  first.on('message', () => { seen.push('first'); source.disconnect(second) })
  second.on('message', () => seen.push('second'))
  assert.throws(() => source.send('mutate'), { name: 'TypeError' })
  assert.deepEqual(seen, ['first'])
  assert.equal(second.isConnected(source), false)
})

test('destroy disconnects every Channel peer, retaining connections between other peers', () => {
  const Channel = load('Channel')
  const [source, first, second, third] = Array.from({ length: 4 }, () => new Channel())
  for (const peer of [first, second, third]) source.connect(peer)
  first.connect(second)
  source.destroy()
  for (const peer of [first, second, third]) {
    assert.equal(source.isConnected(peer), false)
    assert.equal(peer.isConnected(source), false)
  }
  assert.equal(first.isConnected(second), true)
  assert.equal(second.isConnected(first), true)
  source.destroy()
})

test('Channel connects, delivers and disconnects without Array.prototype.indexOf', () => {
  const Channel = withoutArrayMethod('indexOf')('Channel')
  const sender = new Channel()
  const peer = new Channel()
  const received = []
  peer.on('message', (message, source) => received.push([message, source]))
  sender.connect(peer)
  sender.connect(peer)
  assert.equal(peer.isConnected(sender), true)
  sender.send('hello')
  assert.deepEqual(received, [['hello', sender]])
  sender.disconnect(peer)
  assert.equal(sender.isConnected(peer), false)
  assert.equal(peer.isConnected(sender), false)
})

function smallHeap() {
  // Reordered fields and a spare counter verify that decoding is driven by V8 metadata.
  return {
    snapshot: { meta: {
      node_fields: ['name', 'self_size', 'type', 'edge_count', 'detachedness', 'trace_node_id'],
      node_types: ['string', 'number', ['synthetic', 'object'], 'number', 'number', 'number'],
      edge_fields: ['to_node', 'name_or_index', 'type'],
      edge_types: ['node', 'string_or_number', ['property', 'element', 'hidden']],
    } },
    nodes: [1, 11, 0, 2, 0, 30, 2, 21, 1, 1, 2, 40],
    edges: [6, 3, 0, 0, 0, 1, 0, 4, 2],
    strings: ['', 'root', 'child', 'property', 'hidden'],
  }
}

test('HeapSnapshot decodes object and JSON inputs into linked nodes and edges', () => {
  const HeapSnapshot = load('HeapSnapshot')
  const LinkedList = load('LinkedList')
  const object = smallHeap()
  for (const profile of [object, JSON.stringify(object)]) {
    const snapshot = new HeapSnapshot(profile)
    assert.ok(snapshot.nodes instanceof LinkedList && snapshot.edges instanceof LinkedList)
    const [root, child] = snapshot.nodes.toArr()
    const [property, element, hidden] = snapshot.edges.toArr()
    assert.equal(snapshot.nodes.head.value, root)
    assert.equal(snapshot.nodes.tail.value, child)
    assert.equal(snapshot.edges.size, 3)
    assert.deepEqual([root.type, root.name, root.selfSize, root.detachedness, root.traceNodeId],
      ['synthetic', 'root', 11, false, 30])
    assert.deepEqual([child.type, child.name, child.detachedness], ['object', 'child', true])
    assert.equal(Object.hasOwn(root, 'edgeCount'), false)
    assert.deepEqual([property.type, property.nameOrIndex, property.fromNode, property.toNode],
      ['property', 'property', root, child])
    assert.deepEqual([element.type, element.nameOrIndex, element.fromNode, element.toNode],
      ['element', '', root, root])
    assert.deepEqual([hidden.type, hidden.nameOrIndex, hidden.fromNode, hidden.toNode],
      ['hidden', 'hidden', child, root])
  }
  assert.deepEqual(object, smallHeap())
  assert.throws(() => new HeapSnapshot('{'), { name: 'SyntaxError' })
  const empty = new HeapSnapshot({ ...smallHeap(), nodes: [], edges: [] })
  assert.deepEqual([empty.nodes.size, empty.edges.size], [0, 0])
})

test('Promise resolves thenables once, reads throwing getters, and rejects chaining cycles', async () => {
  const Promise = load('Promise')
  const observed = []
  const reason = new Error('then getter')
  const thenable = {
    get then() {
      observed.push('get')
      return function (resolve, reject) {
        assert.equal(this, thenable)
        observed.push('invoke')
        resolve({ then(done) { done(19) } })
        reject(reason)
        throw reason
      }
    },
  }
  const original = new Promise(resolve => { observed.push('executor'); resolve(thenable) })
  original.then(value => observed.push(value))
  assert.deepEqual(observed, ['executor', 'get', 'invoke'])
  assert.equal(await original, 19)
  assert.deepEqual(observed, ['executor', 'get', 'invoke', 19])
  assert.equal(Promise.resolve(original), original)
  assert.equal(await original.then(false), 19)
  await assert.rejects(async () => Promise.resolve({ get then() { throw reason } }), error => error === reason)
  let cycle
  cycle = original.then(() => cycle)
  await assert.rejects(async () => cycle, /cannot be resolved with itself/)
  assert.throws(() => new Promise(), /not a function/)
})

test('Promise preserves adoption, propagation, all array identity and race input rules', async () => {
  const Promise = load('Promise')
  let settle
  const pending = new Promise(resolve => { settle = resolve })
  const adopted = new Promise(resolve => resolve(pending))
  const values = [adopted, , Promise.resolve('last')]
  const all = Promise.all(values)
  settle('first')
  assert.equal(await all, values)
  assert.deepEqual(values, ['first', undefined, 'last'])
  assert.deepEqual(await Promise.all({ 0: 'a', 1: 'b', length: 2 }), ['a', 'b'])
  assert.deepEqual(await Promise.all('ab'), ['ab'])
  assert.deepEqual(await Promise.all(null), [])
  const pinned = Promise.resolve('pinned')
  const frozen = Object.freeze([pinned])
  assert.equal(await Promise.all(frozen), frozen)
  assert.equal(frozen[0], pinned)
  const failure = new Error('rejected')
  assert.equal(await Promise.reject(failure).then().catch(error => error), failure)
  assert.equal(await Promise.race([Promise.resolve('winner'), new Promise(() => {})]), 'winner')
  await assert.rejects(async () => Promise.race([123]), { name: 'TypeError' })
  const emptyRace = Promise.race([])
  assert.ok(emptyRace instanceof Promise)
  assert.equal(await global.Promise.race([emptyRace, 'pending']), 'pending')
})

test('Promise runs without a native Promise and honours the host nextTick fallbacks', () => {
  const requiredMode = process.env.UTILITIES_TEST_MODE
  for (const scheduler of ['nextTick', 'setImmediate', 'setTimeout']) {
    const callbacks = []
    const calls = []
    const enqueue = via => (cb, ms) => { calls.push([via, ms]); callbacks.push(cb) }
    const available = {
      process: scheduler === 'nextTick' ? { nextTick: enqueue('nextTick') } : undefined,
      setImmediate: scheduler === 'setTimeout' ? undefined : enqueue('setImmediate'),
      setTimeout: enqueue('setTimeout'),
    }
    const nextTick = withHost('nextTick', {}, available)
    const Promise = withHost('Promise', { './nextTick': nextTick }, { Promise: undefined })
    const values = []
    Promise.resolve(42).then(value => values.push(value))
    assert.deepEqual(values, [])
    const expected = requiredMode === 'fallback' && scheduler === 'nextTick' ? 'setImmediate' : scheduler
    if (requiredMode || scheduler !== 'nextTick') {
      assert.deepEqual(calls, [[expected, expected === 'setTimeout' ? 0 : undefined]])
    }
    assert.equal(callbacks.length, 1)
    callbacks.shift()()
    assert.deepEqual(values, [42])
  }
})

test('Semaphore runs synchronous FIFO work and passes a signal directly to queued work', () => {
  const Semaphore = load('Semaphore')
  const semaphore = new Semaphore(2)
  const ran = []
  assert.equal(semaphore.wait(() => ran.push('first')), 1)
  semaphore.wait(() => ran.push('second'))
  semaphore.wait(() => { ran.push('third'); semaphore.signal(); return 'third result' })
  semaphore.wait(() => ran.push('fourth'))
  assert.deepEqual(ran, ['first', 'second'])
  assert.equal(semaphore.signal(), 'third result')
  assert.deepEqual(ran, ['first', 'second', 'third', 'fourth'])
  semaphore.signal()
  semaphore.wait(() => ran.push('spare'))
  assert.equal(ran.at(-1), 'spare')
})

test('Semaphore propagates callback exceptions and keeps remaining queued work', () => {
  const Semaphore = load('Semaphore')
  const semaphore = new Semaphore(0)
  const failure = new Error('permit callback')
  semaphore.wait(() => { throw failure })
  semaphore.wait(() => 7)
  assert.throws(() => semaphore.signal(), error => error === failure)
  assert.equal(semaphore.signal(), 7)
  assert.equal(semaphore.signal(), undefined)
  assert.equal(semaphore.wait(() => 11), 11)
})

const event = (pid, tid, name, cat = 'work', args = {}, ph = 'I', ts = 8) => ({
  pid, tid, name, cat, args, ph, ts,
})

test('Trace groups and serializes events with metadata at process and thread scope', () => {
  const Trace = load('Trace')
  const first = event(9, 2, 'first')
  const second = event(1, 3, 'second')
  const tag = { name: 'worker' }
  const trace = new Trace([first, second,
    event(9, 0, 'process_name', '__metadata', { name: 'old' }),
    event(9, 0, 'process_name', '__metadata', { name: 'service' }),
    event(9, 2, 'thread_name', '__metadata', tag)])
  const process = trace.getProcess(9)
  const thread = process.getThread(2)
  assert.deepEqual(trace.processes().map(item => item.id()), [1, 9])
  assert.equal(process.name(), 'service')
  assert.equal(thread.name(), 'worker')
  assert.deepEqual(trace.toJSON(), [second,
    event(9, 0, 'process_name', '__metadata', { name: 'service' }, 'M', 0),
    event(9, 2, 'thread_name', '__metadata', tag, 'M', 0), first])
  assert.equal(thread.toJSON()[0].args, tag)
  const copied = thread.events()
  assert.deepEqual(copied, [first])
  copied.length = 0
  assert.equal(thread.events()[0], first)
  assert.equal(JSON.stringify(trace), JSON.stringify(trace.toJSON()))
  process.rmThread(2)
  trace.rmProcess(1)
  assert.deepEqual(process.threads(), [])
  assert.deepEqual(trace.processes(), [process])
})

test('Trace removes by identity and preserves lazy process and thread creation', () => {
  const Trace = load('Trace')
  const a = event(4, 5, 'a')
  const b = event(4, 5, 'b')
  const trace = new Trace([a, b, a])
  trace.rmEvent(a)
  assert.deepEqual(trace.toJSON(), [b, a])
  trace.rmEvent({ ...b })
  assert.deepEqual(trace.toJSON(), [b])
  trace.rmEvent(event(6, 7, 'missing'))
  assert.deepEqual(trace.getProcess(6).getThread(7).toJSON(), [])
  assert.deepEqual(trace.processes().map(p => p.id()), [4, 6])
})

test('Trace thread events are an independent copy without Array.prototype.slice', () => {
  const Trace = withoutArrayMethod('slice')('Trace')
  const first = event(4, 5, 'first')
  const second = event(4, 5, 'second')
  const thread = new Trace([first, second]).getProcess(4).getThread(5)
  const copy = thread.events()
  assert.equal(copy.length, 2)
  assert.equal(copy[0], first)
  assert.equal(copy[1], second)
  copy.pop()
  assert.equal(thread.events().length, 2)
})

test('Trace serializes thread metadata and reads events through the public method', () => {
  const Trace = load('Trace')
  const tag = { name: 'worker' }
  const trace = new Trace([event(4, 5, 'thread_name', '__metadata', tag), event(4, 5, 'original')])
  const thread = trace.getProcess(4).getThread(5)
  const replacement = event(4, 5, 'replacement')
  let calls = 0
  thread.events = function () {
    assert.equal(this, thread)
    calls++
    return [replacement]
  }
  assert.deepEqual(trace.toJSON(), [
    event(4, 5, 'thread_name', '__metadata', tag, 'M', 0),
    replacement,
  ])
  assert.equal(calls, 1)
})

test('Tracing filters categories when Array.prototype.some or indexOf is missing', () => {
  for (const method of ['some', 'indexOf']) {
    const Tracing = withoutArrayMethod(method)('Tracing')
    const tracing = new Tracing({ pid: 11, tid: 7 })
    tracing.start('io,ui')
    tracing.instant('ignored', 'filtered')
    tracing.begin('other,ui', 'included')
    tracing.end()
    tracing.instant(' io ', 'trimmed')
    assert.deepEqual(Array.from(tracing.stop(), ({ name, ph }) => [name, ph]), [
      ['process_name', 'M'], ['thread_name', 'M'], ['included', 'X'], ['trimmed', 'I'],
    ])
  }
})

test('Tracing records timing, category filters, nested spans and async IDs with a fake clock', () => {
  let clock = 0
  const Tracing = withHost('Tracing', { './perfNow': () => ++clock / 4, './isNode': false },
    { process: undefined })
  const tracing = new Tracing({ processName: 'app', threadName: 'worker', pid: 11, tid: 7 })
  tracing.instant('io', 'ignored before start')
  assert.equal(tracing.asyncBegin('io', 'before start'), '0x0')
  assert.throws(() => tracing.stop(), /call start first/)
  tracing.start('io,ui')
  const beginArgs = { keep: true, update: 0 }
  tracing.begin('io', 'outer', beginArgs)
  tracing.begin('other', 'discarded')
  tracing.end()
  tracing.end({ update: 3 })
  const id = tracing.asyncBegin('ui,work', 'read', undefined, { pending: true })
  tracing.asyncEnd(id, { ok: true })
  tracing.instant('io', 'mark')
  tracing.instant('other', 'filtered')
  assert.throws(() => tracing.end(), /call begin first/)
  assert.throws(() => tracing.asyncEnd(id), /call async begin first/)
  assert.equal(id, '0x1')
  assert.deepEqual(tracing.stop(), [
    event(11, 0, 'process_name', '__metadata', { name: 'app' }, 'M', 0),
    event(11, 7, 'thread_name', '__metadata', { name: 'worker' }, 'M', 0),
    { ...event(11, 7, 'outer', 'io', { keep: true, update: 3 }, 'X', 750), dur: 750 },
    { ...event(11, 7, 'read', 'ui,work', { pending: true }, 'b', 2000), id },
    { ...event(11, 7, 'read', 'ui,work', { ok: true }, 'e', 2250), id },
    { ...event(11, 7, 'mark', 'io', {}, 'I', 2500), s: 't' },
  ])
  assert.deepEqual(beginArgs, { keep: true, update: 3 })
  tracing.start()
  tracing.begin('io', 'left open')
  tracing.asyncBegin('io', 'left open', 'fixed')
  tracing.start()
  assert.throws(() => tracing.end(), /call begin first/)
  assert.throws(() => tracing.asyncEnd('fixed'), /call async begin first/)
  assert.equal(tracing.stop().length, 2)
})

test('Tracing selects browser and legacy Node defaults without starting a recorder host', () => {
  for (const [isNode, workerModule, pid, tid] of [
    [false, undefined, 0, 0],
    [true, { threadId: 34 }, 12, 34],
    [true, undefined, 12, 0],
  ]) {
    const requested = []
    const Tracing = withHost('Tracing', { './isNode': isNode, './perfNow': () => 0 },
      { process: isNode ? { pid: 12 } : undefined }, name => {
        if (name !== 'worker_threads') return load(name)
        requested.push(name)
        if (!workerModule) throw new Error('unavailable')
        return workerModule
      })
    const tracing = new Tracing()
    tracing.start()
    assert.deepEqual(tracing.stop().map(e => [e.pid, e.tid]), [[pid, 0], [pid, tid]])
    assert.deepEqual(requested, isNode ? ['worker_threads'] : [])
  }
})

test('Tracing reads the actual Node worker thread ID', { timeout: 5000 }, async t => {
  const worker = new Worker(`
    const { parentPort, workerData, threadId } = require('node:worker_threads')
    const Tracing = require(workerData)
    const recorder = new Tracing()
    recorder.start()
    parentPort.postMessage([threadId, recorder.stop().map(e => [e.pid, e.tid])])
  `, { eval: true, workerData: path.join(packageDir, 'Tracing.js') })
  t.after(() => worker.terminate())
  const [id, metadata] = await new Promise((resolve, reject) => {
    worker.once('message', resolve)
    worker.once('error', reject)
  })
  assert.ok(id > 0)
  assert.deepEqual(metadata, [[process.pid, 0], [process.pid, id]])
})
