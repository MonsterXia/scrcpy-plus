// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { once } = require('node:events')
const { readFileSync } = require('node:fs')
const path = require('node:path')
const { Transform } = require('node:stream')
const { test } = require('node:test')

// Do not resolve Utilities through links inherited from the primary checkout.
const packageDir = path.resolve(process.env.UTILITIES_TEST_PACKAGE || path.join(__dirname, '../vendor/packages/utilities'))
const names = 'after before callbackify compose curry hookFn negate parallel partial pipe promisify through times toAsync tryIt universalify use waitUntil waterfall wrap'.split(' ')
const load = name => require(path.join(packageDir, `${name}.js`))
const { after, before, callbackify, compose, curry, hookFn, negate, parallel, partial, pipe, promisify,
  through, times, toAsync, tryIt, universalify, use, waitUntil, waterfall, wrap } =
  Object.fromEntries(names.map(name => [name, load(name)]))

test('CJS deep paths and type indexes retain all vs Node-only membership', () => {
  for (const entry of ['node', 'browser']) {
    const js = readFileSync(path.join(packageDir, `${entry}.js`), 'utf8')
    const dts = readFileSync(path.join(packageDir, `${entry}.d.ts`), 'utf8')
    for (const name of names) {
      const included = entry === 'node' || !['pipe', 'through'].includes(name)
      assert.equal(typeof load(name), 'function', name)
      assert.equal(js.includes(`exports.${name} = require('./${name}');`), included, `${entry}: ${name}`)
      assert.equal(dts.includes(`export import ${name} = require('./${name}');`), included, `${entry}.d.ts: ${name}`)
    }
  }
})

test('after starts at the threshold; before stops one call short and memoizes returned identity', () => {
  const ctx = {}
  let visits = 0
  function record(value) { 'use strict'; visits++; return { receiver: this, value } }
  const delayed = after(2, record)
  assert.equal(delayed('skipped'), undefined)
  assert.deepEqual(delayed.call(ctx, 1), { receiver: ctx, value: 1 })
  const unbound = delayed(2)
  assert.equal(unbound.receiver, globalThis)
  assert.equal(unbound.value, 2)
  const limited = before(3, record)
  assert.deepEqual(limited.call(ctx, 'first'), { receiver: ctx, value: 'first' })
  const last = limited.call(ctx, 'last')
  assert.equal(limited('skipped'), last)
  assert.equal(limited('also skipped'), last)
  assert.equal(before(1, record)(), undefined)
  assert.equal(visits, 4)
})

test('compose applies right-to-left with variadic entry and unary later stages; curry uses null and keeps excess args', () => {
  const ctx = {}
  const seen = []
  const composed = compose(function (value) {
    'use strict'
    seen.push([this, Array.from(arguments)])
    return value * 2
  }, function (left, right) {
    'use strict'
    seen.push([this, Array.from(arguments)])
    return left + right
  })
  assert.equal(composed.call(ctx, 3, 4, 99), 14)
  assert.deepEqual(seen, [[ctx, [3, 4, 99]], [ctx, [7]]])
  assert.throws(() => compose()(), TypeError)
  function original(a, b) { 'use strict'; return [this, Array.from(arguments)] }
  const pending = curry(original).call(ctx, 1)
  assert.deepEqual(pending.call(ctx, 2, 3), [null, [1, 2, 3]])
  assert.deepEqual(pending(4), [null, [1, 4]])
})

test('partial and wrap pass leading arguments without altering the receiver; negate inverts truthiness', () => {
  const ctx = { base: 5 }
  const sentinel = {}
  function inspect() { 'use strict'; return [this, Array.from(arguments)] }
  const front = partial(inspect, undefined, sentinel)
  assert.deepEqual(front.call(ctx, 'tail'), [ctx, [undefined, sentinel, 'tail']])
  assert.equal(front()[0], globalThis)
  const around = wrap(inspect, function (original, value) {
    assert.equal(original, inspect)
    return original.call(this, value)
  })
  assert.deepEqual(around.call(ctx, 7), [ctx, [7]])
  const inverse = negate(function (delta, value) { return this.base + delta > value ? sentinel : 0 })
  assert.equal(inverse.call(ctx, 1, 5), false)
  assert.equal(inverse.call(ctx, 1, 6), true)
})

test('hookFn fills defaults in place, replaces only truthy results and preserves hook error boundaries', () => {
  const target = { value: 10 }
  const first = Error('before')
  const second = Error('after')
  const third = Error('replacement')
  const calls = []
  const options = {
    before(value) {
      assert.equal(this, target)
      if (value === 'before') throw first
      return [Number(value)]
    },
    after(value) {
      assert.equal(this, target)
      if (value === 13) throw second
      return 0
    },
  }
  const hooked = hookFn(function (value) { return this.value + value }, options)
  assert.equal(typeof options.error, 'function')
  assert.equal(hooked.call(target, '2'), 12)
  options.error = function (error) { calls.push([this, error]); return 'recovered' }
  assert.throws(() => hooked.call(target, 'before'), error => error === first)
  assert.equal(hooked.call(target, 3), 'recovered')
  assert.deepEqual(calls, [[options, second]])
  options.error = () => third
  assert.throws(() => hooked.call(target, 3), error => error === third)
})

test('times allocates before calling, binds context with one argument, and avoids negative work', () => {
  const ctx = {}
  const data = times(3, function (index) {
    assert.equal(this, ctx)
    assert.equal(arguments.length, 1)
    return index * 2
  }, ctx)
  assert.deepEqual(data, [0, 2, 4])
  assert.deepEqual(times(-3, () => assert.fail('negative does not call')), [])
  assert.throws(() => times(2.5, () => assert.fail('allocation failed')), RangeError)
})

test('callbackify subscribes directly to the thenable, forwards receiver, and keeps null rejection special', async () => {
  const ctx = {}
  const seen = []
  const wrapped = callbackify(function (value) {
    assert.equal(this, ctx)
    return { then(resolve) { resolve(value) } }
  })
  assert.equal(wrapped.call(ctx, 5, function () { 'use strict'; seen.push([this, Array.from(arguments)]) }), undefined)
  assert.deepEqual(seen, [[undefined, [null, 5]]])
  const thrown = Error('synchronous')
  assert.throws(() => callbackify(() => { throw thrown })(() => assert.fail('must not call')), error => error === thrown)
  for (const reason of [null, undefined, 0, thrown]) {
    const args = await new Promise(resolve => callbackify(() => Promise.reject(reason))((...values) => resolve(values)))
    assert.equal(args.length, 1)
    if (reason === null) assert.ok(args[0] instanceof Error)
    else assert.equal(args[0], reason)
  }
})

test('promisify selects first/all success values, rejects truthy errors and does not inherit the caller receiver', async () => {
  const ctx = {}
  function target(value, cb) { 'use strict'; assert.equal(this, globalThis); cb(0, value, value + 1); cb(Error('ignored')) }
  assert.equal(await promisify(target).call(ctx, 4), 4)
  assert.deepEqual(await promisify(target, true).call(ctx, 4), [4, 5])
  assert.equal(await promisify(done => done(null))(), undefined)
  const thrown = Error('throw from callback implementation')
  await assert.rejects(promisify(() => { throw thrown })(), error => error === thrown)
  await assert.rejects(promisify(done => done(thrown))(), error => error === thrown)
})

test('promisify looks up the host Promise dynamically and forwards the executor receiver', () => {
  const root = load('root')
  const original = root.Promise
  const receiver = {}
  const sentinel = {}
  const observed = []
  function Host(executor) { executor.call(receiver, value => { observed.push(value); return sentinel }, assert.fail) }
  function target(cb) { 'use strict'; assert.equal(this, receiver); observed.push(cb(null, 'a', 'b')) }
  const single = promisify(target)
  const multi = promisify(target, true)
  try {
    root.Promise = Host
    assert.ok(single() instanceof Host)
    assert.ok(multi() instanceof Host)
  } finally {
    root.Promise = original
  }
  assert.deepEqual(observed, ['a', sentinel, ['a', 'b'], undefined])
})

test('universalify drops callback-mode return values and returns the original promise in promise mode', async () => {
  const ctx = {}
  const expected = Promise.resolve(9)
  const callbackBranch = universalify(function (value, cb) { cb(null, value, this); return 'handle' }, 'callback')
  let received
  assert.equal(callbackBranch.call(ctx, 7, (...args) => { received = args }), undefined)
  assert.deepEqual(received, [null, 7, ctx])
  assert.equal(await callbackBranch.call(ctx, 8), 8)
  const promiseBranch = universalify(function () { assert.equal(this, ctx); return expected }, 'promise')
  assert.equal(promiseBranch.call(ctx), expected)
  await new Promise(resolve => {
    assert.equal(promiseBranch.call(ctx, (...args) => { assert.deepEqual(args, [null, 9]); resolve() }), undefined)
  })
})

test('parallel starts all tasks synchronously, reports errors asynchronously, and shares its live results', async () => {
  const failure = Error('early')
  let release
  let started = false
  let returned = false
  let deliveries = 0
  const result = await new Promise(resolve => {
    const ret = parallel([cb => cb(failure, 'error result'), cb => { started = true; release = cb }], (err, results) => {
      deliveries++
      assert.equal(err, failure)
      assert.equal(returned, true)
      assert.equal(Object.hasOwn(results, 1), false)
      resolve(results)
    })
    assert.equal(started, true)
    assert.equal(ret, undefined)
    returned = true
  })
  release(null, 'late success')
  assert.deepEqual(result, ['error result', 'late success'])
  await new Promise(setImmediate)
  assert.equal(deliveries, 1)
  assert.deepEqual(await new Promise(resolve => parallel([], (...args) => resolve(args))), [null, []])
})

test('waterfall forwards variadic values, snapshots no task array, and defers the final callback', async () => {
  const tasks = []
  const receivers = []
  let doneCalled = false
  tasks.push(function (cb) {
    'use strict'
    receivers.push(this)
    tasks.push(function (first, second, next) {
      'use strict'
      receivers.push(this)
      next(undefined, second, first)
    })
    cb(0, 'one', 'two')
  })
  const result = await new Promise(resolve => {
    assert.equal(waterfall(tasks, function (...args) {
      doneCalled = true
      resolve(args)
    }), undefined)
    assert.equal(doneCalled, false)
  })
  assert.deepEqual(result, [undefined, 'two', 'one'])
  assert.equal(receivers[0], tasks)
  assert.equal(receivers[1], null)
  const failure = Error('stop')
  const failed = await new Promise(resolve => waterfall([cb => cb(failure, 5), () => assert.fail('should stop')], function () {
    'use strict'
    assert.equal(this, null)
    resolve(Array.from(arguments))
  }))
  assert.deepEqual(failed, [failure, 5])
  const empty = await new Promise(resolve => waterfall([], function () {
    'use strict'
    resolve([this, arguments.length])
  }))
  assert.deepEqual(empty, [undefined, 0])
})

test('toAsync starts immediately and injects rejected yields and unsupported thenables into the generator', async () => {
  assert.throws(() => toAsync(() => undefined), { name: 'TypeError', message: 'Expected a generator function' })
  const reason = Error('yielded rejection')
  const receiver = {}
  const order = []
  const fn = toAsync(function* (input) {
    assert.equal(this, receiver)
    order.push('started')
    try { yield { then() { assert.fail('then-only is not accepted') } } } catch (error) {
      assert.match(error.message, /You may only yield a promise/)
      order.push('invalid')
    }
    try { yield Promise.reject(reason) } catch (error) {
      assert.equal(error, reason)
      order.push('rejected')
    }
    return (yield Promise.resolve(input * 2)) + 1
  })
  const promise = fn.call(receiver, 5)
  assert.deepEqual(order, ['started', 'invalid'])
  assert.equal(await promise, 11)
  assert.deepEqual(order, ['started', 'invalid', 'rejected'])
  await assert.rejects(toAsync(function* () { throw reason })(), error => error === reason)
})

test('toAsync resume callbacks do not return the next yielded thenable to the previous one', async () => {
  const callbackResults = []
  function immediate(value, reject) {
    return {
      then(fulfilled, rejected) {
        callbackResults.push((reject ? rejected : fulfilled)(value))
        return 'then return marker'
      },
      catch() {},
    }
  }
  const run = toAsync(function* () {
    yield immediate(1)
    try { yield immediate('rejected value', true) } catch (reason) { assert.equal(reason, 'rejected value') }
    return yield immediate(3)
  })
  assert.equal(await run(), 3)
  assert.deepEqual(callbackResults, [undefined, undefined, undefined])
})

test('tryIt is synchronous and forwards a success callback throw to the same error callback', () => {
  const success = Promise.resolve(6)
  const failure = Error('observer threw')
  const seen = []
  assert.equal(tryIt(() => success, (...values) => {
    seen.push(values)
    if (values.length === 2) throw failure
  }), undefined)
  assert.deepEqual(seen, [[null, success], [failure]])
  assert.throws(() => tryIt(() => { throw failure }, () => { throw failure }), error => error === failure)
})

test('use mutates registered dependencies, memoizes falsy exports, and invokes bodies and methods with null', () => {
  const define = load('define')
  const prefix = 'utilities-async-rewrite-'
  const deps = [`${prefix}child`]
  const token = {}
  let calls = 0
  define(deps[0], function () { 'use strict'; assert.equal(this, null); return token })
  define(`${prefix}parent`, deps, function (value) { 'use strict'; assert.equal(this, null); assert.equal(value, token); calls++; return 0 })
  const results = []
  for (let i = 0; i < 2; i++) {
    assert.equal(use([`${prefix}parent`], function (value) { 'use strict'; assert.equal(this, null); results.push(value) }), undefined)
  }
  assert.deepEqual(deps, [token])
  assert.equal(calls, 1)
  assert.equal(results[0], results[1])
  assert.equal(results[0], define._modules[`${prefix}parent`])
  use(function () { 'use strict'; assert.equal(this, null); assert.equal(arguments.length, 0) })
})

test('use keeps dependency names available when a factory needs to be retried', () => {
  const define = load('define')
  const deps = ['retry-child']
  define('retry-child', () => ({ value: 2 }))
  let attempts = 0
  define('retry-parent', deps, child => {
    if (++attempts === 1) throw new Error('retry')
    return child.value
  })
  assert.throws(() => use(['retry-parent'], () => {}), /retry/)
  assert.deepEqual(deps, ['retry-child'])
  use(['retry-parent'], value => assert.equal(value, 2))
  define('cycle-parent', ['cycle-parent'], () => 1)
  assert.throws(() => use(['cycle-parent'], () => {}), /Circular module dependency/)
})

test('waitUntil evaluates immediately, returns the truthy value, and only times out on a falsy result', async () => {
  const marker = {}
  let calls = 0
  const result = waitUntil(() => Promise.resolve(++calls === 2 && marker), 0, 1)
  assert.equal(calls, 1)
  assert.equal(await result, marker)
  const slow = await waitUntil(() => new Promise(resolve => setTimeout(() => resolve(marker), 10)), 1, 1)
  assert.equal(slow, marker)
  const failure = Error('predicate threw')
  await assert.rejects(waitUntil(() => { throw failure }), error => error === failure)
  await assert.rejects(waitUntil(() => false, 1, 1), /Wait timed out after 1 ms/)
})

test('pipe follows each pipe return; through creates usable streams, including its callable mutable-options ctor', async () => {
  const log = []
  const last = {}
  const replacement = { pipe(target) { log.push(target) } }
  const middle = {}
  assert.equal(pipe({ pipe(target) { log.push(target); return replacement } }, middle, last), undefined)
  assert.deepEqual(log, [middle, last])
  assert.equal(pipe(), undefined)
  const input = through()
  const output = through.obj(function (chunk, encoding, cb) { cb(null, chunk.value * 2) }, function (cb) {
    this.push('flush')
    cb()
  })
  through.obj().destroy()
  assert.equal(output.readableHighWaterMark, 16)
  const received = []
  output.on('data', chunk => received.push(chunk))
  const completed = once(output, 'end')
  const source = through({ objectMode: true })
  pipe(source, output)
  source.end({ value: 4 })
  await completed
  assert.deepEqual(received, [8, 'flush'])
  input.destroy()
  const opts = { objectMode: true, highWaterMark: 4 }
  const Ctor = through.ctor(opts)
  const first = Ctor({ highWaterMark: 9 })
  const second = new Ctor()
  assert.ok(first instanceof Transform)
  assert.ok(first instanceof Ctor)
  assert.equal(second.readableHighWaterMark, 9)
  assert.equal(opts.highWaterMark, 9)
  first.destroy()
  second.destroy()
})

test('type regression: generic wrappers, host stream types, Node-only exports and promise inference', () => {
  const ts = require('typescript')
  const fixture = path.join(packageDir, '__licia_async_fixture__.cts')
  const nodeTypes = path.join(path.dirname(require.resolve('@types/node/package.json')), 'index.d.ts').replace(/\\/g, '/')
  const code = `/// <reference path="${nodeTypes}" />
${names.map(name => `import ${name} = require('./${name}');`).join('\n')}
import * as stream from 'node:stream';
import * as browser from './browser';
import * as node from './node';
const original = (value: number): string => value.toString();
const kept: typeof original[] = [after(1, original), before(2, original), negate(original), hookFn(original, {})];
const texts: string[] = times(3, original);
const cb: (n: number, done: (err: unknown, result: string) => void) => void = (n, done) => done(null, original(n));
const converted: (n: number) => Promise<string> = promisify(cb, false);
const multi: Promise<any> = promisify(cb, true)(3);
const polled: Promise<number> = waitUntil(() => Promise.resolve(4), 0, 5);
const transform: through.TransformFunction = function (chunk, encoding, done) { this.push(chunk); done(); };
const Ctor: through.ThroughConstructor = through.ctor({ objectMode: true }, transform);
const stage: stream.Transform = Ctor({ highWaterMark: 4 });
const piped: void = node.pipe(stage, through.obj(transform), new Ctor());
use(() => {});
use(['dependency'], () => {});
// @ts-expect-error a plain object isn't a Stream
pipe({});
// @ts-expect-error a browser entry has no through
browser.through;
// @ts-expect-error first-value promisify retains its result type
const mismatch: Promise<number> = converted(3);
`
  const options = { noEmit: true, strict: true, skipLibCheck: true, types: [], lib: ['lib.es5.d.ts'], module: ts.ModuleKind.Node16 }
  const host = ts.createCompilerHost(options)
  const { readFile, fileExists } = host
  const matches = file => path.resolve(file) === fixture
  host.readFile = file => matches(file) ? code : readFile(file)
  host.fileExists = file => matches(file) || fileExists(file)
  assert.equal(ts.formatDiagnostics(ts.getPreEmitDiagnostics(ts.createProgram([fixture], options, host)), host), '')
})

test('use resolves dependency factories before reading the consumer apply method', () => {
  const define = require(path.join(packageDir, 'define.js'))
  const use = require(path.join(packageDir, 'use.js'))
  const records = []
  const consumer = value => records.push(['original', value])
  define('use-orders-consumer-apply', () => {
    consumer.apply = (receiver, args) => records.push(['replacement', receiver, args])
    return 'ready'
  })
  use(['use-orders-consumer-apply'], consumer)
  assert.deepEqual(records, [['replacement', null, ['ready']]])
})

function inLegacyRealm(name, globals, setup) {
  const { createContext, runInContext } = require('node:vm')
  const module = { exports: {} }
  const requireFromPackage = require('node:module').createRequire(path.join(packageDir, name + '.js'))
  const code = readFileSync(path.join(packageDir, name + '.js'), 'utf8')
  const context = createContext({ module, exports: module.exports, require: requireFromPackage, ...globals })
  runInContext(setup, context)
  runInContext(code, context)
  return module.exports
}

test('times and parallel leave inherited read-only result slots alone', async () => {
  const setup = "Object.defineProperty(Array.prototype, '0', { value: 'inherited' });"
  const times = inLegacyRealm('times', {}, setup)
  const parallel = inLegacyRealm('parallel', {}, setup)
  const result = times(1, () => 'new')
  assert.equal(result.length, 1)
  assert.equal(Object.hasOwn(result, 0), false)
  const collected = await new Promise((resolve, reject) => parallel([
    callback => callback(null, 'new'),
  ], (err, values) => err ? reject(err) : resolve(values)))
  assert.equal(collected.length, 0)
  assert.equal(Object.hasOwn(collected, 0), false)
})

test('waitUntil does not source omitted timing from inherited indices', async () => {
  const setup = "Object.prototype[0] = 1; Object.prototype[1] = 2;"
  const delays = []
  let elapsed = 0, attempts = 0
  const wait = inLegacyRealm('waitUntil', {
    setTimeout(callback, delay) {
      delays.push(delay)
      queueMicrotask(callback)
    },
    require: name => name === './now' ? () => (elapsed += 10) : load(name.slice(2)),
  }, setup)
  assert.equal(await wait(() => ++attempts === 2 && 'ready'), 'ready')
  assert.deepEqual(delays, [250])
})
