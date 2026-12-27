const assert = require('node:assert/strict')
const { test } = require('node:test')
const { transformSync } = require('esbuild')
const fs = require('node:fs')
const vm = require('node:vm')

// Exercise the registered production handler; only HDC/Electron side effects
// are replaced. No device, submodule checkout or Electron runtime is required.
async function loadTargets(client, detectServerPort = async () => undefined, controls = {}) {
  const handlers = new Map()
  const lifecycle = new Map()
  const logs = []
  const logger = Object.fromEntries(['info', 'warn', 'error', 'debug'].map((level) =>
    [level, (...args) => logs.push({ level, args })]))
  const module = { exports: {} }
  const { code } = transformSync(fs.readFileSync('src/main/lib/hdc.ts', 'utf8'), {
    loader: 'ts', format: 'cjs',
  })
  const notifications = []
  const generations = new Map()
  let latestGeneration = 0
  vm.runInNewContext(code, {
    module, exports: module.exports, setTimeout: controls.schedule ?? setTimeout, clearTimeout,
    require(id) {
      if (id === '../../common/automation/protocol') return {}
      if (id === './hdc/serverPort') return { detectServerPort, stopLocalHdcServer: controls.stopServer, hasServerGreeting: controls.greeting }
      if (id === 'node:process') return { env: {} }
      if (id === '@scrcpy-plus/hdc-client') return { createClient: options => ({
        options,
        trackTargets: async () => ({ on() {}, end() {} }), ...client,
      }) }
      if (id === 'electron') return { app: {
        on: (event, handler) => lifecycle.set(event, handler),
        quit: controls.quit,
      } }
      if (id === 'share/main/lib/util') return {
        handleEvent: (name, handler) => handlers.set(name, handler),
        resolveResources: (name) => name,
      }
      if (id === 'share/common/log') return () => logger
      if (id === 'share/main/lib/window') return { sendTo: (...args) => notifications.push(args) }
      if (id === './store') return { getSettingsStore: () => ({ get: key => controls.settings?.[key] ?? '' }) }
      // Projection-only fixture: wire parsing and deadlines run in loopback suites.
      if (id === './hdc/parameters') return { parseTargetParameters: (parameters) => parameters }
      if (id === './hdc/finiteShell') return { runFiniteShell: (...args) => client.readParameters(...args) }
      if (id === './hdc/base') return {
        init() {},
        invalidateHdcRoutes() { generations.clear() },
        invalidateHdcTarget(key) { generations.delete(key) },
        bindHdcRoute(key) {
          if (!generations.has(key)) generations.set(key, ++latestGeneration)
          return { generation: generations.get(key), assertCurrent() {} }
        },
      }
      if (id === './hdc/hilog') return { init() {}, invalidateHilog() {} }
      if (id.startsWith('./hdc/')) return { init() {} }
      if (id === 'node:os' && controls.platform) return { platform: () => controls.platform }
      if (id === 'node:child_process' && controls.launch) return controls.launch
      if (id === 'fs-extra' && controls.exists) return { existsSync: controls.exists }
      if (id.startsWith('node:') || id.startsWith('@scrcpy-plus/utilities/') || id === 'fs-extra') return require(id)
      throw new Error(`Unexpected import: ${id}`)
    },
  })
  await module.exports.init()
  logs.length = 0
  return {
    getHarmonyTargets: async (...args) => JSON.parse(JSON.stringify(await handlers.get('getHarmonyTargets')(...args))),
    getSnapshot: module.exports.getHarmonyTargetSnapshot,
    diagnose: module.exports.diagnoseHdc,
    getHarmonyOverview: (...args) => handlers.get('getHarmonyOverview')(...args),
    openCli: handlers.get('openHdcCli'),
    willQuit: lifecycle.get('will-quit'),
    deviceEvents: module.exports.deviceEvents,
    notifications,
    logs,
  }
}

const parameters = (version = 'PSN-AL00 7.0.0.109(SP6C00E105R3P3)') => ({
  'const.product.name': 'nova 15',
  'const.product.software.version': version,
  'const.ohos.apiversion': '26',
})
test('HDC diagnosis probes an existing listener without starting a server or listing targets', async () => {
  let online = false
  const commands = []
  const { diagnose } = await loadTargets({
    listTargets: () => { throw Error('must not list') },
    readParameters: async (key, command) => {
      commands.push(command)
      if (key === 'locked') throw Error('permission')
      if (key === 'empty') return {}
      return parameters()
    },
  }, undefined, { greeting: async () => online })
  const results = async (...keys) => Array.from(await diagnose(keys.map(key => ({ key }))), step => step.result)
  assert.deepEqual(await results(), ['hdcFailed'])
  online = true
  assert.deepEqual(await results(), ['confirmed', 'noHdcDevice'])
  assert.deepEqual(await results('locked', 'ready'), ['confirmed', 'debugFailed', 'authorized'])
  assert.deepEqual(await results('empty'), ['confirmed', 'debugFailed'])
  assert.deepEqual(commands, ['param get', 'param get', 'param get'])
})

const clientFor = (entries) => ({
  listTargets: async () => Object.keys(entries),
  async readParameters(key) {
    const entry = entries[key]
    if (entry instanceof Error) throw entry
    return entry
  },
})

test('a failed device does not hide healthy devices or change their order', async () => {
  const error = new Error('device disconnected during parameter read')
  const { getHarmonyTargets, logs } = await loadTargets(clientFor({
    first: parameters(), broken: error, last: parameters('OpenHarmony 4.1.0(API Version 11 Release)'),
  }))
  assert.deepEqual(await getHarmonyTargets(), [
    { key: 'first', name: 'nova 15', ohosVersion: '7.0.0.109', sdkVersion: '26', connectionGeneration: 1 },
    { key: 'last', name: 'nova 15', ohosVersion: '4.1.0', sdkVersion: '26', connectionGeneration: 2 },
  ])
  assert.ok(logs.some(({ level, args }) => level === 'warn' && args.includes('broken') && args.includes(error)))
})

test('a synchronous parameter read failure is isolated too', async () => {
  const client = clientFor({ good: parameters(), gone: parameters() })
  const lookup = client.readParameters
  client.readParameters = (key) => {
    if (key === 'gone') throw new Error('target disappeared')
    return lookup(key)
  }
  const { getHarmonyTargets } = await loadTargets(client)
  assert.deepEqual((await getHarmonyTargets()).map(({ key }) => key), ['good'])
})

for (const [label, input, expected] of [
  ['device prefix and build suffix', 'PSN-AL00 7.0.0.109(SP6C00E105R3P3)', '7.0.0.109'],
  ['prefix without parentheses', 'OpenHarmony 4.1.0', '4.1.0'],
  ['bare version', '5.0.0.22', '5.0.0.22'],
  ['bare version and spaced suffix', '5.0.0.22 (SP35)', '5.0.0.22'],
  ['repeated whitespace', ' \tPSN-AL00   7.0.0.109(SP6) \r\n', '7.0.0.109'],
  ['multiword product prefix', 'HarmonyOS NEXT 6.1.0.117(SP1)', '6.1.0.117'],
  ['missing value', undefined, ''],
  ['null value', null, ''],
  ['non-string value', 123, ''],
  ['blank value', ' \t ', ''],
  ['unrecognized text', 'unknown release', ''],
]) {
  test(`version compatibility: ${label}`, async () => {
    const props = parameters()
    props['const.product.software.version'] = input
    const { getHarmonyTargets } = await loadTargets(clientFor({ device: props, healthy: parameters() }))
    const targets = await getHarmonyTargets()
    assert.equal(targets.length, 2, 'Incomplete metadata must not hide connected devices')
    assert.equal(targets[0].ohosVersion, expected)
    assert.equal(targets[1].ohosVersion, '7.0.0.109')
  })
}

test('missing optional metadata preserves a selectable key and string IPC fields', async () => {
  const { getHarmonyTargets, logs } = await loadTargets(clientFor({ unnamed: {} }))
  assert.deepEqual(await getHarmonyTargets(), [
    { key: 'unnamed', name: 'unnamed', ohosVersion: '', sdkVersion: '', connectionGeneration: 1 },
  ])
  assert.ok(logs.some(({ level, args }) => level === 'warn' && args.includes('unnamed')))
})

test('parameter whitespace is removed from the display name and API version', async () => {
  const props = { ...parameters(), 'const.product.name': ' nova 15\n', 'const.ohos.apiversion': '26 ' }
  const { getHarmonyTargets } = await loadTargets(clientFor({ device: props }))
  assert.deepEqual(await getHarmonyTargets(), [
    { key: 'device', name: 'nova 15', ohosVersion: '7.0.0.109', sdkVersion: '26', connectionGeneration: 1 },
  ])
})

test('no connected devices has an informational diagnostic, not a read failure', async () => {
  const { getHarmonyTargets, logs } = await loadTargets(clientFor({}))
  assert.deepEqual(await getHarmonyTargets(), [])
  assert.ok(logs.some(({ level }) => level === 'info'))
  assert.ok(!logs.some(({ level }) => level === 'warn' || level === 'error'))
})

test('all failed devices reject with per-device causes and an aggregate diagnostic', async () => {
  const first = new Error('unauthorized')
  const second = new Error('transport closed')
  const { getHarmonyTargets, logs } = await loadTargets(clientFor({ first, second }))
  await assert.rejects(getHarmonyTargets(), /No HDC target parameters could be read/)
  for (const [key, error] of [['first', first], ['second', second]]) {
    assert.ok(logs.some(({ level, args }) => level === 'warn' && args.includes(key) && args.includes(error)))
  }
  assert.ok(logs.some(({ level, args }) => level === 'warn' && args.includes(2)))
})

test('list failure rejects with a diagnostic and can recover on the next refresh', async () => {
  const error = new Error('HDC server unavailable')
  let connected = false
  const client = { ...clientFor({ device: parameters() }), listTargets: async () => {
    if (!connected) throw error
    return ['device']
  } }
  const { getHarmonyTargets, logs } = await loadTargets(client)
  await assert.rejects(getHarmonyTargets(), /Failed to list HDC targets/)
  assert.ok(logs.some(({ level, args }) => level === 'error' && args.includes(error)))
  connected = true
  assert.deepEqual((await getHarmonyTargets()).map(({ key }) => key), ['device'])
})

test('disconnect and reconnect do not retain a failed target or stale parameters', async () => {
  const entries = { device: parameters() }
  const { getHarmonyTargets } = await loadTargets(clientFor(entries))
  const first = await getHarmonyTargets()
  assert.equal(first.length, 1)
  assert.equal((await getHarmonyTargets())[0].connectionGeneration, first[0].connectionGeneration)
  entries.device = new Error('disconnected')
  await assert.rejects(getHarmonyTargets(), /No HDC target parameters could be read/)
  delete entries.device
  assert.deepEqual(await getHarmonyTargets(), [])
  entries.device = parameters('PSN-AL00 7.0.0.110(SP7)')
  const replacement = (await getHarmonyTargets())[0]
  assert.equal(replacement.ohosVersion, '7.0.0.110')
  assert.notEqual(replacement.connectionGeneration, first[0].connectionGeneration)
})

test('startup and refresh follow a running HDC server when its port changes', async () => {
  let port = 55578
  const ports = []
  const client = {
    async listTargets() { ports.push(this.options.port); return [] },
  }
  const { getHarmonyTargets } = await loadTargets(client, async () => port)
  await getHarmonyTargets()
  port = 45670
  await getHarmonyTargets()
  port = undefined
  await getHarmonyTargets()
  assert.deepEqual(ports, [55578, 45670, 8710])
})

test('late discovery from a replaced HDC client cannot publish device keys', async () => {
  const pending = Promise.withResolvers()
  const started = Promise.withResolvers()
  let port = 55578
  const client = {
    async listTargets() {
      if (this.options.port === 55578) {
        started.resolve()
        return pending.promise
      }
      return ['new']
    },
    readParameters: key => parameters(key === 'new' ? '6.0.0' : '5.0.0'),
  }
  const f = await loadTargets(client, async () => port)
  const published = []
  f.deviceEvents.on('targets', keys => published.push(Array.from(keys)))
  const oldResult = f.getHarmonyTargets()
  await started.promise
  port = 45670
  assert.equal((await f.getHarmonyTargets())[0].key, 'new')
  const rejected = assert.rejects(oldResult, /HDC server changed/)
  pending.resolve(['old'])
  await rejected
  assert.deepEqual(published, [[], ['new']])
})

test('a retired HDC tracker cannot send its queued renderer notification', async () => {
  const { EventEmitter } = require('node:events')
  const scheduled = []
  const trackers = new Map()
  let port = 55578
  const f = await loadTargets({
    async trackTargets() {
      const tracker = Object.assign(new EventEmitter(), { end() {} })
      trackers.set(this.options.port, tracker)
      return tracker
    },
    listTargets: async () => [],
  }, async () => port, { schedule: fn => scheduled.push(fn) })
  trackers.get(port).emit('add', 'same-key')
  assert.equal(scheduled.length, 1)
  port = 45670
  await f.getHarmonyTargets()
  scheduled.shift()()
  assert.deepEqual(f.notifications, [])
  trackers.get(port).emit('add', 'same-key')
  scheduled.shift()()
  assert.deepEqual(f.notifications, [['main', 'changeTarget']])
})

test('tracker failure keeps the already queued removal notification for the same client', async () => {
  const { EventEmitter } = require('node:events')
  const scheduled = []
  const trackers = []
  const f = await loadTargets({
    async trackTargets() {
      const tracker = Object.assign(new EventEmitter(), { end() {} })
      trackers.push(tracker)
      return tracker
    },
    listTargets: async () => [],
  }, undefined, { schedule: fn => scheduled.push(fn) })
  trackers[0].emit('remove', 'gone')
  trackers[0].emit('error', new Error('disconnected'))
  await f.getHarmonyTargets()
  assert.equal(trackers.length, 2)
  scheduled.shift()()
  assert.deepEqual(f.notifications, [['main', 'changeTarget']])
})

test('a cancelled discovery stops waiting for a shared tracker without cancelling another reader', async () => {
  const opening = Promise.withResolvers()
  let starts = 0, lists = 0
  const f = await loadTargets({
    trackTargets() { starts++; return opening.promise },
    async listTargets() { lists++; return ['same'] },
    readParameters: () => parameters(),
  })
  const controller = new AbortController()
  const cancelled = f.getSnapshot(controller.signal)
  const manual = f.getHarmonyTargets()
  await new Promise(resolve => setImmediate(resolve))
  controller.abort(Error('discovery cancelled'))
  const result = await Promise.race([
    cancelled.catch(error => error.message),
    new Promise(resolve => setImmediate(() => resolve('still waiting'))),
  ])
  opening.resolve({ on() {}, end() {} })
  assert.equal(result, 'discovery cancelled')
  assert.equal((await manual)[0].key, 'same')
  assert.deepEqual([starts, lists], [1, 1])
})

test('a silent tracker times out before the discovery budget and its late connection cannot own the retry', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const opening = Promise.withResolvers()
  let starts = 0, lists = 0, ends = 0
  const f = await loadTargets({
    async trackTargets() { return ++starts === 1 ? opening.promise : { on() {}, end() {} } },
    async listTargets() { lists++; return ['same'] },
    readParameters: () => parameters(),
  })
  const { getDevices } = require('./helpers/load-automation.cjs')('src/main/lib/devices/index.ts', {
    electron: {}, 'share/main/lib/util': {}, '../ios-provisioning': {},
    '../hdc': { getHarmonyTargetSnapshot: f.getSnapshot },
    './android': { discoverAndroid: async () => ({ targets: [{ key: 'android:ready', platform: 'android' }] }) },
    './ios-usbmux': { discoverIos: async () => [] },
    '../../window/nativeMirror': { nativeMirrors: { list: () => [], reconcileIos() {} } },
    '../../window/screencast': { listSessions: () => [] },
  })
  const discovery = getDevices()
  const pending = f.getHarmonyTargets()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(lists, 0)
  t.mock.timers.tick(5000)
  await assert.rejects(pending, /tracker unavailable/)
  const partial = await discovery
  assert.deepEqual(partial.errors, ['harmony'])
  assert.deepEqual(partial.targets.map(item => item.key), ['android:ready'])
  const replacement = await f.getSnapshot()
  assert.equal(replacement.targets[0].key, 'same')
  opening.resolve({ on() {}, end() { ends++ } })
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual([starts, lists, ends], [2, 1, 1])
  assert.ok(replacement.isCurrent())
})

test('a tracker transport error retires an inventory even when the server address is unchanged', async () => {
  const { EventEmitter } = require('node:events')
  const trackers = []
  const reading = Promise.withResolvers()
  const started = Promise.withResolvers()
  let waitForReply = false
  const f = await loadTargets({
    async trackTargets() {
      const tracker = Object.assign(new EventEmitter(), { end() {} })
      trackers.push(tracker)
      return tracker
    },
    listTargets: async () => ['one'],
    readParameters() {
      if (!waitForReply) return parameters('6.0.0')
      started.resolve()
      return reading.promise
    },
  })
  let trackerLosses = 0
  f.deviceEvents.on('trackerLost', () => { trackerLosses++ })
  const first = await f.getSnapshot()
  waitForReply = true
  const delayed = assert.rejects(f.getSnapshot(), /HDC server changed during enumeration/)
  await started.promise
  trackers[0].emit('error', new Error('tracker fixture disconnected'))
  assert.equal(trackerLosses, 1)
  reading.resolve(parameters('6.0.0'))
  await delayed
  assert.equal(first.isCurrent(), false)
  assert.equal(first.ownsTarget('one'), false)
  waitForReply = false
  const fresh = await f.getSnapshot()
  assert.equal(trackers.length, 2)
  assert.equal(fresh.isCurrent(), true)
  assert.equal(fresh.ownsTarget('one'), true)
})

test('an observed HDC removal filters only that device from already read and in-flight inventories', async () => {
  const { EventEmitter } = require('node:events')
  const tracker = Object.assign(new EventEmitter(), { end() {} })
  const pending = Promise.withResolvers()
  const started = Promise.withResolvers()
  let hold = false
  const f = await loadTargets({
    trackTargets: async () => tracker,
    listTargets: async () => ['keep', 'gone'],
    readParameters(key) {
      if (!hold || key === 'keep') return parameters('6.0.0')
      started.resolve()
      return pending.promise
    },
  }, undefined, { schedule: () => {} })
  const snapshot = await f.getSnapshot()
  assert.equal(snapshot.isCurrent(), true)
  hold = true
  const read = f.getSnapshot()
  await started.promise
  tracker.emit('remove', 'gone')
  pending.resolve(parameters('6.0.0'))
  assert.deepEqual(Array.from((await read).targets, ({ key }) => key), ['keep'])
  assert.equal(snapshot.isCurrent(), true)
  assert.equal(snapshot.ownsTarget('keep'), true)
  assert.equal(snapshot.ownsTarget('gone'), false)
})

test('a new discovered HDC PID on the same port replaces the target snapshot owner', async () => {
  let pid = '123'
  const switched = []
  const f = await loadTargets({ listTargets: async () => [] }, async report => {
    report?.(pid)
    return 55578
  })
  f.deviceEvents.on('serverChanged', port => switched.push(port))
  await f.getHarmonyTargets()
  pid = '456'
  await f.getHarmonyTargets()
  await f.getHarmonyTargets()
  assert.deepEqual(switched, [55578])
})

test('an overview stops before reading remaining fields after an HDC server change', async () => {
  let port = 55578
  const first = Promise.withResolvers()
  const started = Promise.withResolvers()
  const commands = []
  const f = await loadTargets({
    listTargets: async () => [],
    readParameters: (_key, command, options) => {
      commands.push([command, options.port])
      if (command === 'param get') {
        started.resolve()
        return first.promise
      }
      return ''
    },
  }, async () => port)
  const old = f.getHarmonyOverview('same-key')
  await started.promise
  port = 45670
  await f.getHarmonyTargets()
  const rejected = assert.rejects(old, /HDC server changed/)
  first.resolve({})
  await rejected
  assert.deepEqual(commands, [['param get', 55578]])
})

test('the configured HDC executable and terminal directory use the same setting', async () => {
  const path = require('node:path')
  const binary = path.resolve('fixtures', 'HDC tools', 'hdc.exe')
  const settings = { hdcPath: binary }
  const calls = []
  const ports = []
  const launch = {
    exec(command, options) {
      calls.push([command, options.cwd])
      return { once() {}, unref() {} }
    },
  }
  const f = await loadTargets({
    async listTargets() { ports.push(this.options.bin); return [] },
  }, undefined, {
    settings, launch, platform: 'win32', exists: file => file === binary,
  })
  await f.getHarmonyTargets()
  f.openCli()
  settings.hdcPath = 'hdc'
  f.openCli()
  assert.deepEqual(ports, [binary])
  assert.deepEqual(calls, [['start cmd', path.dirname(binary)], ['start cmd', 'hdc']])
})

test('will-quit waits once for the selected local HDC shutdown after earlier cleanup', async () => {
  let port
  const stops = []
  const finish = Promise.withResolvers()
  const didQuit = Promise.withResolvers()
  const settings = { killHdcWhenExit: false }
  const f = await loadTargets({ listTargets: async () => [] }, async () => port, {
    settings,
    stopServer: port => { stops.push(port); return finish.promise },
    quit: () => didQuit.resolve(),
  })
  let prevented = 0
  const event = { defaultPrevented: false, preventDefault: () => { prevented++ } }
  f.willQuit(event)
  settings.killHdcWhenExit = true
  f.willQuit({ ...event, defaultPrevented: true })
  port = 55578
  await f.getHarmonyTargets()
  f.willQuit(event)
  assert.deepEqual(stops, [])
  assert.equal(prevented, 0)
  port = undefined
  await f.getHarmonyTargets()
  f.willQuit(event)
  f.willQuit(event)
  assert.deepEqual(stops, [8710])
  assert.equal(prevented, 2)
  finish.resolve(true)
  await didQuit.promise
  f.willQuit(event)
  assert.deepEqual(stops, [8710])
  assert.equal(prevented, 2)
})

test('HDC shutdown rechecks the PID owner and current port instead of using cached discovery', async () => {
  const { EventEmitter } = require('node:events')
  const { load } = require('./helpers/overview-fixture.cjs')
  const calls = []
  const checks = []
  let port = 8710
  let listener = 55578
  const api = load('src/main/lib/hdc/serverPort.ts', {
    'node:fs/promises': { readFile: async () => '123\n' },
    'node:net': { createConnection(options) {
      checks.push(options.port)
      const socket = Object.assign(new EventEmitter(), {
        read() {
          const prefix = Buffer.alloc(12)
          prefix.writeUInt32BE(16)
          prefix.write('OHOS HDC', 4)
          return prefix
        },
        destroy() {},
      })
      setImmediate(() => socket.emit('readable'))
      return socket
    } },
    'node:child_process': {
      execFile(command, args, _options, finish) {
        assert.equal(command, 'powershell.exe')
        const query = args.at(-1)
        if (query.includes('Get-NetTCPConnection')) {
          assert.match(query, /-OwningProcess 123/)
          finish(null, { stdout: String(listener) })
        } else {
          assert.match(query, /GetOwnerSid/)
          finish(null, { stdout: `hdc.exe -m -s 127.0.0.1:${port}` })
        }
      },
    },
  }, { process: { platform: 'win32', kill: (...args) => calls.push(args) } })
  assert.equal(await api.detectServerPort(), 8710)
  port = 55578
  assert.equal(await api.stopLocalHdcServer(8710), false)
  assert.deepEqual(calls, [])
  port = 8710
  assert.equal(await api.stopLocalHdcServer(8710), false)
  assert.deepEqual(calls, [])
  assert.deepEqual(checks, [])
  listener = 8710
  assert.equal(await api.stopLocalHdcServer(8710), true)
  assert.deepEqual(calls, [[123, 'SIGKILL']])
  assert.deepEqual(checks, [8710])
})

test('recognizes local HDC daemon arguments and rejects client or remote addresses', () => {
  const { load } = require('./helpers/overview-fixture.cjs')
  const { parseServerPort } = load('src/main/lib/hdc/serverPort.ts')
  for (const address of ['::ffff:127.0.0.1:55578', '127.0.0.1:55578', '"localhost:55578"', '55578']) {
    assert.equal(parseServerPort('hdc -m -s ' + address), 55578)
  }
  for (const args of ['-s 8710 list targets', '-m', '-m -s 192.0.2.1:55578', '-m -s 70000', '-m -s 0']) {
    assert.equal(parseServerPort('hdc ' + args), undefined)
  }
})

test('a foreground HDC daemon with no -s is recognized by its greeting among its own listeners', async t => {
  const net = require('node:net')
  const { once } = require('node:events')
  const { load, frame } = require('./helpers/overview-fixture.cjs')
  const { resolveServerPort } = load('src/main/lib/hdc/serverPort.ts')
  const forwarded = net.createServer(socket => socket.end('not a control channel'))
  const shortReply = net.createServer(socket => socket.end('x'))
  const control = net.createServer(socket => {
    const hello = Buffer.alloc(16)
    hello.write('OHOS HDC')
    const greeting = frame(hello)
    socket.write(greeting.subarray(0, 7))
    setImmediate(() => socket.end(greeting.subarray(7)))
  })
  for (const server of [forwarded, shortReply, control]) {
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    t.after(() => new Promise(resolve => server.close(resolve)))
  }
  const listeners = async () => [forwarded.address().port, shortReply.address().port, control.address().port]
  assert.equal(await resolveServerPort('hdc -m', listeners), control.address().port)
  assert.equal(await resolveServerPort('hdc -s 8710 list targets', listeners), undefined)
})

test('a delayed tracker inventory cannot retire a newer same-key connection', async t => {
  const { EventEmitter } = require('node:events')
  const { setImmediate: nextTurn } = require('node:timers/promises')
  const { Hdc } = require('@scrcpy-plus/hdc-client')
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const client = Hdc.createClient()
  const replies = []
  client.connection = async () => ({
    socket: Object.assign(new EventEmitter(), { destroy() {} }), end() {}, async send() {},
    readValue() {
      const pending = Promise.withResolvers()
      replies.push(pending)
      return pending.promise
    },
  })
  let keys = ['same', 'keep']
  const f = await loadTargets({
    trackTargets: async begin => {
      const tracker = await client.trackTargets(begin)
      t.after(() => tracker.end())
      return tracker
    },
    listTargets: async () => keys,
    readParameters: () => parameters(),
  }, undefined, { schedule() {} })
  await nextTurn()
  const polls = []
  f.deviceEvents.on('trackerSnapshot', snapshot => polls.push([...snapshot]))
  replies[0].resolve(Buffer.from(keys.join('\n')))
  await nextTurn()
  const removed = []
  f.deviceEvents.on('remove', key => removed.push(key))
  const first = await f.getSnapshot()
  t.mock.timers.tick(1000)
  await nextTurn()
  assert.equal(replies.length, 2)
  keys = ['keep']
  await f.getSnapshot()
  keys = ['same', 'keep']
  const replacement = await f.getSnapshot()
  assert.notEqual(first.targets[0].connectionGeneration, replacement.targets[0].connectionGeneration)
  assert.equal(first.targets[1].connectionGeneration, replacement.targets[1].connectionGeneration)
  replies[1].resolve(Buffer.from('[Empty]'))
  await nextTurn()
  assert.deepEqual(polls, [['same', 'keep']], 'manual reads and superseded polls are not tracker ticks')
  assert.deepEqual(removed, ['same'])
  assert.ok(replacement.ownsTarget('same'))
  assert.ok(first.ownsTarget('keep'))
  assert.equal((await f.getSnapshot()).targets[0].connectionGeneration, replacement.targets[0].connectionGeneration)
  t.mock.timers.tick(1000)
  await nextTurn()
  replies[2].resolve(Buffer.from('keep'))
  await nextTurn()
  t.mock.timers.tick(1000)
  await nextTurn()
  replies[3].resolve(Buffer.from('keep'))
  await nextTurn()
  assert.deepEqual(polls, [['same', 'keep'], ['keep'], ['keep']])
  assert.deepEqual(removed, ['same', 'same'])
  assert.equal(replacement.ownsTarget('same'), false)
  assert.ok(first.ownsTarget('keep'))
})
