const assert = require('node:assert/strict')
const { setImmediate: nextTurn } = require('node:timers/promises')
const { test } = require('node:test')
const { pathToFileURL } = require('node:url')
const path = require('node:path')
const load = (pkg, file) => import(pathToFileURL(path.resolve(__dirname, '../vendor/tango', pkg, 'esm', file)))

async function dispatcher() {
  const { AdbPacketDispatcher } = await load('adb', 'daemon/dispatcher.js')
  const { AdbCommand } = await load('adb', 'daemon/packet.js')
  const { Consumable } = await load('stream-extra', 'consumable.js')
  let peer
  const sent = []
  const instance = new AdbPacketDispatcher({
    readable: new ReadableStream({ start(controller) { peer = controller } }),
    writable: new Consumable.WritableStream({ write(packet) { sent.push(packet) } }),
  }, { initialDelayedAckBytes: 0, maxPayloadSize: 1024 })
  return { instance, peer, sent, AdbCommand }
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
