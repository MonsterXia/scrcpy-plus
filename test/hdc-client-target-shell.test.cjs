// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { setImmediate: nextTurn } = require('node:timers/promises')
const { Hdc } = require('@scrcpy-plus/hdc-client')
const ParametersCommand = require('@scrcpy-plus/hdc-client/dist/hdc/command/GetParametersCommand').default
const ShellCommand = require('@scrcpy-plus/hdc-client/dist/hdc/command/ShellCommand').default

test('two calls on one target share a pending probe, then receive distinct channels', async () => {
  const client = Hdc.createClient()
  const target = client.getTarget('test:1')
  const probe = Promise.withResolvers()
  const calls = []
  const writes = []
  client.connection = async key => {
    const channel = {
      async send(buf) { writes.push(buf.toString()) },
      readAll() { return probe.promise },
    }
    calls.push({ key, channel })
    return channel
  }
  const one = target.shell('echo sample')
  const two = target.transport()
  await nextTurn()
  assert.deepEqual(writes, ['shell echo ready\n'])
  assert.equal(calls.length, 1)
  probe.resolve(Buffer.from('ok'))
  const [a, b] = await Promise.all([one, two])
  assert.notEqual(a, b)
  assert.ok([a, b].every(channel => calls.slice(1).some(call => call.channel === channel)))
  assert.deepEqual(writes, ['shell echo ready\n', 'shell echo sample'])
  await target.transport()
  assert.deepEqual(calls.map(call => call.key), Array(4).fill('test:1'))
})

test('an E000004 response retries after a second and a failed probe can be retried', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] })
  const client = Hdc.createClient()
  const target = client.getTarget('test:2')
  let attempts = 0
  const failure = new Error('disconnected')
  client.connection = async () => {
    attempts++
    if (attempts === 2) throw failure
    return { async send() {}, async readAll() { return Buffer.from(attempts === 1 ? 'prefixE000004' : '') } }
  }
  const first = assert.rejects(target.transport(), error => error === failure)
  await nextTurn()
  t.mock.timers.tick(999)
  await nextTurn()
  assert.equal(attempts, 1)
  t.mock.timers.tick(1)
  await first
  await target.transport()
  assert.equal(attempts, 4)
})

test('parameters retain CRLF, duplicate keys, continuation keys and embedded equals semantics', async () => {
  const sent = []
  const c = new ParametersCommand({
    async send(buf) { sent.push(buf.toString()) },
    async readAll() { return Buffer.from('  a = first\r\nnoise\nx = v = x\r\na = last\r\nempty = \r\n') },
  })
  assert.deepEqual(await c.execute(), { a: 'last', 'noise\nx': 'v = x', empty: '' })
  assert.deepEqual(sent, ['shell param get'])
})

test('shell and parameter commands reject failed writes before giving up the channel', async () => {
  const failure = new Error('write refused')
  for (const Command of [ParametersCommand, ShellCommand]) {
    const written = Promise.withResolvers()
    let reads = 0, ends = 0
    const command = new Command({
      async readAll() { reads++; return Buffer.alloc(0) },
      end() { ends++ },
    })
    command.send = () => written.promise
    const result = assert.rejects(command.execute('echo sample'), err => err === failure)
    await nextTurn()
    assert.equal(reads, 0)
    written.reject(failure)
    await result
    assert.equal(ends, 1)
    assert.equal(reads, 0)
  }
})

test('persistent not-ready replies expire after ten seconds; another device stays independent', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] })
  const client = Hdc.createClient()
  let count = 0
  client.connection = async key => ({
    async send() {},
    async readAll() {
      if (key === 'available') return Buffer.from('ready')
      count++
      return Buffer.from('E000004')
    },
  })
  const result = assert.rejects(client.getTarget('unavailable').transport(), /Wait timed out after 10000 ms/)
  await client.getTarget('available').transport()
  for (let second = 0; second < 10; second++) {
    await nextTurn()
    t.mock.timers.tick(1000)
  }
  await result
  assert.equal(count, 11)
})

test('a silent readiness reply expires and a later target command can use a new probe', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] })
  const target = Hdc.createClient().getTarget('test:stalled')
  let opened = 0
  let destroyed = 0
  target.client.connection = async () => {
    opened++
    if (opened > 1) return { async send() {}, async readAll() { return Buffer.from('ready') } }
    const pending = Promise.withResolvers()
    return { async send() {}, readAll() { return pending.promise },
      socket: { destroy(error) { destroyed++; pending.reject(error) } } }
  }
  const request = assert.rejects(target.transport(), /Wait timed out after 10000 ms/)
  await nextTurn()
  t.mock.timers.tick(10_000)
  await request
  assert.equal(destroyed, 1)
  await target.shell('echo fresh')
  assert.equal(opened, 3)
})

test('the final target handshake inherits cancellation from its workspace owner', async () => {
  const target = Hdc.createClient().getTarget('test:owner')
  const owner = new AbortController()
  const final = Promise.withResolvers()
  let opened = 0
  target.client.connection = async (_key, signal) => {
    if (++opened === 1) return { async send() {}, async readAll() { return Buffer.from('ready') } }
    const pending = Promise.withResolvers()
    signal.addEventListener('abort', () => pending.reject(signal.reason), { once: true })
    final.resolve()
    return pending.promise
  }
  const result = target.transport(owner.signal)
  await final.promise
  owner.abort(new Error('workspace closed'))
  await assert.rejects(result, /workspace closed/)
})
