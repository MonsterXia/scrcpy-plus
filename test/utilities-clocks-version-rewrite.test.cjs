// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { test } = require('node:test')
const { readFileSync } = require('node:fs')
const { createRequire } = require('node:module')
const { join } = require('node:path')
const { runInNewContext } = require('node:vm')
const prefix = process.env.UTILITIES_TEST_PACKAGE
const locate = name => require.resolve(prefix ? join(prefix, `${name}.js`) : `@scrcpy-plus/utilities/${name}`)
const load = name => require(locate(name))

function loadIn(name, imports, context) {
  const file = locate(name)
  const requireLocal = createRequire(file)
  const module = { exports: {} }
  const factory = runInNewContext(`(function (require, module, exports) {\n${readFileSync(file, 'utf8')}\n})`, context)
  factory(id => Object.hasOwn(imports, id) ? imports[id] : requireLocal(id), module, module.exports)
  return module.exports
}

test('wall clock uses the native reference when configured and can emulate it without Date.now', () => {
  const fallback = process.env.UTILITIES_TEST_FALLBACK === '1'
  assert.equal(load('now') === Date.now, !fallback)
  class Clock { getTime() { return 12345 } }
  assert.equal(loadIn('now', {}, { Date: Clock })(), 12345)
})

test('perfNow chooses performance, then uptime-relative hrtime, then a wall clock epoch', () => {
  const perf = { now() { assert.equal(this, perf); return 10 } }
  assert.equal(loadIn('perfNow', { './root': { performance: perf, process: {} } }, {})(), 10)
  let elapsed = 1e9
  const hrtime = loadIn('perfNow', { './root': { process: {
    hrtime() { return [10, elapsed] }, uptime() { return 2 },
  } } }, {})
  assert.equal(hrtime(), 2000)
  elapsed += 4e6
  assert.equal(hrtime(), 2004)
  let wall = 21
  const clock = loadIn('perfNow', { './root': {}, './now': () => wall }, {})
  wall = 45
  assert.equal(clock(), 24)
})

test('nextTick preserves native Node identity and fallback scheduler validation', () => {
  const fallback = process.env.UTILITIES_TEST_FALLBACK === '1'
  assert.equal(load('nextTick') === process.nextTick, !fallback)
  for (const immediate of [true, false]) {
    const jobs = []
    const local = loadIn('nextTick', {}, {
      setImmediate: immediate ? callback => jobs.push(callback) : undefined,
      setTimeout(callback, delay) { assert.equal(delay, 0); jobs.push(callback) },
    })
    assert.throws(() => local('wrong'), { name: 'TypeError', message: 'wrong is not a function' })
    assert.equal(jobs.length, 0)
    const cb = () => {}
    assert.equal(local(cb), undefined)
    assert.equal(jobs[0], cb)
  }
})

test('raf binds vendor functions; timer fallback batches successive 16ms deadlines', () => {
  const seen = []
  const browser = {
    mozRequestAnimationFrame(cb) { assert.equal(this, browser); seen.push(cb); return 20 },
    mozCancelRequestAnimationFrame(id) { assert.equal(this, browser); seen.push(id) },
  }
  const raf = loadIn('raf', { './isBrowser': true }, { window: browser })
  const cb = () => {}
  raf.cancel(raf(cb))
  assert.deepEqual(seen, [cb, 20])
  const clock = loadIn('raf', { './isBrowser': false, './now': () => 50 }, {
    setTimeout(cb, delay) { seen.push([cb, delay]); return seen.length },
    clearTimeout(id) { seen.push(id) },
  })
  const done = []
  assert.equal(clock(time => done.push(time)), 3)
  assert.equal(clock(time => done.push(time)), 4)
  assert.equal(seen[2][1], 0)
  assert.equal(seen[3][1], 16)
  seen[2][0]()
  seen[3][0]()
  clock.cancel(4)
  assert.deepEqual(done, [50, 66])
  assert.equal(seen[4], 4)
})

test('ric keeps native identity and reports a decreasing, zero-bounded idle budget', () => {
  const native = () => 4
  const cancel = () => {}
  const loaded = loadIn('ric', { './root': { requestIdleCallback: native, cancelIdleCallback: cancel } }, {})
  assert.equal(loaded, native)
  assert.equal(loaded.cancel, cancel)
  let current = 200, scheduled, token
  const fallback = loadIn('ric', { './root': {}, './now': () => current }, {
    setTimeout(callback, delay) { assert.equal(delay, 1); scheduled = callback; return 7 },
    clearTimeout(id) { token = id },
  })
  assert.equal(fallback(deadline => {
    assert.equal(deadline.didTimeout, false)
    assert.equal(deadline.timeRemaining(), 40)
    current = 300
    assert.equal(deadline.timeRemaining(), 0)
  }), 7)
  current = 210
  scheduled()
  fallback.cancel(7)
  assert.equal(token, 7)
})

test('timeTaken reads the clock around a call but does not swallow the callback error', () => {
  const events = []
  let tick = 0
  const timeTaken = loadIn('timeTaken', { './perfNow': () => (events.push('clock'), tick += 13) }, {})
  assert.equal(timeTaken(() => events.push('call')), 13)
  assert.throws(() => timeTaken(() => { throw new Error('callback') }), /callback/)
  assert.deepEqual(events, ['clock', 'call', 'clock', 'clock'])
})

test('timeAgo keeps its configurable table and cmpVersion compares numeric segments', () => {
  const timeAgo = load('timeAgo'), cmpVersion = load('cmpVersion')
  assert.equal(timeAgo(0, 1000), 'just now')
  assert.equal(timeAgo(15000, 1000), 'in 14 seconds')
  assert.equal(timeAgo(1000, 61000), '1 minute ago')
  const i18n = timeAgo.i18n
  try {
    timeAgo.i18n = [['matched', 'other']]
    assert.equal(timeAgo(1000, 2000), 'matched')
  } finally {
    timeAgo.i18n = i18n
  }
  assert.equal(cmpVersion('1.020.4', '1.3.12'), 1)
  assert.equal(cmpVersion('1.0.0', '1'), 0)
})
