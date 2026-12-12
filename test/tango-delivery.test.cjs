const assert = require('node:assert/strict')
const { setImmediate: nextTurn } = require('node:timers/promises')
const { test } = require('node:test')
const { pathToFileURL } = require('node:url')
const path = require('node:path')
const load = (pkg, file) => import(pathToFileURL(path.resolve(__dirname, '../vendor/tango', pkg, 'esm', file)))

async function dispatcher(options = {}, onWrite) {
  const { AdbPacketDispatcher } = await load('adb', 'daemon/dispatcher.js')
  const { AdbCommand } = await load('adb', 'daemon/packet.js')
  const { Consumable } = await load('stream-extra', 'consumable.js')
  let peer
  const sent = []
  const instance = new AdbPacketDispatcher({
    readable: new ReadableStream({ start(controller) { peer = controller } }),
    writable: new Consumable.WritableStream({ write(packet) { sent.push(packet); return onWrite?.(packet, AdbCommand) } }),
  }, { initialDelayedAckBytes: 0, maxPayloadSize: 1024, ...options })
  const push = (id, command, payload = new Uint8Array()) =>
    peer.enqueue({ command, arg0: id + 17, arg1: id, payload })
  const ack = (id, bytes = options.initialDelayedAckBytes) => {
    const payload = Buffer.alloc(bytes ? 4 : 0)
    if (bytes) payload.writeUInt32LE(bytes)
    push(id, AdbCommand.Okay, payload)
  }
  return { instance, peer, sent, AdbCommand, push, ack }
}

test('delayed ACK: remote CLSE preserves queued WRTEs without blocking other sockets or sending late ACKs', { timeout: 1500 }, async () => {
  const { instance, sent, AdbCommand: C, push, ack } = await dispatcher({ initialDelayedAckBytes: 4096 })
  const opened = [instance.createSocket('slow'), instance.createSocket('fast')]
  ack(1)
  ack(2)
  const [slow, fast] = await Promise.all(opened)
  for (const byte of [1, 2, 3, 4]) push(1, C.Write, Uint8Array.of(byte))
  push(1, C.Close)
  await slow.closed
  push(2, C.Write, Uint8Array.of(5))
  const reader = fast.readable.getReader()
  assert.deepEqual((await reader.read()).value, Uint8Array.of(5))
  const received = []
  for await (const bytes of slow.readable) received.push(...bytes)
  assert.deepEqual(received, [1, 2, 3, 4])
  await nextTurn()
  assert.deepEqual(sent.filter(packet => packet.arg0 === 1).map(packet => packet.command), [C.Open, C.Okay, C.Close])
  await instance.close()
})

test('canceling a stalled direct ADB reader closes only its socket and drops queued ACKs', { timeout: 1500 }, async () => {
  const { instance, sent, AdbCommand: C, push, ack } = await dispatcher({ initialDelayedAckBytes: 4096 })
  const opened = instance.createSocket('cancel')
  ack(1)
  const socket = await opened
  for (const byte of [1, 2, 3]) push(1, C.Write, Uint8Array.of(byte))
  await nextTurn()
  await socket.readable.cancel()
  push(1, C.Close)
  await socket.closed
  assert.deepEqual(sent.map(packet => packet.command), [C.Open, C.Okay, C.Close])
  const another = instance.createSocket('another')
  ack(2)
  await another
  await instance.close()
})

test('local close releases every backpressured enqueue without waiting on a reader', { timeout: 1500 }, async () => {
  const { AdbDaemonSocketController } = await load('adb', 'daemon/socket.js')
  const controller = new AdbDaemonSocketController({
    dispatcher: { async sendPacket() {}, options: { maxPayloadSize: 1024 } },
    localId: 1, remoteId: 2, localCreated: true, service: 'fixture', availableWriteBytes: 4096,
  })
  const received = Promise.all([1, 2, 3, 4].map(i => controller.enqueue(Uint8Array.of(i))))
  await nextTurn()
  await controller.close()
  assert.deepEqual(await received, [true, false, false, false])
})

test('OPEN write can complete after OKAY, first WRTE and immediate CLSE', { timeout: 1500 }, async () => {
  const gate = Promise.withResolvers()
  const { instance, AdbCommand: C, push, ack } = await dispatcher({}, (packet, C) => {
    if (packet.command === C.Open && packet.arg0 === 2) return gate.promise
  })
  const first = instance.createSocket('first')
  ack(1)
  const reader = (await first).readable.getReader()
  const opened = instance.createSocket('second')
  await nextTurn()
  ack(2)
  push(2, C.Write, Uint8Array.of(65))
  push(2, C.Close)
  await nextTurn()
  gate.resolve()
  const socket = await opened
  await socket.closed
  const second = socket.readable.getReader()
  assert.deepEqual((await second.read()).value, Uint8Array.of(65))
  assert.equal((await second.read()).done, true)
  push(1, C.Write, Uint8Array.of(66))
  assert.deepEqual((await reader.read()).value, Uint8Array.of(66))
  await instance.close()
})

test('EOF rejects an accepted OPEN even while the local write is pending', { timeout: 1500 }, async () => {
  const gate = Promise.withResolvers()
  const { instance, peer, ack } = await dispatcher({}, () => gate.promise)
  const opened = assert.rejects(instance.createSocket('fixture'), /disconnect|closed/i)
  ack(1)
  await nextTurn()
  peer.close()
  await Promise.all([instance.disconnected, opened])
  gate.resolve()
})

for (const end of ['EOF', 'CLSE then EOF']) {
  test(`a CLSE reply behind a stalled OPEN cannot block another socket or ${end}`, { timeout: 1500 }, async () => {
    const gate = Promise.withResolvers()
    const { instance, peer, AdbCommand: C, push, ack } = await dispatcher({}, (packet, C) => {
      if (packet.command === C.Open && packet.arg0 === 2) return gate.promise
    })
    const first = instance.createSocket('first')
    ack(1)
    const socket = await first
    const reader = socket.readable.getReader()
    const second = assert.rejects(instance.createSocket('second'), /disconnect|closed/i)
    await nextTurn()
    ack(2)
    push(2, C.Write, Uint8Array.of(65))
    push(2, C.Close)
    push(1, C.Write, Uint8Array.of(66))
    if (end === 'CLSE then EOF') push(1, C.Close)
    peer.close()
    try {
      await Promise.all([socket.closed, second, instance.disconnected])
      assert.deepEqual((await reader.read()).value, Uint8Array.of(66))
      assert.equal((await reader.read()).done, true)
    } finally {
      gate.resolve()
    }
  })
}

test('a rejected remote CLSE acknowledgement reports the transport error and closes the socket', { timeout: 1500 }, async () => {
  const failure = new Error('failed to acknowledge close')
  const { instance, AdbCommand: C, push, ack } = await dispatcher({}, (packet, C) => {
    if (packet.command === C.Close) throw failure
  })
  const disconnected = assert.rejects(instance.disconnected, failure)
  const opened = instance.createSocket('fixture')
  ack(1)
  const socket = await opened
  push(1, C.Close)
  await Promise.all([disconnected, socket.closed])
})

test('OPEN send failure after early OKAY retires the accepted socket', { timeout: 1500 }, async () => {
  const gate = Promise.withResolvers()
  const { instance, ack } = await dispatcher({}, () => gate.promise)
  const disconnected = assert.rejects(instance.disconnected, /failed to send/)
  const opened = assert.rejects(instance.createSocket('fixture'), error =>
    (error.cause ?? error).message === 'failed to send')
  ack(1)
  await nextTurn()
  gate.reject(new Error('failed to send'))
  await Promise.all([disconnected, opened])
})

for (const reason of ['EOF', 'abort', 'partial ACK then CLSE']) {
  test(`direct ADB stops a fragmented write between chunks on ${reason}`, { timeout: 1500 }, async () => {
    const gate = Promise.withResolvers()
    const { instance, peer, sent, AdbCommand: C, push, ack } = await dispatcher(
      reason.startsWith('partial') ? { initialDelayedAckBytes: 1024 } : {},
      (packet, C) => packet.command === C.Write ? gate.promise : undefined,
    )
    const opened = instance.createSocket('fixture')
    ack(1)
    const socket = await opened
    const writer = socket.writable.getWriter()
    const closed = assert.rejects(writer.closed, /closed|cancelled/)
    const written = assert.rejects(writer.write(new Uint8Array(2048)), /closed|cancelled/)
    await nextTurn()
    let aborted
    if (reason === 'EOF') {
      peer.close()
      await socket.closed
    } else if (reason === 'abort') {
      aborted = writer.abort(new Error('cancelled'))
    } else {
      ack(1, 1)
      push(1, C.Close)
      await nextTurn()
    }
    gate.resolve()
    await Promise.all([written, closed, aborted])
    assert.equal(sent.filter(packet => packet.command === C.Write).length, 1)
    await instance.close()
  })
}

test('direct ADB EOF rejects an OPEN that has no reply', { timeout: 1000 }, async () => {
  const { instance, peer, sent, AdbCommand } = await dispatcher()
  const opened = assert.rejects(instance.createSocket('shell:echo audit'), /disconnect|closed/i)
  await nextTurn()
  assert.equal(sent[0].command, AdbCommand.Open)
  peer.close()
  await instance.disconnected
  await opened
})

test('direct ADB EOF rejects a pending socket write waiting for an ACK', { timeout: 1000 }, async () => {
  const { instance, peer, sent, AdbCommand } = await dispatcher()
  const opened = instance.createSocket('shell:echo audit')
  await nextTurn()
  peer.enqueue({ command: AdbCommand.Okay, arg0: 18, arg1: sent[0].arg0, payload: new Uint8Array(0) })
  const socket = await opened
  const writer = socket.writable.getWriter()
  await writer.write(Uint8Array.of(1))
  const written = assert.rejects(writer.write(Uint8Array.of(2)), /disconnect|closed/i)
  await nextTurn()
  peer.close()
  await Promise.all([instance.disconnected, socket.closed, written])
  assert.deepEqual(sent.map(packet => packet.command), [AdbCommand.Open, AdbCommand.Write])
})

test('SYNC push rejects producer failures without waiting for a reply and releases the lock', { timeout: 1000 }, async () => {
  const { adbSyncPushV1 } = await load('adb', 'commands/sync/push.js')
  const failure = new Error('lost SYNC DONE')
  let release = 0
  let close = 0
  let finishRead
  const socket = {
    async lock() {
      return {
        async write(bytes) { if (Buffer.from(bytes.subarray(0, 4)).toString() === 'DONE') throw failure },
        async flush() {},
        readExactly() { return new Promise((_, reject) => { finishRead = reject }) },
        async close() { close++; finishRead?.(failure) },
        release() { release++ },
      }
    },
  }
  const file = new ReadableStream({ start(stream) { stream.enqueue(Uint8Array.of(1)); stream.close() } })
  await assert.rejects(adbSyncPushV1({ socket, filename: '/data/local/tmp/fixture', file }), failure)
  assert.equal(close, 1)
  assert.equal(release, 1)
})

test('SYNC pull releases its lock and retires the channel if draining fails', async () => {
  const { adbSyncPullGenerator } = await load('adb', 'commands/sync/pull.js')
  const failure = new Error('EOF during drain')
  const wire = [Buffer.from('DATA'), Buffer.from([1, 0, 0, 0]), Buffer.from([65])]
  let releases = 0
  let closes = 0
  const sock = { async lock() { return {
    position: 0,
    async write() {},
    async readExactly() { const value = wire.shift(); if (!value) throw failure; this.position += value.length; return value },
    async close() { closes++ },
    release() { releases++ },
  } } }
  const pull = adbSyncPullGenerator(sock, '/data/local/tmp/fixture')
  assert.deepEqual(await pull.next(), { value: Buffer.from([65]), done: false })
  await assert.rejects(pull.return(), failure)
  assert.equal(releases, 1)
  assert.equal(closes, 1)
})

for (const v2 of [false, true]) {
  test(`SYNC ${v2 ? 'LIS2' : 'LIST'} drains an interrupted listing before reuse and retires a truncated channel`, async () => {
    const { adbSyncOpenDir, AdbSyncEntryResponse, AdbSyncEntry2Response } = await load('adb', 'commands/sync/list.js')
    const type = v2 ? AdbSyncEntry2Response : AdbSyncEntryResponse
    const entry = name => Buffer.concat([
      Buffer.from(v2 ? 'DNT2' : 'DENT'),
      type.serialize(v2 ? {
        name, mode: 0o100644, error: 0, dev: 1n, ino: 1n, nlink: 1, uid: 1, gid: 1,
        size: 1n, atime: 0n, mtime: 0n, ctime: 0n,
      } : { name, mode: 0o100644, size: 1, mtime: 0 }),
    ])
    const done = Buffer.concat([Buffer.from('DONE'), Buffer.alloc(type.size)])
    const wire = Buffer.concat([entry('A1'), entry('A2'), done, entry('B1'), done, entry('C1')])
    let releases = 0, closes = 0
    const locked = {
      position: 0,
      async write() {},
      async readExactly(size) {
        const start = this.position
        if (start + size > wire.length) throw new Error('EOF during drain')
        this.position += size
        return wire.subarray(start, this.position)
      },
      async close() { closes++ },
      release() { releases++ },
    }
    const socket = { async lock() { return locked } }
    for await (const item of adbSyncOpenDir(socket, 'A', v2)) {
      assert.equal(item.name, 'A1')
      break
    }
    const names = []
    for await (const item of adbSyncOpenDir(socket, 'B', v2)) names.push(item.name)
    assert.deepEqual(names, ['B1'])
    assert.deepEqual({ releases, closes }, { releases: 2, closes: 0 })
    const truncated = adbSyncOpenDir(socket, 'C', v2)
    assert.equal((await truncated.next()).value.name, 'C1')
    await assert.rejects(truncated.return(), /EOF during drain/)
    assert.deepEqual({ releases, closes }, { releases: 3, closes: 1 })
  })
}

async function trackingServer() {
  const { AdbServerClient } = await load('adb', 'server/client.js')
  const client = new AdbServerClient({})
  const connections = []
  client.getVersion = async () => 40
  client.createConnection = async request => {
    assert.equal(request, 'host:track-devices-l')
    const stream = {
      closes: 0,
      readString() {
        this.pending = Promise.withResolvers()
        return this.pending.promise
      },
      async dispose() {
        this.closes++
        this.pending?.reject(new Error('tracking stream closed'))
      },
    }
    connections.push(stream)
    return stream
  }
  async function send(value) {
    await nextTurn()
    connections.at(-1).pending.resolve(value)
    await nextTurn()
  }
  return { connections, client, send }
}

test('ADB tracking diffs each subscription across mixed removals and same-transport authorization changes', async () => {
  const { connections, client, send } = await trackingServer()
  const watching = Promise.all(['device', 'offline', 'unauthorized'].map(state =>
    client.trackDevices({ includeStates: [state], unref: true })))
  await send('D device transport_id:1\nU unauthorized transport_id:2\nO offline transport_id:3')
  const observers = await watching
  assert.equal(connections.length, 1)
  const names = devices => devices.map(device => device.serial)
  assert.deepEqual(observers.map(observer => names(observer.current)), [['D'], ['O'], ['U']])
  const changes = observers.map(observer => {
    const events = []
    observer.onDeviceAdd(devices => events.push(['add', ...names(devices)]))
    observer.onDeviceRemove(devices => events.push(['remove', ...names(devices)]))
    return events
  })
  await send('')
  await send('X unauthorized transport_id:7')
  await send('X device transport_id:7')
  assert.deepEqual(changes, [
    [['remove', 'D'], ['add', 'X']],
    [['remove', 'O']],
    [['remove', 'U'], ['add', 'X'], ['remove', 'X']],
  ])
  assert.deepEqual(observers.map(observer => names(observer.current)), [['X'], [], []])
  await Promise.all(observers.map(observer => observer.stop()))
  assert.equal(connections[0].closes, 1)
})

test('a failed ADB tracker detaches all observers before an error handler reconnects', async () => {
  const { getEventListeners } = require('node:events')
  const { connections, client, send } = await trackingServer()
  const owner = new AbortController()
  const watching = Promise.all([client.trackDevices({ signal: owner.signal }), client.trackDevices({ unref: true })])
  await send('A device transport_id:1')
  const [first, other] = await watching
  const errors = []
  let replacement
  first.onError(error => {
    errors.push(error.message)
    replacement = client.trackDevices({ unref: true })
  })
  other.onError(error => errors.push(error.message))
  connections[0].pending.reject(new Error('tracker failed'))
  await send('B device transport_id:1')
  const second = await replacement
  try {
    assert.deepEqual(errors, ['tracker failed', 'tracker failed'])
    assert.equal(first.current[0].serial, 'A')
    assert.equal(other.current[0].serial, 'A')
    assert.equal(second.current[0].serial, 'B')
    assert.equal(getEventListeners(owner.signal, 'abort').length, 0)
  } finally {
    await second.stop()
    await first.stop()
    await other.stop()
  }
  assert.deepEqual(connections.map(stream => stream.closes), [1, 1])
})

test('ADB tracker failure immediately after the first list cannot reattach an abort listener', async () => {
  const { getEventListeners } = require('node:events')
  const { connections, client } = await trackingServer()
  const owner = new AbortController()
  const watching = client.trackDevices({ signal: owner.signal })
  await nextTurn()
  const failure = new Error('tracker failed after first list')
  connections[0].readString = async () => { throw failure }
  connections[0].pending.resolve('A device transport_id:1')
  const observer = await watching
  const errors = []
  observer.onError(error => errors.push(error))
  await nextTurn()
  assert.deepEqual(errors, [failure])
  assert.equal(observer.current[0].serial, 'A')
  assert.equal(getEventListeners(owner.signal, 'abort').length, 0)
  await observer.stop()
  assert.equal(connections[0].closes, 1)
})

test('legacy ADB disconnect handles initial absence, removal, error, and cancellation exactly once', { timeout: 2000 }, async () => {
  const { connections, client, send } = await trackingServer()
  for (const action of ['absent', 'remove', 'error', 'abort', 'abort before initial list']) {
    const controller = new AbortController()
    const waiting = client.waitForDisconnect(7n, { signal: controller.signal, unref: true })
    await nextTurn()
    const stream = connections.at(-1)
    if (action !== 'abort before initial list') await send(action === 'absent' ? '' : 'X device transport_id:7')
    if (action === 'remove') {
      await send('X offline transport_id:7')
      assert.equal(stream.closes, 0)
      await send('')
    }
    if (action.startsWith('abort') || action === 'error') {
      const error = new Error(action)
      const failed = assert.rejects(waiting, e => e === error)
      if (action === 'error') stream.pending.reject(error)
      else controller.abort(error)
      await failed
    } else {
      await waiting
    }
    controller.abort()
    await nextTurn()
    assert.equal(stream.closes, 1, action)
  }
  assert.equal(connections.length, 5)
})

test('canceling one startup wait leaves the shared ADB tracker available to another observer', async () => {
  const { connections, client, send } = await trackingServer()
  const controller = new AbortController()
  const waiting = client.waitForDisconnect(7n, { signal: controller.signal, unref: true })
  const observer = client.trackDevices({ unref: true })
  await nextTurn()
  controller.abort(new Error('cancel startup'))
  await assert.rejects(waiting, /cancel startup/)
  await send('D device transport_id:1')
  assert.equal(connections.length, 1)
  assert.equal(connections[0].closes, 0)
  const active = await observer
  assert.equal(active.current[0].serial, 'D')
  await active.stop()
  assert.equal(connections[0].closes, 1)
})

test('direct USB reports short writes and stalled reads as transport failures', async () => {
  const { AdbDaemonWebUsbConnection } = await load('adb-daemon-webusb', 'device.js')
  const { AdbCommand } = await load('adb', 'daemon/packet.js')
  const { Consumable } = await load('stream-extra', 'consumable.js')
  function connection() {
    const raw = {
      async transferOut() { return { status: 'stall', bytesWritten: 0 } },
      async transferIn() { return { status: 'stall' } },
      async close() {},
    }
    return new AdbDaemonWebUsbConnection({ raw }, { endpointNumber: 1, packetSize: 64 },
      { endpointNumber: 2, packetSize: 64 }, new EventTarget())
  }
  await assert.rejects(Consumable.WritableStream.write(connection().writable.getWriter(), {
    command: AdbCommand.Open, arg0: 1, arg1: 0, payload: Uint8Array.of(0),
    checksum: 0, magic: AdbCommand.Open ^ -1,
  }), /USB OUT.*stall/i)
  await assert.rejects(connection().readable.getReader().read(), /USB IN.*stall/i)
})

test('scrcpy diagnostic stream failure immediately stops startup', { timeout: 1000 }, async () => {
  const { AdbScrcpyClient } = await load('adb-scrcpy', 'client.js')
  const failure = new Error('synthetic scrcpy output failure')
  const pending = new Promise(() => {})
  let kill = 0
  let dispose = 0
  const process = {
    output: new ReadableStream({ start(controller) { controller.error(failure) } }),
    exited: pending,
    async kill() { kill++ },
  }
  const options = {
    version: '3.3.3',
    serialize() { return [] },
    spawner: { async spawn() { return process } },
    createConnection() { return { async initialize() {}, getStreams() { return pending }, dispose() { dispose++ } } },
  }
  await assert.rejects(AdbScrcpyClient.start({}, '/data/local/tmp/fixture', options), failure)
  assert.deepEqual({ kill, dispose }, { kill: 1, dispose: 1 })
})

test('all vendored scrcpy releases serialize default options and consume their video metadata', async () => {
  const protocol = await load('scrcpy', 'index.js')
  const transports = await load('adb-scrcpy', 'index.js')
  const namedVersions = Object.keys(protocol).filter(name => /^ScrcpyOptions\d+_\d+(?:_\d+)?$/.test(name))
  assert.equal(namedVersions.length, 32)
  for (const name of namedVersions) {
    const version = name.match(/\d.*$/)[0]
    const options = new protocol[name]({})
    assert.ok(options.serialize().every(argument => typeof argument === 'string'), version)
    assert.equal(new transports['Adb' + name]({}).version, version.replaceAll('_', '.'), version)
    const legacy = version.startsWith('1_')
    const metadata = Buffer.alloc(legacy ? 68 : 76)
    metadata.write('Fixture')
    if (legacy) {
      metadata.writeUInt16BE(1080, 64)
      metadata.writeUInt16BE(1920, 66)
    } else {
      metadata.write('h264', 64)
      metadata.writeUInt32BE(1080, 68)
      metadata.writeUInt32BE(1920, 72)
    }
    const source = new ReadableStream({
      start(controller) {
        controller.enqueue(metadata.subarray(0, 41))
        controller.enqueue(Buffer.concat([metadata.subarray(41), Buffer.from([99])]))
        controller.close()
      },
    })
    const parsed = await options.parseVideoStreamMetadata(source)
    assert.equal(parsed.metadata.deviceName, 'Fixture', version)
    assert.equal(parsed.metadata.codec, protocol.ScrcpyVideoCodecId.H264, version)
    assert.equal(parsed.metadata.width, 1080, version)
    assert.equal(parsed.metadata.height, 1920, version)
    const reader = parsed.stream.getReader()
    assert.deepEqual([...((await reader.read()).value)], [99], version)
    assert.equal((await reader.read()).done, true, version)
  }
})

test('scrcpy 1.21 through 3.3.3 acknowledge explicit clipboard writes independently of autosync', async () => {
  const protocol = await load('scrcpy', 'index.js')
  const { Uint8ArrayExactReadable } = await load('struct', 'index.js')
  const namedVersions = Object.keys(protocol).filter(name => /^ScrcpyOptions\d+_\d+(?:_\d+)?$/.test(name))
    .filter(name => !/^ScrcpyOptions1_(?:15|16|17|18|19|20)\b/.test(name.replace(/_1$/, '')))
  assert.ok(namedVersions.length > 20)
  for (const name of namedVersions) {
    const options = new protocol[name]({ control: true, clipboardAutosync: false })
    assert.equal(options.clipboard, undefined)
    const message = { type: 0, sequence: 10n, paste: false, content: 'fixture' }
    const [bytes, acknowledged] = options.serializeSetClipboardControlMessage(message)
    assert.ok(bytes instanceof Uint8Array, name)
    const sequence = Buffer.alloc(8)
    sequence.writeBigUInt64BE(message.sequence)
    await options.deviceMessageParsers.parse(1, new Uint8ArrayExactReadable(sequence))
    await acknowledged
    assert.doesNotThrow(() => options.deviceMessageParsers.close(), name)
  }
})

test('a failed legacy scrcpy forward dummy-byte handshake closes its socket before retry', async () => {
  const { AdbScrcpyForwardConnection } = await load('adb-scrcpy', 'connection.js')
  let calls = 0
  let closed = 0
  const adb = { async createSocket() {
    const attempt = ++calls
    return {
      readable: new ReadableStream({ start(controller) {
        if (attempt > 1) controller.enqueue(Uint8Array.of(0, 77))
        controller.close()
      } }),
      writable: new WritableStream(),
      async close() { closed++ },
    }
  } }
  const connection = new AdbScrcpyForwardConnection(adb, { video: true, audio: false, control: false, sendDummyByte: true })
  const { video } = await connection.getStreams()
  const reader = video.getReader()
  assert.deepEqual([...(await reader.read()).value], [77])
  assert.equal((await reader.read()).done, true)
  connection.dispose()
  assert.equal(calls, 2)
  assert.equal(closed, 1)
})

test('legacy audio without a codec header preserves all audio and cancels its source', async () => {
  const { parseAudioStreamMetadata } = await load('scrcpy', '2_0/impl/parse-audio-stream-metadata.js')
  let cancelled = false
  const audio = new ReadableStream({
    start(controller) { controller.enqueue(Uint8Array.of(5, 6, 7, 8, 9)) },
    cancel() { cancelled = true },
  })
  const result = await parseAudioStreamMetadata(audio, { sendCodecMeta: false, audioCodec: 'raw' })
  assert.equal(result.type, 'success')
  const reader = result.stream.getReader()
  assert.deepEqual([...(await reader.read()).value], [5, 6, 7, 8])
  assert.deepEqual([...(await reader.read()).value], [9])
  await reader.cancel()
  await nextTurn()
  assert.equal(cancelled, true)
})

test('disposing a reverse scrcpy connection rejects pending accept and closes partial startup sockets', { timeout: 1000 }, async () => {
  const { AdbScrcpyReverseConnection } = await load('adb-scrcpy', 'connection.js')
  let accept
  let closed = 0
  const removed = []
  const adb = { reverse: {
    async add(name, handler) { accept = handler; return name },
    async remove(name) { removed.push(name) },
  } }
  const connection = new AdbScrcpyReverseConnection(adb, { video: true, audio: false, control: true })
  await connection.initialize()
  const streams = assert.rejects(connection.getStreams(), /connection closed/i)
  await accept({ readable: new ReadableStream(), writable: new WritableStream(), async close() { closed++ } })
  await nextTurn()
  connection.dispose()
  connection.dispose()
  await streams
  assert.equal(closed, 1)
  assert.deepEqual(removed, ['localabstract:scrcpy', 'localabstract:scrcpy'])
})
