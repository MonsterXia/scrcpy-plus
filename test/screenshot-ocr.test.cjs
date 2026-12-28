// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { test } = require('node:test')
const { randomUUID } = require('node:crypto')
const { EventEmitter } = require('node:events')
const { PassThrough } = require('node:stream')
const load = require('./helpers/load-automation.cjs')

const bytes = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j5f0AAAAASUVORK5CYII=', 'base64')
const png = bytes.toString('base64')

function engine({ platform = 'win32', absent, output = '', diagnostic = '', hold = false, code = 0 } = {}) {
  const calls = [], started = Promise.withResolvers()
  const controller = new AbortController()
  const api = load('src/main/lib/ocrEngine.ts', {
    'node:process': { platform, env: { ProgramFiles: 'C:\\App Suite', TESSDATA_PREFIX: 'unexpected', PATH: 'unexpected' } },
    'node:fs/promises': { stat: async file => ({ isFile: () => true, size: absent && file.endsWith(absent) ? 0 : 32 }) },
    'node:child_process': { spawn(executable, args, options) {
      const child = new EventEmitter()
      child.stdin = new PassThrough()
      child.stdout = new PassThrough()
      child.stderr = new PassThrough()
      const call = { executable, args, options }
      calls.push(call)
      child.kill = signal => {
        call.killed = signal
        setImmediate(() => child.emit('close', null, signal))
      }
      child.stdin.on('data', chunk => { call.input = chunk })
      child.stdin.on('end', () => {
        started.resolve(child)
        if (hold) return
        child.stdout.write(output)
        child.stderr.write(diagnostic)
        child.emit('close', code)
      })
      return child
    } },
  })
  return { calls, controller, started: started.promise, read: () => api.recognizeCrop(bytes, controller.signal) }
}

test('Tesseract gets only the crop on stdin, fixed local resources and no inherited model or shell settings', async () => {
  const f = engine({ output: '中文 Hello\r\nWorld $(test)\r\n' })
  assert.deepEqual(await f.read(), { status: 'ok', text: '中文 Hello\nWorld $(test)' })
  const [call] = f.calls
  assert.deepEqual(call.input, bytes)
  assert.equal(call.executable, 'C:\\App Suite\\Tesseract-OCR\\tesseract.exe')
  assert.deepEqual(call.args.slice(0, 6), ['stdin', 'stdout', '--tessdata-dir', 'C:\\App Suite\\Tesseract-OCR\\tessdata', '-l', 'chi_sim+eng'])
  assert.equal(call.options.shell, false)
  assert.equal(call.options.env.TESSDATA_PREFIX, undefined)
  assert.equal(call.options.env.PATH, undefined)
})

test('missing resources and partial language initialization do not return partial text', async () => {
  for (const absent of ['tesseract.exe', 'chi_sim.traineddata', 'eng.traineddata']) {
    const f = engine({ absent })
    assert.deepEqual(await f.read(), { status: 'unavailable' })
    assert.equal(f.calls.length, 0)
  }
  const partial = engine({ output: 'Hello', diagnostic: "Failed loading language 'chi_sim'" })
  assert.deepEqual(await partial.read(), { status: 'unavailable' })
  assert.deepEqual(await engine({ output: ' \r\n' }).read(), { status: 'empty' })
  assert.deepEqual(await engine({ output: 'bad', code: 1 }).read(), { status: 'failed' })
  assert.deepEqual(await engine({ platform: 'linux' }).read(), { status: 'unavailable' })
})

test('Vision uses a fixed system bridge and sorts distinct lines and fragments into reading order', async () => {
  const output = JSON.stringify([
    { text: '第二行', x: 0.2, y: 0.6, height: 0.08 },
    { text: 'Hello', x: 0.5, y: 0.1, height: 0.1 },
    { text: '中文', x: 0.1, y: 0.12, height: 0.1 },
  ])
  const f = engine({ platform: 'darwin', output })
  assert.deepEqual(await f.read(), { status: 'ok', text: '中文 Hello\n第二行' })
  assert.equal(f.calls[0].executable, '/usr/bin/osascript')
  assert.equal(f.calls[0].args.join(' ').includes(output), false)
  assert.deepEqual(f.calls[0].input, bytes)
  for (const [value, status] of [['[]', 'empty'], ['unavailable', 'unavailable'], ['broken', 'failed']])
    assert.deepEqual(await engine({ platform: 'darwin', output: value }).read(), { status })
})

test('cancellation kills a running engine, discards partial text and waits for close', async () => {
  const f = engine({ hold: true })
  let settled = false
  const reading = f.read().finally(() => { settled = true })
  const child = await f.started
  child.stdout.write('partial')
  f.controller.abort()
  assert.equal(f.calls[0].killed, 'SIGKILL')
  assert.equal(settled, false)
  assert.deepEqual(await reading, { status: 'cancelled' })
  const cancelled = engine()
  cancelled.controller.abort()
  assert.deepEqual(await cancelled.read(), { status: 'cancelled' })
  assert.equal(cancelled.calls.length, 0)
})

test('overlong OCR output is bounded and cannot become a copyable result', async () => {
  const f = engine({ hold: true })
  const result = f.read()
  const child = await f.started
  child.stdout.write(Buffer.alloc(1024 * 1024 + 1))
  assert.deepEqual(await result, { status: 'failed' })
  assert.equal(f.calls[0].killed, 'SIGKILL')
})

function ipc() {
  const contents = Object.assign(new EventEmitter(), { mainFrame: { url: 'http://localhost:8080/' } })
  const handlers = new Map(), tasks = []
  const { initScreenshotOcr } = load('src/main/lib/screenshotOcr.ts', {
    electron: {
      ipcMain: { handle: (key, fn) => handlers.set(key, fn) },
      nativeImage: { createFromBuffer: () => ({ getSize: () => ({ width: 1, height: 1 }), toPNG: () => bytes }) },
    },
    'share/common/util': { isDev: () => true },
    'share/main/lib/util': {},
    './ocrEngine': { recognizeCrop(input, signal) {
      const task = { ...Promise.withResolvers(), signal, input }
      tasks.push(task)
      return task.promise
    } },
  })
  const dispose = initScreenshotOcr(contents)
  const event = { sender: contents, senderFrame: contents.mainFrame }
  return { tasks, dispose, contents, event, read: handlers.get('screenshot:recognize'), cancel: handlers.get('screenshot:cancelRecognition') }
}

test('only the workspace main document can recognize a bounded crop or cancel its exact request', async () => {
  const f = ipc()
  const id = randomUUID()
  const foreign = { ...f.event, senderFrame: { ...f.event.senderFrame } }
  await assert.rejects(f.read(foreign, png, id), /workspace/)
  assert.throws(() => f.cancel(foreign, id), /workspace/)
  const huge = Buffer.from(bytes)
  huge.writeUInt32BE(5000, 16)
  huge.writeUInt32BE(5000, 20)
  for (const bad of ['not-a-png', huge.toString('base64')])
    assert.deepEqual(await f.read(f.event, bad, id), { status: 'failed' })
  assert.deepEqual(await f.read(f.event, png, 'bad'), { status: 'failed' })
  assert.equal(f.tasks.length, 0)
  const task = f.read(f.event, png, id)
  assert.deepEqual(await f.read(f.event, png, randomUUID()), { status: 'failed' })
  f.cancel(f.event, randomUUID())
  assert.equal(f.tasks[0].signal.aborted, false)
  f.cancel(f.event, id)
  assert.equal(f.tasks[0].signal.aborted, true)
  f.tasks[0].resolve({ status: 'ok', text: 'stale' })
  assert.deepEqual(await task, { status: 'cancelled' })
})

test('immediate retry waits for the cancelled process and can itself be cancelled before launch', async () => {
  for (const action of ['retry', 'cancel', 'shutdown']) {
    const f = ipc()
    const id = randomUUID(), retry = randomUUID()
    const first = f.read(f.event, png, id)
    f.cancel(f.event, id)
    const second = f.read(f.event, png, retry)
    assert.equal(f.tasks.length, 1)
    assert.deepEqual(await f.read(f.event, png, randomUUID()), { status: 'failed' })
    if (action === 'cancel') f.cancel(f.event, retry)
    const cleanup = action === 'shutdown' ? f.dispose() : undefined
    f.tasks[0].resolve({ status: 'ok', text: 'stale' })
    assert.deepEqual(await first, { status: 'cancelled' })
    if (action === 'retry') {
      assert.equal(f.tasks.length, 2)
      assert.deepEqual(await f.read(f.event, png, randomUUID()), { status: 'failed' })
      f.tasks[1].resolve({ status: 'ok', text: 'new' })
      assert.deepEqual(await second, { status: 'ok', text: 'new' })
    } else {
      assert.deepEqual(await second, { status: 'cancelled' })
      assert.equal(f.tasks.length, 1)
    }
    await cleanup
  }
})

test('navigation, renderer loss and shutdown discard late OCR even when an engine reports success', async () => {
  for (const action of ['did-start-navigation', 'render-process-gone', 'destroyed', 'shutdown']) {
    const f = ipc()
    const task = f.read(f.event, png, randomUUID())
    f.contents.emit('did-start-navigation', { isMainFrame: true, isSameDocument: true })
    assert.equal(f.tasks[0].signal.aborted, false)
    const cleanup = action === 'shutdown' ? f.dispose() : f.contents.emit(action, { isMainFrame: true })
    assert.equal(f.tasks[0].signal.aborted, true)
    f.tasks[0].resolve({ status: 'ok', text: 'stale' })
    assert.deepEqual(await task, { status: 'cancelled' })
    await cleanup
  }
})
