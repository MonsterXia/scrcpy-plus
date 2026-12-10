// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { EventEmitter, once } = require('node:events')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const { PassThrough } = require('node:stream')
const { test } = require('node:test')
const vm = require('node:vm')
const { transformSync } = require('esbuild')

const root = join(__dirname, '..')
const file = process.env.ECHO_BASELINE_SHELL || join(root, 'src/main/lib/hdc/shell.ts')
const { code } = transformSync(readFileSync(file, 'utf8'), { loader: 'ts', format: 'cjs' })

function header(length) {
  const prefix = Buffer.alloc(4)
  prefix.writeUInt32BE(length)
  return prefix
}

function frame(value) {
  const bytes = Buffer.from(value)
  return Buffer.concat([header(bytes.length), bytes])
}

function fixture(t, setup = () => {}) {
  const events = new EventEmitter()
  const handlers = new Map()
  const transports = []
  const pending = new Set()
  const route = new AbortController()
  let lifetime = new AbortController()
  const document = () => {
    const { signal } = lifetime
    return { signal, send: (...args) => { if (!signal.aborted) events.emit(...args) } }
  }
  let owner = document()
  const module = { exports: {} }
  vm.runInNewContext(code, {
    AbortSignal, Buffer, module, exports: module.exports,
    setTimeout(run, delay) {
      const timer = { run, delay, unref() {} }
      pending.add(timer)
      return timer
    },
    clearTimeout: timer => pending.delete(timer),
    require(id) {
      if (id === './base') return { bindHdcRoute: () => ({ signal: route.signal, assertCurrent() {} }) }
      if (id === './toolDocument') {
        return { registerHarmonyToolHandler: (name, handler) => handlers.set(name, (...args) => handler(owner, ...args)) }
      }
      if (id === 'share/main/lib/util') return { handleEvent: (name, handler) => handlers.set(name, handler) }
      if (id === 'share/main/lib/window') {
        return { sendTo(window, name, ...args) {
          assert.equal(window, 'main')
          events.emit(name, ...args)
        } }
      }
      return require(id)
    },
  })
  module.exports.init({
    async getTarget(key) {
      return { async transport() {
        const socket = new PassThrough()
        const sent = []
        const transport = {
          key, socket, sent,
          async send(bytes) {
            sent.push(Buffer.from(bytes))
            if (sent.length === 1) await setup(transport)
          },
          end() { socket.end() },
        }
        transports.push(transport)
        return transport
      } }
    },
  })
  t.after(() => transports.forEach(({ socket }) => socket.destroy()))
  return {
    events, transports, pending,
    reload() { lifetime.abort(); lifetime = new AbortController(); owner = document() },
    retireRoute() { route.abort() },
    start: (...args) => handlers.get('createShell')(...args),
    write: (...args) => handlers.get('writeShell')(...args),
    kill: (...args) => handlers.get('killShell')(...args),
    activate: id => handlers.get('activateHarmonyShell')(id),
  }
}

test('adopted shells are closed on document reload and HDC retirement', async t => {
  const h = fixture(t)
  const old = await h.start('device')
  h.activate(old)
  h.reload()
  assert.equal(h.transports[0].socket.destroyed, true)
  await assert.rejects(h.write(old, 'old'), /session is closed/)
  const replacement = await h.start('device')
  h.activate(replacement)
  h.retireRoute()
  assert.equal(h.transports[1].socket.destroyed, true)
  await assert.rejects(h.write(replacement, 'old'), /session is closed/)
})

test('shell opens the selected target and sends only the exact input bytes', async t => {
  const h = fixture(t)
  const left = await h.start('left')
  const right = await h.start('right')
  assert.ok(left.startsWith('shell'))
  assert.notEqual(left, right)
  assert.deepEqual(h.transports.map(t => t.key), ['left', 'right'])
  await h.write(left, '海')
  await h.write(right, Uint8Array.of(9, 0, 255, 8).subarray(1, 3))
  assert.deepEqual(h.transports.map(t => t.sent), [
    [Buffer.from('shell'), Buffer.from('海')],
    [Buffer.from('shell'), Buffer.from([0, 255])],
  ])
})

test('early prompt, partial headers, coalesced frames and split UTF-8 survive without loss', { timeout: 2500 }, async t => {
  const prompt = frame('prompt>')
  const h = fixture(t, ({ socket }) => socket.write(prompt.subarray(0, 2)))
  const output = []
  h.events.on('shellData', (id, text) => output.push({ id, text }))
  const ended = once(h.events, 'shellEnded')
  const id = await h.start('device')
  const [{ socket }] = h.transports
  const emoji = Buffer.from('🙂')
  socket.write(Buffer.concat([prompt.subarray(2), frame([]), frame(emoji.subarray(0, 1))]))
  assert.deepEqual(output, [])
  h.activate(id)
  h.activate(id)
  socket.end(Buffer.concat([frame(emoji.subarray(1)), frame('end')]))
  assert.deepEqual(await ended, [id])
  assert.ok(output.every(entry => entry.id === id))
  assert.equal(output.map(entry => entry.text).join(''), 'prompt>🙂end')
  await assert.rejects(h.write(id, 'stale'), /session is closed/)
})

test('a rejected startup closes the transport without publishing a session', async t => {
  const failure = new Error('Synthetic startup failure')
  const h = fixture(t, () => { throw failure })
  const ended = []
  h.events.on('shellEnded', id => ended.push(id))
  await assert.rejects(h.start('device'), error => error === failure)
  assert.equal(h.transports[0].socket.destroyed, true)
  assert.equal(h.pending.size, 0)
  assert.deepEqual(ended, [])
})

test('explicit close discards queued output and leaves other sessions intact', { timeout: 2500 }, async t => {
  const h = fixture(t)
  const left = await h.start('left')
  const right = await h.start('right')
  const [a, b] = h.transports
  const output = []
  h.events.on('shellData', (...args) => output.push(args))
  const ended = once(h.events, 'shellEnded')
  a.socket.write(frame('old'))
  h.kill(left)
  h.kill(left)
  assert.equal(a.socket.destroyed, true)
  assert.throws(() => h.activate(left), /session is closed/)
  h.activate(right)
  b.socket.end(frame('active'))
  assert.deepEqual(await ended, [right])
  assert.deepEqual(output, [[right, 'active']])
  await assert.rejects(h.write(left, 'stale'), /session is closed/)
})

test('oversized records and incomplete EOF close only their own session', { timeout: 2500 }, async t => {
  const h = fixture(t)
  const emitted = []
  h.events.on('shellData', (...args) => emitted.push(args))
  for (const invalid of [header(16 * 1024 * 1024 + 1), frame('truncated').subarray(0, 7)]) {
    const id = await h.start('device')
    const socket = h.transports.at(-1).socket
    const end = once(h.events, 'shellEnded')
    h.activate(id)
    socket.end(invalid)
    assert.deepEqual(await end, [id])
    assert.equal(socket.destroyed, true)
    await assert.rejects(h.write(id, 'stale'), /session is closed/)
  }
  assert.deepEqual(emitted, [])
})

test('an unclaimed shell expires and closes its transport', async t => {
  const h = fixture(t)
  const id = await h.start('device')
  const [timer] = h.pending
  assert.equal(timer.delay, 15_000)
  timer.run()
  assert.equal(h.pending.size, 0)
  assert.equal(h.transports[0].socket.destroyed, true)
  assert.throws(() => h.activate(id), /session is closed/)
})

test('renderer adoption releases a prompt and EOF buffered before create resolves', { timeout: 2500 }, async t => {
  const h = fixture(t)
  const requested = new EventEmitter()
  const observed = []
  let deliver
  const delivery = new Promise(resolve => { deliver = resolve })
  const module = { exports: {} }
  const renderer = readFileSync(join(root, 'src/renderer/main/components/shell/deviceSession.ts'), 'utf8')
  vm.runInNewContext(transformSync(renderer, { loader: 'ts', format: 'cjs' }).code, {
    module, exports: module.exports,
    main: {
      on(name, listener) {
        h.events.on(name, listener)
        return () => h.events.off(name, listener)
      },
      async createShell(key) {
        const id = await h.start(key)
        requested.emit('created', id)
        await delivery
        return id
      },
      activateHarmonyShell: h.activate,
      killShell: h.kill,
    },
  })
  const binding = module.exports.bindDeviceSession({
    write: text => observed.push(['output', text]),
    onData: () => ({ dispose() {} }),
    reset() {},
  }, {
    device: 'device', android: false, current: () => true, fit() {},
    status: status => observed.push(['status', status]),
    publish: id => observed.push(['id', id]),
  })
  t.after(() => binding.dispose())
  const created = once(requested, 'created')
  const ended = once(h.events, 'shellEnded')
  const started = binding.start()
  const [id] = await created
  h.transports[0].socket.end(frame('prompt>'))
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(observed, [['id', ''], ['status', 'loading']])
  deliver()
  await started
  assert.deepEqual(await ended, [id])
  assert.deepEqual(observed, [
    ['id', ''], ['status', 'loading'], ['id', id], ['status', 'ready'],
    ['output', 'prompt>'], ['id', ''], ['status', 'ended'],
  ])
  assert.equal(binding.id, '')
  assert.equal(h.pending.size, 0)
})
