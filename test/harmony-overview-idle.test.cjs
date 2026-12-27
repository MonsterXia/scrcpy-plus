// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { EventEmitter, once } = require('node:events')
const { mkdtemp, rm } = require('node:fs/promises')
const net = require('node:net')
const os = require('node:os')
const path = require('node:path')
const { test } = require('node:test')
const idle = import('../script/lib/harmony-overview-idle.mjs')

function frame(text) {
  const body = Buffer.from(text)
  const size = Buffer.alloc(4)
  size.writeUInt32BE(body.length)
  return Buffer.concat([size, body])
}

function channel(activity, detail = false) {
  const downstream = new EventEmitter()
  const upstream = new EventEmitter()
  const send = activity.observe({ downstream, upstream, detail })
  return { upstream, downstream, send, close() { upstream.emit('close'); downstream.emit('close') } }
}

test('only list targets on the same connection as alive counts as a tracker poll', { timeout: 5000 }, async t => {
  const { createOverviewActivity, idleActivity } = await idle
  const { openDiscoveryProxy } = await import('../script/lib/harmony-discovery-proxy.mjs')
  const report = {}
  const activity = createOverviewActivity(report)
  const host = '127.0.0.1'
  const server = net.createServer(socket => {
    socket.on('error', () => {})
    socket.pipe(socket)
  })
  const profile = await mkdtemp(path.join(os.tmpdir(), 'overview-idle-'))
  let proxy
  t.after(async () => {
    await proxy?.close()
    await new Promise(resolve => server.close(resolve))
    await rm(profile, { recursive: true, force: true })
    assert.equal(activity.sample().sockets, 0)
    assert.ok(report.commandTraces.every(trace => trace.closed))
    assert.doesNotMatch(JSON.stringify(report), /private-target|OHOS HDC/)
  })
  server.listen(0, host)
  await once(server, 'listening')
  proxy = await openDiscoveryProxy(profile, report, server.address().port, { overview: true, observe: activity.observe })
  const port = Number(proxy.env.OHOS_HDC_SERVER_PORT)

  // Wait for the loopback echo of every frame, regardless of TCP chunk boundaries.
  async function exchange(socket, ...messages) {
    const bytes = Buffer.concat(messages.map(frame))
    socket.write(bytes)
    let echo
    while ((echo = socket.read(bytes.length)) === null) await once(socket, 'readable')
    assert.deepEqual(echo, bytes)
  }
  async function connect(port) {
    const socket = net.connect({ host, port })
    await exchange(socket, 'OHOS HDC private-target'.padEnd(44, '\0'))
    return socket
  }

  const tracker = await connect(port)
  await exchange(tracker, 'alive')
  const before = activity.sample()
  assert.equal(before.trackerStarts, 1)
  await exchange(await connect(port), 'list targets')
  assert.equal(activity.sample().trackerPolls, 0)
  await exchange(tracker, 'list targets', 'list targets')
  await exchange(await connect(port), 'shell echo ready\n')
  await exchange(await connect(port), 'shell param get')
  const after = activity.sample()
  assert.equal(report.commands['list targets'], 3)
  assert.deepEqual(idleActivity(before, after), {
    idleTrackerPolls: 2, idleTrackerRestarts: 0, idleDiscoveryReads: 1, idleOperationCountsUnchanged: true,
  })
  tracker.destroy()
  await exchange(await connect(port), 'alive', 'list targets')
  await exchange(await connect(proxy.overviewPort), 'shell param get')
  assert.deepEqual(idleActivity(after, activity.sample()), {
    idleTrackerPolls: 1, idleTrackerRestarts: 1, idleDiscoveryReads: 0, idleOperationCountsUnchanged: false,
  })
  assert.deepEqual(report.commandTraces.map(trace => [trace.command, trace.overview]), [
    ['shell echo ready', false], ['shell param get', false], ['shell param get', true],
  ])
  assert.equal(report.blockedCommandCount, 0)
})

test('even a completed overview or one already in flight throughout the interval rules out idle', async () => {
  const { createOverviewActivity, idleActivity } = await idle
  const activity = createOverviewActivity({})
  const before = activity.sample()
  const detail = channel(activity, true)
  const connecting = activity.sample()
  detail.send('shell echo ready\n')
  const pending = activity.sample()
  assert.equal(pending.sockets, 2)
  assert.equal(pending.activeOverview, 1)
  detail.close()
  const after = activity.sample()
  assert.equal(after.sockets, 0)
  assert.equal(after.activeOverview, 0)
  assert.equal(after.overviewConnections, 1)
  for (const [start, end] of [[before, connecting], [connecting, pending], [pending, after], [before, after]]) {
    assert.equal(idleActivity(start, end).idleOperationCountsUnchanged, false)
  }
  assert.equal(idleActivity(after, activity.sample()).idleOperationCountsUnchanged, true)
})

test('traces exclude greetings and inventory and summarize only framed shell output at close', async () => {
  const { createOverviewActivity } = await idle
  const report = {}
  const activity = createOverviewActivity(report)
  const inventory = channel(activity)
  inventory.send('list targets', false)
  inventory.upstream.emit('data', frame('private-inventory'))
  inventory.close()
  const detail = channel(activity, true)
  detail.upstream.emit('data', frame('OHOS HDC private-handshake'))
  assert.deepEqual(report.commandTraces, [])
  report.phase = 'IDLE_FINISHED_VERIFYING'
  detail.send('shell param get')
  const [trace] = report.commandTraces
  const reply = frame('private-result')
  detail.upstream.emit('data', reply.subarray(0, 2))
  detail.upstream.emit('data', reply.subarray(2))
  detail.upstream.emit('end')
  assert.equal(trace.closed, false)
  assert.equal(trace.upstreamEnded, true)
  detail.close()
  assert.equal(trace.closed, true)
  assert.equal(trace.phase, report.phase)
  assert.deepEqual(trace.response, { category: 'output', bytes: reply.length - 4, frames: 1 })
  assert.equal(trace.partialFrameAtClose, false)
  assert.ok(trace.firstDataMs >= 0 && trace.firstDataMs <= trace.lastDataMs && trace.lastDataMs <= trace.elapsedMs)
  assert.doesNotMatch(JSON.stringify(report), /private-|OHOS HDC/)
})

test('a second shell command disables parsing and transport errors expose only flags', async () => {
  const { createOverviewActivity } = await idle
  const report = {}
  const read = channel(createOverviewActivity(report))
  read.send('shell echo ready\n')
  read.upstream.emit('data', frame('ready'))
  read.send('shell param get')
  read.upstream.emit('data', frame('private-result'))
  read.upstream.emit('error', new Error('private-upstream'))
  read.downstream.emit('error', new Error('private-downstream'))
  read.close()
  assert.equal(report.commandTraces.length, 1)
  const [trace] = report.commandTraces
  assert.deepEqual(trace.response, { category: 'echo-ready', bytes: 5, frames: 1 })
  assert.equal(trace.upstreamEnded, false)
  for (const flag of ['closed', 'multipleCommands', 'parsingDisabled', 'upstreamError', 'downstreamError']) {
    assert.equal(trace[flag], true, flag)
  }
  assert.doesNotMatch(JSON.stringify(report), /private-/)
})

test('the trace limit never suppresses counts or leaks live sockets', async () => {
  const { createOverviewActivity } = await idle
  const report = {}
  const activity = createOverviewActivity(report)
  for (let i = 0; i < 2002; i++) {
    const read = channel(activity)
    read.send('shell param get')
    read.close()
  }
  assert.equal(report.commandTraces.length, 2000)
  assert.equal(report.droppedCommandTraces, 2)
  assert.equal(activity.sample().discoveryReads, 2002)
  assert.equal(activity.sample().sockets, 0)
})
