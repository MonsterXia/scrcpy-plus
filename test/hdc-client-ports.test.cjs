// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { Hdc } = require('@scrcpy-plus/hdc-client')
const Target = require('@scrcpy-plus/hdc-client/dist/hdc/Target').default
const { readPorts } = require('@scrcpy-plus/hdc-client/dist/hdc/util')
const { ForwardPortCommand, RemoveForwardPortCommand } = require('@scrcpy-plus/hdc-client/dist/hdc/command/forward')
const { ReversePortCommand } = require('@scrcpy-plus/hdc-client/dist/hdc/command/reverse')
const { ListForwardsCommand } = require('@scrcpy-plus/hdc-client/dist/hdc/command/forward')
const { ListReversesCommand } = require('@scrcpy-plus/hdc-client/dist/hdc/command/reverse')

test('port inventory requires complete rows and an explicit empty marker', () => {
  const text = 'a tcp:1 tcp:2 [Forward]\na tcp:1 tcp:2 [Forward]\nDeviceEmpty tcp:3 tcp:4 [Reverse]'
  assert.deepEqual(readPorts(text), [
    { target: 'a', local: 'tcp:1', remote: 'tcp:2' },
    { target: 'a', local: 'tcp:1', remote: 'tcp:2' },
  ])
  assert.deepEqual(readPorts(text, true), [{ target: 'DeviceEmpty', local: 'tcp:4', remote: 'tcp:3' }])
  assert.deepEqual(readPorts('[Empty]'), [])
  for (const response of ['', '[Fail] forward inventory unavailable', text + '\nx y ForwardMarker'])
    assert.throws(() => readPorts(response), /HDC port inventory/)
})

test('target operations send ordered endpoints and list only their target', async () => {
  const calls = []
  const client = Hdc.createClient()
  const channel = {
    async send(buf) { calls.push(buf.toString()) },
    async readValue() {
      return Buffer.from(calls.at(-1) === 'fport ls'
        ? 'A t:1 t:2 [Forward]\nB t:3 t:4 [Forward]\nA t:5 t:6 [Reverse]'
        : calls.at(-1).startsWith('fport rm') ? 'success' : 'OK')
    },
  }
  client.connection = async () => channel
  const target = client.getTarget('A')
  target.transport = async () => channel
  await target.forward('l', 'r')
  await target.reverse('r', 'l')
  await target.removeForward('l', 'r')
  await target.removeReverse('r', 'l')
  assert.deepEqual(await target.listForwards(), [{ target: 'A', local: 't:1', remote: 't:2' }])
  assert.deepEqual(await target.listReverses(), [{ target: 'A', local: 't:6', remote: 't:5' }])
  assert.deepEqual(calls, ['fport l r', 'rport r l', 'fport rm l r', 'fport rm r l', 'fport ls', 'fport ls'])
})

test('port commands require complete acknowledgements and preserve the failure response', async () => {
  for (const [Type, accepted, refused] of [
    [ForwardPortCommand, 'Forwardport result:OK', '[Fail] OK'], [ReversePortCommand, 'OK', 'prefixOKsuffix'],
    [ForwardPortCommand, 'Forwardport result: ok', 'Forwardport result: OK but failed'],
    [ReversePortCommand, 'rport result: ok', 'rport result: NOT OK'],
    [RemoveForwardPortCommand, 'Remove forward ruler success, ruler:a b', '[Fail] removal ended unsuccessfully'],
    [RemoveForwardPortCommand, 'success', 'Remove forward ruler success, ruler:b a'],
  ]) {
    for (const [reply, ok] of [[accepted, true], [refused, false]]) {
      const cmd = new Type({ async send() {}, async readValue() { return Buffer.from(reply) } })
      const result = cmd.execute('a', 'b')
      if (ok) assert.equal(await result, undefined)
      else await assert.rejects(result, { message: reply })
    }
  }
})

test('a failed write rejects every port command before a reply is consumed', async () => {
  const failure = new Error('channel write failed')
  for (const Type of [ForwardPortCommand, ReversePortCommand, RemoveForwardPortCommand, ListForwardsCommand, ListReversesCommand]) {
    let ends = 0, reads = 0
    const cmd = new Type({
      end() { ends++ }, async readValue() { reads++; return Buffer.alloc(0) },
    })
    cmd.send = async () => { throw failure }
    await assert.rejects(cmd.execute('tcp:1', 'tcp:2'), error => error === failure)
    assert.equal(reads, 0)
    assert.equal(ends, 1)
  }
})

test('scoped forward times out and closes the channel without reporting an acknowledgement', async () => {
  const events = []
  const cmd = new ForwardPortCommand({
    async send() { events.push('send') },
    readValue() {
      events.push('read')
      return new Promise(() => {})
    },
    socket: { destroy() { events.push('destroy') } },
    end() { events.push('end') },
  })
  await assert.rejects(cmd.execute('tcp:1234', 'tcp:8012', () => events.push('dispatch'), {
    timeoutMs: 25,
    onReply() { events.push('reply') },
  }), /acknowledgement timed out/)
  assert.deepEqual(events, ['dispatch', 'send', 'read', 'destroy', 'end'])
})

test('inherited removals work with existing Target subclass helpers', async () => {
  class LocalTarget extends Target {
    probing = 'local'
    probe() { throw Error('local probe') }
    removeMapping() { throw Error('local helper') }
  }
  const client = Hdc.createClient()
  const target = new LocalTarget(client, 'A')
  const sent = []
  client.connection = async () => ({
    async send(bytes) { sent.push(bytes.toString()) },
    async readAll() { return Buffer.from('ready') },
    async readValue() { return Buffer.from('success') },
  })
  await target.removeReverse('r', 'l')
  await target.removeForward('l', 'r')
  assert.deepEqual(sent, ['shell echo ready\n', 'fport rm r l', 'fport rm l r'])
})
