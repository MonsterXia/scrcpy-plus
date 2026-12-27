// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { setImmediate: nextTurn, setTimeout: delay } = require('node:timers/promises')
const { Hdc } = require('@scrcpy-plus/hdc-client')
const net = require('node:net')
const Connection = require('@scrcpy-plus/hdc-client/dist/hdc/Connection').default
const { frame } = require('./helpers/overview-fixture.cjs')
const Hilog = require('@scrcpy-plus/hdc-client/dist/hdc/Hilog').default
const { HilogCommand } = require('@scrcpy-plus/hdc-client/dist/hdc/command/HilogCommand')

const record = (level, type, message) => '1730000000.250 11 12 ' + level + ' ' + type + '12345/tag: ' + message + '\n'
function feed() {
  const frames = []
  let ends = 0
  const connection = {
    async send() {},
    readValue() {
      const next = Promise.withResolvers()
      frames.push(next)
      return next.promise
    },
    end() { ends++ },
  }
  return { connection, frames, ends: () => ends }
}

test('HiLog emits completed entries with the epoch fields and keeps the pending record', async () => {
  const f = feed(), reader = new Hilog({ connection: f.connection }), entries = []
  reader.on('entry', entry => entries.push(entry))
  await nextTurn()
  f.frames.shift().resolve(Buffer.from(record('D', 'A', ' one ')))
  await nextTurn()
  assert.equal(entries.length, 0)
  f.frames.shift().resolve(Buffer.from(record('I', 'C', 'two') + record('V', 'P', 'skip') + record('E', 'K', 'tail')))
  await nextTurn()
  assert.deepEqual(entries.map(e => [e.date.getTime(), e.pid, e.tid, e.level, e.type, e.domain, e.tag, e.message]), [
    [1730000000250, 11, 12, 3, 0, '12345', 'tag', 'one'],
    [1730000000250, 11, 12, 4, 2, '12345', 'tag', 'two'],
  ])
  reader.end()
  assert.equal(f.ends(), 1)
})

test('openHilog clears a selected target before starting its separate streaming command', async () => {
  const target = Hdc.createClient().getTarget('A'), calls = [], f = feed()
  target.shell = async text => {
    calls.push(text)
    return { async readAll() { calls.push('clear complete'); return Buffer.alloc(0) } }
  }
  f.connection.send = async bytes => calls.push(bytes.toString())
  target.transport = async () => { calls.push('stream'); return f.connection }
  const reader = await target.openHilog({ clear: true })
  assert.ok(reader instanceof Hilog)
  assert.deepEqual(calls, ['hilog -r', 'clear complete', 'stream', 'shell hilog -v wrap -v epoch'])
  reader.end()
})

test('frame splits inside an epoch header or UTF-8 character preserve one complete entry', async () => {
  const bytes = Buffer.from(record('W', 'P', '跨帧') + record('F', 'I', 'tail'))
  for (let split = 1; split < bytes.length; split++) {
    const f = feed(), reader = new Hilog({ connection: f.connection }), messages = []
    reader.on('entry', e => messages.push(e.message))
    await nextTurn()
    for (const chunk of [bytes.subarray(0, split), bytes.subarray(split)]) {
      f.frames.shift().resolve(chunk)
      await nextTurn()
    }
    assert.deepEqual(messages, ['跨帧'], 'split ' + split)
    reader.end()
  }
})

test('one quiet complete HiLog record is delivered with its split UTF-8 continuation', async () => {
  const f = feed(), reader = new Hilog({ connection: f.connection }), messages = []
  reader.on('entry', entry => messages.push(entry.message))
  await nextTurn()
  const bytes = Buffer.from(record('E', 'A', 'failure') + '  续行\r\n')
  const split = bytes.indexOf(Buffer.from('续')) + 1
  f.frames.shift().resolve(bytes.subarray(0, split))
  await nextTurn()
  f.frames.shift().resolve(bytes.subarray(split))
  for (let attempt = 0; attempt < 10 && !messages.length; attempt++) await delay(25)
  assert.deepEqual(messages, ['failure\n  续行'])
  reader.end()
})

test('HiLog rejects a partial continuation and an oversized record, then accepts a fresh header', async () => {
  const f = feed(), reader = new Hilog({ connection: f.connection }), messages = []
  reader.on('entry', entry => messages.push(entry.message))
  await nextTurn()
  f.frames.shift().resolve(Buffer.from(record('I', 'A', 'too long') + 'x'.repeat(256 * 1024) + '\n' + record('W', 'A', 'fresh')))
  for (let attempt = 0; attempt < 10 && !messages.length; attempt++) await delay(25)
  f.frames.shift().resolve(Buffer.from('1730000000.250 11 12 I A12345/tag: partial'))
  await nextTurn()
  reader.end()
  assert.deepEqual(messages, ['fresh'])
})

test('write rejection precedes streaming and read errors notify listeners only once', async () => {
  const failure = new Error('socket failed'), f = feed()
  const cmd = new HilogCommand(f.connection)
  cmd.send = async () => { throw failure }
  await assert.rejects(cmd.execute(), e => e === failure)
  assert.equal(f.frames.length, 0)
  const reader = new Hilog({ connection: f.connection }), events = []
  reader.on('error', e => events.push(e))
  reader.on('end', () => events.push('end'))
  await nextTurn()
  f.frames.shift().reject(failure)
  await nextTurn()
  reader.end()
  assert.deepEqual(events, [failure, 'end'])
})

test('a late frame after stop and the remainder of a stopped batch are discarded', async () => {
  for (const stopBeforeReply of [false, true]) {
    const f = feed(), reader = new Hilog({ connection: f.connection }), messages = []
    reader.on('entry', e => { messages.push(e.message); reader.end() })
    await nextTurn()
    if (stopBeforeReply) reader.end()
    f.frames.shift().resolve(Buffer.from(record('D', 'A', 'first') + record('D', 'A', 'second') + record('I', 'A', 'tail')))
    await nextTurn()
    assert.deepEqual(messages, stopBeforeReply ? [] : ['first'])
    assert.equal(f.frames.length, 0)
    assert.equal(f.ends(), 1)
  }
})

for (const stop of ['remote', 'local']) test('idle TCP log stream releases reads after ' + stop + ' close', { timeout: 4000 }, async t => {
  let peer
  const server = net.createServer(socket => {
    peer = socket
    socket.on('error', () => {})
    socket.resume()
    const greeting = Buffer.alloc(16)
    greeting.write('OHOS HDC')
    socket.write(frame(greeting))
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => { peer?.destroy(); return new Promise(resolve => server.close(resolve)) })
  const channel = new Connection({ host: '127.0.0.1', port: server.address().port })
  await channel.connect('fixture')
  const socket = channel.socket, closed = new Promise(resolve => socket.once('close', resolve))
  t.after(() => socket.destroy())
  const reader = await new HilogCommand(channel).execute()
  const events = []
  reader.on('error', e => events.push(e))
  reader.on('entry', e => events.push(e.message))
  const ended = new Promise(resolve => reader.on('end', () => { events.push('end'); resolve() }))
  await nextTurn()
  assert.ok(socket.listenerCount('readable'))
  if (stop === 'local') reader.end()
  else peer.end(frame(record('D', 'A', 'complete tail') + '1730000001.100 11'))
  await Promise.all([closed, ended])
  reader.end()
  assert.deepEqual(events, stop === 'remote' ? ['complete tail', 'end'] : ['end'])
  assert.equal(socket.listenerCount('readable'), 0)
})
