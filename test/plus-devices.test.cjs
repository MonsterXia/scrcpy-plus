const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const vm = require('node:vm')
const { transformSync } = require('esbuild')
function load(file, mocks = {}, globals = {}) {
  if (file === 'src/main/lib/devices/index.ts' || file === 'src/main/lib/devices/android.ts')
    mocks['../../../common/automation/workflowEmulator'] = load('src/common/automation/workflowEmulator.ts')
  if (file === 'src/main/lib/devices/index.ts') mocks['./androidTarget'] = load('src/main/lib/devices/androidTarget.ts')
  mocks = { '../ios-provisioning': { renewIos: async () => {}, disposeIosSetup() {} }, ...mocks }
  const module = { exports: {} }
  vm.runInNewContext(transformSync(fs.readFileSync(file, 'utf8'), { loader: 'ts', format: 'cjs' }).code,
    { module, exports: module.exports, __filename: path.resolve(file), AbortController, AbortSignal, console, process, Buffer, Error, setTimeout, clearTimeout, setInterval, clearInterval, ...globals,
      require: id => Object.hasOwn(mocks, id) ? mocks[id] : require(id) })
  return module.exports
}

function harmonyDiscovery(read = async () => []) {
  return { getHarmonyTargetSnapshot: async () => ({ targets: await read(), isCurrent: () => true }) }
}
// 1008 × 2000 encoded, cropped by eight pixels to the simulated screen width.
const config = Uint8Array.from(Buffer.from('000000016742001ff407e07df2e8000000016811', 'hex'))
const ppsStart = config.length - 6
const key = Uint8Array.from([0,0,0,1,0x65,1])
const delta = Uint8Array.from([0,0,0,1,0x41,2])
const media = require('./helpers/load-automation.cjs')('src/main/lib/devices/media.ts')
const gateFixture = () => new media.FrameGate()
test('video backpressure drops incomplete GOPs and restores configuration with the next keyframe', () => {
  const gate = gateFixture()
  assert.equal(gate.push({ data: delta, timestamp: 0 }), undefined)
  gate.push({ data: config, config: true, timestamp: 0 })
  const first = gate.push({ data: key, timestamp: 1 })
  assert.equal(first.reset, true)
  assert.deepEqual(Array.from(first.configuration), Array.from(config))
  const second = gate.push({ data: delta, timestamp: 2 })
  assert.ok(second)
  assert.equal(gate.push({ data: delta, timestamp: 3 }), undefined)
  gate.ack(first.sequence)
  assert.equal(gate.push({ data: delta, timestamp: 4 }), undefined)
  const recovered = gate.push({ data: key, timestamp: 5 })
  assert.equal(recovered.reset, true)
  assert.ok(recovered.configuration)
})

test('once observed, duplicate identities cannot regain local preferences when the other phone leaves or after restart', async () => {
  const settings = new Map()
  let conflict = false
  function launch() {
    const devices = load('src/main/lib/devices/index.ts', {
      electron: { app: {} }, 'share/main/lib/util': {},
      '../hdc': harmonyDiscovery(),
      './android': { setAndroidConflictHandler() {}, discoverAndroid: async () => ({ targets: [
        { key: 'android:phone', platform: 'android', ambiguousIdentity: conflict },
        { key: 'android:other', platform: 'android' },
      ] }) },
      './ios-usbmux': { discoverIos: async () => Array(conflict ? 2 : 1).fill(null)
        .map(() => ({ key: 'ios:0123456789abcdef', platform: 'ios' })) },
      '../../window/nativeMirror': { nativeMirrors: { list: () => [], reconcileIos() {} } },
      '../../window/screencast': { listSessions: () => [] },
    })
    devices.initIdentityHistory(settings)
    return async () => Array.from((await devices.getDevices()).targets, item => !!item.ambiguousIdentity)
  }
  const scan = launch()
  assert.deepEqual(await scan(), [false, false, false])
  conflict = true
  assert.deepEqual(await scan(), [true, false, true, true])
  conflict = false
  assert.deepEqual(await scan(), [true, false, true])
  assert.deepEqual(await launch()(), [true, false, true])
})
test('codec changes and native queue loss require another keyframe', () => {
  const gate = gateFixture()
  gate.push({ data: config, config: true, timestamp: 0 })
  const frame = gate.push({ data: key, timestamp: 1 }); gate.ack(frame.sequence)
  const changed = config.slice(); changed[6] = 1
  gate.push({ data: changed, config: true, timestamp: 2 })
  assert.equal(gate.push({ data: delta, timestamp: 3 }), undefined)
  const next = gate.push({ data: key, timestamp: 4 }); gate.ack(next.sequence)
  assert.deepEqual(Array.from(next.configuration), Array.from(changed))
  assert.equal(gate.push({ data: delta, timestamp: 5, reset: true }), undefined)
})
function androidFixture(directory, filesystem = fs.promises, localAdb = async () => { throw Error("No local ADB server") }, globals = {}, sdkModules = {}) {
  const devices = ['a', 'b'].map(serial => ({ serial, name: 'Same model',
    closes: 0, connects: 0, raw: { claimInterface: async () => {}, releaseInterface: async () => {}, open: async () => {}, transferIn: async () => ({}), transferOut: async () => ({}), close: async () => { devices.find(d => d.serial === serial).closes++ } },
    async connect() { this.connects++; await this.raw.open(); return { serial } },
  }))
  const clients = [], authentications = []
  const api = load('src/main/lib/devices/android.ts', {
    './androidDisplayPower': load('src/main/lib/devices/androidDisplayPower.ts'),
    './androidSelection': {},
    './media': media,
    './androidTarget': load('src/main/lib/devices/androidTarget.ts'),
    'common/androidQuality': load('src/common/androidQuality.ts'),
    './androidShell': load('src/main/lib/devices/androidShell.ts'),
    './androidServer': { connectLocalAdb: localAdb, discoverLocalAdb: async () => [] },
    './androidOverview': { readAndroidOverview: async adb => ({ name: adb.serial }) },
    'node:fs/promises': filesystem,
    '@yume-chan/adb': {
      AdbDaemonTransport: { authenticate: async options => { authentications.push(options.serial); await devices.find(device => device.serial === options.serial)?.authorize?.(); return { serial: options.serial } } },
      Adb: class { constructor(transport) { this.transport = transport; this.serial = transport.serial } async close() {} },
    },
    '@yume-chan/adb-daemon-webusb': { AdbDaemonWebUsbDeviceManager: class {
      async getDevices() { if (devices.failed) throw Error('USB interrupted'); return devices }
    } },
    '@yume-chan/adb-scrcpy': {
      AdbScrcpyOptions3_3_3: class { constructor(value) { this.value = value } },
      AdbScrcpyClient: {
        async pushServer(_adb, stream) { const reader = stream.getReader(); assert.equal((await reader.read()).value.toString(), 'source-built-server-fixture') },
        async start(adb, _path, options) {
          assert.equal(options.value.videoCodec, 'h264'); assert.equal(options.value.audio, false)
          assert.equal(options.value.clipboardAutosync, false)
          // Simulate a live wireless video channel separately from ADB and control.
          const videoEnd = adb.transport.wireless ? Promise.withResolvers() : undefined
          const client = { serial: adb.serial, options: options.value, calls: [], closed: false, videoEnd,
            output: { pipeTo: async stream => { client.line = stream.getWriter() } }, videoStream: Promise.resolve({ width: 1000, height: 2000,
              metadata: {}, stream: devices.find(device => device.serial === adb.serial)?.video ??
                { async *[Symbol.asyncIterator]() {
                  yield { type: 'configuration', data: config }
                  yield { type: 'data', data: key, keyframe: true, pts: 10n }
                  if (videoEnd) await videoEnd.promise
                } } }),
            controller: { injectTouch: async input => client.calls.push(input), injectKeyCode: async input => client.calls.push(input), setClipboard: async input => client.calls.push(input) },
            async close() { this.closed = true; videoEnd?.resolve() },
          }
          client.controller.setScreenPowerMode = mode => client.power(mode)
          clients.push(client); return client
        },
      },
    },
    '@yume-chan/stream-extra': { ReadableStream, WritableStream },
    'node:module': { createRequire: () => () => ({ WebUSB: class {} }) },
    'share/main/lib/util': { getUserDataPath: file => path.join(directory, file), resolveResources: () => path.join(directory, 'server') },
    ...sdkModules,
  }, globals)
  return { ...api, devices, clients, authentications, discoverAndroid: async () => (await api.discoverAndroid()).targets, android: api }
}
function directory(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'plus-source-test-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  fs.writeFileSync(path.join(root, 'server'), 'source-built-server-fixture')
  return root
}
function packageUserOutput(command, user = '12') {
  if (command !== 'am get-current-user') return
  return { output: new ReadableStream({ start(c) { c.enqueue(Buffer.from(user)); c.close() } }),
    exited: Promise.resolve(), kill() {} }
}
test('USB close waits for native reads and releases claimed interfaces exactly once', async t => {
  const f = androidFixture(directory(t)), calls = []
  let finish
  const raw = { claimInterface: async number => calls.push(['claim', number]),
    open: async () => {}, transferOut: async () => ({}),
    clearHalt: async () => {},
    transferIn: (...args) => { calls.push(args); return new Promise(resolve => { finish = resolve }) },
    releaseInterface: async number => calls.push(['release', number]), close: async () => calls.push(['close']) }
  f.configureAndroidUsb(raw); f.configureAndroidUsb(raw)
  await raw.claimInterface(1)
  const read = raw.transferIn(1, 512)
  const first = raw.close(), second = raw.close()
  assert.equal(first, second)
  assert.deepEqual(calls, [['claim', 1], [1, 512, 1000]])
  finish({ status: 'ok' }); await read; await first
  assert.deepEqual(calls, [['claim', 1], [1, 512, 1000], ['release', 1], ['close']])
})
test('USB idle timeouts do not end ADB authentication and real disconnects still reject', async t => {
  const f = androidFixture(directory(t)); let reads = 0
  const raw = { claimInterface: async () => {}, releaseInterface: async () => {}, open: async () => {}, close: async () => {}, transferOut: async () => ({}),
    transferIn: async () => { if (++reads === 1) throw new Error('Cancelled'); if (reads === 2) return { status: 'ok' }; throw new Error('Device disconnected') } }
  f.configureAndroidUsb(raw)
  assert.equal((await raw.transferIn(1, 512)).status, 'ok')
  assert.equal(reads, 2)
  await assert.rejects(raw.transferIn(1, 512), /disconnected/)
  await raw.close()
})
test('direct USB discovery distinguishes identical models without authenticating or launching tools', async t => {
  const f = androidFixture(directory(t))
  f.devices[0].raw.manufacturerName = 'Xiaomi'
  const devices = await f.discoverAndroid()
  assert.equal(devices[0].brand, 'Xiaomi')
  assert.deepEqual(Array.from(devices, d => d.key), ['android:a', 'android:b'])
  assert.equal(devices[0].name, devices[1].name)
  assert.ok(f.devices.every(d => d.connects === 0))
})
test('a merged local ADB row cannot turn a temporary USB identity into a reusable serial', async t => {
  const f = androidFixture(directory(t), undefined, undefined, {}, {
    './androidServer': { discoverLocalAdb: async () => ['a', 'b'].map(serial => ({ serial, state: 'device' })) },
  })
  f.devices[1].raw.serialNumber = 'b'
  const [temporary, stable] = await f.discoverAndroid()
  assert.equal(temporary.transientIdentity, true)
  assert.ok(!stable.transientIdentity)
})
test('USB devices without a serial use separate physical port identities', async t => {
  const f = androidFixture(directory(t))
  f.devices[0].serial = f.devices[1].serial = '1234x5678'
  Object.assign(f.devices[0].raw, { bus: 'one', ports: [1] })
  Object.assign(f.devices[1].raw, { bus: 'one', ports: [2] })
  const devices = await f.discoverAndroid()
  assert.notEqual(devices[0].key, devices[1].key)
})

function attachmentFixture(t, withUsb = false) {
  const commands = [], opens = []
  const local = { serial: 'a', transportId: 73n, state: 'device', model: 'Phone', brand: 'Brand' }
  const state = { local: [local], user: '12' }
  const f = androidFixture(directory(t), undefined, undefined, { console: { ...console, warn() {} } }, {
    './androidSelection': { readAndroidSelection: (...args) => state.selection(...args) },
    './androidServer': {
      async discoverLocalAdb(_connector, readBrands) {
        if (state.failed) throw Error('interrupted')
        const devices = state.local
        await state.onList?.(readBrands)
        return devices
      },
      async watchEmulator(serial, transportId, identity, lost) {
        if (state.watchError) throw Error('unavailable')
        state.watch ??= new Map()
        state.watch.set(serial, lost)
        return () => state.watch.delete(serial)
      },
      async connectLocalAdb(serial, _connector, selected, wireless) {
        opens.push(selected)
        state.onOpen?.(serial, selected, !!wireless)
        if (state.openError) throw Error('lost local transport')
        const transportId = state.openTransport ?? state.local.find(device => device.serial === serial)?.transportId
        const gone = Promise.withResolvers()
        state.disconnect = gone.resolve
        return { serial, transport: { serial, transportId, wireless: !!wireless }, disconnected: gone.promise, close: async () => gone.resolve() }
      },
    },
  })
  if (withUsb) {
    f.devices.length = 1
    f.devices[0].raw.serialNumber = 'a'
  } else f.devices.length = 0
  const apps = load('src/main/lib/devices/androidApps.ts', {
    './android': f, './androidAppMetadata': {},
    './androidShell': { async readAndroidShell(_adb, command) {
      commands.push(command)
      if (command.startsWith('am get-current-user')) {
        const user = state.user
        await state.afterUser?.()
        return user + '\nSCRCPY_EXIT:0\n'
      }
      return 'Starting: Intent\nSCRCPY_EXIT:0\n'
    } },
  })
  const scan = async () => (await f.discoverAndroid())[0]
  const start = target => apps.androidStartBundle(target, 'org.example', 'org.example/.Main', undefined, '12')
  return { ...f, local, state, scan, start, commands, opens }
}

for (const change of ['none', 'user', 'attachment', 'stop']) {
  test('reverse copy stays on its painted USB lease during ' + change, async t => {
    const f = attachmentFixture(t)
    const target = await f.scan()
    const mirror = new f.AndroidMirror(target)
    const lease = await f.acquireAndroidAdb(target)
    t.after(() => Promise.all([mirror.close(), lease.release()]))
    const commands = []
    lease.adb.subprocess = { noneProtocol: { async spawn(command) {
      commands.push(command)
      return packageUserOutput(command, f.state.user)
    } } }
    assert.equal(mirror.canReadSelection, false)
    const display = await startPainted(mirror)
    assert.equal(mirror.canReadSelection, true)
    const entered = Promise.withResolvers(), finish = Promise.withResolvers()
    f.state.selection = async (adb, signal, verify) => {
      assert.equal(adb, lease.adb)
      await verify()
      entered.resolve(signal)
      return finish.promise
    }
    const request = mirror.readSelection(new AbortController().signal)
    const signal = await entered.promise
    assert.equal((await mirror.readSelection(new AbortController().signal)).status, 'unavailable')
    if (change === 'user') f.state.user = '13'
    if (change === 'attachment') f.state.local = [{ ...f.local, transportId: 741n }]
    if (change === 'stop') {
      const closing = mirror.close()
      assert.equal(signal.aborted, true)
      finish.resolve({ status: 'text', value: 'discarded' })
      await assert.rejects(request)
      await closing
      return
    }
    finish.resolve({ status: 'text', value: 'from phone' })
    if (change === 'none') assert.equal((await request).value, 'from phone')
    else await assert.rejects(request, change === 'user' ? f.AndroidUserChanged : f.AndroidConnectionChanged)
    assert.ok(commands.length > 0 && commands.every(item => item === 'am get-current-user'))
    assert.deepEqual(f.clients[0].calls, [])
    if (change === 'none') {
      await mirror.input({ type: 'text', text: '粘贴\n第二行' }, display)
      const [call] = f.clients[0].calls
      assert.deepEqual({ ...call }, { sequence: 0n, paste: true, content: '粘贴\n第二行' })
    }
  })
}

test('a Logcat lease opened by key cannot follow a replacement ADB transport with the same serial', async t => {
  const f = attachmentFixture(t)
  const first = await f.scan()
  const stream = await f.acquireAndroidAdb(first.key)
  assert.ok(stream.matchesAttachment(first.androidAttachment))
  f.state.local = [{ ...f.local, transportId: 89n }]
  const next = await f.scan()
  assert.equal(next.key, first.key)
  assert.notEqual(next.androidAttachment, first.androidAttachment)
  assert.ok(!stream.matchesAttachment(first.androidAttachment))
  assert.ok(!stream.matchesAttachment(next.androidAttachment))
  await stream.release()
  const fresh = await f.acquireAndroidAdb(next.key)
  assert.ok(fresh.matchesAttachment(next.androidAttachment))
  await fresh.release()
  assert.ok(!fresh.matchesAttachment(next.androidAttachment))
})

test('Android attachments survive ordinary lease release but not a same-serial replacement or an observation gap', async t => {
  const f = attachmentFixture(t)
  const original = await f.scan()
  const first = original.androidAttachment
  assert.ok(Number.isSafeInteger(first) && first > 0)
  assert.doesNotMatch(JSON.stringify(original), /transportId|raw/)
  const lease = await f.acquireAndroidAdb(original)
  await lease.release()
  assert.equal((await f.scan()).androidAttachment, first)
  await f.start(original)
  assert.deepEqual(f.opens, [73n, 73n])
  assert.equal(f.commands.filter(command => command.startsWith('am start')).length, 1)
  assert.equal((await f.scan()).androidAttachment, first)
  f.state.local = []
  assert.equal(await f.scan(), undefined)
  f.state.local = [{ ...f.local, transportId: 89n }]
  const replacement = await f.scan()
  assert.notEqual(replacement.androidAttachment, first)
  assert.equal(original.androidAttachment, first)
  await assert.rejects(f.start(original), f.AndroidConnectionChanged)
  assert.deepEqual(f.opens, [73n, 73n])
  await f.start(replacement)
  assert.equal(f.opens.at(-1), 89n)
  assert.equal(f.commands.filter(command => command.startsWith('am start')).length, 2)
})

test('Android attachment continuity ends on a changed transport, duplicate, outage or real disconnect', async t => {
  for (const change of ['transport', 'missing', 'offline', 'duplicate', 'interrupted', 'disconnect']) {
    const f = attachmentFixture(t)
    const target = await f.scan()
    if (change === 'transport') f.state.local = [{ ...f.local, transportId: 89n }]
    if (change === 'missing') f.state.local = []
    if (change === 'offline') f.state.local = [{ ...f.local, state: 'offline' }]
    if (change === 'duplicate') f.state.local = [f.local, { ...f.local, transportId: 89n }]
    if (change === 'interrupted') f.state.failed = true
    if (change === 'disconnect') {
      const lease = await f.acquireAndroidAdb(target)
      f.state.disconnect()
      await new Promise(setImmediate)
      await lease.release()
    } else {
      const during = await f.scan()
      if (change === 'transport') assert.notEqual(during.androidAttachment, target.androidAttachment)
      else assert.equal(during?.androidAttachment, undefined, change)
    }
    f.state.failed = false
    f.state.local = [f.local]
    const current = await f.scan()
    assert.ok(Number.isSafeInteger(current.androidAttachment), change)
    assert.notEqual(current.androidAttachment, target.androidAttachment, change)
    await assert.rejects(f.start(target), f.AndroidConnectionChanged)
    assert.deepEqual(f.commands, [])
  }
})

test('Android attachment guard checks the actual ADB transport and never falls back to USB', async t => {
  for (const mode of ['mismatch', 'failed', 'borrowed', 'borrowed-fallback']) {
    const f = attachmentFixture(t, true)
    const target = await f.scan()
    assert.ok(target.androidAttachment)
    if (mode === 'failed' || mode === 'borrowed-fallback') f.state.openError = true
    else f.state.openTransport = 89n
    const borrowed = mode.startsWith('borrowed') ? await f.acquireAndroidAdb(target.key) : undefined
    try {
      await assert.rejects(f.start(target), f.AndroidConnectionChanged)
      assert.deepEqual(f.commands, [])
      assert.equal(f.devices[0].connects, mode === 'borrowed-fallback' ? 1 : 0)
      assert.deepEqual(f.opens, [borrowed ? undefined : 73n])
      assert.notEqual((await f.scan()).androidAttachment, target.androidAttachment)
      if (borrowed) assert.equal(borrowed.current(), true)
    } finally { await borrowed?.release() }
  }
})

test('a late read of a previous Android attachment cannot displace the fresh selection', async t => {
  const f = attachmentFixture(t)
  const stale = await f.scan()
  const started = Promise.withResolvers(), resume = Promise.withResolvers()
  f.state.onList = async () => {
    f.state.onList = undefined
    started.resolve()
    await resume.promise
  }
  const pending = f.scan()
  await started.promise
  f.state.local = [{ ...f.local, transportId: 89n }]
  const current = await f.scan()
  assert.notEqual(current.androidAttachment, stale.androidAttachment)
  resume.resolve()
  const late = await pending
  assert.notEqual(late?.androidAttachment, current.androidAttachment)
  assert.equal((await f.scan()).androidAttachment, current.androidAttachment)
  await f.start(current)
  assert.deepEqual(f.opens, [89n])
})

test('an Android mirror may reopen on the same attachment after close but not after disconnect', async t => {
  const f = attachmentFixture(t)
  const original = await f.scan()
  const first = new f.AndroidMirror(original)
  await first.start(() => {}, () => {})
  await first.close()
  const changedQuality = new f.AndroidMirror(original, 'default')
  await changedQuality.start(() => {}, () => {})
  f.state.disconnect()
  await new Promise(setImmediate)
  await changedQuality.close()
  const old = new f.AndroidMirror(original)
  await assert.rejects(old.start(() => {}, () => {}), f.AndroidConnectionChanged)
  const fresh = new f.AndroidMirror(await f.scan())
  await fresh.start(() => {}, () => {})
  await fresh.close()
  assert.deepEqual(f.opens, [73n, 73n, 73n])
})

for (const source of ['adb', 'direct']) {
  test('USB mirror retires a missed unplug on the original ' + source + ' attachment', async t => {
    const f = attachmentFixture(t, source === 'direct')
    if (source === 'direct') f.state.local = []
    const first = await f.scan()
    assert.equal(first.androidUsbSource, source)
    const held = await f.acquireAndroidAdb(first)
    const mirror = new f.AndroidMirror(first)
    t.after(() => Promise.all([mirror.close(), held.release()]))
    const display = await startPainted(mirror)
    assert.equal(mirror.usbSource, source)
    assert.equal(mirror.usbDisconnected, false)
    f.state.failed = source === 'adb'
    f.devices.failed = source === 'direct'
    const gap = await f.android.discoverAndroid()
    assert.equal(gap.canConfirmAbsence(first.key), false)
    assert.equal(mirror.usbDisconnected, false)
    assert.equal(mirror.hasPaintedDisplay(display), true)
    assert.equal(mirror.canInstallApks, false)
    assert.throws(() => mirror.getInstallUser(), /unavailable/)
    f.state.failed = f.devices.failed = false
    const same = await f.scan()
    assert.notEqual(same.androidAttachment, first.androidAttachment)
    assert.equal(mirror.usbDisconnected, false)
    await mirror.input({ type: 'touch', action: 'down', x: .5, y: .5 }, display)
    const blocked = Promise.withResolvers()
    mirror.inputTail = blocked.promise
    const queued = mirror.input({ type: 'touch', action: 'up' }, undefined)
    let newCloses = 0
    if (source === 'direct') f.devices[0].raw = { ...f.devices[0].raw, close: async () => { newCloses++ } }
    else f.state.local = [{ ...f.local, transportId: 74n }]
    const fresh = await f.scan()
    assert.equal(fresh.androidUsbSource, source)
    assert.notEqual(fresh.androidAttachment, same.androidAttachment)
    assert.equal(mirror.usbDisconnected, true)
    assert.equal(mirror.usbSource, source)
    assert.equal(mirror.hasPaintedDisplay(display), false)
    assert.equal(mirror.canInstallApks, false)
    assert.throws(() => mirror.playbackAdb(), /unavailable/)
    assert.equal(held.live(), false)
    blocked.resolve()
    await assert.rejects(queued)
    assert.equal(f.clients[0].calls.length, 1)
    await mirror.close()
    assert.equal(newCloses, 0)
    const resumed = new f.AndroidMirror(fresh)
    t.after(() => resumed.close())
    const next = await startPainted(resumed)
    assert.notEqual(display.geometryEpoch, next.geometryEpoch)
    await assert.rejects(resumed.input({ type: 'text', text: 'stale' }, display))
    assert.equal(resumed.usbSource, source)
    assert.equal(resumed.usbDisconnected, false)
    await held.release()
    await resumed.input({ type: 'text', text: 'fresh' }, next)
    assert.deepEqual(f.clients[1].calls.map(c => c.content), ['fresh'])
    await resumed.close()
    assert.equal(newCloses, source === 'direct' ? 1 : 0)
    assert.equal(resumed.usbDisconnected, false)
  })
}

test('USB mirror refuses another source and a source without a matching attachment', async t => {
  const f = attachmentFixture(t, true)
  const first = await f.scan()
  for (const override of [{ androidUsbSource: 'direct' }, { androidAttachment: undefined }]) {
    const forged = new f.AndroidMirror({ ...first, ...override })
    await assert.rejects(forged.start(assert.fail, () => {}), f.AndroidConnectionChanged)
  }
  assert.deepEqual(f.opens, [])
  const mirror = new f.AndroidMirror(first)
  t.after(() => mirror.close())
  await startPainted(mirror)
  f.state.failed = true
  const partial = await f.android.discoverAndroid()
  assert.equal(partial.targets[0].androidUsbSource, undefined)
  assert.equal(partial.canConfirmAbsence(first.key), false)
  assert.equal(mirror.usbDisconnected, false)
  f.state.failed = false
  f.state.local = []
  const direct = await f.scan()
  assert.equal(mirror.usbDisconnected, true)
  assert.equal(direct.androidUsbSource, 'direct')
  assert.equal(f.devices[0].connects, 0)
  await assert.rejects(new f.AndroidMirror(first).start(assert.fail, () => {}), f.AndroidConnectionChanged)
})

test('USB mirror keeps a live direct lease until the change to ADB is confirmed', async t => {
  const f = attachmentFixture(t, true)
  f.state.local = []
  const first = await f.scan()
  const mirror = new f.AndroidMirror(first)
  t.after(() => mirror.close())
  const display = await startPainted(mirror)
  f.state.local = [f.local]
  f.devices.failed = true
  const partial = await f.android.discoverAndroid()
  assert.equal(partial.targets[0].androidUsbSource, undefined)
  assert.equal(partial.canConfirmAbsence(first.key), false)
  assert.equal(mirror.usbDisconnected, false)
  assert.equal(mirror.hasPaintedDisplay(display), true)
  f.devices.failed = false
  const current = await f.scan()
  assert.equal(current.androidUsbSource, 'adb')
  assert.equal(mirror.usbDisconnected, true)
  assert.equal(mirror.matchesUsbIdentity(current), false)
  assert.equal(mirror.hasPaintedDisplay(display), false)
  assert.deepEqual(f.opens, [])
})

test('USB mirror keeps stale local leases from masking authorization loss, conflicts and device replacements', async t => {
  for (const reason of ['offline', 'unauthorized', 'duplicate', 'replacement', 'same-model', 'missing', 'disconnect']) {
    const f = attachmentFixture(t)
    const original = await f.scan()
    const mirror = new f.AndroidMirror(original)
    t.after(() => mirror.close())
    await startPainted(mirror)
    if (reason === 'offline' || reason === 'unauthorized') f.state.local = [{ ...f.local, state: reason }]
    if (reason === 'duplicate') f.state.local.push({ ...f.local, transportId: 74n })
    if (reason === 'replacement') f.state.local = [{ ...f.local, model: 'Other' }]
    if (reason === 'same-model') f.state.local = [{ ...f.local, serial: 'other' }]
    if (reason === 'missing') f.state.local = []
    if (reason === 'disconnect') { f.state.disconnect(); await new Promise(setImmediate) }
    const next = await f.scan()
    assert.equal(mirror.usbDisconnected, true, reason)
    if (reason === 'offline' || reason === 'unauthorized') assert.equal(next.state, reason)
    if (reason === 'duplicate') assert.equal(next.ambiguousIdentity, true)
    if (['offline', 'unauthorized', 'duplicate'].includes(reason)) assert.equal(next.androidUsbSource, undefined)
    if (reason === 'same-model') assert.notEqual(next.key, original.key)
    assert.notEqual(next?.androidAttachment, original.androidAttachment)
    await assert.rejects(new f.AndroidMirror(original).start(assert.fail, () => {}), f.AndroidConnectionChanged)
    assert.equal(f.clients.length, 1)
  }
})

test('USB mirror requires fresh consent when a server now reports an unauthorized direct peer', async t => {
  const f = attachmentFixture(t, true)
  f.state.local = []
  const selected = await f.scan()
  assert.equal(selected.androidUsbSource, 'direct')
  f.state.local = [{ ...f.local, state: 'unauthorized' }]
  await assert.rejects(new f.AndroidMirror(selected).start(assert.fail, () => {}), f.AndroidConnectionChanged)
  assert.equal(f.devices[0].connects, 0)
  const current = await f.scan()
  assert.equal(current.state, 'ready', 'direct USB remains manually selectable')
  assert.equal(current.androidUsbSource, undefined)
  assert.equal(current.androidAttachment, undefined)
})

test('USB mirror compares immutable ADB and WebUSB descriptors after closing the old backend', async t => {
  for (const field of ['model', 'product', 'device', 'vendorId', 'productId']) {
    const direct = field.endsWith('Id')
    const f = attachmentFixture(t, direct)
    const record = { ...f.local, product: 'product-a', device: 'device-a' }
    f.state.local = direct ? [] : [record]
    if (direct) Object.assign(f.devices[0].raw, { vendorId: 1, productId: 2, close: async () => {} })
    const selected = await f.scan()
    const original = new f.AndroidMirror(selected)
    assert.equal(original.matchesUsbIdentity(selected), false)
    await startPainted(original)
    const old = direct && f.devices.shift()
    f.state.local = []
    await f.scan()
    await original.close()
    if (direct) {
      const raw = { ...old.raw }
      f.devices.push({ ...old, raw })
      // No access to stale native property getters is safe after unplug.
      Object.defineProperty(old.raw, field, { get: () => assert.fail('accessed detached USB descriptor') })
    } else f.state.local = [{ ...record, transportId: 99n }]
    const fresh = await f.scan()
    assert.equal(original.matchesUsbIdentity(fresh), true, field)
    for (const mismatch of [{ androidAttachment: selected.androidAttachment }, { androidUsbSource: undefined },
      { transport: 'network' }, { state: 'unauthorized' }, { ambiguousIdentity: true }, { transientIdentity: true }])
      assert.equal(original.matchesUsbIdentity({ ...fresh, ...mismatch }), false)
    if (direct) f.devices[0].raw[field] = 9
    else f.state.local[0][field] = 'different'
    const changed = await f.scan()
    assert.notEqual(changed.androidAttachment, fresh.androidAttachment)
    assert.equal(original.matchesUsbIdentity(changed), false, field)
    assert.equal(original.matchesUsbIdentity(fresh), false)
  }
})

test('USB mirror over ADB also verifies concurrent WebUSB descriptors on reconnect', async t => {
  const f = attachmentFixture(t, true)
  Object.assign(f.devices[0].raw, { vendorId: 1, productId: 2 })
  const selected = await f.scan()
  assert.equal(selected.androidUsbSource, 'adb')
  const original = new f.AndroidMirror(selected)
  await startPainted(original)
  const old = f.devices.shift()
  f.state.local = []
  assert.equal(await f.scan(), undefined)
  await original.close()
  const raw = { ...old.raw }
  Object.defineProperty(old.raw, 'vendorId', { get: () => assert.fail('read detached USB vendor') })
  f.state.local = [{ ...f.local, transportId: 89n }]
  f.devices.push({ ...old, raw: { ...raw, vendorId: 9 } })
  const changed = await f.scan()
  assert.equal(original.matchesUsbIdentity(changed), false, 'same serial and ADB product, different vendor')
  f.devices[0].raw = raw
  const same = await f.scan()
  assert.equal(original.matchesUsbIdentity(same), true)
  raw.productId = 3
  const replaced = await f.scan()
  assert.notEqual(replaced.androidAttachment, same.androidAttachment)
  assert.equal(original.matchesUsbIdentity(replaced), false, 'reused object with different product')
  f.devices.length = 0
  assert.equal(original.matchesUsbIdentity(await f.scan()), false, 'missing WebUSB evidence')
})

test('USB mirror cannot borrow an old unbound tool handle after direct replacement', async t => {
  const f = attachmentFixture(t, true)
  f.state.local = []
  f.state.openError = true
  const tool = await f.acquireAndroidAdb('android:a')
  t.after(() => tool.release())
  f.devices[0].raw = { ...f.devices[0].raw }
  const replacement = await f.scan()
  assert.equal(tool.live(), false)
  const mirror = new f.AndroidMirror(replacement)
  t.after(() => mirror.close())
  await startPainted(mirror)
  assert.equal(f.devices[0].connects, 2)
  assert.equal(mirror.usbDisconnected, false)
})

test('USB mirror rechecks the selected transport before installing or cleaning up an interrupted upload', async t => {
  for (const observed of [true, false]) {
    const f = attachmentFixture(t)
    const target = await f.scan()
    const file = path.join(directory(t), 'synthetic.apk')
    fs.writeFileSync(file, 'test input')
    const mirror = new f.AndroidMirror(target)
    t.after(() => mirror.close())
    await startPainted(mirror)
    const unexpected = []
    let uploaded = false
    const adb = mirror.lease.adb
    adb.sync = async () => ({
      async write({ file }) {
        for await (const chunk of file) assert.ok(chunk.length)
        uploaded = true
        f.state.local = [{ ...f.local, transportId: 89n }]
        if (observed) await f.scan()
      },
      async dispose() {},
    })
    adb.subprocess = { noneProtocol: { async spawn(command) {
      if (!uploaded) return packageUserOutput(command, '12')
      unexpected.push(command)
      throw Error('stale shell')
    } } }
    mirror.pendingServerPath = '/data/local/tmp/fixture.jar'
    await assert.rejects(mirror.installApk(file, '12'))
    assert.equal(uploaded, true)
    await mirror.close()
    assert.deepEqual(unexpected, [])
  }
})

test('an interrupted scan blocks automated mirror input but preserves touch cleanup and manual control', async t => {
  const f = attachmentFixture(t)
  const original = await f.scan()
  const mirror = new f.AndroidMirror(original)
  const painted = await startPainted(mirror)
  const signal = new AbortController().signal
  const event = action => ({ type: 'touch', action, x: .5, y: .5 })
  await mirror.input(event('down'), painted, signal, () => {})
  f.state.failed = true
  await f.scan()
  const text = { type: 'text', text: 'manual' }
  await assert.rejects(mirror.input(event('move'), painted, signal), f.AndroidConnectionChanged)
  await mirror.input(event('up'), undefined, signal)
  await assert.rejects(mirror.input(text, painted, signal, assert.fail), f.AndroidConnectionChanged)
  await mirror.input(text, painted, undefined, () => {})
  assert.deepEqual(f.clients[0].calls.map(call => call.content ?? call.action), [0, 1, 'manual'])
  await mirror.close()
  f.state.failed = false
  const fresh = await f.scan()
  assert.notEqual(fresh.androidAttachment, original.androidAttachment)
  const resumed = new f.AndroidMirror(fresh)
  const next = await startPainted(resumed)
  await resumed.input({ type: 'text', text: 'resumed' }, next, signal, () => {})
  assert.equal(f.clients[1].calls[0].content, 'resumed')
  await resumed.close()
})

function networkRow(serial = '192.0.2.10:5555', transportId = 74n) {
  return { serial, transportId, model: 'Phone', state: 'device', wireless: true }
}

test('same-name AVDs lose queued input on number reuse without disturbing a USB peer or the second AVD', async t => {
  const f = attachmentFixture(t, true)
  const row = { serial: 'emulator-5554', model: 'Phone', state: 'device', transportId: 74n, emulator: true }
  f.state.local.push(row, { ...row, serial: 'emulator-5556', transportId: 75n })
  const scan = () => f.android.discoverAndroid()
  const { targets, temporaryAndroid: [one, two] } = await scan()
  assert.deepEqual(Array.from(targets, target => target.key), ['android:a'])
  for (const target of [one, two]) {
    assert.equal(target.transport, 'emulator')
    assert.equal(target.key, 'android:emulator:' + target.connectionId)
    assert.ok(target.transientIdentity && !target.androidUsbSource)
    await assert.rejects(f.acquireAndroidAdb(target), f.AndroidConnectionChanged)
  }
  const selection = { key: one.workflowKey, androidAttachment: one.androidAttachment }
  assert.ok(one.workflowKey.startsWith(one.key + '@'))
  assert.notEqual(one.workflowKey, two.workflowKey)
  await assert.rejects(f.acquireAndroidAdb(one.workflowKey), f.AndroidConnectionChanged)
  await assert.rejects(f.acquireAndroidAdb({ ...selection, androidAttachment: two.androidAttachment }), f.AndroidConnectionChanged)
  const [a, b, usb] = [one, two, targets[0]].map(target => new f.AndroidMirror(target))
  t.after(() => Promise.all([a.close(), b.close(), usb.close()]))
  const [first, second, phone] = await Promise.all([a, b, usb].map(mirror => startPainted(mirror)))
  const gate = Promise.withResolvers()
  a.inputTail = gate.promise
  const stale = a.input({ type: 'text', text: 'obsolete' }, first, undefined, assert.fail)
  const borrowed = await f.acquireAndroidAdb(selection)
  assert.ok(borrowed.current())
  const lost = f.state.watch.get(one.connectionId)
  lost()
  gate.resolve()
  await assert.rejects(stale, f.AndroidConnectionChanged)
  const { temporaryAndroid: [fresh, same] } = await scan()
  assert.notEqual(fresh.androidAttachment, one.androidAttachment)
  assert.notEqual(fresh.workflowKey, one.workflowKey)
  assert.equal(same.workflowKey, two.workflowKey)
  assert.equal(borrowed.current(), false)
  await borrowed.release()
  await assert.rejects(f.acquireAndroidAdb(selection), f.AndroidConnectionChanged)
  await assert.rejects(f.acquireAndroidAdb({ ...selection, androidAttachment: fresh.androidAttachment }), f.AndroidConnectionChanged)
  assert.equal(same.androidAttachment, two.androidAttachment)
  lost()
  assert.equal(await f.android.isCurrentTemporaryAndroid(one.key, one.androidAttachment), false)
  assert.equal(await f.android.isCurrentTemporaryAndroid(fresh.key, fresh.androidAttachment), true)
  await assert.rejects(new f.AndroidMirror(one).start(assert.fail, () => {}), f.AndroidConnectionChanged)
  await b.input({ type: 'text', text: 'second' }, second)
  await usb.input({ type: 'text', text: 'phone' }, phone)
  assert.equal(f.clients.find(client => client.serial === one.connectionId).calls.length, 0)
  row.transportId++
  assert.equal(await f.android.isCurrentTemporaryAndroid(fresh.key, fresh.androidAttachment), false)
  f.state.watchError = true
  const unguarded = (await scan()).temporaryAndroid[0]
  assert.equal(unguarded.state, 'unavailable')
  assert.equal(unguarded.androidAttachment, undefined)
  assert.equal(f.authentications.length, 0)
})

test('wireless Android mirrors isolate two ports and the USB peer while denying ordinary tool leases', async t => {
  const f = attachmentFixture(t, true)
  const first = networkRow(), second = networkRow('192.0.2.10:5556', 75n)
  const opened = []
  f.state.onOpen = (...args) => opened.push(args)
  f.state.local.push(first, second)
  const { targets, temporaryAndroid: wireless } = await f.android.discoverAndroid()
  assert.deepEqual(Array.from(targets, item => item.key), ['android:a'])
  assert.deepEqual(Array.from(wireless, item => item.key), [first, second].map(row => 'android:wireless:' + row.serial))
  for (const [i, device] of wireless.entries()) {
    assert.equal(device.connectionId, [first, second][i].serial)
    assert.equal(device.transport, 'network')
    assert.ok(device.transientIdentity && device.state === 'ready' && device.androidAttachment > 0)
    assert.doesNotMatch(JSON.stringify(device), /transportId|raw/)
  }
  const diagnostic = await f.diagnoseAndroid()
  assert.equal(diagnostic.find(step => step.stage === 'adb').count, 1)
  assert.doesNotMatch(JSON.stringify(diagnostic), /wireless|192\.0\.2/)
  const [usb, one, two] = [...targets, ...wireless].map(target => new f.AndroidMirror(target))
  t.after(() => Promise.all([usb.close(), one.close(), two.close()]))
  const displays = await Promise.all([startPainted(usb), startPainted(one), startPainted(two)])
  assert.deepEqual(opened.sort(), [['a', 73n, false], [first.serial, 74n, true], [second.serial, 75n, true]].sort())
  assert.equal(f.authentications.length, 0)
  for (const target of [wireless[0].key, wireless[0], { key: wireless[0].key, connectionGeneration: one.lease.generation }])
    await assert.rejects(f.acquireAndroidAdb(target), f.AndroidConnectionChanged)
  await assert.rejects(f.start(wireless[0]), f.AndroidConnectionChanged)
  await assert.rejects(f.getAndroidOverview(wireless[0]), f.AndroidConnectionChanged)
  assert.deepEqual(f.commands, [])
  assert.equal(one.reportAdb, undefined)
  assert.equal(one.ownsLogConnection(one.lease.adb), false)
  assert.throws(() => one.playbackAdb(), /unavailable/)
  assert.equal(one.canInstallApks, false)
  assert.throws(() => one.getInstallUser(), /unavailable/)
  await assert.rejects(one.installApk('ignored.apk'), /unavailable/)
  await one.close()
  assert.ok(!one.hasPaintedDisplay(displays[1]))
  await usb.input({ type: 'text', text: 'USB' }, displays[0])
  await two.input({ type: 'text', text: 'second port' }, displays[2])
  const client = serial => f.clients.find(client => client.serial === serial)
  assert.equal(client(first.serial).closed, true)
  assert.equal(client('a').calls[0].content, 'USB')
  assert.equal(client(second.serial).calls[0].content, 'second port')
  f.devices.failed = true
  const next = await f.android.discoverAndroid()
  assert.equal(next.partial, true)
  assert.equal(next.temporaryAndroid[1].androidAttachment, wireless[1].androidAttachment)
  await two.input({ type: 'key', keyCode: 4 }, displays[2])
})

test('a wireless selection observing a reassigned USB transport fences queued USB input before the next poll', async t => {
  const f = attachmentFixture(t, true)
  const endpoint = networkRow()
  f.state.local.push(endpoint)
  const { targets: [phone], temporaryAndroid: [wifi] } = await f.android.discoverAndroid()
  const usb = new f.AndroidMirror(phone)
  const other = new f.AndroidMirror(wifi)
  t.after(() => Promise.all([usb.close(), other.close()]))
  const display = await startPainted(usb)
  const wirelessDisplay = await startPainted(other)
  const checkWireless = () => f.android.isCurrentTemporaryAndroid(wifi.key, wifi.androidAttachment)
  assert.equal(await checkWireless(), true)
  assert.ok(usb.canInstallApks)
  await usb.input({ type: 'touch', action: 'down', x: .2, y: .5 }, display)
  const pending = Promise.withResolvers()
  usb.inputTail = pending.promise
  const queued = Promise.allSettled([
    usb.input({ type: 'touch', action: 'up' }),
    usb.input({ type: 'key', keyCode: 4 }, display),
    usb.input({ type: 'text', text: 'expired' }, display, new AbortController().signal),
  ])
  // The wireless check reads the complete local ADB list but cannot probe
  // native USB. A third endpoint now owns the previous USB transport ID.
  f.state.local = [endpoint, networkRow('192.0.2.11:5555', f.local.transportId)]
  assert.equal(await checkWireless(), true)
  pending.resolve()
  assert.deepEqual((await queued).map(r => r.status), ['rejected', 'rejected', 'rejected'])
  assert.equal(f.clients[0].calls.length, 1)
  assert.equal(usb.usbDisconnected, true)
  assert.equal(usb.canInstallApks, false)
  f.state.local = [f.local, endpoint]
  const next = await f.android.discoverAndroid()
  assert.notEqual(next.targets[0].androidAttachment, phone.androidAttachment)
  assert.equal(next.temporaryAndroid[0].androidAttachment, wifi.androidAttachment)
  await other.input({ type: 'text', text: 'still active' }, wirelessDisplay)
  assert.deepEqual(f.clients[1].calls.map(call => call.content), ['still active'])
})

async function usbWaitWithWireless(t) {
  const f = attachmentFixture(t, true)
  const desktop = require('./helpers/native-mirror-window.cjs')({}, Date, contents => {
    contents.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false, url: 'file:///native' })
    contents.mainFrame = {}
    contents.emit('did-navigate')
  }, f.android, media)
  const { nativeMirrors: mirrors, windows, invoke } = desktop
  t.after(() => mirrors.dispose())
  const handlers = {}
  const devices = load('src/main/lib/devices/index.ts', {
    electron: { app: { on() {} } },
    'share/main/lib/util': { handleEvent(name, fn) { handlers[name] = fn } },
    '../hdc': { ...harmonyDiscovery(() => f.state.harmonyRead?.() ?? []), deviceEvents: new (require('node:events').EventEmitter)() },
    './ios-usbmux': { discoverIos: async () => [] },
    './android': { ...f.android, async discoverAndroid() {
      const snapshot = await f.android.discoverAndroid()
      f.state.androidReady?.()
      return snapshot
    } },
    '../../window/nativeMirror': desktop,
    '../../window/screencast': { closeSession: () => false, listSessions: () => [] },
  }, { setInterval: () => ({ unref() {} }) })
  const history = new Map()
  devices.initIdentityHistory(history)
  devices.init()
  const { AutomationController } = require('./helpers/load-automation.cjs')('src/main/automation/controller.ts')
  const automation = new AutomationController({ instanceId: 'fixture',
    ipc: { handle: (name, fn) => desktop.handlers.set(name, fn) },
    discover: devices.getDevices, open: (target, gui) => mirrors.start(target, gui) })
  mirrors.setAutomationHooks(automation.attach)
  const context = () => ({ clientId: 'tester', deadline: Date.now() + 3000, signal: new AbortController().signal })
  const send = (win, display, text) => invoke('nativeMirrorInput', win, { type: 'text', text, display })
  async function paint(win) {
    await invoke('nativeMirrorOpen', win)
    await new Promise(setImmediate)
    const [, frame] = win.frames.filter(([name]) => name === 'nativeMirrorFrame').at(-1)
    const display = { width: frame.width, height: frame.height, geometryEpoch: frame.geometryEpoch, rotation: 0 }
    await assert.rejects(send(win, display, 'before paint'), /painted frame/)
    await invoke('nativeMirrorAck', win, frame.sequence, true)
    if (win === windows[0]) await invoke('automationFrameState', win, { state: 'presented',
      metadata: { ...display, generation: 1, sequence: 1, capturedAt: Date.now() } })
    return display
  }
  function video() {
    return new ReadableStream({ start(stream) {
      stream.enqueue({ type: 'configuration', data: config })
      stream.enqueue({ type: 'data', data: key, keyframe: true, pts: 10n })
      t.after(() => stream.close())
    } })
  }

  f.devices[0].video = video()
  const [usb] = (await handlers.getDevices()).targets
  await devices.startSelected(usb.key)
  const original = windows[0]
  const oldDisplay = await paint(original)
  const lease = await automation.start(usb.key, context())
  const [session] = mirrors.list()
  const peer = f.devices.shift()
  const endpoint = networkRow()
  f.state.local = [endpoint]
  const { temporaryAndroid: [wifi] } = await handlers.getDevices()
  await new Promise(setImmediate)
  assert.equal(mirrors.list()[0].state, 'waiting')
  assert.equal(automation.sessions.get(lease.sessionId).state, 'stopped')
  assert.equal(windows.length, 1)
  await assert.rejects(send(original, oldDisplay, 'offline'), /document unavailable/)
  return { f, handlers, devices, mirrors, history, windows, context, paint, send, original, oldDisplay,
    endpoint, peer, video, wifi, automation, lease, session }
}

for (const stage of ['adb', 'workspace']) test('USB wait keeps a new wireless window independent during a late ' + stage + ' read', async t => {
  const { f, handlers, devices, mirrors, windows, context, paint, send, original, oldDisplay,
    endpoint, peer, video, wifi, automation, lease, session } = await usbWaitWithWireless(t)

  // First USB candidate, then a wireless click that sees its transport
  // reassigned. Even if the next poll looks identical it is a new lifetime.
  f.devices.push({ ...peer, raw: { ...peer.raw }, video: video() })
  const returning = { ...f.local, transportId: 88n }
  const sibling = { ...f.local, serial: 'b', transportId: 90n }
  f.state.local = [returning, sibling, endpoint]
  const [candidate] = (await handlers.getDevices()).targets
  // The older full list is already being read when the wireless click
  // discovers the break. It cannot count towards either confirmation.
  const reading = Promise.withResolvers(), resume = Promise.withResolvers()
  if (stage === 'workspace') {
    f.state.harmonyRead = () => resume.promise.then(() => [])
    f.state.androidReady = reading.resolve
  } else {
    f.state.onList = async () => {
      f.state.onList = undefined
      reading.resolve()
      await resume.promise
    }
  }
  const stale = handlers.getDevices()
  await reading.promise
  f.state.local = [endpoint, networkRow('192.0.2.11:5555', returning.transportId), sibling]
  await devices.openTemporaryAndroidMirror(context(), wifi.key, wifi.androidAttachment)
  const independent = windows[1]
  const wirelessDisplay = await paint(independent)
  await send(independent, wirelessDisplay, 'waiting')
  resume.resolve()
  assert.deepEqual(Array.from((await stale).targets, t => t.key), ['android:b'])
  assert.equal(mirrors.list()[0].state, 'waiting')
  f.state.local = [returning, sibling, endpoint]
  const [fresh] = (await handlers.getDevices()).targets
  assert.notEqual(fresh.androidAttachment, candidate.androidAttachment)
  assert.equal(mirrors.list()[0].state, 'waiting')
  await assert.rejects(f.start(candidate), f.AndroidConnectionChanged)
  await handlers.getDevices()
  assert.equal(windows.length, 2)
  assert.equal(mirrors.list()[0].id, session.id)
  const restored = await paint(original)
  await assert.rejects(send(original, oldDisplay, 'old frame'), /painted frame/)
  await assert.rejects(automation.input(lease.sessionId, { type: 'key', key: 'home' }, undefined, context()),
    { code: 'UNAUTHORIZED' })
  assert.equal(automation.sessions.leases('tester').length, 0)
  await send(original, restored, 'new frame')
  await send(independent, wirelessDisplay, 'restored')
  await handlers.stopMirrorSession(session.id)
  await send(independent, wirelessDisplay, 'alone')
  assert.equal(original.isDestroyed(), true)
  assert.equal(independent.isDestroyed(), false)
  assert.deepEqual(f.clients.map(client => client.calls.map(c => c.content)),
    [[], ['waiting', 'restored', 'alone'], ['new frame']])
  assert.deepEqual(f.opens, [73n, 74n, 88n])
})

for (const first of [true, false]) test('wireless recheck preserves a USB identity conflict during wait, prior candidate: ' + first, async t => {
  const { f, handlers, devices, mirrors, history, windows, context, paint, send, original,
    endpoint, peer, video, wifi } = await usbWaitWithWireless(t)
  f.devices.push({ ...peer, raw: { ...peer.raw }, video: video() })
  const returning = { ...f.local, transportId: 88n }
  const replacement = { ...f.local, transportId: 89n }
  if (first) {
    f.state.local = [returning, endpoint]
    await handlers.getDevices()
  }
  // Only the wireless recheck sees two phones with the same serial, or
  // a visible row flagged ambiguous by the parser due to a hidden peer.
  f.state.local = first ? [returning, replacement, endpoint] : [{ ...replacement, ambiguous: true }, endpoint]
  await devices.openTemporaryAndroidMirror(context(), wifi.key, wifi.androidAttachment)
  f.state.local = [replacement, endpoint]
  const display = await paint(windows[1])
  await handlers.getDevices()
  const [remaining] = (await handlers.getDevices()).targets
  await new Promise(setImmediate)
  assert.equal(original.isDestroyed(), true)
  assert.equal(remaining.ambiguousIdentity, true)
  assert.deepEqual(Array.from(history.get('deviceIdentityConflicts')), ['android/android:a'])
  assert.equal(mirrors.list().length, 1)
  await send(windows[1], display, 'independent')
  assert.equal(f.clients[1].calls[0].content, 'independent')
  assert.deepEqual(f.opens, [73n, 74n])
})

test('a wireless recheck neither probes direct USB nor mistakes a failed read for USB disconnection', async t => {
  for (const source of ['direct', 'adb']) {
    const f = attachmentFixture(t, true)
    const endpoint = networkRow()
    f.state.local = source === 'direct' ? [endpoint] : [f.local, endpoint]
    const { targets: [phone], temporaryAndroid: [wifi] } = await f.android.discoverAndroid()
    const usb = new f.AndroidMirror(phone)
    t.after(() => usb.close())
    const display = await startPainted(usb)
    assert.equal(usb.usbSource, source)
    const check = () => f.android.isCurrentTemporaryAndroid(wifi.key, wifi.androidAttachment)
    let nativeReads = 0
    Object.defineProperty(f.devices, 'failed', { get() { nativeReads++; return true } })
    assert.equal(await check(), true)
    f.state.failed = true
    assert.equal(await check(), false)
    assert.equal(nativeReads, 0)
    assert.equal(usb.usbDisconnected, false)
    assert.equal(usb.canInstallApks, true)
    await usb.input({ type: 'text', text: source }, display)
    assert.deepEqual(f.clients[0].calls.map(call => call.content), [source])
  }
})

test('a late wireless recheck cannot retire a USB owner opened after that read began', async t => {
  const f = attachmentFixture(t)
  const endpoint = networkRow()
  f.state.local.push(endpoint)
  const { targets: [phone], temporaryAndroid: [wifi] } = await f.android.discoverAndroid()
  const old = new f.AndroidMirror(phone)
  await startPainted(old)
  const reading = Promise.withResolvers(), resume = Promise.withResolvers()
  f.state.onList = async () => {
    f.state.onList = undefined
    reading.resolve()
    await resume.promise
  }
  f.state.local = [endpoint]
  const late = f.android.isCurrentTemporaryAndroid(wifi.key, wifi.androidAttachment)
  await reading.promise
  await old.close()
  f.state.local = [{ ...f.local, transportId: 91n }, endpoint]
  const next = await f.scan()
  const fresh = new f.AndroidMirror(next)
  t.after(() => fresh.close())
  const display = await startPainted(fresh)
  resume.resolve()
  assert.equal(await late, true)
  assert.equal(fresh.canInstallApks, true)
  assert.equal(fresh.usbDisconnected, false)
  await fresh.input({ type: 'text', text: 'current' }, display)
  assert.deepEqual(f.clients[1].calls.map(call => call.content), ['current'])
})

test('wireless Android requires an exact selection and never probes or falls back to a same-name USB peer', async t => {
  const f = attachmentFixture(t, true)
  const row = networkRow('adb-handset-random._adb-tls-connect._tcp')
  f.devices[0].serial = f.devices[0].raw.serialNumber = row.serial
  f.devices[0].raw.close = async () => { f.devices[0].closes++ }
  f.state.local = [row]
  const { targets, temporaryAndroid: [selected] } = await f.android.discoverAndroid()
  assert.notEqual(targets[0].key, selected.key)
  assert.notEqual(targets[0].androidAttachment, selected.androidAttachment)
  assert.equal(await f.android.isCurrentTemporaryAndroid(targets[0].key, targets[0].androidAttachment), false)
  assert.equal(await f.android.isCurrentTemporaryAndroid(selected.key, selected.androidAttachment), true)
  assert.equal(await f.android.isCurrentTemporaryAndroid(selected.key, targets[0].androidAttachment), false)
  for (const override of [{ transport: 'usb' }, { androidAttachment: undefined }, { connectionId: 'other' },
    { state: 'offline' }, { androidAttachment: targets[0].androidAttachment }]) {
    const mirror = new f.AndroidMirror({ ...selected, ...override })
    await assert.rejects(mirror.start(assert.fail, () => {}), f.AndroidConnectionChanged)
  }
  assert.deepEqual(f.opens, [])
  f.state.openError = true
  await assert.rejects(new f.AndroidMirror(selected).start(assert.fail, () => {}), f.AndroidConnectionChanged)
  assert.equal(f.devices[0].connects, 0)
  assert.deepEqual(f.opens, [row.transportId])
  assert.equal(await f.android.isCurrentTemporaryAndroid(selected.key, selected.androidAttachment), false)
  f.state.openError = false
  const direct = await f.acquireAndroidAdb(targets[0].key)
  assert.equal(f.devices[0].connects, 1)
  assert.deepEqual(f.opens, [row.transportId])
  await direct.release()
})

test('wireless Android rejects queued manual input and stale cleanup on loss, ambiguity, or replacement', async t => {
  for (const mode of ['missing', 'failed', 'disconnect', 'offline', 'unauthorized', 'duplicate', 'conflict', 'hidden', 'changed', 'model']) {
    const f = attachmentFixture(t), row = networkRow()
    f.state.local = [row]
    const scan = async () => (await f.android.discoverAndroid()).temporaryAndroid[0]
    const target = await scan()
    const mirror = new f.AndroidMirror(target)
    const display = await startPainted(mirror)
    await mirror.input({ type: 'touch', action: 'down', x: .5, y: .5 }, display)
    const pending = Promise.withResolvers()
    mirror.inputTail = pending.promise
    const text = mirror.input({ type: 'text', text: 'queued' }, display, undefined, assert.fail)
    const release = mirror.input({ type: 'touch', action: 'up' }, undefined, undefined, assert.fail)
    let cleanups = 0
    mirror.pendingServerPath = '/data/local/tmp/fixture.jar'
    mirror.lease.adb.subprocess = { noneProtocol: { spawn() { cleanups++; throw Error('stale shell') } } }
    if (mode === 'missing') f.state.local = []
    if (mode === 'failed') f.state.failed = true
    if (mode === 'disconnect') { f.state.disconnect(); await new Promise(setImmediate) }
    if (mode === 'offline' || mode === 'unauthorized') f.state.local = [{ ...row, state: mode }]
    if (mode === 'duplicate') f.state.local.push({ ...row, transportId: 75n })
    if (mode === 'conflict') f.state.local.push({ ...f.local, transportId: row.transportId })
    if (mode === 'hidden') f.state.local = [{ ...row, ambiguous: true }]
    if (mode === 'changed') f.state.local = [{ ...row, transportId: 75n }]
    if (mode === 'model') f.state.local = [{ ...row, model: 'Other' }]
    const current = await scan()
    if (['changed', 'disconnect', 'model'].includes(mode)) assert.notEqual(current.androidAttachment, target.androidAttachment)
    else assert.equal(current?.androidAttachment, undefined, mode)
    if (mode === 'offline' || mode === 'unauthorized') assert.equal(current.state, mode)
    if (['duplicate', 'hidden', 'conflict'].includes(mode)) assert.equal(current.state, 'unavailable')
    assert.equal(mirror.hasPaintedDisplay(display), false)
    pending.resolve()
    await Promise.all([text, release].map(request => assert.rejects(request, f.AndroidConnectionChanged)))
    assert.equal(f.clients[0].calls.length, 1)
    await mirror.close()
    assert.equal(cleanups, 0)
    f.state.local = [row]
    f.state.failed = false
    const fresh = await scan()
    assert.notEqual(fresh.androidAttachment, target.androidAttachment)
    await assert.rejects(new f.AndroidMirror(target).start(assert.fail, () => {}), f.AndroidConnectionChanged)
    const resumed = new f.AndroidMirror(fresh)
    await startPainted(resumed)
    await resumed.close()
  }
})

for (const end of ['disconnected', 'error']) test('wireless Android blocks queued input after video alone ends with ' + end, async t => {
  const f = attachmentFixture(t), states = []
  f.state.local = [networkRow()]
  const { temporaryAndroid: [target] } = await f.android.discoverAndroid()
  const mirror = new f.AndroidMirror(target)
  t.after(() => mirror.close())
  const display = await startPainted(mirror, state => states.push(state))
  assert.equal(states.at(-1), 'connected')
  await mirror.input({ type: 'touch', action: 'down', x: .5, y: .5 }, display)
  const pending = Promise.withResolvers()
  mirror.inputTail = pending.promise
  const queued = Promise.allSettled([
    mirror.input({ type: 'text', text: 'queued' }, display),
    mirror.input({ type: 'key', keyCode: 4 }, display),
    mirror.input({ type: 'touch', action: 'up' }),
  ])
  const client = f.clients[0]
  if (end === 'error') client.videoEnd.reject(Error('video lost'))
  else client.videoEnd.resolve()
  await new Promise(setImmediate)
  assert.equal(states.at(-1), end)
  pending.resolve()
  const results = await queued
  assert.equal(client.calls.length, 1)
  assert.ok(results.every(result => result.status === 'rejected'))
  mirror.framePainted(display.geometryEpoch)
  assert.equal(mirror.hasPaintedDisplay(display), false)
  assert.equal(client.closed, true)
  assert.equal(await f.android.isCurrentTemporaryAndroid(target.key, target.androidAttachment), true)
})

test('wireless Android rechecks an unobserved descriptor change before a startup cleanup shell', async t => {
  const f = attachmentFixture(t), row = networkRow()
  f.state.local = [row]
  const { temporaryAndroid: [target] } = await f.android.discoverAndroid()
  const mirror = new f.AndroidMirror(target)
  await startPainted(mirror)
  let cleanups = 0
  mirror.lease.adb.subprocess = { noneProtocol: { spawn() { cleanups++; throw Error('stale shell') } } }
  mirror.pendingServerPath = '/data/local/tmp/fixture.jar'
  f.state.local = [{ ...row, product: 'other' }]
  await mirror.close()
  assert.equal(cleanups, 0)
  await assert.rejects(new f.AndroidMirror(target).start(assert.fail, () => {}), f.AndroidConnectionChanged)
  assert.deepEqual(f.opens, [row.transportId])
})

test('an attachment or active user change while checking the app user stops the launch', async t => {
  for (const mode of ['transport', 'rescan', 'final-read', 'user']) {
    const f = attachmentFixture(t)
    const target = await f.scan()
    let reads = 0
    f.state.afterUser = async () => {
      if (mode === 'final-read' && ++reads < 2) return
      if (mode === 'user') f.state.user = '20'
      else f.state.local = [{ ...f.local, transportId: 89n }]
      if (mode === 'rescan' || mode === 'final-read') await f.scan()
    }
    await assert.rejects(f.start(target), mode === 'user' ? /user changed/ : f.AndroidConnectionChanged)
    assert.ok(f.commands.some(command => command.startsWith('am get-current-user')))
    assert.ok(!f.commands.some(command => command.startsWith('am start')))
  }
})

test('the same server transport cannot hide a changed or duplicate WebUSB peer', async t => {
  const f = attachmentFixture(t, true)
  const original = await f.scan()
  f.devices[0].raw = { ...f.devices[0].raw }
  await assert.rejects(f.start(original), f.AndroidConnectionChanged)
  const current = await f.scan()
  assert.notEqual(current.androidAttachment, original.androidAttachment)
  f.devices.push({ ...f.devices[0], raw: { ...f.devices[0].raw } })
  await assert.rejects(f.start(current), f.AndroidConnectionChanged)
  assert.equal((await f.scan()).androidAttachment, undefined)
  assert.deepEqual(f.commands, [])
})

test('WebUSB attachment follows the raw device and a selected mirror cannot start on its replacement', async t => {
  const f = attachmentFixture(t, true)
  f.state.local = []
  const original = await f.scan()
  const first = original.androidAttachment
  assert.ok(Number.isSafeInteger(first))
  const replacementRaw = { ...f.devices[0].raw }
  f.devices[0] = { ...f.devices[0] }
  assert.equal((await f.scan()).androidAttachment, first)
  const lease = await f.acquireAndroidAdb(original)
  await lease.release()
  assert.equal((await f.scan()).androidAttachment, first)
  f.devices[0].raw = replacementRaw
  const mirror = new f.AndroidMirror(original)
  await assert.rejects(mirror.start(() => {}, () => {}), f.AndroidConnectionChanged)
  assert.equal(f.devices[0].connects, 1)
  const next = await f.scan()
  assert.notEqual(next.androidAttachment, first)
  const replacement = new f.AndroidMirror(next)
  await replacement.start(() => {}, () => {})
  await replacement.close()
  assert.equal(f.devices[0].connects, 2)
  assert.deepEqual(f.opens, [])
})
test('device playback uses one isolated raw audio socket and parses fragmented Tango packets', async t => {
  const { Adb } = await import('@yume-chan/adb')
  const scrcpy = await import('@yume-chan/adb-scrcpy')
  const { MaybeConsumable } = await import('@yume-chan/stream-extra')
  const root = directory(t)
  const f = androidFixture(root, undefined, undefined, {}, { '@yume-chan/adb': { Adb } })
  const { readPlayback } = load('src/main/lib/devices/androidPlayback.ts', {
    './android': f, './androidShell': load('src/main/lib/devices/androidShell.ts'),
    '@yume-chan/adb-scrcpy': scrcpy, '@yume-chan/stream-extra': { ReadableStream, WritableStream },
    'share/main/lib/util': { resolveResources: () => path.join(root, 'server') },
  })
  for (const mode of ['unsupported', 'disabled', 'errored', 'pulse', 'stop']) {
    const signals = new AbortController(), calls = [], sockets = new Set()
    const transport = {
      serial: 'a', clientFeatures: [], banner: { features: [] }, maxPayloadSize: 65536,
      disconnected: new Promise(() => {}), close() { assert.fail('Shared ADB closed') },
      async connect(service) {
        calls.push(service)
        const closed = Promise.withResolvers()
        let input
        const socket = {
          service, closed: closed.promise,
          readable: new ReadableStream({ start(c) { input = c } }),
          writable: new MaybeConsumable.WritableStream({ write(data) {
            if (service === 'sync:' && Buffer.from(data).includes('DONE')) input.enqueue(Buffer.from('OKAY\\0\\0\\0\\0'))
          } }),
          close() {
            if (!sockets.delete(socket)) return
            try { input.close() } catch { /* consumer already closed */ }
            closed.resolve()
          },
        }
        sockets.add(socket)
        if (service.includes('getprop ro.build.version.sdk')) {
          input.enqueue(Buffer.from(mode === 'unsupported' ? '32' : '33'))
          socket.close()
        } else if (service.startsWith('exec:rm -f')) socket.close()
        else if (service.startsWith('localabstract:scrcpy_')) {
          if (mode === 'stop') setImmediate(() => signals.abort())
          else {
            const response = Buffer.alloc(21)
            response.writeUInt32BE(mode === 'disabled' ? 0 : mode === 'errored' ? 1 : 0x726177, 1)
            response.writeBigUInt64BE(123456789n, 5)
            response.writeUInt32BE(4, 13)
            response.writeInt16LE(1024, 17)
            for (let i = 0; i < response.length; i += 3) input.enqueue(response.subarray(i, i + 3))
            socket.close()
          }
        }
        return socket
      },
    }
    const samples = []
    const adb = new Adb(transport)
    const task = readPlayback({ playbackAdb: () => adb }, signals.signal, packet => samples.push(packet))
    if (mode === 'stop') await assert.rejects(task, /abort/i)
    else assert.equal(await task, mode === 'unsupported' ? 'unsupported' : mode === 'pulse' ? 'interrupted' : 'unavailable')
    if (mode === 'unsupported') assert.equal(calls.length, 1)
    else {
      const command = calls.find(x => x.startsWith('exec:CLASSPATH='))
      for (const flag of ['video=false','control=false','audio_codec=raw','audio_source=playback','audio_dup=true','send_device_meta=false'])
        assert.ok(command.includes(flag), command)
      assert.doesNotMatch(command, /mic|audio=false|stay_awake=true/)
      assert.equal(calls.filter(x => x.startsWith('localabstract:')).length, 1)
    }
    if (mode === 'pulse') {
      assert.equal(samples[0].timestamp, 123456789)
      assert.deepEqual([...samples[0].data], [0, 4, 0, 0])
    } else assert.equal(samples.length, 0)
    assert.equal(sockets.size, 0)
  }
})

test('only Android emulators request frequent keyframes to recover from video backpressure', async t => {
  const { AdbScrcpyOptions3_3_3 } = await import('@yume-chan/adb-scrcpy')
  const f = attachmentFixture(t, true)
  f.state.local.push(networkRow(), { serial: 'emulator-5554', state: 'device', transportId: 75n, emulator: true })
  const { targets, temporaryAndroid } = await f.android.discoverAndroid()
  const devices = [...targets, ...temporaryAndroid]
  assert.deepEqual(devices.map(device => device.transport).sort(), ['emulator', 'network', 'usb'])
  for (const device of devices) {
    const mirror = new f.AndroidMirror(device)
    try {
      await startPainted(mirror)
      const options = new AdbScrcpyOptions3_3_3(f.clients.at(-1).options)
      const codec = options.serialize().filter(arg => arg.startsWith('video_codec_options='))
      assert.deepEqual(codec, device.transport === 'emulator' ? ['video_codec_options=i-frame-interval=1'] : [])
    } finally {
      await mirror.close()
    }
  }
})

test('Android presets serialize the requested caps and leave another lease alive', async t => {
  const { AdbScrcpyOptions3_3_3 } = await import('@yume-chan/adb-scrcpy')
  const f = androidFixture(directory(t))
  const lease = await f.acquireAndroidAdb('android:a')
  t.after(() => lease.release())
  for (const [preset, size, fps, rate] of [
    [undefined, 1920, 60, 8000000], ['smooth', 1280, 30, 4000000], ['detail', 2560, 60, 16000000],
  ]) {
    const mirror = new f.AndroidMirror({ key: 'android:a' }, preset)
    await mirror.start(() => {}, () => {})
    const options = new AdbScrcpyOptions3_3_3(f.clients.at(-1).options)
    const wire = Object.fromEntries(options.serialize().map(arg => arg.split('=')))
    assert.equal(+wire.max_size, size)
    assert.equal(+wire.max_fps, fps)
    assert.equal(+(wire.video_bit_rate ?? new AdbScrcpyOptions3_3_3({}).value.videoBitRate), rate)
    await mirror.close()
    assert.equal(f.devices[0].closes, 0)
  }
  assert.equal(f.authentications.length, 1)
})

test('Android mirroring asks the USB scrcpy server to stay awake with cleanup enabled', async t => {
  const { AdbScrcpyOptions3_3_3 } = await import('@yume-chan/adb-scrcpy')
  const f = androidFixture(directory(t))
  await f.discoverAndroid()
  assert.equal(f.clients.length, 0)
  const mirror = new f.AndroidMirror({ key: 'android:a', connectionId: 'a' })
  t.after(() => mirror.close())
  await mirror.start(() => {}, () => {})
  const options = new AdbScrcpyOptions3_3_3(f.clients[0].options)
  assert.ok(options.serialize().includes('stay_awake=true'))
  assert.equal(options.value.cleanup, true)
  assert.equal(options.value.screenOffTimeout, undefined)
  await mirror.close()
  assert.equal(f.clients[0].closed, true)
})

async function startPainted(mirror, onState = () => {}) {
  const frames = []
  await mirror.start(frame => frames.push(frame), onState)
  await new Promise(setImmediate)
  const { width, height, geometryEpoch, keyFrame } = frames.at(-1)
  assert.ok(keyFrame && geometryEpoch > 0)
  mirror.framePainted(geometryEpoch)
  return { width, height, rotation: 0, geometryEpoch }
}
async function powerWindows(t, options = {}) {
  const f = androidFixture(directory(t))
  const { EventEmitter } = require('node:events')
  const focus = { current: 'a', revision: 0 }
  const desktop = require('./helpers/native-mirror-window.cjs')({
    pinMergedTile: () => {
      const revision = focus.revision
      return () => revision === focus.revision
    },
  }, Date, undefined, f.android, media)
  const { nativeMirrors: mirrors, windows, invoke } = desktop
  const host = Object.assign(new EventEmitter(), {
    isFocused: () => true, isDestroyed: () => false, isVisible: () => true, isMinimized: () => false,
  })
  if (options.hooks) mirrors.setAutomationHooks(options.hooks)
  t.after(() => mirrors.dispose())
  for (const device of f.devices) {
    device.raw.serialNumber = device.serial
    device.video = new ReadableStream({ start(stream) {
      device.stream = stream
      stream.enqueue({ type: 'configuration', data: config })
      stream.enqueue({ type: 'data', data: key, keyframe: true, pts: 10n })
    } })
  }
  const targets = await f.discoverAndroid()
  const writes = [], panes = []
  for (const target of targets) {
    const serial = target.connectionId
    await mirrors.start(target)
    const win = windows.at(-1)
    win.mirrorHost = host
    const contents = win.mirrorView.webContents
    contents.isFocused = () => focus.current === serial
    await invoke('nativeMirrorOpen', win)
    await new Promise(setImmediate)
    const client = f.clients.at(-1)
    const [, frame] = win.frames.find(([name]) => name === 'nativeMirrorFrame')
    const power = (action, epoch = frame.geometryEpoch) => invoke('androidDisplayPower', win, action, epoch)
    client.power = async mode => {
      assert.equal(client.closed, false)
      writes.push([serial, mode])
      if (client.cableLost) throw Error('connection lost')
      await client.line.write('[server] INFO: Device display turned ' + (mode === 0 ? 'off' : 'on'))
    }
    assert.equal(await power('off'), false)
    await invoke('nativeMirrorAck', win, frame.sequence, true)
    panes.push({ win, client, contents, frame, power, state: () => win.frames.filter(([name]) => name === 'androidDisplayPowerState').at(-1)?.[1] })
  }
  return { ...f, ...desktop, mirrors, focus, host, panes, writes }
}

test('display control belongs to a painted, focused USB pane and leaves video, touch and charging policy intact', async t => {
  const { panes: [a, b], handlers, focus, invoke, devices, writes, mirrors, notifications } = await powerWindows(t)
  assert.equal(await b.power('off'), false)
  assert.equal(await a.power('off', b.frame.geometryEpoch), false)
  assert.equal(await a.power({ action: 'off', key: 'android:b' }), false)
  await assert.rejects(handlers.get('androidDisplayPower')({ sender: a.contents, senderFrame: {} }, 'off', a.frame.geometryEpoch), /unavailable/)
  assert.equal(await a.power('off'), true)
  assert.equal(a.state(), 'off-accepted')
  assert.equal(b.state(), undefined)
  assert.equal(a.client.options.stayAwake, true)
  assert.equal(a.client.options.cleanup, true)
  assert.equal(a.client.options.powerOffOnClose, undefined)
  const display = { width: a.frame.width, height: a.frame.height, rotation: 0, geometryEpoch: a.frame.geometryEpoch }
  for (const action of ['down', 'up'])
    await invoke('nativeMirrorInput', a.win, { type: 'touch', action, x: .3, y: .5, display })
  assert.deepEqual(a.client.calls.map(call => call.action), [0, 1])
  devices[0].stream.enqueue({ type: 'data', data: delta, keyframe: false, pts: 20n })
  await new Promise(setImmediate)
  assert.equal(a.win.frames.filter(([name]) => name === 'nativeMirrorFrame').length, 2)
  assert.equal(await a.power('on'), true)
  assert.equal(a.state(), 'on-accepted')
  focus.current = 'b'
  assert.equal(await b.power('off'), true)
  assert.deepEqual(writes, [['a', 0], ['a', 2], ['b', 0]])
  await mirrors.dispose()
  assert.deepEqual(writes, [['a', 0], ['a', 2], ['b', 0], ['b', 2]])
  assert.ok(a.client.closed && b.client.closed)
  assert.deepEqual(notifications, [])
})

test('display power rechecks the pane, focus and USB generation after asynchronous discovery', async t => {
  const { panes: [a], focus, host, devices, writes } = await powerWindows(t)
  const open = devices[0].raw
  for (const change of [() => focus.revision++, () => host.emit('blur'), () => a.contents.emit('blur'),
    () => devices[0].raw = { ...open }]) {
    const request = a.power('off')
    // The IPC handler has entered asynchronous USB verification.
    await Promise.resolve()
    change()
    assert.equal(await request, false)
  }
  assert.deepEqual(writes, [])
})

test('losing video recovers the panel before retry, and an unplugged controller sends a named warning', async t => {
  const { panes: [a, b], focus, devices, mirrors, writes, notifications } = await powerWindows(t)
  assert.equal(await a.power('off'), true)
  devices[0].stream.close()
  await new Promise(setImmediate)
  assert.equal(a.state(), 'on-accepted')
  focus.current = 'b'
  assert.equal(await b.power('off'), true)
  b.client.cableLost = true
  const [, second] = mirrors.list()
  await mirrors.reconcileAndroid(second.id, { complete: true, confirmed: true })
  assert.equal(mirrors.list()[1].state, 'waiting')
  assert.equal(b.state(), 'unconfirmed')
  assert.equal(b.client.closed, true)
  assert.deepEqual(notifications, [['main', 'androidDisplayRecovery', '#2 · Same model · Android']])
  await mirrors.dispose()
  assert.deepEqual(writes, [['a', 0], ['a', 2], ['b', 0], ['b', 2]])
})

function retainedPowerHooks() {
  let gui = new AbortController()
  return { hasGui: () => !gui.signal.aborted, get guiSignal() { return gui.signal }, inUse: () => true,
    guiOpened() { gui = new AbortController() },
    closeRequested: () => { gui.abort(); return true }, input: (_, run) => run(() => {}),
    state() {}, closed() {} }
}

test('automation retaining the mirror after GUI close still restores the phone display', async t => {
  const { panes: [a], mirrors, writes } = await powerWindows(t, { hooks: retainedPowerHooks })
  assert.equal(await a.power('off'), true)
  await mirrors.stop(mirrors.list()[0].id, 'gui')
  assert.equal(a.client.closed, false)
  assert.equal(await a.power('off'), false)
  assert.equal(a.state(), 'on-accepted')
  await mirrors.dispose()
  assert.deepEqual(writes, [['a', 0], ['a', 2]])
})

test('a confirmed restore re-arms the recovery reminder on an automation-retained connection', async t => {
  const { panes: [a], mirrors, notifications, discoverAndroid } = await powerWindows(t, {
    hooks: retainedPowerHooks,
  })
  const id = mirrors.list()[0].id
  const failedClose = async () => {
    assert.equal(await a.power('off'), true)
    a.client.cableLost = true
    await mirrors.stop(id, 'gui')
    assert.equal(a.client.closed, false)
    assert.equal(a.state(), 'unconfirmed')
  }
  await failedClose()
  assert.equal(notifications.length, 1)
  assert.equal(notifications[0][1], 'androidDisplayRecovery')
  const first = notifications.shift()
  a.client.cableLost = false
  await a.client.line.write('[server] INFO: Device display turned on')
  await mirrors.start((await discoverAndroid())[0])
  assert.equal(await a.power('on'), true)
  assert.equal(a.state(), 'on-accepted')
  await failedClose()
  await mirrors.dispose()
  assert.deepEqual(notifications, [first])
})

test('a disappearing main window cannot block USB display and transport cleanup', async t => {
  const { panes: [a], mirrors, notifications, writes } = await powerWindows(t)
  assert.equal(await a.power('off'), true)
  a.client.cableLost = true
  let notices = 0
  notifications.push = () => { notices++; throw Error('main window closing') }
  await mirrors.stop(mirrors.list()[0].id)
  assert.equal(notices, 1)
  assert.equal(a.client.closed, true)
  assert.deepEqual(writes, [['a', 0], ['a', 2]])
})

test('a sender leaving during verification cannot switch off the display after its GUI is reclaimed', async t => {
  let resume
  const gui = new AbortController()
  const { panes: [a], mirrors, writes } = await powerWindows(t, { hooks: () => ({
    hasGui: () => true, guiSignal: gui.signal, inUse: () => true,
    input: (_, run) => new Promise(resolve => { resume = () => resolve(run(() => {})) }),
    state() {}, closed() {},
  }) })
  const queued = a.power('off')
  await new Promise(setImmediate)
  gui.abort()
  resume()
  assert.equal(await queued, false)
  await mirrors.dispose()
  assert.deepEqual(writes, [])
})

test('source Android sessions authenticate the selected serial, translate input and stop independently', async t => {
  const f = androidFixture(directory(t))
  const a = new f.AndroidMirror({ key: 'android:a', connectionId: 'a' })
  const b = new f.AndroidMirror({ key: 'android:b', connectionId: 'b' })
  const [display] = await Promise.all([startPainted(a), b.start(() => {}, () => {})])
  assert.deepEqual(f.authentications.sort(), ['a', 'b'])
  await a.input({ type: 'touch', action: 'down', x: .5, y: .25 }, display)
  assert.equal(f.clients.find(c => c.serial === 'a').calls[0].pointerX, 500)
  assert.equal(f.clients.find(c => c.serial === 'a').calls[0].pointerY, 500)
  await a.input({ type: 'text', text: '中文输入' }, display)
  assert.equal(f.clients.find(c => c.serial === 'a').calls[1].content, '中文输入')
  await a.close()
  assert.equal(f.clients.find(c => c.serial === 'a').closed, true)
  assert.equal(f.clients.find(c => c.serial === 'b').closed, false)
  await assert.rejects(a.input({ type: 'key', keyCode: 4 }), /unavailable/)
  await b.close()
})

for (const paints of [false, true]) test(`Android waits for a painted frame and bounds waiting (${paints})`, async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const f = androidFixture(directory(t)), states = []
  let video
  f.devices[0].video = new ReadableStream({ start(controller) { video = controller } })
  const mirror = new f.AndroidMirror({ key: 'android:a', connectionId: 'a' })
  t.after(() => { video.close(); return mirror.close() })
  const frames = []
  await mirror.start(frame => frames.push(frame), state => states.push(state))
  video.enqueue({ type: 'configuration', data: config })
  await new Promise(setImmediate)
  assert.equal(states.includes('connected'), false)
  if (paints) {
    video.enqueue({ type: 'data', data: key, keyframe: true, pts: 10n })
    await new Promise(setImmediate)
    assert.equal(states.includes('connected'), false)
    mirror.framePainted(frames.at(-1).geometryEpoch)
  }
  t.mock.timers.tick(10001)
  assert.equal(states.at(-1), paints ? 'connected' : 'error')
})
test('ADB credentials persist one private identity and use restrictive file permissions', async t => {
  const root = directory(t), f = androidFixture(root), file = path.join(root, 'identity/key')
  const store = new f.FileAdbCredentials(file)
  const [a, b] = await Promise.all([store.generateKey(), store.generateKey()])
  assert.deepEqual(Buffer.from(a.buffer), Buffer.from(b.buffer))
  const saved = []; for await (const key of new f.FileAdbCredentials(file).iterateKeys()) saved.push(key)
  assert.deepEqual(Buffer.from(saved[0].buffer), Buffer.from(a.buffer))
  if (process.platform !== 'win32') assert.equal(fs.statSync(file).mode & 0o777, 0o600)
})
test('a failed provider preserves devices from other protocols without creating a wireless receiver', async () => {
  const { getDevices, startSelected } = load('src/main/lib/devices/index.ts', {
    electron: { app: {} }, 'share/main/lib/util': {},
    '../hdc': harmonyDiscovery(async () => { throw new Error('HDC unavailable') }),
    './android': { discoverAndroid: async () => ({ targets: [{ key: 'android:a', name: 'Phone', platform: 'android', state: 'ready' }] }) },
    './ios-usbmux': { discoverIos: async () => { throw new Error('usbmux unavailable') } },
    '../../window/nativeMirror': { nativeMirrors: { list: () => [] } },
    '../../window/screencast': { listSessions: () => [] },
  })
  const one = getDevices(), two = getDevices(); assert.equal(one, two)
  const result = await one
  assert.deepEqual(Array.from(result.errors), ['harmony', 'ios'])
  assert.deepEqual(Array.from(result.targets, device => device.key), ['android:a'])
  await assert.rejects(startSelected('ios:airplay-receiver'), /Refresh devices/)
  await assert.rejects(startSelected('unknown'), /Refresh devices/)
})

test('queued gestures each retain their own touch release', async t => {
  const f = androidFixture(directory(t)), mirror = new f.AndroidMirror({ key: 'android:a', connectionId: 'a' })
  const display = await startPainted(mirror)
  try {
    await Promise.all(['down', 'up', 'down', 'up'].map(action => mirror.input({ type: 'touch', action, x: .5, y: .5 }, display)))
    assert.deepEqual(f.clients[0].calls.map(message => message.action), [0, 1, 0, 1])
  } finally { await mirror.close() }
})
test('a simultaneous first authorization cannot read a partially written host key', async t => {
  const root = directory(t), file = path.join(root, 'identity/key')
  let release, started
  const paused = new Promise(resolve => { release = resolve })
  const opened = new Promise(resolve => { started = resolve })
  let first = true
  const f = androidFixture(root, { ...fs.promises, async writeFile(name, data, options) {
    if (!first) return fs.promises.writeFile(name, data, options)
    first = false
    const handle = await fs.promises.open(name, options.flag, options.mode)
    started()
    try { await paused; await handle.writeFile(data) } finally { await handle.close() }
  } })
  const store = new f.FileAdbCredentials(file), initial = store.generateKey()
  await opened
  let second
  try {
    second = await store.generateKey()
    assert.ok(second.buffer.length > 0, 'another authorization must only see a complete key')
    require('node:crypto').createPrivateKey({ key: Buffer.from(second.buffer), format: 'der', type: 'pkcs8' })
  } finally { release(); await initial }
  assert.deepEqual(Buffer.from((await initial).buffer), Buffer.from(second.buffer))
})
for (const delayNotification of [false, true]) test(`unplugged Android mirror releases a failed ADB writer and reconnects (delayed notification: ${delayNotification})`, async t => {
  const { Adb, AdbDaemonTransport } = await import('@yume-chan/adb')
  const links = []
  const notification = Promise.withResolvers()
  class FixtureAdb extends Adb {
    get disconnected() {
      const disconnected = super.disconnected
      return delayNotification ? disconnected.finally(() => notification.promise) : disconnected
    }
  }
  const f = androidFixture(directory(t), undefined, undefined, {}, {
    '@yume-chan/adb': { Adb: FixtureAdb, AdbDaemonTransport: { authenticate: async ({ serial }) => {
      const link = {}
      links.push(link)
      return new AdbDaemonTransport({
        serial, version: 0x01000001, banner: 'device::', features: [],
        connection: {
          readable: new ReadableStream({ start(controller) { link.input = controller } }),
          writable: new WritableStream({ start(controller) { link.output = controller } }),
        },
      })
    } } },
  })
  const [target] = await f.discoverAndroid()
  const mirror = new f.AndroidMirror(target)
  await mirror.start(() => {}, () => {})
  const detached = Error('USB device disconnected')
  links[0].output.error(detached)
  links[0].input.error(detached)
  try { await mirror.close() } finally { notification.resolve() }
  assert.equal(f.devices[0].closes, 1)
  const [reconnected] = await f.discoverAndroid()
  const replacement = new f.AndroidMirror(reconnected)
  await replacement.start(() => {}, () => {})
  await replacement.close()
  assert.equal(links.length, 2)
  assert.equal(f.devices[0].closes, 2)
})

test('detached USB cleanup never reads descriptors and always closes the old handle',async t=>{
 const f=androidFixture(directory(t)),calls=[]
 const raw={open:async()=>{},transferIn:async()=>({}),transferOut:async()=>({}),claimInterface:async()=>{},
  releaseInterface:async number=>{calls.push(['release',number]);throw new Error('getString error: device disconnected')},
  close:async()=>{calls.push(['close'])}}
 Object.defineProperty(raw,'configuration',{get(){throw new Error('getString error: device disconnected')}})
 f.configureAndroidUsb(raw);await raw.claimInterface(3);await raw.close();await raw.close()
 assert.deepEqual(calls,[['release',3],['close']])
})
test('native handle close still runs when interface release has an unexpected failure',async t=>{
 const f=androidFixture(directory(t));let closed=0
 const raw={open:async()=>{},transferIn:async()=>({}),transferOut:async()=>({}),claimInterface:async()=>{},
  releaseInterface:async()=>{throw new Error('unexpected release failure')},close:async()=>{closed++}}
 f.configureAndroidUsb(raw);await raw.claimInterface(1)
 await assert.rejects(raw.close(),/unexpected release failure/);assert.equal(closed,1)
})
test('failed interface claims do not authorize releasing another owner interface',async t=>{
 const f=androidFixture(directory(t));let releases=0,closed=0
 const raw={open:async()=>{},transferIn:async()=>({}),transferOut:async()=>({}),claimInterface:async()=>{throw new Error('busy')},
  releaseInterface:async()=>{releases++},close:async()=>{closed++}}
 f.configureAndroidUsb(raw);await assert.rejects(raw.claimInterface(2),/busy/);await raw.close()
 assert.equal(releases,0);assert.equal(closed,1)
})
test('libusb endpoint timeouts are bounded and idle LIBUSB timeouts retry',async t=>{
 const f=androidFixture(directory(t));let reads=0;const endpoints={129:{timeout:0},1:{timeout:0}}
 const raw={getEndpoint:address=>endpoints[address],open:async()=>{},close:async()=>{},claimInterface:async()=>{},releaseInterface:async()=>{},
  transferIn:async()=>{assert.equal(endpoints[129].timeout,1000);if(++reads===1)throw new Error('transferIn error: LIBUSB_TRANSFER_TIMED_OUT');return{status:'ok'}},
  transferOut:async()=>{assert.equal(endpoints[1].timeout,1000);return{status:'ok'}}}
 f.configureAndroidUsb(raw);assert.equal((await raw.transferIn(1,512)).status,'ok');assert.equal(reads,2);await raw.transferOut(1,new Uint8Array([1]));await raw.close()
})
test('libusb physical port identity separates devices without serial descriptors',async t=>{
 const f=androidFixture(directory(t));f.devices[0].serial=f.devices[1].serial='1234x5678'
 f.devices[0].raw.device={busNumber:1,deviceAddress:2,portNumbers:[1,2]};f.devices[1].raw.device={busNumber:1,deviceAddress:3,portNumbers:[1,3]}
 const devices=await f.discoverAndroid();assert.notEqual(devices[0].key,devices[1].key)
})
test('Android key injection attempts key-up even when key-down acknowledgement fails',async t=>{
 const f=androidFixture(directory(t));const backend=new f.AndroidMirror({key:'android:a',connectionId:'a'})
 const display=await startPainted(backend),actions=[]
 f.clients[0].controller.injectKeyCode=async value=>{actions.push(value.action);if(value.action===0)throw Error('lost down response')}
 await assert.rejects(backend.input({type:'key',keyCode:66},display),/lost down response/)
 assert.deepEqual(actions,[0,1]);await backend.close()
})
test('Android checks automation cancellation after its backend queue drains', async t => {
  const f = androidFixture(directory(t))
  const mirror = new f.AndroidMirror({key:'android:a',connectionId:'a'})
  const display = await startPainted(mirror)
  const gate = Promise.withResolvers(), lease = new AbortController(), sent = []
  mirror.inputTail = gate.promise
  f.clients[0].controller.injectKeyCode = async value => { sent.push(value.action) }
  const queued = mirror.input({type:'key',keyCode:66}, display, lease.signal)
  lease.abort(Error('lease released'))
  gate.resolve()
  await assert.rejects(queued, /lease released/)
  assert.deepEqual(sent, [])
  await mirror.input({type:'key',keyCode:66}, display)
  assert.deepEqual(sent, [0, 1])
  await mirror.close()
})
test('cancelling before the Android queue dispatches a key leaves other owners able to write', async t => {
  const loadAutomation = require('./helpers/load-automation.cjs')
  const { executeInput, DeviceInputQueue } = loadAutomation('src/main/automation/input.ts')
  const { androidInput } = loadAutomation('src/main/automation/adapters/android.ts')
  const mirrorFixture = androidFixture(directory(t))
  const mirror = new mirrorFixture.AndroidMirror({ key: 'android:a', connectionId: 'a' })
  const display = await startPainted(mirror)
  const blocked = Promise.withResolvers(), entered = Promise.withResolvers()
  const abort = new AbortController(), queue = new DeviceInputQueue(), writes = []
  mirror.inputTail = blocked.promise
  mirrorFixture.clients[0].controller.injectKeyCode = async value => { writes.push(value.action) }
  const backend = androidInput((input, signal, onDispatch) => {
    entered.resolve()
    return mirror.input(input, display, signal, onDispatch)
  })
  const caller = { clientId: 'a', signal: abort.signal, deadline: Date.now() + 2000 }
  try {
    const key = queue.automatic('android:a', caller, ctx => executeInput({ type: 'key', key: 'home' }, undefined, backend, ctx))
    await entered.promise
    abort.abort()
    await assert.rejects(key, { code: 'CANCELLED', outcome: 'not-started' })
    blocked.resolve()
    await queue.gui('android:a', undefined, () => mirror.input({ type: 'key', keyCode: 66 }, display))
    assert.deepEqual(writes, [0, 1])
  } finally { blocked.resolve(); await mirror.close() }
})

test('automation geometry is rechecked inside Android input queue while release remains possible',async t=>{
 const f=androidFixture(directory(t)),mirror=new f.AndroidMirror({key:'android:a',connectionId:'a'})
 const expected=await startPainted(mirror),input={type:'touch',action:'down',x:.25,y:.5}
 await mirror.input(input,expected)
 let proceed;mirror.inputTail=new Promise(r=>proceed=r)
 const queued=mirror.input({...input,action:'move'},expected)
 mirror.width=2000;mirror.height=1000;proceed()
 await assert.rejects(queued,/geometry changed/)
 await assert.rejects(mirror.input({type:'scroll',x:.25,y:.5,dx:0,dy:1},expected),/geometry changed/)
 await mirror.input({...input,action:'up'},expected)
 assert.deepEqual(f.clients[0].calls.map(c=>c.action),[0,1]);assert.equal(f.clients[0].calls[1].videoWidth,2000)
 await mirror.close()
})
test('Android rejects a stale painted epoch even when dimensions are unchanged', async t => {
  const f = androidFixture(directory(t))
  const mirror = new f.AndroidMirror({ key: 'android:a', connectionId: 'a' })
  const expected = await startPainted(mirror)
  const touch = { type: 'touch', action: 'down', x: .25, y: .5 }
  await assert.rejects(mirror.input(touch, { width: 1000, height: 2000 }), /geometry changed/)
  await mirror.input(touch, expected)
  mirror.geometryEpoch++
  await assert.rejects(mirror.input(touch, expected), /geometry changed/)
  await assert.rejects(mirror.input({ type: 'scroll', x: .25, y: .5, dx: 0, dy: 1 }, expected), /geometry changed/)
  const newPaint = { ...expected, geometryEpoch: mirror.geometryEpoch }
  await assert.rejects(mirror.input(touch, newPaint), /geometry changed/)
  mirror.framePainted(newPaint.geometryEpoch)
  await assert.rejects(mirror.input({ ...touch, action: 'move' }, newPaint), /geometry changed during touch/)
  await mirror.input({ ...touch, action: 'up' }, expected)
  assert.deepEqual(f.clients[0].calls.map(call => call.action), [0, 1])
  await mirror.input(touch, newPaint)
  await mirror.input({ ...touch, action: 'move' }, newPaint)
  await mirror.input({ ...touch, action: 'up' }, newPaint)
  assert.deepEqual(f.clients[0].calls.map(call => call.action), [0, 1, 0, 2, 1])
  await mirror.close()
})
// Drive the actual video pump, window gate, frame IPC and both input queues.
// Only the phone, Electron window and the canvas pixels are simulated.
async function androidPresentation(t, startPainted = true, device = androidFixture(directory(t))) {
  const loadAutomation = require('./helpers/load-automation.cjs')
  // Keep the real typed target and pre-dispatch errors across the test bundles.
  const protocol = loadAutomation('src/common/automation/protocol.ts')
  const shared = { '../lib/devices/media': media, '../../common/automation/protocol': protocol }
  const { AutomationController } = loadAutomation('src/main/automation/controller.ts', shared)
  const { AutomationFrameSource } = loadAutomation('src/renderer/lib/AutomationFrameSource.ts')
  const { executeInput } = loadAutomation('src/main/automation/input.ts', shared)
  const { androidInput } = loadAutomation('src/main/automation/adapters/android.ts', {
    '../../lib/devices/androidTarget': device.android, '../../../common/automation/protocol': protocol,
  })
  let stream
  device.devices[0].video = new ReadableStream({ start(c) { stream = c } })
  const f = require('./helpers/native-mirror-window.cjs')({}, Date, undefined, device.android, media)
  t.after(async () => { stream.close(); await f.nativeMirrors.dispose() })
  const target = device.scan ? await device.scan() : { key: 'android:a', connectionId: 'a', platform: 'android', name: 'Phone' }
  const ctx = () => ({ clientId: 'test', deadline: Date.now() + 2000, signal: new AbortController().signal })
  const controller = new AutomationController({
    instanceId: 'test', ipc: { handle: (name, fn) => f.handlers.set(name, fn) },
    discover: async () => ({ targets: [target], errors: [] }),
    open: (target, gui) => f.nativeMirrors.start(target, gui),
    perform: (source, action, geometry, context, guard) =>
      executeInput(action, geometry, androidInput(f.nativeMirrors.inputBackend(source.target.key, geometry)), context, guard),
  })
  f.nativeMirrors.setAutomationHooks(controller.attach)
  const { sessionId } = await controller.start(target.key, ctx())
  const win = f.windows[0], contents = win.mirrorView.webContents
  await f.invoke('nativeMirrorOpen', win)
  const png = Buffer.from('89504e470d0a1a0a0000000d49484452000003e8000007d0', 'hex')
  const canvas = { width: 1000, height: 2000, toBlob: done => done(new Blob([png])) }
  const send = contents.send
  const frames = new AutomationFrameSource({
    on(name, callback) { contents.send = (channel, value) => channel === name ? callback(value) : send(channel, value) },
    automationFrameState: state => f.invoke('automationFrameState', win, state),
    automationFrameResult: (...args) => f.invoke('automationFrameResult', win, ...args),
  }, () => canvas)
  async function packet(data) {
    stream.enqueue(data)
    await new Promise(setImmediate)
  }
  const video = () => win.frames.filter(([name]) => name === 'nativeMirrorFrame').map(([, frame]) => frame)
  const ack = (sequence, painted) => f.invoke('nativeMirrorAck', win, sequence, painted)
  const configure = async version => {
    const data = config.slice()
    data[7] += version
    await packet({ type: 'configuration', data })
  }
  const keyframe = async () => {
    await packet({ type: 'data', data: key, keyframe: true })
    const current = video().at(-1)
    await ack(current.sequence)
    return current
  }
  const paint = async frame => {
    canvas.width = frame.width
    canvas.height = frame.height
    png.writeUInt32BE(canvas.width, 16)
    png.writeUInt32BE(canvas.height, 20)
    const display = { width: canvas.width, height: canvas.height, rotation: 0, geometryEpoch: frame.geometryEpoch }
    await ack(frame.sequence, true)
    frames.presented(display)
    return display
  }
  await configure(0)
  const first = await keyframe()
  const display = startPainted ? await paint(first) : undefined
  return {
    first, display, configure, keyframe, paint, video, ack, frames, packet, recorder: f.recorder,
    state: () => controller.sessions.get(sessionId).state,
    running: () => controller.sessions.wait(sessionId, 'running', ctx()),
    nativeState: () => f.nativeMirrors.list()[0].state,
    mirror: [...f.nativeMirrors.sessions.values()][0].backend,
    client: device.clients[0],
    capture: options => controller.capture(sessionId, options ?? {}, ctx()),
    input: (frame, action = { type: 'tap', x: 50, y: 100 }) => controller.input(sessionId, action, frame.frameId, ctx()),
    manual: (display, action = 'down', x = .1) => f.invoke('nativeMirrorInput', win, { type: 'touch', action, x, y: .5, display }),
  }
}

test('a revoked Android attachment rejects queued automation but preserves manual control on its live painted channel', async t => {
  const device = attachmentFixture(t, true)
  const f = await androidPresentation(t, true, device)
  const { frame } = await f.capture()
  const blocked = Promise.withResolvers()
  f.mirror.inputTail = blocked.promise
  const pending = f.input(frame, { type: 'key', key: 'home' })
  await new Promise(setImmediate)
  assert.equal(f.mirror.pendingInput, 1)
  device.state.failed = true
  await device.scan()
  blocked.resolve()
  const lost = { code: 'NOT_FOUND', outcome: 'not-started', retryable: false }
  await assert.rejects(pending, lost)
  await assert.rejects(f.input(frame), lost)
  assert.deepEqual(f.client.calls, [])
  await f.manual(f.display)
  await f.configure(1)
  await f.manual(f.display, 'up')
  await assert.rejects(f.manual(f.display), /painted frame/)
  const fresh = await f.paint(await f.keyframe())
  await f.manual(fresh)
  await f.manual(fresh, 'up')
  await assert.rejects(f.input((await f.capture()).frame), lost)
  assert.deepEqual(f.client.calls.map(c => c.action), [0, 1, 0, 1])
})

test('an Android disconnect retires queued manual input even if the painted geometry still matches', async t => {
  const device = attachmentFixture(t, true)
  const f = await androidPresentation(t, true, device)
  const blocked = Promise.withResolvers()
  f.mirror.inputTail = blocked.promise
  const pending = f.manual(f.display)
  await new Promise(setImmediate)
  assert.equal(f.mirror.pendingInput, 1)
  device.state.disconnect()
  await new Promise(setImmediate)
  blocked.resolve()
  await assert.rejects(pending, /geometry changed|painted frame/)
  await assert.rejects(f.manual(f.display), /painted frame/)
  assert.deepEqual(f.client.calls, [])
})

test('a late Android first draw cannot make the automation session ready after a configuration change', async t => {
  const f = await androidPresentation(t, false)
  await f.configure(1)
  await f.paint(f.first)
  await new Promise(setImmediate)
  assert.equal(f.nativeState(), 'starting')
  assert.equal(f.state(), 'starting')
  let ready = false
  const waiting = f.running().then(info => { ready = true; return info })
  await new Promise(setImmediate)
  assert.equal(ready, false)
  const next = await f.keyframe()
  assert.equal(f.state(), 'starting')
  await f.paint(next)
  assert.equal((await waiting).state, 'running')
  assert.equal(f.nativeState(), 'running')
  assert.equal((await f.capture()).frame.geometryEpoch, next.geometryEpoch)
})

test('a rejected Android move cannot record a swipe when the old press is released', async t => {
  const f = await androidPresentation(t)
  f.recorder.start('android:a')
  await f.manual(f.display)
  await f.configure(1)
  await assert.rejects(f.manual(f.display, 'move', .9), /painted frame|geometry changed/)
  await f.manual(f.display, 'up', .9)
  const recorded = f.recorder.finish()
  assert.deepEqual(f.client.calls.map(c => [c.action, c.pointerX]), [[0, 100], [1, 100]])
  assert.equal(recorded.script.steps.length, 0)
  assert.equal(recorded.skipped, 1)
})

test('Android script recording releases at the last confirmed move when the queue is full', async t => {
  const f = await androidPresentation(t)
  f.recorder.start('android:a')
  await f.manual(f.display)
  const blocked = Promise.withResolvers()
  f.mirror.inputTail = blocked.promise
  const moves = Array.from({ length: 64 }, () => f.manual(f.display, 'move', .4))
  const rejected = assert.rejects(f.manual(f.display, 'move', .9), { code: 'BUSY' })
  const release = f.manual(f.display, 'up', .9)
  try { await rejected } finally { blocked.resolve() }
  await Promise.all([...moves, release])
  const { script } = f.recorder.finish()
  assert.deepEqual(f.client.calls.slice(-2).map(c => [c.action, c.pointerX]), [[2, 400], [1, 400]])
  assert.equal(script.steps.length, 1)
  assert.equal(script.steps[0].action, 'swipe')
  assert.equal(script.steps[0].toX, .4)
})

test('Android keeps the in-band SPS dimensions until a new explicit configuration', async t => {
  const f = await androidPresentation(t)
  const headers = Buffer.from('000000016764001facd9405005bb011000000300100000030320f18319600000000168ebecb22c', 'hex')
  await f.packet({ type: 'data', data: Buffer.concat([headers, key]), keyframe: true })
  const changed = f.video().at(-1)
  assert.deepEqual([changed.width, changed.height], [1280, 720])
  f.frames.reset()
  const display = await f.paint(changed)
  assert.equal(f.state(), 'running')
  await f.packet({ type: 'data', data: delta })
  const next = f.video().at(-1)
  assert.deepEqual([next.width, next.height, next.geometryEpoch], [1280, 720, changed.geometryEpoch])
  await f.manual(display)
  await f.manual(display, 'up')
  await f.input((await f.capture()).frame, { type: 'tap', x: 640, y: 360 })
  assert.deepEqual(f.client.calls.map(c => [c.pointerX, c.pointerY]), [[128, 360], [128, 360], [640, 360], [640, 360]])
  await f.configure(1)
  const restored = await f.keyframe()
  assert.deepEqual([restored.width, restored.height], [1000, 2000])
})

for (const padding of [false, true]) test('Android ignores Annex B ' + (padding ? 'padding' : 'prefix changes') +
  ' in both inline and explicit parameter sets', async t => {
  const f = await androidPresentation(t)
  const headers = padding
    ? Buffer.concat([config.subarray(0, ppsStart), Buffer.alloc(3), config.subarray(ppsStart), Buffer.alloc(2)])
    : Buffer.concat([config.subarray(1, ppsStart), config.subarray(ppsStart + 1)])
  await f.packet({ type: 'data', data: Buffer.concat([headers, key]), keyframe: true })
  const repeated = f.video().at(-1)
  assert.equal(repeated.geometryEpoch, f.display.geometryEpoch)
  assert.equal(repeated.reset, false)
  await f.ack(repeated.sequence)
  await f.packet({ type: 'configuration', data: headers })
  const after = await f.keyframe()
  assert.equal(after.geometryEpoch, f.display.geometryEpoch)
  assert.equal(after.reset, false)
  await f.manual(f.display)
  await f.manual(f.display, 'up')
})

for (const [name, index] of [['SPS', 7], ['PPS', config.length - 1]]) test('inline Android ' + name + ' changes retire the painted frame until the next keyframe is drawn', async t => {
  const f = await androidPresentation(t)
  const { frame } = await f.capture()
  const headers = config.slice()
  headers[index]++
  const inline = { type: 'data', data: Buffer.concat([name === 'SPS' ? headers : headers.subarray(ppsStart), delta]), keyframe: false }
  await f.packet(inline)
  assert.equal(f.video().length, 1)
  await assert.rejects(f.input(frame), { code: 'UNAVAILABLE', outcome: 'not-started' })
  await assert.rejects(f.manual(f.display), /painted frame/)
  const next = await f.keyframe()
  assert.equal(next.reset, true)
  assert.equal('h264' in next, false)
  assert.deepEqual([...next.configuration], [...headers])
  assert.notEqual(next.geometryEpoch, f.display.geometryEpoch)
  await assert.rejects(f.manual(f.display), /painted frame/)
  assert.deepEqual(f.client.calls, [])
  const fresh = await f.paint(next)
  await f.packet(inline)
  assert.equal(f.video().at(-1).reset, false)
  assert.equal(f.video().at(-1).geometryEpoch, fresh.geometryEpoch)
  await f.manual(fresh)
  await f.manual(fresh, 'up')
  await f.input((await f.capture()).frame)
  assert.deepEqual(f.client.calls.map(c => c.action), [0, 1, 0, 1])
})

for (const repaint of [false, true]) test('an Android renderer reset retires a queued manual press ' + (repaint ? 'after a same-epoch repaint' : 'while waiting for a frame'), async t => {
  const f = await androidPresentation(t)
  const blocked = Promise.withResolvers()
  f.mirror.inputTail = blocked.promise
  const press = f.manual(f.display)
  await new Promise(setImmediate)
  assert.equal(f.mirror.pendingInput, 1)
  f.frames.reset()
  await new Promise(setImmediate)
  assert.equal(f.state(), 'starting')
  const next = await f.keyframe()
  assert.equal(next.geometryEpoch, f.display.geometryEpoch)
  if (repaint) await f.paint(next)
  blocked.resolve()
  await assert.rejects(press, /presentation changed|painted frame/)
  assert.deepEqual(f.client.calls, [])
  if (!repaint) {
    await assert.rejects(f.manual(f.display), /presentation changed|painted frame/)
    await f.paint(next)
  }
  await f.manual(f.display)
  f.frames.reset()
  await f.manual(f.display, 'up')
  assert.deepEqual(f.client.calls.map(c => c.action), [0, 1])
})

test('a same-size Android configuration invalidates both input paths before a keyframe reaches the canvas', async t => {
  const f = await androidPresentation(t)
  const { frame } = await f.capture()
  await f.configure(1)
  assert.equal(f.video().length, 1)
  for (const action of [undefined, { type: 'swipe', x: 1, y: 1, toX: 2, toY: 2, durationMs: 25 },
    { type: 'scroll', x: 1, y: 1, dx: 0, dy: 1 }, { type: 'key', key: 'home' }, { type: 'text', text: 'test' }])
    await assert.rejects(f.input(frame, action), { code: 'UNAVAILABLE', outcome: 'not-started' })
  await assert.rejects(f.manual(f.display), /geometry changed|painted frame/)
  assert.deepEqual(f.client.calls, [])
  const next = await f.keyframe()
  assert.notEqual(next.geometryEpoch, f.display.geometryEpoch)
  await f.ack(1, true) // A late draw from the retired decoder is not the new paint.
  await assert.rejects(f.input(frame), { code: 'UNAVAILABLE', outcome: 'not-started' })
  await assert.rejects(f.manual({ ...f.display, geometryEpoch: next.geometryEpoch }), /geometry changed|painted frame/)
  assert.deepEqual(f.client.calls, [])
  const fresh = await f.paint(next)
  await assert.rejects(f.input(frame), { code: 'INVALID_ARGUMENT' })
  await f.manual(fresh)
  await f.manual(fresh, 'up')
  const captured = await f.capture()
  assert.equal(captured.frame.geometryEpoch, next.geometryEpoch)
  const result = await f.input(captured.frame)
  assert.ok(result.observationToken)
  assert.deepEqual(f.client.calls.map(c => c.action), [0, 1, 0, 1])
  await f.input(captured.frame, { type: 'key', key: 'home' })
  assert.deepEqual(f.client.calls.slice(-2).map(c => c.keyCode), [3, 3])
  await f.input(captured.frame, { type: 'text', text: 'ok' })
  assert.equal(f.client.calls.at(-1).content, 'ok')
})

for (const mode of ['manual', 'automation']) test('Android rechecks a queued ' + mode + ' press at dispatch and permits recovery', async t => {
  const f = await androidPresentation(t)
  const { frame } = await f.capture()
  const blocked = Promise.withResolvers()
  f.mirror.inputTail = blocked.promise
  const pending = mode === 'manual' ? f.manual(f.display) : f.input(frame)
  await new Promise(setImmediate)
  assert.equal(f.mirror.pendingInput, 1)
  await f.configure(1)
  const display = await f.paint(await f.keyframe())
  blocked.resolve()
  await assert.rejects(pending, mode === 'manual' ? /geometry changed|painted frame/ : { code: 'UNAVAILABLE', outcome: 'not-started' })
  assert.deepEqual(f.client.calls, [])
  await f.manual(display)
  await f.configure(2)
  await f.manual(display, 'up')
  assert.deepEqual(f.client.calls.map(c => c.action), [0, 1])
})

test('an Android decoder reset still drains the queued release for a dispatched manual press', async t => {
  const f = await androidPresentation(t)
  await f.manual(f.display)
  const blocked = Promise.withResolvers()
  f.mirror.inputTail = blocked.promise
  const move = assert.rejects(f.manual(f.display, 'move'), /geometry changed/)
  const up = f.manual(f.display, 'up')
  await new Promise(setImmediate)
  assert.equal(f.mirror.pendingInput, 1)
  await f.configure(1)
  const next = await f.keyframe()
  f.frames.reset()
  const fresh = await f.paint(next)
  blocked.resolve()
  await Promise.all([move, up])
  assert.deepEqual(f.client.calls.map(c => c.action), [0, 1])
  await f.manual(fresh)
  await f.manual(fresh, 'up')
  assert.deepEqual(f.client.calls.map(c => c.action), [0, 1, 0, 1])
})

for (const repaint of [false, true]) test('Android retires an automated swipe after a decoder reset ' +
  (repaint ? 'even after a same-epoch redraw' : 'while waiting for a redraw'), async t => {
  const f = await androidPresentation(t)
  const { frame } = await f.capture()
  const next = await f.keyframe()
  assert.equal(next.geometryEpoch, f.display.geometryEpoch)
  f.client.controller.injectTouch = async value => {
    f.client.calls.push(value)
    if (value.action === 0) {
      f.frames.reset()
      if (repaint) await f.paint(next)
    }
    if (value.action === 1 && !repaint) await f.paint(next)
  }
  const swipe = { type: 'swipe', x: 50, y: 100, toX: 150, toY: 200, durationMs: 32 }
  await assert.rejects(f.input(frame, swipe), { outcome: 'unknown', retryable: false })
  assert.deepEqual(f.client.calls.map(c => [c.action, c.pointerX, c.pointerY]), [[0, 50, 100], [1, 50, 100]])
  assert.equal(f.state(), 'running')
  await f.input((await f.capture()).frame)
  assert.deepEqual(f.client.calls.map(c => c.action), [0, 1, 0, 1])
})

test('a dispatched Android tap releases across epochs and establishes its barrier on the recovered canvas', async t => {
  const f = await androidPresentation(t)
  const { frame } = await f.capture()
  const released = Promise.withResolvers()
  f.client.controller.injectTouch = async value => {
    f.client.calls.push(value)
    if (value.action === 0) await f.configure(1)
    else released.resolve()
  }
  const tap = f.input(frame)
  await Promise.race([released.promise, tap])
  assert.deepEqual(f.client.calls.map(c => c.action), [0, 1])
  const next = await f.keyframe()
  f.frames.reset()
  const display = await f.paint(next)
  const { observationToken } = await tap
  f.frames.presented(display)
  const after = await f.capture({ afterAction: observationToken })
  assert.equal(after.frame.geometryEpoch, next.geometryEpoch)
  assert.deepEqual(f.client.calls.map(c => c.action), [0, 1])
})

test('Android overview reuses active mirror transport and temporary reads release USB', async t => {
  const f = androidFixture(directory(t))
  const [target] = await f.discoverAndroid()
  const mirror = new f.AndroidMirror(target)
  await mirror.start(() => {}, () => {})
  assert.equal((await f.getAndroidOverview(target)).name, target.connectionId)
  assert.equal(f.devices[0].connects, 1)
  assert.equal(f.devices[0].closes, 0, 'overview must not close video transport')
  await mirror.close()
  assert.equal((await f.getAndroidOverview(target)).name, target.connectionId)
  assert.equal(f.devices[0].connects, 2)
  assert.equal(f.devices[0].closes, 2, 'standalone read must release its connection')
})
test('closing a mirror waiting for USB authorization releases only its own claim', async t => {
  for (const shared of [false, true]) {
    const f = androidFixture(directory(t))
    const [target] = await f.discoverAndroid()
    const device = f.devices[0]
    const authorization = Promise.withResolvers()
    const started = Promise.withResolvers()
    device.authorize = () => { started.resolve(); return authorization.promise }
    device.raw.close = async () => {
      device.closes++
      authorization.reject(new Error('USB closed'))
    }
    const mirror = new f.AndroidMirror(target)
    const failed = assert.rejects(mirror.start(() => {}, () => {}))
    await Promise.race([started.promise, failed.then(() => {
      throw new Error('Mirror failed before authorization')
    })])
    const workspace = shared ? f.acquireAndroidAdb(target.key) : undefined
    await mirror.close()
    await failed
    assert.equal(device.closes, shared ? 0 : 1)
    if (workspace) {
      authorization.resolve()
      const lease = await workspace
      assert.equal(lease.adb.serial, target.connectionId)
      await lease.release()
    }
    assert.equal(device.closes, 1)
  }
})
test('cancelled Tango mirror startup closes only its sockets and permits a fresh start on shared ADB', { timeout: 8000 }, async t => {
  const { Adb } = await import('@yume-chan/adb')
  const scrcpy = await import('@yume-chan/adb-scrcpy')
  const { MaybeConsumable } = await import('@yume-chan/stream-extra')
  for (const phase of ['upload', 'upload-timeout', 'process-open', 'forward-open', 'metadata']) {
    const entered = Promise.withResolvers(), late = Promise.withResolvers()
    const openSockets = new Set(), serverPaths = [], removed = [], namespaces = new Set()
    let retry = false, video = true, transportCloses = 0
    const transport = {
      serial: 'a', clientFeatures: [], banner: { features: [] }, maxPayloadSize: 65536,
      disconnected: new Promise(() => {}),
      async close() { transportCloses++ },
      async connect(service) {
        let read
        const closed = Promise.withResolvers()
        const socket = {
          service, closed: closed.promise,
          readable: new ReadableStream({ start(controller) { read = controller } }),
          writable: new MaybeConsumable.WritableStream({ write(bytes) {
            if (service === 'sync:' && Buffer.from(bytes).includes('DONE')) {
              if (!retry && phase.startsWith('upload')) entered.resolve()
              else read.enqueue(Buffer.from('OKAY\0\0\0\0'))
            }
          } }),
          close() {
            if (openSockets.delete(socket)) {
              try { read.close() } catch { /* Already cancelled by sync.dispose(). */ }
              closed.resolve()
            }
          },
        }
        openSockets.add(socket)
        if (service.startsWith('exec:rm -f ')) {
          removed.push(service.slice('exec:rm -f '.length))
          socket.close()
        } else if (service.startsWith('exec:CLASSPATH=')) {
          serverPaths.push(service.match(/CLASSPATH=(\S+)/)[1])
          video = true
          if (!retry && phase === 'process-open') { entered.resolve(); await late.promise }
        } else if (service.startsWith('localabstract:scrcpy_')) {
          namespaces.add(service)
          if (video) {
            video = false
            if (!retry && phase === 'forward-open') { entered.resolve(); await late.promise }
            read.enqueue(Buffer.from([0]))
            if (retry) {
              const metadata = Buffer.alloc(76)
              metadata.write('test'); metadata.write('h264', 64)
              metadata.writeUInt32BE(640, 68); metadata.writeUInt32BE(480, 72)
              read.enqueue(metadata)
            }
          } else if (!retry && phase === 'metadata') entered.resolve()
        }
        return socket
      },
    }
    const uploadTimeout = phase === 'upload-timeout' ? new AbortController() : undefined
    const signals = {
      any: AbortSignal.any.bind(AbortSignal),
      timeout: ms => !retry && uploadTimeout && ms === 30000 ? uploadTimeout.signal : AbortSignal.timeout(ms),
    }
    const f = androidFixture(directory(t), undefined, undefined, { AbortSignal: signals }, {
      '@yume-chan/adb': { Adb, AdbDaemonTransport: { authenticate: async () => transport } },
      '@yume-chan/adb-scrcpy': scrcpy,
    })
    const [target] = await f.discoverAndroid()
    const workspace = await f.acquireAndroidAdb(target.key)
    const shell = await workspace.adb.createSocket('shell:')
    const mirror = new f.AndroidMirror(target)
    const stopped = assert.rejects(mirror.start(() => {}, () => {}),
      uploadTimeout ? error => uploadTimeout.signal.aborted && error === uploadTimeout.signal.reason : /closed/)
    await Promise.race([
      entered.promise,
      stopped.then(() => assert.fail('Mirror startup ended before ' + phase)),
    ])
    // Let Tango construct its client for the metadata phase.
    await new Promise(setImmediate)
    if (uploadTimeout) uploadTimeout.abort(new DOMException('Upload timeout', 'TimeoutError'))
    else await mirror.close()
    await stopped
    assert.equal(removed.length, 1)
    assert.match(removed[0], /^\/data\/local\/tmp\/scrcpy-plus-server-[0-9a-f]+\.jar$/)
    retry = true
    const next = new f.AndroidMirror(target)
    await next.start(() => {}, () => {})
    // Previous opens can still receive an ADB reply after the retry is live.
    late.resolve()
    await new Promise(setImmediate)
    assert.notEqual(removed[0], serverPaths.at(-1))
    if (phase === 'forward-open' || phase === 'metadata') assert.equal(namespaces.size, 2)
    assert.equal(openSockets.size, 4, phase) // Workspace, new process, video and control.
    await next.close()
    assert.deepEqual([...openSockets], [shell])
    assert.equal(transportCloses, 0)
    await shell.close()
    await workspace.release()
    assert.equal(transportCloses, 1)
  }
})
test('a late native USB open cannot close a replacement connection after timeout', async t => {
  const f = androidFixture(directory(t), undefined, undefined, {
    setTimeout(fn, ms) { return setTimeout(fn, ms === 30000 ? 20 : ms) },
  })
  const [target] = await f.discoverAndroid()
  const device = f.devices[0], gate = Promise.withResolvers()
  const connect = device.connect.bind(device)
  device.connect = async () => {
    const connection = await connect()
    if (device.connects === 1) await gate.promise
    return connection
  }
  await assert.rejects(f.acquireAndroidAdb(target.key), /timed out/)
  const replacement = f.acquireAndroidAdb(target.key)
  await new Promise(setImmediate)
  assert.equal(device.connects, 1)
  gate.resolve()
  const lease = await replacement
  assert.equal(device.connects, 2)
  assert.equal(device.closes, 1)
  await lease.release()
  assert.equal(device.closes, 2)
})
test('overview waits for a stopping mirror to release its USB interface', async t => {
  const f = androidFixture(directory(t)), [target] = await f.discoverAndroid()
  let release, closing = false
  const gate = new Promise(resolve => { release = resolve })
  f.devices[0].raw.close = async () => { closing = true; f.devices[0].closes++; await gate }
  const mirror = new f.AndroidMirror(target)
  await mirror.start(() => {}, () => {})
  const stopped = mirror.close()
  while (!closing) await new Promise(setImmediate)
  const overview = f.getAndroidOverview(target)
  await new Promise(setImmediate)
  try { assert.equal(f.devices[0].connects, 1, 'must retain USB ownership through teardown') }
  finally { release(); await stopped; await overview }
  assert.equal(f.devices[0].connects, 2)
})

test('temporary overview cleanup failure is retried before another read or mirror claims USB', async t => {
  for (const next of ['overview', 'mirror']) {
    const f = androidFixture(directory(t)), [target] = await f.discoverAndroid()
    let held = false, failed = false, opens = 0, closes = 0
    f.devices[0].raw.open = async () => { assert.equal(held, false, 'previous native owner must drain'); held = true; opens++ }
    f.devices[0].raw.close = async () => { closes++; if (!failed) { failed = true; throw Error('cleanup failed') }; held = false }
    await assert.rejects(f.getAndroidOverview(target), /cleanup failed/)
    assert.equal(held, true)
    if (next === 'overview') await f.getAndroidOverview(target)
    else {
      const mirror = new f.AndroidMirror(target)
      await mirror.start(() => {}, () => {})
      await mirror.close()
    }
    assert.equal(opens, 2); assert.equal(closes, 3); assert.equal(held, false)
  }
})

test('successful iOS discovery reconciles reconnectable windows instead of stopping them',async()=>{
  const calls=[]
  const {getDevices}=load('src/main/lib/devices/index.ts',{
    electron:{app:{}},'share/main/lib/util':{},'../hdc':harmonyDiscovery(),
    './android':{discoverAndroid:async()=>({targets:[]})},'./ios-usbmux':{discoverIos:async()=>[]},
    '../../window/nativeMirror':{nativeMirrors:{list:()=>[{id:'ios-window',deviceKey:'ios:01234567',platform:'ios'}],reconcileIos:async targets=>calls.push(['reconcile',targets]),stop:async()=>calls.push(['stop'])}},
    '../../window/screencast':{listSessions:()=>[]}
  })
  await getDevices();assert.deepEqual(calls.map(c=>c[0]),['reconcile'])
})

test('overview IPC routes a USB iPhone to its metadata reader without invoking HDC',async()=>{
 const handlers=new Map(),calls=[]
 const phone={key:'ios:01234567',connectionId:'01234567',platform:'ios',transport:'usb',state:'ready'}
 const api=load('src/main/lib/devices/index.ts',{
   electron:{app:{on(){}}},'share/main/lib/util':{handleEvent:(name,fn)=>handlers.set(name,fn)},
   '../hdc':{...harmonyDiscovery(),deviceEvents:new (require('node:events').EventEmitter)(),getHarmonyOverview:async()=>{throw Error('must not use HDC')}},
   './android':{discoverAndroid:async()=>({targets:[]})},'./ios-usbmux':{discoverIos:async()=>[phone],getIosOverview:async target=>{calls.push(target);return {osVersion:'iOS fixture'}}},
   '../../window/nativeMirror':{nativeMirrors:{list:()=>[],reconcileIos:async()=>{}}},
   '../../window/screencast':{listSessions:()=>[]}
 })
 api.init();await api.getDevices();assert.equal((await handlers.get('getDeviceOverview')(phone.key)).osVersion,'iOS fixture')
 assert.equal(calls[0].key,phone.key)
 await assert.rejects(handlers.get('getDeviceOverview')('ios:airplay-receiver'),/unavailable/)
})


test('Android prefers the exact local ADB device before opening any USB handle', async t => {
  let selected
  const f = androidFixture(directory(t), fs.promises, async serial => {
    assert.equal(f.devices[0].connects, 0)
    assert.equal(f.devices[0].closes, 0)
    selected = serial
    return { serial, close: async () => {} }
  })
  const [target] = await f.discoverAndroid()
  assert.equal((await f.getAndroidOverview(target)).name, 'a')
  assert.equal(selected, 'a')
  assert.equal(f.authentications.length, 0)
  assert.equal(f.devices[0].connects, 0)
})
test('Android tries local ADB once and propagates subsequent native USB failure', async t => {
  let calls = 0
  const f = androidFixture(directory(t), fs.promises, async () => { calls++; throw Error('ECONNREFUSED') })
  f.devices[0].connect = async () => { throw Error('disconnected') }
  const [target] = await f.discoverAndroid()
  await assert.rejects(f.getAndroidOverview(target), /disconnected/)
  assert.equal(calls, 1)
})

test('APK uploads are streamed and installed in drop order, with cleanup and recovery after failure', async t => {
  const root = directory(t), f = androidFixture(root)
  const mirror = new f.AndroidMirror({ key: 'android:a', connectionId: 'a' })
  await mirror.start(() => {}, () => {})
  t.after(() => mirror.close())
  const pushed = [], commands = [], removed = []
  let disposed = 0
  Object.assign(mirror.lease.adb, {
    sync: async () => ({
      async write({ filename, file }) {
        assert.match(filename, /^\/data\/local\/tmp\/scrcpy-plus-[\da-f-]+\.apk$/)
        const chunks = []
        for await (const chunk of file) chunks.push(chunk)
        pushed.push({ filename, data: Buffer.concat(chunks) })
      },
      async dispose() { disposed++ },
    }),
    subprocess: { noneProtocol: { async spawn(command) {
      const user = packageUserOutput(command)
      if (user) return user
      const args = command.split(' ')
      if (args[0] === 'rm') removed.push(args.at(-1))
      else commands.push(args)
      const output = args[0] === 'rm' ? '' : commands.length === 1 ? 'Failure [INSTALL_FAILED_INVALID_APK]' : 'Success\r\n'
      return { output: new ReadableStream({ start(c) { c.enqueue(Buffer.from(output)); c.close() } }),
        exited: Promise.resolve(), kill() {} }
    } } },
  })
  const bad = path.join(root, 'bad.apk'), good = path.join(root, 'update & space.APK')
  fs.writeFileSync(bad, 'bad'); fs.writeFileSync(good, Buffer.alloc(512 * 1024, 0xab))
  const results = await Promise.allSettled([mirror.installApk(bad), mirror.installApk(good)])
  assert.equal(results[0].status, 'rejected')
  assert.match(results[0].reason.message, /INSTALL_FAILED_INVALID_APK/)
  assert.equal(results[1].status, 'fulfilled')
  assert.equal(pushed.length, 2)
  assert.notEqual(pushed[0].filename, pushed[1].filename)
  for (const [index, local] of [bad, good].entries()) {
    assert.deepEqual(pushed[index].data, fs.readFileSync(local))
    assert.deepEqual(commands[index], ['pm', 'install', '--user', '12', '-r', pushed[index].filename])
  }
  assert.deepEqual(removed, pushed.map(push => push.filename))
  assert.equal(disposed, 2)
  assert.equal(mirror.canInstallApks, true)
  let checked = false
  await assert.rejects(mirror.installApk(good, '12', () => {
    checked = true
    assert.equal(pushed.length, 3)
    assert.equal(commands.length, 2)
    throw Error('Mirror replaced before install')
  }), /Mirror replaced before install/)
  assert.equal(checked, true)
  assert.equal(removed[2], pushed[2].filename)
  for (const invalid of ['relative.apk', path.join(root, 'server'), path.join(root, 'missing.apk')]) {
    await assert.rejects(mirror.installApk(invalid))
  }
  assert.equal(commands.length, 2)
  await mirror.close()
  assert.equal(mirror.canInstallApks, false)
})

test('project APK guards recheck queued and uploading attachments before writing', async t => {
  const file = path.join(directory(t), 'check.apk')
  fs.writeFileSync(file, require('./fixtures/deployment-apk.cjs').createApk('org.example.check', '1'))
  for (const phase of ['queued', 'cancelled', 'opening', 'uploaded']) {
    const f = attachmentFixture(t)
    const lease = await f.acquireAndroidAdb(await f.scan())
    t.after(() => lease.release())
    const waiting = Promise.withResolvers(), release = Promise.withResolvers()
    let cancelled = false, uploads = 0, installs = 0
    const replace = () => { f.state.local = [{ ...f.local, transportId: 89n }] }
    lease.adb.sync = async () => {
      if (phase === 'opening') cancelled = true
      return {
        async write({ file }) {
          uploads++
          for await (const chunk of file) assert.ok(chunk.length)
          if (phase === 'uploaded') replace()
          else { waiting.resolve(); await release.promise }
        },
        async dispose() {},
      }
    }
    lease.adb.subprocess = { noneProtocol: { async spawn(command) {
      const user = packageUserOutput(command, '12')
      if (user) return user
      if (command.startsWith('pm install')) installs++
      return { output: new ReadableStream({ start(c) { c.enqueue(Buffer.from('Success')); c.close() } }),
        exited: Promise.resolve(), kill() {} }
    } } }
    const queued = phase === 'queued' || phase === 'cancelled'
    const earlier = queued && lease.installApk(file)
    if (queued) await waiting.promise
    const guard = () => { if (cancelled) throw Error('cancelled'); lease.assertCurrent() }
    const work = lease.installApk(file, guard, undefined, '12', guard)
    if (phase === 'queued') replace()
    if (phase === 'cancelled') cancelled = true
    release.resolve()
    await earlier
    await assert.rejects(work, ['cancelled', 'opening'].includes(phase) ? /cancelled/ : f.AndroidConnectionChanged)
    assert.equal(uploads, phase === 'opening' ? 0 : 1)
    assert.equal(installs, queued ? 1 : 0)
  }
})

test('cancelled APK phases release the install queue and close only their own channels', async t => {
  const root = directory(t), f = androidFixture(root)
  const lease = await f.acquireAndroidAdb('android:a')
  t.after(() => lease.release())
  const file = path.join(root, 'package.apk')
  fs.writeFileSync(file, 'fixture')
  for (const phase of ['upload', 'installer']) {
    const abort = new AbortController()
    let begin, installs = 0, disposed = 0, cleaned = 0, killed = 0
    const started = new Promise(resolve => { begin = resolve })
    Object.assign(lease.adb, {
      sync: async () => ({
        async write() { if (phase === 'upload' && !abort.signal.aborted) { begin(); await new Promise(() => {}) } },
        async dispose() { disposed++ },
      }),
      subprocess: { noneProtocol: { async spawn(command) {
        const user = packageUserOutput(command)
        if (user) return user
        const remove = command.startsWith('rm -f ')
        if (remove) cleaned++
        const stall = !remove && phase === 'installer' && !abort.signal.aborted
        return {
          output: new ReadableStream({ start(c) {
            if (stall) begin()
            else { c.enqueue(Buffer.from(remove ? '' : 'Success')); c.close() }
          } }),
          exited: Promise.resolve(), kill() { killed++ },
        }
      } } },
    })
    const operation = lease.installApk(file, () => { installs++ }, abort.signal)
    await started
    const queuedAbort = new AbortController()
    const queued = lease.installApk(file, () => { throw Error('queued operation ran') }, queuedAbort.signal)
    queuedAbort.abort(Error('queue cancelled'))
    await assert.rejects(queued, /queue cancelled/)
    abort.abort(Error('cancelled'))
    await assert.rejects(operation, /cancelled/)
    await lease.installApk(file, () => { installs++ })
    assert.equal(installs, phase === 'upload' ? 1 : 2)
    assert.equal(disposed, 2)
    assert.equal(cleaned, 2)
    assert.equal(killed, installs + cleaned)
    assert.equal(f.devices[0].closes, 0)
  }
})

test('desktop drop through Android IPC never installs the next APK for a replacement user', async t => {
  const root = directory(t), android = androidFixture(root)
  const lease = await android.acquireAndroidAdb('android:a')
  t.after(() => lease.release())
  let user = '12'
  const sent = [], changed = [], notices = []
  lease.adb.sync = async () => ({
    async write({ file }) { for await (const chunk of file) assert.ok(chunk.length) }, async dispose() {},
  })
  lease.adb.subprocess = { noneProtocol: { async spawn(command) {
    const result = packageUserOutput(command, user)
    if (result) return result
    if (command.startsWith('pm install')) sent.push(command.split(' ')[3])
    if (command.startsWith('rm -f')) user = '24'
    return { output: new ReadableStream({ start(c) { c.enqueue(Buffer.from('Success')); c.close() } }),
      exited: Promise.resolve(), kill() {} }
  } } }
  const handlers = {}
  const sender = Object.assign(new (require('node:events').EventEmitter)(), { mainFrame: { url: 'http://localhost:8080/' } })
  load('src/main/lib/devices/androidTools.ts', {
    electron: { ipcMain: { handle: (name, fn) => handlers[name] = fn } },
    'share/common/util': { isDev: () => true }, 'share/main/lib/util': {},
    'share/main/lib/window': { sendAll: (...args) => changed.push(args) },
    './android': android, './androidApps': {}, './androidInspection': {}, './androidWebviews': {}, './androidStreams': {},
    '../../window/nativeMirror': {}, './androidPerformance': {}, './androidLaunch': {}, './androidFrameProbe': {},
    './androidLab': { AndroidLab: class {} },
  }).initAndroidTools(sender)
  const invoke = name => (...args) => handlers['android:' + name]({ sender, senderFrame: sender.mainFrame }, ...args)
  const main = {
    beginAndroidInstall: invoke('beginInstall'), endAndroidInstall: invoke('endInstall'),
    installBundle: invoke('installBundle'),
  }
  const util = load('src/renderer/lib/util.ts', {
    'common/util': { t: key => key }, 'share/renderer/lib/util': { notify: key => notices.push(key) },
  }, { main, preload: { getPathForFile: file => file.path } })
  const items = ['one.apk', 'two.apk', 'three.apk'].map(name => {
    const file = path.join(root, name)
    fs.writeFileSync(file, 'test')
    return { path: file }
  })
  await assert.rejects(main.installBundle('android:a', items[0].path), /scope/)
  for (const scope of [{ platform: 'android', connectionGeneration: 1 },
    { platform: 'android', androidUserId: '12' },
    { platform: 'harmony', connectionGeneration: 1, androidUserId: '12' }]) {
    assert.throws(() => invoke('stopBundle')('android:a', 'org.example', scope), /scope/)
  }
  assert.equal(await util.installDroppedBundles('android:a', items), true)
  assert.deepEqual(sent, ['12'])
  assert.deepEqual(changed, [['applicationListChanged', 'android:a']])
  assert.deepEqual(notices, ['bundleInstalling', 'bundleInstalled', 'bundleInstalling', 'apkUserChanged'])
})

test('a last-lease close error preserves both a confirmed APK result and a user-change interruption', async t => {
  const root = directory(t), file = path.join(root, 'sample.apk')
  fs.writeFileSync(file, 'fixture')
  const warnings = [], installs = []
  let closes = 0
  const android = androidFixture(root, fs.promises, async () => ({
    async close() { if (++closes % 2 === 1) throw Error('cleanup failed') },
    async sync() { return { async write({ file }) { for await (const chunk of file) assert.ok(chunk.length) }, async dispose() {} } },
    subprocess: { noneProtocol: { async spawn(command) {
      const result = packageUserOutput(command, '12')
      if (result) return result
      if (command.startsWith('pm install')) installs.push(command)
      return { output: new ReadableStream({ start(c) { c.enqueue(Buffer.from('Success')); c.close() } }),
        exited: Promise.resolve(), kill() {} }
    } } },
  }), { console: { warn: (...args) => warnings.push(args) } })
  await android.installAndroidApk('android:a', file, undefined, undefined, '12')
  await assert.rejects(android.installAndroidApk('android:a', file, undefined, undefined, '24'), android.AndroidUserChanged)
  assert.equal(installs.length, 1)
  assert.equal(closes, 3)
  assert.equal(warnings.length, 2)
})

test('switching Android users during APK upload cancels dispatch and removes the staged APK', async t => {
  const root = directory(t), f = androidFixture(root)
  const lease = await f.acquireAndroidAdb('android:a')
  t.after(() => lease.release())
  const file = path.join(root, 'switch.apk')
  fs.writeFileSync(file, 'fixture')
  let activeUser = '12'
  const commands = []
  Object.assign(lease.adb, {
    sync: async () => ({ async write() { activeUser = '24' }, async dispose() {} }),
    subprocess: { noneProtocol: { async spawn(command) {
      const user = packageUserOutput(command, activeUser)
      if (user) return user
      commands.push(command)
      return { output: new ReadableStream({ start(c) { c.close() } }), exited: Promise.resolve(), kill() {} }
    } } },
  })
  await assert.rejects(lease.installApk(file), /Android user changed/)
  assert.equal(commands.length, 1)
  assert.match(commands[0], /^rm -f \/data\/local\/tmp\/.+\.apk$/)
})

test('closing the sole mirror waits for dropped APK cleanup before releasing ADB', async t => {
  const root = directory(t), f = androidFixture(root)
  const mirror = new f.AndroidMirror({ key: 'android:a', connectionId: 'a' })
  await mirror.start(() => {}, () => {})
  const cleanup = Promise.withResolvers(), uploaded = Promise.withResolvers()
  let removed = false
  Object.assign(mirror.lease.adb, {
    sync: async () => ({
      write() { uploaded.resolve(); return new Promise(() => {}) },
      dispose() { return cleanup.promise },
    }),
    subprocess: { noneProtocol: { async spawn(command) {
      const user = packageUserOutput(command)
      if (user) return user
      assert.match(command, /^rm -f /)
      assert.equal(f.devices[0].closes, 0)
      removed = true
      return { output: new ReadableStream({ start(c) { c.close() } }),
        exited: Promise.resolve(), kill() {} }
    } } },
  })
  const file = path.join(root, 'drop.apk')
  fs.writeFileSync(file, 'fixture')
  const install = assert.rejects(mirror.installApk(file))
  await uploaded.promise
  const closed = mirror.close()
  await new Promise(setImmediate)
  assert.equal(f.devices[0].closes, 0)
  cleanup.resolve()
  await Promise.all([install, closed])
  assert.equal(removed, true)
  assert.equal(f.devices[0].closes, 1)
})

test('a stalled APK cleanup preserves the confirmed install and releases the device queue', async t => {
  const root = directory(t), f = androidFixture(root)
  const lease = await f.acquireAndroidAdb('android:a')
  t.after(() => lease.release())
  const file = path.join(root, 'test.apk')
  fs.writeFileSync(file, 'fixture')
  let installs = 0, cleanups = 0, killed = 0
  const timeout = AbortSignal.timeout.bind(AbortSignal)
  t.mock.method(AbortSignal, 'timeout', ms => timeout(ms === 5000 ? 10 : ms))
  const warn = t.mock.method(console, 'warn', () => {})
  Object.assign(lease.adb, {
    sync: async () => ({ write: async () => {}, dispose: async () => {} }),
    subprocess: { noneProtocol: { async spawn(command) {
      const user = packageUserOutput(command)
      if (user) return user
      const remove = command.startsWith('rm -f ')
      if (remove) cleanups++
      else installs++
      return { output: new ReadableStream({ start(c) {
        if (remove && cleanups === 1) return
        c.enqueue(Buffer.from(remove ? '' : 'Success')); c.close()
      } }), exited: Promise.resolve(), kill() { killed++ } }
    } } },
  })
  // The production deadline is unref'ed, so keep this isolated test alive.
  const budget = setTimeout(() => {}, 1000)
  try { await Promise.all([lease.installApk(file), lease.installApk(file)]) }
  finally { clearTimeout(budget) }
  assert.deepEqual([installs, cleanups, killed], [2, 2, 4])
  assert.equal(warn.mock.callCount(), 1)
})

test('Android workspace tools and mirroring share one USB claim until the last user releases it', async t => {
  const f = androidFixture(directory(t))
  const [target] = await f.discoverAndroid()
  const [workspace, terminal] = await Promise.all([f.acquireAndroidAdb(target.key), f.acquireAndroidAdb(target.key)])
  const mirror = new f.AndroidMirror(target)
  await mirror.start(() => {}, () => {})
  assert.equal(f.devices[0].connects, 1)
  assert.equal(workspace.adb, terminal.adb)
  await mirror.close()
  await workspace.release()
  await workspace.release()
  assert.equal(f.devices[0].closes, 0)
  assert.equal(await f.withAndroidAdb(target.key, async adb => adb === terminal.adb), true)
  await terminal.release()
  assert.equal(f.devices[0].closes, 1)
  await assert.rejects(f.acquireAndroidAdb('android:missing'), /disconnected/)
  assert.equal(f.devices[1].connects, 0)
})


test('Android discovers and connects server devices missing from direct USB, deduplicating shared serials', async t => {
  let selected
  const f = androidFixture(directory(t), fs.promises, undefined, {}, {
    './androidServer': {
      discoverLocalAdb: async () => [{ serial: 'a', model: 'Phone', state: 'device' }, { serial: 'windows', state: 'unauthorized' }],
      connectLocalAdb: async serial => { selected = serial; return { serial, close: async () => {} } },
    },
  })
  f.devices[0].raw.manufacturerName = 'HUAWEI'
  const targets = await f.discoverAndroid()
  assert.deepEqual(Array.from(targets, t => t.key), ['android:a', 'android:windows', 'android:b'])
  for (const device of targets) {
    assert.equal(device.platform, 'android')
    assert.equal('ohosVersion' in device || 'sdkVersion' in device, false)
  }
  assert.equal(targets[0].brand, 'HUAWEI')
  assert.equal(targets[0].model, 'Phone')
  assert.equal(targets[1].brand, undefined)
  assert.equal(targets[1].state, 'unauthorized')
  f.devices.splice(0)
  assert.equal((await f.getAndroidOverview(targets[0])).name, 'a')
  assert.equal(selected, 'a')
  assert.equal(f.authentications.length, 0)
})

test('Android prefers the product brand and never borrows a description from ambiguous USB peers', async t => {
  const local = { serial: 'a', model: 'Device', state: 'device', brand: 'Redmi' }
  const f = androidFixture(directory(t), fs.promises, undefined, {}, {
    './androidServer': { discoverLocalAdb: async () => [local] },
  })
  f.devices[0].raw.manufacturerName = 'Xiaomi'
  assert.equal((await f.discoverAndroid())[0].brand, 'Redmi')
  delete local.brand
  f.devices[1].serial = 'a'
  assert.equal((await f.discoverAndroid())[0].brand, undefined)
  assert.ok(f.devices.every(device => !device.connects))
})
test('Android server discovery survives native USB enumeration failure', async t => {
  const f = androidFixture(directory(t), fs.promises, undefined, {}, {
    '@yume-chan/adb-daemon-webusb': { AdbDaemonWebUsbDeviceManager: class { async getDevices() { throw Error('Windows USB unavailable') } } },
    './androidServer': { discoverLocalAdb: async () => [{ serial: 'windows', state: 'device' }] },
  })
  assert.equal((await f.discoverAndroid())[0].key, 'android:windows')
})
test('Android diagnosis separates USB enumeration, authorization, ambiguity and local server failures without taking a lease', async t => {
  let records = [{ serial: 'a', state: 'unauthorized' }, { serial: 'c', state: 'offline' }]
  let error
  const f = androidFixture(directory(t), fs.promises, undefined, {}, {
    './androidServer': { discoverLocalAdb: async (_, brand) => {
      assert.equal(brand, false)
      if (error) throw error
      return records
    } },
  })
  const results = async () => Array.from(await f.diagnoseAndroid(), s => s.result)
  assert.deepEqual(await results(), ['listed', 'listed', 'enumerated', 'unauthorized', 'enumerated', 'offline'])
  records[0].state = 'device'
  records.push({ serial: 'c', state: 'device' })
  assert.deepEqual(await results(), ['listed', 'listed', 'enumerated', 'authorized', 'enumerated', 'ambiguous'])
  error = Object.assign(Error(), { code: 'ETIMEDOUT' })
  assert.deepEqual(await results(), ['listed', 'timeout', 'enumerated', 'enumerated'])
  error.code = 'ECONNREFUSED'
  assert.deepEqual(await results(), ['listed', 'noServer', 'enumerated', 'enumerated'])
  f.devices[1].serial = 'a'
  assert.deepEqual(await results(), ['listed', 'noServer', 'ambiguous'])
  assert.ok(f.devices.every(device => !device.connects))
  assert.deepEqual(f.authentications, [])
})
test('Android diagnosis preserves local-only devices and scopes denied or busy USB results to the observed handle', async t => {
  const local = androidFixture(directory(t), fs.promises, undefined, {}, {
    '@yume-chan/adb-daemon-webusb': { AdbDaemonWebUsbDeviceManager: class { async getDevices() { throw Error('LIBUSB_ERROR_ACCESS') } } },
    './androidServer': { discoverLocalAdb: async () => [{ serial: 'c', state: 'device' }] },
  })
  assert.deepEqual(Array.from(await local.diagnoseAndroid(), s => s.result), ['denied', 'listed', 'authorized'])
  const f = androidFixture(directory(t))
  f.devices[0].connect = async () => { throw Error('The device is already in used by another program') }
  await assert.rejects(f.acquireAndroidAdb('android:a'), /already in use/)
  assert.equal((await f.diagnoseAndroid())[2].result, 'busy')
  f.devices[0].raw = {}
  assert.equal((await f.diagnoseAndroid())[2].result, 'enumerated')
})

test('Android direct USB discovery survives an absent local ADB server', async t => {
  const f = androidFixture(directory(t), fs.promises, undefined, {}, {
    './androidServer': { discoverLocalAdb: async () => { throw Error('ECONNREFUSED') } },
  })
  assert.equal((await f.discoverAndroid()).length, 2)
})


test('Android keeps serial identity when the shared server disappears and falls back to source USB', async t => {
  let available = true, attempts = 0
  const f = androidFixture(directory(t), fs.promises, undefined, {}, {
    './androidServer': {
      discoverLocalAdb: async () => available ? [{ serial: 'a', state: 'device' }] : [],
      connectLocalAdb: async () => { attempts++; throw Error('ECONNREFUSED') },
    },
  })
  const [target] = await f.discoverAndroid()
  available = false
  assert.equal((await f.discoverAndroid())[0].key, target.key)
  assert.equal((await f.getAndroidOverview(target)).name, 'a')
  assert.equal(attempts, 1)
  assert.equal(f.devices[0].connects, 1)
  assert.deepEqual(f.authentications, ['a'])
})

test('switching from Harmony to an Android Studio USB device refreshes providers without restarting', async t => {
  let phase = 0
  const f = androidFixture(directory(t), fs.promises, undefined, {}, {
    './androidServer': {
      discoverLocalAdb: async () => phase === 2 ? [{ serial: 'windows', model: 'Phone', state: 'device' }] : [],
      connectLocalAdb: async serial => ({ serial, close: async () => {} }),
    },
  })
  f.devices.splice(0)
  const { getDevices, startSelected } = load('src/main/lib/devices/index.ts', {
    electron: { app: {} }, 'share/main/lib/util': {},
    '../hdc': harmonyDiscovery(async () => {
      if (phase) throw Error('HDC unavailable after unplug')
      return [{ key: 'harmony-phone', name: 'Harmony' }]
    }),
    './android': f.android,
    './ios-usbmux': { discoverIos: async () => [] },
    '../../window/nativeMirror': { nativeMirrors: {
      list: () => [], reconcileIos() {}, start: async target => assert.equal(target.key, 'android:windows'),
    } },
    '../../window/screencast': { listSessions: () => [] },
  })
  assert.ok((await getDevices()).targets.some(target => target.platform === 'harmony'))
  phase = 1
  assert.ok(!(await getDevices()).targets.some(target => target.platform === 'harmony'))
  phase = 2
  const result = await getDevices()
  assert.deepEqual(Array.from(result.errors), ['harmony'])
  assert.ok(result.targets.some(target => target.key === 'android:windows'))
  await startSelected('android:windows')
  assert.equal((await f.getAndroidOverview(result.targets.find(target => target.key === 'android:windows'))).name, 'windows')
})

test('an offline entry in an external ADB server cannot retire a live direct USB session', async t => {
  let shared = []
  const f = androidFixture(directory(t), fs.promises, undefined, {}, {
    './androidServer': {
      discoverLocalAdb: async () => shared,
      connectLocalAdb: async () => { throw Error('ECONNREFUSED') },
    },
  })
  const [target] = await f.discoverAndroid()
  const lease = await f.acquireAndroidAdb(target.key)
  t.after(() => lease.release())
  shared = [{ serial: 'a', state: 'offline' }]
  const current = (await f.discoverAndroid()).find(item => item.key === target.key)
  assert.equal(current.state, 'ready')
  assert.equal(f.devices[0].connects, 1)
})

for (const state of ['offline', 'unauthorized']) test(`direct USB remains selectable when server reports ${state}`, async t => {
  const f = androidFixture(directory(t), fs.promises, undefined, {}, {
    './androidServer': { discoverLocalAdb: async () => [{ serial: 'a', state }], connectLocalAdb: async () => { throw Error('unavailable') } },
  })
  const target = (await f.discoverAndroid()).find(t => t.key === 'android:a')
  assert.equal(target.state, 'ready')
  assert.equal((await f.getAndroidOverview(target)).name, 'a')
  assert.equal(f.devices[0].connects, 1)
})
test('ambiguous server serials have one unavailable target and native USB cannot select arbitrary duplicates', async t => {
  const f = androidFixture(directory(t), fs.promises, undefined, {}, {
    './androidServer': { discoverLocalAdb: async () => [{ serial: 'a', state: 'device' }, { serial: 'a', state: 'device' }], connectLocalAdb: async () => { throw Error('ambiguous') } },
  })
  f.devices[1].serial = 'a'
  const targets = await f.discoverAndroid()
  assert.equal(targets.length, 1)
  assert.equal(targets[0].state, 'unavailable')
  assert.equal(targets[0].ambiguousIdentity, true)
  await assert.rejects(f.getAndroidOverview(targets[0]), /ambiguous/)
  assert.ok(f.devices.every(device => !device.connects))
})
test('duplicate USB serials collapse to one ambiguous device with no persistent identity', async t => {
  const f = androidFixture(directory(t))
  f.devices[1].serial = 'a'
  const targets = await f.discoverAndroid()
  assert.equal(targets.length, 1)
  assert.equal(targets[0].ambiguousIdentity, true)
  assert.equal(targets[0].state, 'unavailable')
})

test('ADB discovery failures are diagnostic while a missing optional server is quiet', async t => {
  const warnings = []
  let refused = false
  const f = androidFixture(directory(t), fs.promises, undefined, { console: { ...console, warn: (...args) => warnings.push(args) } }, {
    './androidServer': { discoverLocalAdb: async () => { throw Object.assign(Error('failure'), { code: refused ? 'ECONNREFUSED' : 'EPROTO' }) } },
  })
  assert.equal((await f.discoverAndroid()).length, 2)
  assert.equal(warnings.length, 1)
  refused = true
  await f.discoverAndroid()
  assert.equal(warnings.length, 1)
})

test('switching HDC servers invalidates a live capture even if the new server lists the same key', async () => {
  const { EventEmitter } = require('node:events')
  const { screencastMain } = require('./helpers/screencast-main.cjs')
  const deviceEvents = new EventEmitter()
  const capture = screencastMain()
  const target = { key: 'synthetic-target', name: 'Phone' }
  const api = load('src/main/lib/devices/index.ts', {
    electron: { app: { on() {} } },
    'share/main/lib/util': { handleEvent() {} },
    '../hdc': { deviceEvents, ...harmonyDiscovery(async () => [target]) },
    './android': { discoverAndroid: async () => ({ targets: [] }) },
    './ios-usbmux': { discoverIos: async () => [] },
    '../../window/nativeMirror': { nativeMirrors: { list: () => [], reconcileIos: async () => {} } },
    '../../window/screencast': capture,
  })
  api.init()
  await api.getDevices()
  capture.show(api.getCurrentDevice(target.key))
  const oldWindow = capture.current()
  await capture.start(target.key)
  await capture.trustedInput(oldWindow, target.key, async () => {})
  capture.driver.stopCaptureScreen = async () => { throw new Error('Old HDC is gone') }
  deviceEvents.emit('serverChanged', 55578)
  assert.equal(api.getCurrentDevice(target.key), undefined)
  await api.getDevices()
  assert.equal(api.getCurrentDevice(target.key).key, target.key)
  assert.equal(capture.listSessions().length, 0)
  await assert.rejects(async () => capture.trustedInput(oldWindow, target.key, async () => {
    assert.fail('input from the retired session ran')
  }), /registered capture document|session/)
  capture.addDriver(target.key)
  capture.show(api.getCurrentDevice(target.key))
  await capture.start(target.key)
  await capture.trustedInput(capture.current(), target.key, async () => {})
  assert.equal(capture.listSessions().length, 1)
})

test('device discovery does not restore an old Harmony snapshot while another platform finishes', async () => {
  const { EventEmitter } = require('node:events')
  const deviceEvents = new EventEmitter()
  const readHarmony = Promise.withResolvers()
  const finishAndroid = Promise.withResolvers()
  const target = { key: 'old-harmony', name: 'Old Harmony' }
  let generation = 0
  const api = load('src/main/lib/devices/index.ts', {
    electron: { app: { on() {} } },
    'share/main/lib/util': { handleEvent() {} },
    '../hdc': {
      deviceEvents,
      async getHarmonyTargetSnapshot() {
        const startedOn = generation
        readHarmony.resolve()
        return { targets: startedOn ? [] : [target], isCurrent: () => startedOn === generation }
      },
    },
    './android': { discoverAndroid: async () => ({targets: await finishAndroid.promise}) },
    './ios-usbmux': { discoverIos: async () => [] },
    '../../window/nativeMirror': { nativeMirrors: { list: () => [], reconcileIos() {} } },
    '../../window/screencast': { listSessions: () => [], changeServer() {} },
  })
  api.init()
  const discovery = api.getDevices()
  await readHarmony.promise
  generation++
  deviceEvents.emit('serverChanged', 55578)
  finishAndroid.resolve([{ platform: 'android', key: 'android:ready', name: 'Android' }])
  const result = await discovery
  assert.deepEqual(Array.from(result.targets, ({ key }) => key), ['android:ready'])
  assert.deepEqual(Array.from(result.errors), ['harmony'])
  assert.equal(api.getCurrentDevice(target.key), undefined)
  assert.deepEqual(Array.from((await api.getDevices()).errors), [])
})

test('an expired Harmony discovery is aborted and cannot be reused by refresh', async t => {
  const { EventEmitter } = require('node:events')
  const { setImmediate } = require('node:timers/promises')
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const first = Promise.withResolvers()
  const signals = []
  const snapshot = key => ({ targets: [{ key, name: key }], isCurrent: () => true })
  const api = load('src/main/lib/devices/index.ts', {
    electron: { app: { on() {} } },
    'share/main/lib/util': { handleEvent() {} },
    '../hdc': {
      deviceEvents: new EventEmitter(),
      async getHarmonyTargetSnapshot(signal) {
        signals.push(signal)
        return signals.length === 1 ? first.promise : snapshot('current-harmony')
      },
    },
    './android': { discoverAndroid: async () => ({ targets: [] }) },
    './ios-usbmux': { discoverIos: async () => [] },
    '../../window/nativeMirror': { nativeMirrors: { list: () => [], reconcileIos() {} } },
    '../../window/screencast': { listSessions: () => [], changeServer() {} },
  })
  api.init()
  const initial = api.getDevices()
  t.mock.timers.tick(6500)
  assert.deepEqual(Array.from((await initial).errors), ['harmony'])
  assert.equal(signals[0].aborted, true)
  const retry = await api.getDevices()
  assert.deepEqual(Array.from(retry.targets, ({ key }) => key), ['current-harmony'])
  first.resolve(snapshot('stale-harmony'))
  await setImmediate()
  assert.equal(api.getCurrentDevice('stale-harmony'), undefined)
  assert.equal(api.getCurrentDevice('current-harmony').key, 'current-harmony')
})

test('a tracker removal drops its target and preserves healthy peers through pending discovery', async () => {
  const { EventEmitter } = require('node:events')
  const deviceEvents = new EventEmitter()
  const readingHarmony = Promise.withResolvers()
  const finishAndroid = Promise.withResolvers()
  const target = { key: 'deleted', name: 'Old Harmony' }
  const healthy = { key: 'keep', name: 'Healthy Harmony' }
  let hold = false
  let attached = true
  const api = load('src/main/lib/devices/index.ts', {
    electron: { app: { on() {} } },
    'share/main/lib/util': { handleEvent() {} },
    '../hdc': {
      deviceEvents,
      async getHarmonyTargetSnapshot() {
        if (hold) readingHarmony.resolve()
        return {
          targets: attached ? [target, healthy] : [healthy],
          isCurrent: () => true,
          ownsTarget: key => key !== target.key || attached,
        }
      },
    },
    './android': { discoverAndroid: async () => ({targets: hold ? await finishAndroid.promise : []}) },
    './ios-usbmux': { discoverIos: async () => [] },
    '../../window/nativeMirror': { nativeMirrors: { list: () => [], reconcileIos() {} } },
    '../../window/screencast': { listSessions: () => [] },
  })
  api.init()
  await api.getDevices()
  assert.equal(api.getCurrentDevice(target.key).key, target.key)
  hold = true
  const pending = api.getDevices()
  await readingHarmony.promise
  attached = false
  deviceEvents.emit('remove', target.key)
  assert.equal(api.getCurrentDevice(target.key), undefined)
  finishAndroid.resolve([])
  const result = await pending
  assert.deepEqual(Array.from(result.targets, ({ key }) => key), ['keep'])
  assert.deepEqual(Array.from(result.errors), [])
  assert.equal(api.getCurrentDevice(target.key), undefined)
  assert.equal(api.getCurrentDevice(healthy.key).key, healthy.key)
})

for (const source of ['usb', 'local']) test('partial Android discovery preserves a mirror missing from ' + source, async t => {
  let phase = 'online'
  const read = (which, entries) => {
    if (which !== source) return entries
    if (phase === 'failed') throw Error('Enumeration failed')
    return phase === 'online' ? entries : []
  }
  const f = androidFixture(directory(t), fs.promises, undefined, {}, {
    '@yume-chan/adb-daemon-webusb': { AdbDaemonWebUsbDeviceManager: class {
      async getDevices() { return read('usb', [{ serial: 'usb', raw: {} }]) }
    } },
    './androidServer': { discoverLocalAdb: async () => read('local', [{ serial: 'local', state: 'device' }]) },
  })
  const sessions = [], stops = [], key = 'android:' + source
  const api = load('src/main/lib/devices/index.ts', {
    electron: { app: {} }, 'share/main/lib/util': {}, '../hdc': harmonyDiscovery(),
    './android': f.android, './ios-usbmux': { discoverIos: async () => [] },
    '../../window/nativeMirror': { nativeMirrors: {
      list: () => sessions, stop: async id => { stops.push(id) }, reconcileIos() {},
      async reconcileAndroid(id, { target, confirmed }) {
        if (!target && confirmed) stops.push(id)
      },
    } },
    '../../window/screencast': { listSessions: () => [] },
  })
  assert.equal((await api.getDevices()).targets.length, 2)
  sessions.push({ id: 'live', platform: 'android', deviceKey: key })
  phase = 'failed'
  for (let refresh = 0; refresh < 2; refresh++) {
    const result = await api.getDevices()
    assert.deepEqual(Array.from(result.errors), ['android'])
    assert.equal(result.targets.length, 1)
    assert.equal(api.getCurrentDevice(key), undefined)
    await assert.rejects(api.startSelected(key), /Refresh devices/)
    assert.deepEqual(stops, [])
  }
  phase = 'online'
  assert.equal((await api.getDevices()).targets.length, 2)
  assert.deepEqual(stops, [])
  phase = 'absent'
  assert.equal((await api.getDevices()).targets.length, 1)
  assert.deepEqual(stops, ['live'])
})

test('Harmony discovery waits through an interrupted USB mode switch and expires an abandoned GUI', async t => {
  const { EventEmitter } = require('node:events')
  const { screencastMain } = require('./helpers/screencast-main.cjs')
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'] })
  const deviceEvents = new EventEmitter()
  const capture = screencastMain()
  const phone = { key: 'synthetic-target', model: 'test', name: 'Test', connectionGeneration: 1 }
  const ready = { ...phone, connectionGeneration: 2 }
  let seen = [phone]
  const api = load('src/main/lib/devices/index.ts', {
    electron: { app: { on() {} } },
    'share/main/lib/util': { handleEvent() {} },
    '../hdc': { deviceEvents, ...harmonyDiscovery(async () => {
      if (!seen) throw Error('temporary discovery error')
      return seen
    }) },
    './android': { discoverAndroid: async () => ({ targets: [] }) },
    './ios-usbmux': { discoverIos: async () => [] },
    '../../window/nativeMirror': { nativeMirrors: { list: () => [], reconcileIos() {} } },
    '../../window/screencast': capture,
  })
  api.init()
  await api.getDevices()
  capture.show(api.getCurrentDevice(phone.key))
  const state = () => capture.listSessions()[0]?.state
  deviceEvents.emit('remove', phone.key)
  assert.equal(state(), 'waiting')
  seen = [ready]
  await api.getDevices()
  for (const interrupted of [undefined, [ready, ready], [], [{ ...ready, state: 'unavailable' }], [phone], [{ ...ready, connectionGeneration: 3 }]]) {
    seen = interrupted
    await api.getDevices()
    assert.equal(state(), 'waiting')
    seen = [ready]
    await api.getDevices()
    assert.equal(state(), 'waiting')
  }
  await api.getDevices()
  assert.equal(state(), 'starting')
  deviceEvents.emit('trackerLost')
  assert.equal(state(), 'waiting')
  assert.equal(api.getCurrentDevice(phone.key), undefined)
  t.mock.timers.tick(60000)
  assert.equal(state(), undefined)
  seen = [{ ...ready, connectionGeneration: 3 }]
  await api.getDevices()
  assert.equal(capture.windows.length, 1)
})

test('Harmony can restore preferences during a confirmed GUI reconnect without replacing the command inventory', async t => {
  const { EventEmitter } = require('node:events')
  const { setImmediate: flush } = require('node:timers/promises')
  const events = new EventEmitter(), android = Promise.withResolvers()
  const capture = require('./helpers/screencast-main.cjs').screencastMain()
  const phone = { key: 'stable-phone', platform: 'harmony', model: 'test', name: 'Test', state: 'ready', connectionGeneration: 1 }
  const api = load('src/main/lib/devices/index.ts', {
    electron: { app: { on() {} } }, 'share/main/lib/util': { handleEvent() {} },
    '../hdc': { deviceEvents: events, ...harmonyDiscovery(async () => [{ ...phone, connectionGeneration: 2 }]) },
    './android': { discoverAndroid: () => android.promise }, './ios-usbmux': { discoverIos: async () => [] },
    '../../window/nativeMirror': { nativeMirrors: { list: () => [], reconcileIos() {} } },
    '../../window/screencast': capture,
  })
  api.init()
  capture.show(phone)
  t.after(() => capture.close())
  events.emit('remove', phone.key)
  const inventory = api.getDevices()
  await flush()
  events.emit('trackerSnapshot', [phone.key])
  await flush()
  assert.equal(capture.listSessions()[0].state, 'starting')
  assert.equal(api.getCurrentDevice(phone.key), undefined)
  assert.equal(api.getMirrorPreferenceDevice(phone.key).connectionGeneration, 2)
  events.emit('remove', phone.key)
  assert.equal(api.getMirrorPreferenceDevice(phone.key), undefined)
  android.resolve({ targets: [] })
  await inventory
  assert.equal(api.getMirrorPreferenceDevice(phone.key), undefined)
})

test('two independent Harmony refreshes resume the GUI while another platform is still discovering', async t => {
  const { EventEmitter } = require('node:events')
  const { setImmediate: flush } = require('node:timers/promises')
  const { screencastMain } = require('./helpers/screencast-main.cjs')
  const deviceEvents = new EventEmitter()
  const capture = screencastMain()
  const android = Promise.withResolvers()
  const first = Promise.withResolvers()
  const interrupted = Promise.withResolvers()
  const phone = { key: 'synthetic-target', platform: 'harmony', model: 'test', name: 'Test', state: 'ready', connectionGeneration: 1 }
  let replacement = { ...phone, connectionGeneration: 2 }
  let reads = 0
  const api = load('src/main/lib/devices/index.ts', {
    electron: { app: { on() {} } },
    'share/main/lib/util': { handleEvent() {} },
    '../hdc': { deviceEvents, ...harmonyDiscovery(async () => {
      reads++
      if (reads === 1) await first.promise
      if (reads === 4) await interrupted.promise
      return [replacement]
    }) },
    './android': { discoverAndroid: () => android.promise },
    './ios-usbmux': { discoverIos: async () => [] },
    '../../window/nativeMirror': { nativeMirrors: { list: () => [], reconcileIos() {} } },
    '../../window/screencast': capture,
  })
  api.init()
  capture.show(phone)
  t.after(() => capture.close())
  const state = () => capture.listSessions()[0]?.state
  const poll = () => deviceEvents.emit('trackerSnapshot', [phone.key])
  poll()
  deviceEvents.emit('remove', phone.key)
  deviceEvents.emit('trackerSnapshot', ['other'])
  deviceEvents.emit('trackerSnapshot', [phone.key, phone.key])
  assert.equal(reads, 0)
  poll()
  assert.equal(reads, 1)
  const inventory = api.getDevices()
  poll()
  first.resolve()
  await flush()
  assert.equal(reads, 1, 'a shared in-flight read is one observation')
  assert.equal(state(), 'waiting')
  poll()
  await flush()
  assert.equal(state(), 'starting')
  poll()
  assert.equal(reads, 2, 'no extra reads after recovery')
  // Selecting file transfer drops USB again before the first Android call returns.
  deviceEvents.emit('remove', phone.key)
  replacement = { ...phone, connectionGeneration: 3 }
  poll()
  await flush()
  assert.equal(state(), 'waiting')
  android.resolve({ targets: [] })
  assert.equal((await inventory).targets.length, 0, 'an earlier scan cannot adopt a new connection')
  assert.equal(api.getCurrentDevice(phone.key), undefined)
  assert.equal(state(), 'waiting', 'late inventory must not count as another read')
  poll()
  deviceEvents.emit('trackerSnapshot', [phone.key, phone.key])
  interrupted.resolve()
  await flush()
  assert.equal(reads, 4)
  poll()
  await flush()
  assert.equal(state(), 'waiting', 'an ambiguous tracker list interrupts confirmation')
  poll()
  await flush()
  assert.equal(state(), 'starting')
  assert.equal((await api.getDevices()).targets[0].connectionGeneration, 3)
  assert.equal(api.getCurrentDevice(phone.key).connectionGeneration, 3)
})

async function harmonyStopFixture(t) {
  const { EventEmitter } = require('node:events')
  const { setImmediate: flush } = require('node:timers/promises')
  const { screencastMain } = require('./helpers/screencast-main.cjs')
  const { createDeviceToolHandlers } = require('./helpers/load-automation.cjs')('src/main/automation/adapters/harmonyTools.ts')
  const deviceEvents = new EventEmitter()
  const capture = screencastMain()
  const android = Promise.withResolvers()
  const phone = { key: 'synthetic-target', platform: 'harmony', name: 'Test', model: 'original', state: 'ready', connectionGeneration: 1 }
  let current = phone, reads = 0, writes = 0, pending, nextList
  const api = load('src/main/lib/devices/index.ts', {
    electron: { app: { on() {} } },
    'share/main/lib/util': { handleEvent() {} },
    '../hdc': {
      deviceEvents,
      async getHarmonyTargetSnapshot() {
        const target = current
        const list = nextList
        nextList = undefined
        reads++
        const targets = Array(list?.count ?? 1).fill(target)
        // HDC publishes the list before the parameter requests finish.
        await Promise.resolve()
        deviceEvents.emit('targets', targets.map(item => item.key))
        if (list) await list.parameters.promise
        return { targets, isCurrent: () => true, ownsTarget: () => target === current }
      },
    },
    './android': { discoverAndroid: () => android.promise },
    './ios-usbmux': { discoverIos: async () => [] },
    '../../window/nativeMirror': { nativeMirrors: { list: () => [], reconcileIos() {} } },
    '../../window/screencast': capture,
  })
  api.init()
  capture.show(phone)
  t.after(() => capture.close())
  const { documentGeneration } = await capture.invoke('getScreencastTarget', [])
  await capture.invoke('reportScreencastState', [documentGeneration, 'running'])
  const handlers = createDeviceToolHandlers({
    discover: api.getDevices,
    bindRoute(target) {
      assert.equal(target.connectionGeneration, current.connectionGeneration)
      return { signal: new AbortController().signal, assertCurrent() {} }
    },
    async writeApp() { writes++ },
  })
  return {
    reconnect(model = phone.model) {
      deviceEvents.emit('remove', phone.key)
      current = { ...phone, model, connectionGeneration: 2 }
    },
    delayParameters(count) {
      const parameters = Promise.withResolvers()
      nextList = { count, parameters }
      t.after(() => parameters.resolve())
      return async () => {
        parameters.resolve()
        await flush()
      }
    },
    async snapshot(count) {
      deviceEvents.emit('trackerSnapshot', Array(count).fill(phone.key))
      await flush()
      return capture.listSessions()[0]?.state
    },
    async stop() {
      pending = handlers['apps.stop']({ device: phone.key, bundle: 'me.demo' },
        { clientId: 'test', deadline: Date.now() + 5000, signal: new AbortController().signal })
      await flush()
      assert.equal(reads, 1)
    },
    async verifyBlocked(expectedReads) {
      android.resolve({ targets: [] })
      await assert.rejects(pending, { code: 'NOT_FOUND', outcome: 'not-started' })
      assert.equal(reads, expectedReads)
      assert.equal(writes, 0)
      assert.equal(api.getCurrentDevice(phone.key), undefined)
    },
  }
}

test('apps.stop cannot follow a tracker probe to a different Harmony model while Android is pending', async t => {
  const f = await harmonyStopFixture(t)
  await f.stop()
  f.reconnect('replacement')
  await f.snapshot(1)
  await f.verifyBlocked(2)
})

test('apps.stop rejects a duplicate tracker key during replacement Harmony parameter discovery', async t => {
  const f = await harmonyStopFixture(t)
  f.reconnect()
  const finish = f.delayParameters(1)
  await f.stop()
  await f.snapshot(2)
  await finish()
  await f.verifyBlocked(1)
})

test('apps.stop rejects a duplicate tracker key after Harmony discovery while Android is pending', async t => {
  const f = await harmonyStopFixture(t)
  await f.stop()
  await f.snapshot(2)
  await f.verifyBlocked(1)
})

test('apps.stop rejects a duplicate HDC list before the tracker probe finishes reading parameters', async t => {
  const f = await harmonyStopFixture(t)
  f.reconnect()
  await f.stop()
  const finishProbe = f.delayParameters(2)
  assert.equal(await f.snapshot(1), 'waiting')
  await f.verifyBlocked(2)
  await finishProbe()
  assert.equal(await f.snapshot(1), 'waiting', 'duplicate list resets the previous ready observation')
  assert.equal(await f.snapshot(1), 'starting')
})
