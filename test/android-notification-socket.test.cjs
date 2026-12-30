// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { setImmediate: tick } = require('node:timers/promises')
const load = require('./helpers/load-automation.cjs')

const target = { key: 'android:fixture', androidAttachment: 17, pairing: '0123abcd' }
const hello = { version: 1, code: 'FAKE-CODE', apps: ['example.demo'], body: false }
const unavailable = { message: 'Android notification stream unavailable' }

function fixture(hold) {
  const lifetime = new AbortController()
  const disconnected = Promise.withResolvers()
  const paused = Promise.withResolvers()
  const resume = Promise.withResolvers()
  const wait = (phase) => {
    if (phase === hold) {
      paused.resolve()
      return resume.promise
    }
  }
  const state = {
    current: true, acquired: [], opened: [], verified: 0, writes: [], events: [], closed: 0, released: 0,
  }
  let input
  const socket = {
    readable: new ReadableStream({ start(controller) { input = controller } }),
    writable: new WritableStream({
      write(bytes) {
        state.writes.push(Buffer.from(bytes).toString())
        return wait('write')
      },
    }),
    async close() {
      state.closed++
      await wait('close')
      if (state.closeError) throw Error('FAKE-CODE')
    },
  }
  const adb = {
    disconnected: disconnected.promise,
    async createSocket(service) {
      state.opened.push(service)
      await wait('open')
      return socket
    },
  }
  const { streamAndroidNotifications } = load('src/main/lib/devices/androidNotificationSocket.ts', {
    './android': {
      async acquireAndroidAdb(selected) {
        state.acquired.push(selected)
        await wait('acquire')
        return {
          adb,
          assertCurrent() { if (!state.current) throw Error('connection lost') },
          async verifyAttachment() { state.verified++; await wait('verify') },
          async release() { state.released++; await wait('release') },
        }
      },
    },
  })
  function run(selected = target, request = hello) {
    return streamAndroidNotifications(selected, request, lifetime.signal, value => {
      state.events.push(value)
      state.onEvent?.()
    }, state.onDisconnect)
  }
  function cleaned() {
    assert.equal(state.released, 1)
    assert.equal(state.closed, state.opened.length)
    assert.equal(socket.readable.locked, false)
    assert.equal(socket.writable.locked, false)
  }
  return { run, input, state, disconnected, lifetime, paused: paused.promise, resume: resume.resolve, cleaned }
}

test('one USB attachment and one scoped local socket receive only the hello, then read UTF-8 across packet boundaries', async () => {
  const f = fixture()
  const bytes = Buffer.from('{"name":"测试🔔"}\r\n{"event":"removed"}\n')
  f.input.enqueue(bytes.subarray(0, 11))
  f.input.enqueue(bytes.subarray(11, 17))
  f.input.enqueue(bytes.subarray(17))
  f.input.close()
  await f.run(target, { ...hello, other: 'not forwarded' })
  assert.deepEqual(f.state.acquired, [{ key: target.key, androidAttachment: 17 }])
  assert.equal(f.state.verified, 1)
  assert.deepEqual(f.state.opened, ['localabstract:scrcpyplus.notifications.v1.0123abcd'])
  assert.deepEqual(f.state.writes, [JSON.stringify(hello) + '\n'])
  assert.deepEqual(f.state.events, [{ name: '测试🔔' }, { event: 'removed' }])
  f.cleaned()
})

test('an aborted stream, unpinned USB attachment or invalid socket suffix cannot acquire a lease', async () => {
  const f = fixture()
  for (const pairing of ['', '1234567', '0123ABCD', 'abcdefgh', '0123abcd\n', '0123abcd.x', 12345678]) {
    await assert.rejects(f.run({ ...target, pairing }), unavailable)
  }
  for (const key of ['ios:test', 'android:wireless:test', 'android:emulator:test'])
    await assert.rejects(f.run({ ...target, key }), unavailable)
  await assert.rejects(f.run({ ...target, androidAttachment: undefined }), unavailable)
  f.lifetime.abort()
  await assert.rejects(f.run(), unavailable)
  assert.deepEqual(f.state.acquired, [])
})

test('a 64 KiB byte budget applies to each individual record', async () => {
  const f = fixture()
  const maximum = 'a'.repeat(65536 - 2)
  f.input.enqueue(Buffer.from(JSON.stringify(maximum) + '\n{}\n'))
  f.input.close()
  await f.run()
  assert.deepEqual(f.state.events, [maximum, {}])
  f.cleaned()
})

for (const [name, chunks] of [
  ['invalid UTF-8', ['{"body":"', Buffer.from([0xc0, 0xaf]), '"}\n']],
  ['malformed JSON', ['{"body":PRIVATE}\n{}\n']],
  ['truncated final record', ['{"body":"PRIVATE"}']],
  ['oversized split record', ['"', 'é'.repeat(32768), '"\n']],
  ['unterminated oversized input', ['a'.repeat(65537)]],
  ['empty line', ['\n']],
]) test('rejects ' + name + ' without disclosing the payload', async () => {
  const f = fixture()
  for (const chunk of chunks) f.input.enqueue(Buffer.from(chunk))
  f.input.close()
  await assert.rejects(f.run(), unavailable)
  assert.deepEqual(f.state.events, [])
  f.cleaned()
})

for (const phase of ['acquire', 'open', 'verify', 'write']) {
  test('abort during ' + phase + ' also cleans up late handles and never resumes delivery', async () => {
    const f = fixture(phase)
    f.input.enqueue(Buffer.from('{}\n'))
    const running = f.run()
    await f.paused
    f.lifetime.abort()
    await assert.rejects(running, unavailable)
    f.resume()
    await tick()
    assert.deepEqual(f.state.events, [])
    assert.equal(f.state.writes.length, phase === 'write' ? 1 : 0)
    f.cleaned()
  })
}

test('a connection change during attachment verification prevents sending the code', async () => {
  const f = fixture('verify')
  const running = f.run()
  await f.paused
  f.state.current = false
  f.resume()
  await assert.rejects(running, unavailable)
  assert.deepEqual(f.state.writes, [])
  f.cleaned()
})

for (const [name, stop] of [
  ['abort', f => f.lifetime.abort()],
  ['disconnect', f => f.disconnected.resolve()],
  ['transport error', f => f.disconnected.reject(Error('simulated disconnect'))],
  ['attachment change', f => { f.state.current = false }],
  ['consumer refusal', () => { throw Error('PRIVATE') }],
]) test('stops even within one buffered packet on ' + name, async () => {
  const f = fixture()
  f.state.onEvent = () => stop(f)
  f.input.enqueue(Buffer.from('1\n2\n'))
  f.input.close()
  await assert.rejects(f.run(), unavailable)
  assert.deepEqual(f.state.events, [1])
  f.cleaned()
})

for (const [name, stop] of [
  ['EOF', f => f.input.close()],
  ['read error', f => f.input.error(Error('PRIVATE'))],
  ['ADB loss', f => f.disconnected.resolve()],
]) test('notifies once on ' + name + ' before a delayed socket close', async () => {
  const f = fixture('close')
  const calls = []
  f.state.onDisconnect = () => {
    calls.push([f.state.closed, f.state.released])
    f.lifetime.abort()
  }
  const running = f.run()
  await tick()
  stop(f)
  await f.paused
  assert.deepEqual(calls, [[0, 0]])
  assert.equal(f.state.released, 0)
  f.disconnected.resolve()
  f.resume()
  if (name === 'EOF') await running
  else await assert.rejects(running, unavailable)
  assert.deepEqual(calls, [[0, 0]])
  f.cleaned()
})

test('a disconnect before socket creation also notifies before lease release', async () => {
  const f = fixture('open')
  const calls = []
  f.state.onDisconnect = () => calls.push(f.state.released)
  const running = f.run()
  await f.paused
  f.disconnected.resolve()
  await assert.rejects(running, unavailable)
  f.resume()
  await tick()
  assert.deepEqual(calls, [0])
  assert.deepEqual(f.state.writes, [])
  f.cleaned()
})

test('a malformed stream still clears the inbox while lease release is pending', async () => {
  const f = fixture('release')
  const calls = []
  f.state.onDisconnect = () => calls.push([f.state.closed, f.state.released])
  f.input.enqueue(Buffer.from('PRIVATE\n'))
  const running = f.run()
  await f.paused
  assert.deepEqual(calls, [[0, 0]])
  f.resume()
  await assert.rejects(running, unavailable)
  f.cleaned()
})

test('disconnect interrupts a silent peer and releases its lease even when socket close fails', async () => {
  const f = fixture()
  f.state.closeError = true
  const running = f.run()
  await tick()
  assert.equal(f.state.writes.length, 1)
  f.disconnected.resolve()
  await assert.rejects(running, unavailable)
  f.cleaned()
})
