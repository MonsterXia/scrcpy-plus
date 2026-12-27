const assert = require('node:assert/strict')
const { test } = require('node:test')
const Emitter = require('@scrcpy-plus/utilities/Emitter')
const fs = require('node:fs')
const vm = require('node:vm')
const { transformSync } = require('esbuild')

function deferred() {
  let resolve, reject
  const promise = new Promise((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}

// Exercise the production IPC registrations, PID parsing/cache and reader events.
// Only HDC transport and Electron/logging boundaries are replaced. Awaiting
// the reader callbacks exposes rejected async listeners as test failures.
async function harness() {
  const handlers = new Map(), sent = [], logs = [], readers = [], lookups = []
  let life = new AbortController()
  const document = () => {
    const { signal } = life
    return { signal, send: (...args) => { if (!signal.aborted) sent.push(['main', ...args]) } }
  }
  let owner = document()
  let base
  const logger = Object.fromEntries(['debug', 'info', 'warn', 'error'].map(level =>
    [level, (...args) => logs.push({ level, args })]))
  function load(file) {
    const module = { exports: {} }
    const { code } = transformSync(fs.readFileSync(file, 'utf8'), { loader: 'ts', format: 'cjs' })
    vm.runInNewContext(code, { module, exports: module.exports, Buffer, AbortController, AbortSignal, setTimeout, clearTimeout,
      require(id) {
        if (id === './hilogSessions') return load('src/main/lib/hdc/hilogSessions.ts')
        if (id === './processList') return load('src/main/lib/hdc/processList.ts')
        if (id === './base') return base
        if (id === './toolDocument') {
          return { registerHarmonyToolHandler: (name, fn) => handlers.set(name, (...args) => fn(owner, ...args)) }
        }
        if (id === 'share/main/lib/util') return { handleEvent: (name, fn) => handlers.set(name, fn) }
        if (id === 'share/main/lib/window') return { sendTo: (...args) => sent.push(args) }
        if (id === 'share/common/log') return () => logger
        if (id.startsWith('@scrcpy-plus/utilities/')) return require(id)
        throw new Error(`Unexpected import: ${id}`)
      },
    })
    return module.exports
  }
  let options = { host: '127.0.0.1', port: 8710 }
  let opening
  const client = { get options() { return options }, getTarget(key) {
    assert.ok(['synthetic-target', 'second-target'].includes(key))
    return {
      async openHilog(options) {
        assert.notEqual(options.clear, true)
        if (opening) {
          const gate = opening
          opening = undefined
          gate.started.resolve()
          await gate.ready.promise
        }
        const reader = new Emitter()
        reader.endCalls = 0
        reader.end = () => { reader.endCalls++; reader.emit('end') }
        reader.entry = entry => Promise.all([...(reader._events.entry || [])].map(fn => fn(entry)))
        readers.push(reader)
        return reader
      },
      async shell(command) {
        assert.equal(command, 'top -b -n 1 -o pid -o %cpu -o time+ -o res -o user -o name -o args')
        const index = lookups.findIndex(lookup => lookup.key === key)
        assert.notEqual(index, -1, 'Unexpected PID lookup for ' + key)
        const [lookup] = lookups.splice(index, 1)
        lookup.started.resolve()
        return { readAll: () => lookup.result.promise }
      },
    }
  } }
  base = load('src/main/lib/hdc/base.ts')
  await base.init(client)
  const hilog = load('src/main/lib/hdc/hilog.ts')
  hilog.init(client)
  return {
    sent, logs, readers,
    reload() {
      life.abort()
      life = new AbortController()
      owner = document()
    },
    replaceService: () => { options = { ...options } },
    invalidate: key => hilog.invalidateHilog(key),
    deferOpen() {
      const gate = { started: deferred(), ready: deferred() }
      opening = gate
      return { started: gate.started.promise, resolve: gate.ready.resolve }
    },
    open: (key = 'synthetic-target') => handlers.get('openDeviceLogs')(key),
    pause: id => handlers.get('pauseDeviceLogs')(id),
    resume: id => handlers.get('resumeDeviceLogs')(id),
    close: id => handlers.get('closeDeviceLogs')(id),
    cache: (key = 'synthetic-target') => base.getTargetStore(key, 'pidNames'),
    lookup(key = 'synthetic-target') {
      const lookup = { key, started: deferred(), result: deferred() }
      lookups.push(lookup)
      return {
        started: lookup.started.promise,
        resolve: (name = 'synthetic.app') => lookup.result.resolve(Buffer.from(
          `PID %CPU TIME+ RES USER NAME ARGS\n42 0 0:00 1M test ${name} synthetic-command`)),
        reject: error => lookup.result.reject(error),
      }
    },
  }
}

test('losing the workspace document closes an active reader and a late stream', async () => {
  const h = await harness()
  await h.open()
  const late = h.deferOpen()
  const opening = h.open()
  await late.started
  h.reload()
  assert.equal(h.readers[0].endCalls, 1)
  late.resolve()
  await assert.rejects(opening)
  assert.equal(h.readers[1].endCalls, 1)
  await h.open()
  assert.equal(h.readers[2].endCalls, 0)
})

function entry(message, pid = 42) {
  return { date: new Date('2026-10-22T00:00:00Z'), pid, tid: 7, level: 4,
    type: 0, domain: '00000', tag: 'synthetic', message }
}

test('active HiLog preserves cached process names and leaves unknown names unset', async () => {
  const h = await harness(), id = await h.open(), reader = h.readers[0]
  const query = h.lookup(), first = entry('first')
  const pending = reader.entry(first)
  await query.started
  query.resolve()
  await pending
  await reader.entry(entry('cached'))
  await reader.entry(entry('system', 0))
  assert.deepEqual(h.sent.map(([win, channel, stream, data]) =>
    [win, channel, stream, data.message, data.processName]), [
    ['main', 'deviceLogEntry', id, 'first', 'synthetic.app'],
    ['main', 'deviceLogEntry', id, 'cached', 'synthetic.app'],
    ['main', 'deviceLogEntry', id, 'system', undefined],
  ])
  assert.equal(h.sent[0][3], first)
  await h.close(id)
})

test('HiLog keeps top names distinct from bundle identifiers and numeric PIDs', async () => {
  for (const name of ['init', 'com.example.notes:worker']) {
    const h = await harness(), id = await h.open(), query = h.lookup()
    const pending = h.readers[0].entry(entry('log'))
    await query.started
    query.resolve(name)
    await pending
    const data = h.sent[0][3]
    assert.equal(data.pid, 42)
    assert.equal(data.processName, name)
    assert.equal(Object.hasOwn(data, 'bundleName'), false)
    await h.close(id)
  }
})

test('a remote end publishes complete pending records in order and drops late PID attribution', async () => {
  const h = await harness(), id = await h.open(), reader = h.readers[0]
  const query = h.lookup(), pending = reader.entry(entry('in flight'))
  await query.started
  const known = reader.entry(entry('known after', 0))
  reader.emit('end')
  reader.emit('end')
  query.resolve('late.app')
  await Promise.all([pending, known])
  await h.close(id)
  assert.equal(reader.endCalls, 0)
  assert.deepEqual(h.sent.map(([, channel, stream, data]) => [channel, stream, data?.message, data?.processName]), [
    ['deviceLogEntry', id, 'in flight', undefined], ['deviceLogEntry', id, 'known after', undefined], ['deviceLogsEnded', id, undefined, undefined],
  ])
  assert.equal(reader._events.entry.length, 0)
})

test('pause drops a pending PID lookup result and records arriving while paused', async () => {
  const h = await harness(), id = await h.open(), reader = h.readers[0]
  const query = h.lookup(), pending = reader.entry(entry('before pause'))
  await query.started
  await h.pause(id)
  await reader.entry(entry('while paused', 0))
  query.resolve('stale.app')
  await pending
  assert.deepEqual(h.sent, [])
  assert.equal(h.cache(), undefined, 'invalidated lookup must not publish stale cache')
  await h.close(id)
})

test('pause then resume cannot revive an old callback, while new records recover', async () => {
  const h = await harness(), id = await h.open(), reader = h.readers[0]
  const query = h.lookup(), old = reader.entry(entry('old'))
  await query.started
  await h.pause(id)
  await h.resume(id)
  query.resolve('stale.app')
  await old
  assert.deepEqual(h.sent, [])
  assert.equal(h.cache(), undefined)
  const next = h.lookup(), current = reader.entry(entry('new'))
  await next.started
  next.resolve('current.app')
  await current
  assert.deepEqual(h.sent.map(args => [args[3].message, args[3].processName]), [['new', 'current.app']])
  await h.close(id)
})

test('close suppresses pending output, detaches the listener and tolerates late control IPC', async () => {
  const h = await harness(), id = await h.open(), reader = h.readers[0]
  const query = h.lookup(), pending = reader.entry(entry('before close'))
  await query.started
  await h.close(id)
  query.resolve()
  await pending
  await reader.entry(entry('after close', 0))
  assert.deepEqual(h.sent, [])
  assert.equal(h.cache(), undefined)
  assert.equal(reader._events.entry.length, 0)
  assert.equal(reader.endCalls, 1)
  await assert.doesNotReject(h.pause(id))
  await assert.doesNotReject(h.resume(id))
  await assert.doesNotReject(h.close(id))
  assert.equal(reader.endCalls, 1)
})

test('a failed PID lookup leaves no fake process name and a later lookup recovers', async () => {
  const h = await harness(), id = await h.open(), reader = h.readers[0]
  const query = h.lookup(), pending = reader.entry(entry('fallback'))
  await query.started
  query.reject(new Error('synthetic PID lookup failure'))
  await assert.doesNotReject(pending)
  assert.equal(h.cache(), undefined)
  assert.equal(h.sent[0][3].processName, undefined)
  assert.ok(h.logs.some(({ level }) => level === 'warn'))
  const next = h.lookup(), recovered = reader.entry(entry('recovered'))
  await next.started
  next.resolve('recovered.app')
  await recovered
  assert.deepEqual(h.sent.map(args => [args[3].message, args[3].processName]), [
    ['fallback', undefined], ['recovered', 'recovered.app'],
  ])
  await h.close(id)
})

for (const transition of ['pause', 'close', 'pause-resume']) {
  test(`PID rejection after ${transition} is handled without publishing a stale entry`, async () => {
    const h = await harness(), id = await h.open(), reader = h.readers[0]
    const query = h.lookup(), pending = reader.entry(entry('obsolete failure'))
    await query.started
    if (transition === 'close') await h.close(id)
    else {
      await h.pause(id)
      if (transition === 'pause-resume') await h.resume(id)
    }
    query.reject(new Error('synthetic late lookup failure'))
    await assert.doesNotReject(pending)
    assert.deepEqual(h.sent, [])
    if (transition !== 'close') await h.close(id)
  })
}

test('repeated resume does not invalidate active work', async () => {
  const h = await harness(), id = await h.open(), reader = h.readers[0]
  const query = h.lookup(), pending = reader.entry(entry('active'))
  await query.started
  await h.resume(id)
  await h.resume(id)
  query.resolve()
  await pending
  assert.equal(h.sent.length, 1)
  await h.close(id)
})

test('closing one stream does not suppress another sharing the same pending PID lookup', async () => {
  const h = await harness(), first = await h.open(), second = await h.open()
  const query = h.lookup(), old = h.readers[0].entry(entry('closed'))
  await query.started
  const current = h.readers[1].entry(entry('remaining'))
  await h.close(first)
  query.resolve()
  await Promise.all([old, current])
  assert.deepEqual(h.sent.map(args => [args[2], args[3].message]), [[second, 'remaining']])
  await h.close(second)
})

test('a new entry after resume can share a pending lookup without reviving the old entry', async () => {
  const h = await harness(), id = await h.open(), reader = h.readers[0]
  const query = h.lookup(), old = reader.entry(entry('before pause'))
  await query.started
  await h.pause(id)
  await h.resume(id)
  const current = reader.entry(entry('after resume'))
  query.resolve('shared.app')
  await Promise.all([old, current])
  assert.deepEqual(h.sent.map(args => [args[2], args[3].message, args[3].processName]), [
    [id, 'after resume', 'shared.app'],
  ])
  assert.equal(h.cache()[42], 'shared.app')
  await h.close(id)
})

test('two targets can report the same PID while their lookups finish in reverse order', async () => {
  const h = await harness()
  const first = await h.open(), second = await h.open('second-target')
  assert.match(first, /^hilog\d+$/)
  assert.match(second, /^hilog\d+$/)
  assert.notEqual(first, second)
  const a = h.lookup(), b = h.lookup('second-target')
  const left = h.readers[0].entry(entry('left')), right = h.readers[1].entry(entry('right'))
  await Promise.all([a.started, b.started])
  b.resolve('second.app')
  await right
  a.resolve('first.app')
  await left
  assert.deepEqual(h.sent.map(args => [args[2], args[3].processName]), [
    [second, 'second.app'], [first, 'first.app'],
  ])
  assert.equal(h.cache()[42], 'first.app')
  assert.equal(h.cache('second-target')[42], 'second.app')
  await h.close(first)
  await h.close(second)
})

test('a successful PID snapshot can miss the entry; later records still look it up', async () => {
  const h = await harness(), id = await h.open()
  for (const name of ['first.app', 'replacement.app']) {
    const lookup = h.lookup(), pending = h.readers[0].entry(entry(name, 7))
    await lookup.started
    lookup.resolve(name)
    await pending
    assert.equal(h.sent.at(-1)[3].processName, undefined)
    assert.equal(h.cache()[42], name)
  }
  await h.close(id)
})

test('an obsolete reader cannot use the replacement service cache for the same device and PID', async () => {
  const h = await harness()
  const old = await h.open()
  h.replaceService()
  const current = await h.open()
  const query = h.lookup()
  const delivery = h.readers[1].entry(entry('current'))
  await query.started
  query.resolve('replacement.app')
  await delivery

  await h.readers[0].entry(entry('obsolete'))
  await h.readers[0].entry(entry('another obsolete entry'))
  assert.deepEqual(h.sent.map(([, channel, id, data]) => [channel, id, data?.processName]), [
    ['deviceLogEntry', current, 'replacement.app'],
    ['deviceLogsEnded', old, undefined],
  ])
  assert.equal(h.readers[0].endCalls, 1)
  assert.equal(h.cache()[42], 'replacement.app')
})

test('remote reader end clears PID attribution before reopening on the same service', async () => {
  const h = await harness()
  const previous = await h.open()
  const query = h.lookup()
  const delivery = h.readers[0].entry(entry('old'))
  await query.started
  query.resolve('old.app')
  await delivery
  h.readers[0].emit('end')
  assert.equal(h.cache(), undefined)
  const current = await h.open()
  const refreshed = h.lookup()
  const pending = h.readers[1].entry(entry('reopened'))
  await refreshed.started
  refreshed.resolve('reopened.app')
  await pending
  assert.deepEqual(h.sent.map(([, channel, id, data]) => [channel, id, data?.processName]), [
    ['deviceLogEntry', previous, 'old.app'],
    ['deviceLogsEnded', previous, undefined],
    ['deviceLogEntry', current, 'reopened.app'],
  ])
})

test('lifecycle invalidation retires only the disconnected reader and drops its pending PID result', async () => {
  const h = await harness()
  const old = await h.open()
  const other = await h.open('second-target')
  const query = h.lookup()
  const late = h.readers[0].entry(entry('late'))
  await query.started
  h.invalidate('synthetic-target')
  await h.readers[1].entry(entry('other', 0))
  const current = await h.open()
  const fresh = h.lookup()
  const delivery = h.readers[2].entry(entry('reconnected'))
  await fresh.started
  query.resolve('obsolete.app')
  await late
  assert.equal(h.cache(), undefined)
  fresh.resolve('reconnected.app')
  await delivery
  assert.deepEqual(h.sent.map(([, channel, id, data]) => [channel, id, data?.processName]), [
    ['deviceLogsEnded', old, undefined],
    ['deviceLogEntry', other, undefined],
    ['deviceLogEntry', current, 'reconnected.app'],
  ])
  assert.equal(h.readers[0].endCalls, 1)
  assert.equal(h.readers[1].endCalls, 0)
})

test('a reader completing after its HDC lifetime ends is closed before it can publish', async () => {
  const h = await harness()
  const gate = h.deferOpen()
  const opening = h.open()
  const rejected = assert.rejects(opening, /HDC.*changed/)
  await gate.started
  h.invalidate()
  gate.resolve()
  await rejected
  assert.equal(h.readers[0].endCalls, 1)
  assert.deepEqual(h.sent, [])
  const current = await h.open()
  await h.readers[1].entry(entry('new reader', 0))
  assert.equal(h.sent[0][2], current)
})

test('one reader ending naturally refreshes PID names while another live reader continues', async () => {
  const h = await harness()
  const ended = await h.open()
  const surviving = await h.open()
  const initial = h.lookup()
  const old = h.readers[1].entry(entry('before end'))
  await initial.started
  initial.resolve('old.app')
  await old

  h.readers[0].emit('end')
  const next = h.lookup()
  const current = h.readers[1].entry(entry('still reading'))
  // Resolve first so the assertion also terminates if the reader was retired.
  next.resolve('fresh.app')
  await current
  assert.deepEqual(h.sent.map(([, channel, id, data]) => [channel, id, data?.processName]), [
    ['deviceLogEntry', surviving, 'old.app'],
    ['deviceLogsEnded', ended, undefined],
    ['deviceLogEntry', surviving, 'fresh.app'],
  ])
  assert.equal(h.readers[1].endCalls, 0)
})
