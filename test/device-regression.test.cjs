// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const { execFileSync, spawnSync } = require('node:child_process')
const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')

const load = name => import('./device-regression/' + name + '.mjs')
const config = { devices: { android: 'android:one', ios: 'ios:two', harmony: 'three' } }
const hash = bytes => createHash('sha256').update(bytes).digest('hex')
const step = (_, perform) => perform()

test('real-device actions require an explicit run and exact platform/device match', async () => {
  const { options, targets, selectedDevice } = await load('config')
  assert.ok(!options([]).run)
  for (const args of [['--run', '--plan'], ['--run', '--list'], ['--replug'],
    ['--platform', 'unknown'], ['--platform', 'ios', '--platform', 'ios'], ['--unknown'],
    ['--run', '--platform', 'harmony', '--replace-existing']]) {
    assert.throws(() => options(args))
  }
  const [t] = targets(config, ['android'])
  assert.equal(t.key, config.devices.android)
  assert.throws(() => targets({}, ['ios']))
  assert.throws(() => targets({ devices: { ios: 'same', harmony: 'same' } }))
  assert.throws(() => targets({ ...config, harmonyBundle: 'org.example.other' }))
  const device = { key: t.key, state: 'ready', platform: 'android', transport: 'usb' }
  const match = (devices, errors = []) => selectedDevice({ devices, errors }, t)
  assert.equal(match([{ ...device, key: 'other' }, device]), device)
  assert.throws(() => match([device, device]))
  assert.throws(() => match([{ ...device, state: 'offline' }]))
  assert.throws(() => match([{ ...device, platform: 'harmony' }]))
  assert.throws(() => match([device], [{ platform: 'android' }]))
})

test('offline plan from another directory never requires SDKs, keys or Electron launch', async () => {
  const entry = path.resolve(__dirname, '../script/verify-devices.mjs')
  const plan = execFileSync(process.execPath, [entry, '--plan', '--platform', 'harmony'],
    { cwd: os.tmpdir(), encoding: 'utf8' })
  assert.match(plan, /Offline plan only/)
  assert.match(plan, /harmony remote/)
  assert.doesNotMatch(plan, /ios |android |PASS/)
})

test('phone MCP only runs the scoped fixture with one explicit Android device', async () => {
  const { options } = await load('config')
  for (const args of [[], ['--run'], ['--plan'], ['--platform', 'android'], ['--run', '--platform', 'ios']]) {
    assert.throws(() => options([...args, '--phone-mcp']))
  }
  const flags = ['--platform', 'android', '--phone-mcp']
  assert.equal(options(['--run', ...flags]).phoneMcp, true)
  const plan = execFileSync(process.execPath, [path.resolve(__dirname, '../script/verify-devices.mjs'),
    '--plan', ...flags], { encoding: 'utf8' })
  assert.match(plan, /SP Check only.*embedded MCP.*tap.*text.*disconnect.*uninstall.*inventory/)
  assert.doesNotMatch(plan, /upgrade|WebViews|overview|PASS/)
})

test('long iPhone regression requires explicit iOS selection and a run or an offline plan', async () => {
  const { options } = await load('config')
  const args = ['--ios-stability']
  for (const flags of [[], ['--run'], ['--platform', 'ios'], ['--run', '--platform', 'android'],
    ['--run', '--platform', 'ios', '--platform', 'harmony']]) {
    assert.throws(() => options([...flags, ...args]))
  }
  const selected = ['--platform', 'ios', ...args]
  assert.equal(options(['--run', ...selected]).iosStability, true)
  const plan = execFileSync(process.execPath, [path.resolve(__dirname, '../script/verify-devices.mjs'),
    '--plan', ...selected], { cwd: os.tmpdir(), encoding: 'utf8' })
  assert.match(plan, /24 rotations.*30 minutes/)
})

test('the longer iPhone prompt window still rejects a replacement fixture before any input', async () => {
  const { Device } = await load('device')
  const target = { platform: 'ios', bundle: 'fixture' }
  const client = { cli: async op => {
    assert.equal(op, 'apps.top')
    return { name: 'fixture', pid: 19 }
  } }
  assert.equal(new Device(target, [], client).promptTimeoutMs, 90000)
  const phone = new Device(target, [], client, { iosStability: true })
  assert.equal(phone.promptTimeoutMs, 300000)
  phone.pid = 18
  await assert.rejects(phone.foreground(true), /restarted/)
})

test('the iPhone observer remembers brief outages even if the same view is running again', async () => {
  const { observeMirror } = await load('ios-stability')
  for (const state of ['disconnected', 'error', 'starting', 'stopped']) {
    let send
    const view = {}
    await observeMirror(view, {
      on(name, handler) {
        assert.equal(name, 'nativeMirrorState')
        send = handler
        return () => { send = undefined }
      },
      async nativeMirrorInfo() { return { target: { key: 'ios:two' }, state: 'running' } },
    })
    const monitor = view.iosStability
    assert.equal(monitor.interruptions, 0)
    send({ state: 'running', videoMode: 'screenshot' })
    assert.equal(monitor.interruptions, 0)
    send({ state })
    send({ state: 'running' })
    assert.equal(monitor.interruptions, 1)
    monitor.stop()
    assert.equal(send, undefined)
    assert.equal(view.iosStability, undefined)
  }
})

test('the iPhone soak requires advancing portrait frames and a continuous observation window', async () => {
  const { createSoak } = await load('ios-stability')
  let ms = 0, sequence = 0, checks = 0
  const frame = async () => ({ sequence: ++sequence, rotation: 0, width: 3, height: 6 })
  const time = { now: () => ms, wait: async n => { ms += n } }
  const observe = read => createSoak({ frame: read }, async () => { checks++ }, time)
  const minute = observe(frame)
  const stats = await minute(60000)
  assert.ok(ms >= 60000 && checks >= 12 && sequence >= 12)
  assert.deepEqual(stats, { samples: 13, first: 1, last: 13, maxGapMs: 5000 })
  assert.deepEqual(await minute(60000), { samples: 12, first: 14, last: 25, maxGapMs: 5000 })
  assert.equal(ms, 120000)
  const sample = read => observe(read)(60000)
  await assert.rejects(sample(async () => ({ ...await frame(), sequence: 42 })), /advancing/)
  await assert.rejects(sample(async () => ({ ...await frame(), rotation: 90 })), /portrait/)
  await assert.rejects(sample(async () => { ms += 30000; return frame() }), /gap/)
})

test('a minute checkpoint cannot hide a frozen frame or long gap', async () => {
  const { createSoak } = await load('ios-stability')
  for (const failure of ['sequence', 'gap']) {
    let ms = 0, sequence = 0
    const frame = async () => ({ sequence: ++sequence, rotation: 0, width: 3, height: 6 })
    const minute = createSoak({ frame }, async () => {}, { now: () => ms, wait: async n => { ms += n } })
    await minute(60000)
    if (failure === 'sequence') sequence--
    else ms += 16000
    await assert.rejects(minute(60000), failure === 'sequence' ? /advancing/ : /gap/)
  }
})

test('slow observer checks cannot mask a gap between frame reads or count toward the requested duration', async () => {
  const { createSoak } = await load('ios-stability')
  let ms = 0
  const time = { now: () => ms, wait: async n => { ms += n } }
  const frame = async () => ({ sequence: ms, rotation: 0, width: 3, height: 6 })
  const soak = delay => createSoak({ frame }, async () => { ms += delay(ms) }, time)
  await assert.rejects(soak(t => t === 0 ? 11000 : 0)(60000), /gap/)
  ms = 0
  const stats = await soak(t => t === 5000 ? 1000 : 0)(6000)
  assert.deepEqual(stats, { samples: 3, first: 0, last: 11000, maxGapMs: 6000 })
  ms = 0
  await assert.rejects(soak(t => t === 5000 ? 16000 : 0)(5000), /observer/)
})

test('CLI arguments preserve spaces, flags, negative deltas and Unicode without a shell', async () => {
  const { cliArgs } = await load('client')
  assert.deepEqual(cliArgs('apps.install', { device: 'test', path: 'a & b/中文 app.apk' }),
    ['apps', 'install', '--device=test', '--path=a & b/中文 app.apk'])
  assert.deepEqual(cliArgs('input.scroll', { dx: -0.46, dy: 0 }), ['input', 'scroll', '--dx=-0.46', '--dy=0'])
  assert.deepEqual(cliArgs('apps.list', { userOnly: true }), ['apps', 'list', '--user-only'])
  assert.deepEqual(cliArgs('apps.info', { androidUserId: 0 }), ['apps', 'info', '--android-user-id=0'])
  assert.throws(() => cliArgs('input.tap', { x: NaN }))
})

test('SP Check uses the requested Android platform without falling back to a different SDK', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'SP Check sdk '))
  t.after(() => fs.rm(dir, { recursive: true, force: true }))
  for (const name of ['script/build-test-apps.mjs', 'test/device-apps/build.py', 'test/device-apps/apps.json']) {
    const file = path.join(dir, name)
    await fs.mkdir(path.dirname(file), { recursive: true })
    await fs.copyFile(path.resolve(__dirname, '..', name), file)
  }
  const jar = path.join(dir, 'platforms/android-36/android.jar')
  await fs.mkdir(path.dirname(jar), { recursive: true })
  await fs.writeFile(jar, '')
  function failure(platform) {
    const env = { ...process.env, ANDROID_HOME: dir, SP_ANDROID_BUILD_TOOLS: '' }
    if (platform === undefined) delete env.ANDROID_PLATFORM
    else env.ANDROID_PLATFORM = platform
    const run = spawnSync(process.execPath, ['script/build-test-apps.mjs', '--unsigned', '--platform', 'android'],
      { cwd: dir, env, encoding: 'utf8' })
    assert.equal(run.status, 1, run.stderr)
    return run.stderr
  }
  assert.match(failure(), /platforms;android-35/)
  // Only the selected jar exists. No real compiler or signing tools are run.
  assert.match(failure('36'), /Install Android SDK build-tools/)
  assert.match(failure('37'), /platforms;android-37/)
  assert.match(failure('36/../android-36'), /ANDROID_PLATFORM/)
})

test('package verification accepts a relocated pair and rejects tampering, wrong bundle and traversal', async t => {
  const { loadPackages, targets } = await load('config')
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'SP 检查 '))
  t.after(() => fs.rm(dir, { recursive: true, force: true }))
  const [phone] = targets(config, ['android'])
  const base = path.join(dir, 'apps/android')
  await fs.mkdir(base, { recursive: true })
  const packages = []
  for (const version of ['1.0.0', '1.0.1']) {
    const name = 'SPCheck-' + version + '.apk'
    packages.push({ name, version, sha256: hash(version) })
    await fs.writeFile(path.join(base, name), version)
  }
  const write = changes => fs.writeFile(path.join(base, 'manifest.json'),
    JSON.stringify({ platform: 'android', bundle: phone.bundle, signed: true, packages, ...changes }))
  for (const changes of [{ signed: false }, { bundle: 'another.app' }, { packages: packages.slice(1) },
    { packages: [{ ...packages[0], name: '../another.apk' }, packages[1]] }]) {
    await write(changes)
    await assert.rejects(loadPackages(phone, dir))
  }
  await write()
  assert.equal((await loadPackages(phone, dir)).length, 2)
  await fs.writeFile(path.join(base, packages[0].name), 'other contents')
  await assert.rejects(loadPackages(phone, dir), /changed/)
})

test('app inventory uses the measured baseline and detects unrelated edits at equal counts', async () => {
  const { checkInventory } = await load('device')
  const base = ['z', 'a']
  checkInventory(base, ['a', 'z', 'sp'], 'sp', true)
  checkInventory(base, ['a', 'z'], 'sp', false)
  assert.throws(() => checkInventory(base, ['a', 'sp'], 'sp', false))
  assert.throws(() => checkInventory(base, ['a', 'a', 'sp'], 'sp', true))
  assert.deepEqual(base, ['z', 'a'])
})

test('XCTest button centers scale to the current frame, ignoring nested title labels', async () => {
  const { layoutOf, pointFor } = await load('observations')
  const node = (type, label) => ({ type, label, rect: { x: 32, y: 28, width: 160, height: 40 } })
  const ui = layoutOf({ platform: 'ios', title: 'SPProof iPhone' }, JSON.stringify({
    screenWidth: 900, screenHeight: 400, elements: [
      node('StaticText', 'SPProof iPhone'), node('XCUIElementTypeButton', 'Tap 7'), node('StaticText', 'Tap 7'),
    ],
  }))
  assert.equal(ui.taps, 7)
  const frame = { width: 1350, height: 600 }
  assert.deepEqual(pointFor(ui, frame, 'Tap 7'), { x: 168, y: 72 })
  assert.throws(() => pointFor(ui, { width: 600, height: 1350 }, 'Tap 7'), /geometry/)
  ui.nodes.push(ui.nodes[1])
  assert.throws(() => pointFor(ui, frame, 'Tap 7'), /ambiguous/)
})

test('Android and Harmony XML use screen bounds, refuse wrong pages or ambiguous geometry', async () => {
  const { layoutOf, pointFor } = await load('observations')
  const xml = '<hierarchy bounds="[0,0][1080,2170]"><node text="SPProof Android" bounds="[10,15][190,44]"/>' +
    '<node text="Tap 0" bounds="[410,235][670,365]"/><node text="F1 C0 P1" bounds="[10,15][120,40]"/></hierarchy>'
  const target = { platform: 'android', title: 'SPProof Android' }
  const ui = layoutOf(target, xml, [1080, 2400])
  assert.equal(ui.flags, 'F1 C0 P1')
  assert.deepEqual(pointFor(ui, { width: 540, height: 1200 }, 'Tap 0'), { x: 270, y: 150 })
  assert.throws(() => layoutOf(target, xml, [2000, 2300]))
  assert.throws(() => layoutOf(target, xml.replace('Android', 'Other')))
  const harmony = layoutOf({ platform: 'harmony', title: 'SPProof Harmony' },
    xml.replace('Android', 'Harmony').replace('text="Tap', 'description="Tap'))
  assert.equal(harmony.height, 2170)
})

test('the CLI and MCP assertions check Unicode, isolation, target identity and complete DOM', async () => {
  const { webTargets, checkDom } = await load('observations')
  const rows = ['A', 'B'].map(id => ({ id, title: 'SPWeb-' + id + '-726' }))
  assert.ok(webTargets(rows, 2))
  assert.ok(webTargets([], 0))
  assert.ok(!webTargets([rows[0], rows[0]], 2))
  assert.ok(!webTargets(rows, 1))
  const [a, b] = await Promise.all(['one', 'two'].map(name =>
    fs.readFile(path.join(__dirname, 'device-apps/shared', name + '.html'))))
  checkDom({ bytes: a, truncated: false }, 'A')
  checkDom({ bytes: b, truncated: false }, 'B')
  assert.throws(() => checkDom({ bytes: a, truncated: true }, 'A'))
  assert.throws(() => checkDom({ bytes: b }, 'A'))
  assert.throws(() => checkDom({ bytes: Buffer.concat([a, b]) }, 'A'))
})

test('capture checks decode the current PNG and reject stale, blank or mismatched frames', async () => {
  const { frameOf } = await load('observations')
  const { PNG } = require('playwright-core/lib/utilsBundle')
  const image = new PNG({ width: 64, height: 64 })
  const frame = { frameId: 'f', sequence: 1, width: 64, height: 64, stale: false }
  image.data.fill(0)
  assert.throws(() => frameOf({ ...frame, bytes: PNG.sync.write(image) }), /Blank/)
  for (let i = 0; i < image.data.length; i += 4) image.data.writeUInt32BE(i, i)
  frame.bytes = PNG.sync.write(image)
  assert.equal(frameOf(frame).frameId, 'f')
  assert.throws(() => frameOf({ ...frame, stale: true }))
  assert.throws(() => frameOf({ ...frame, height: 65 }))
})

test('preflight refuses a pre-existing application before writes and isolates Android users', async () => {
  const { targets } = await load('config')
  const { Device } = await load('device')
  const [target] = targets(config, ['android'])
  const seen = []
  let user = '0'
  const ready = { ...target, state: 'ready', transport: 'usb' }
  const client = {
    async sameInstance() {},
    async cli(op) {
      seen.push(op)
      if (op === 'devices.list') return { devices: [ready], errors: [] }
      if (op === 'devices.capabilities') return { ...ready, capabilities: new Proxy({}, { get: () => ({ available: true }) }) }
      if (op === 'shell.run') return { exitCode: 0, output: user }
      if (op === 'apps.list') return ['user.app', target.bundle]
      throw Error('Unexpected operation ' + op)
    },
  }
  const d = new Device(target, [], client)
  await assert.rejects(d.preflight(), /already installed/)
  user = '11'
  await assert.rejects(d.appAction('clear-data'), /user changed/)
  assert.ok(!seen.some(op => ['apps.install', 'apps.clear-data', 'apps.uninstall'].includes(op)))
})

test('Android package requests retain user zero across a switch during apps.info', async t => {
  const { Device } = await load('device')
  const { targets } = await load('config')
  const [target] = targets(config, ['android'])
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'sp-android-'))
  t.after(() => fs.rm(dir, { recursive: true, force: true }))
  const file = path.join(dir, 'test.apk')
  await fs.writeFile(file, 'test')
  let changed = false, installed = false, user = '0'
  const calls = []
  async function send(op, args) {
    if (op === 'devices.list') return { devices: [{ ...target, transport: 'usb', state: 'ready' }], errors: [] }
    if (op === 'sessions.list') return []
    if (op === 'shell.run') return { output: user, exitCode: 0 }
    calls.push(op)
    assert.equal(args.androidUserId, 0)
    if (String(args.androidUserId) !== user) throw Error('Android user changed')
    if (op === 'apps.list') return installed ? [target.bundle] : []
    if (op === 'apps.install') {
      installed = true
      return { completed: true }
    }
    if (op === 'apps.info') {
      if (changed) user = '11'
      return { bundleName: target.bundle, label: 'SP Check', versionName: '1.0.0',
        mainAbility: target.bundle + '/.MainActivity' }
    }
    assert.fail('Unexpected write')
  }
  const phone = new Device(target, [{ file, version: '1.0.0', sha256: hash('test') }],
    { async sameInstance() {}, cli: send, tool: send })
  Object.assign(phone, { baseline: [], userApps: [], user })
  await phone.install(0)
  changed = true
  await assert.rejects(phone.appAction('clear-data', 'tool'), /user changed/)
  assert.deepEqual(calls, ['apps.list', 'apps.list', 'apps.install', 'apps.info', 'apps.list',
    'apps.list', 'apps.info', 'apps.clear-data'])
})

for (const timing of ['before start', 'after start', 'after release']) {
  test('a foreign mirror acquired ' + timing + ' prevents destructive cleanup', async () => {
    const { AutomationSessions } = require('./helpers/load-automation.cjs')('src/main/automation/sessions.ts')
    const { cleanup } = await load('runner')
    const { Device } = await load('device')
    const { targets } = await load('config')
    const [target] = targets(config, ['harmony'])
    const registry = new AutomationSessions('desktop')
    const context = clientId => ({ clientId, signal: new AbortController().signal, deadline: Date.now() + 10000 })
    const open = async () => {
      const id = registry.register(target, { async close() {}, show() {}, hide() {} }, false)
      registry.setState(id, 'running')
    }
    const writes = []
    const client = {
      async sameInstance() {},
      async cli(op, data) {
        if (op === 'sessions.start') return registry.start(target, context('ours'), open)
        if (op === 'sessions.wait') return registry.get(data.session)
        if (op === 'sessions.release') return registry.releaseLease(data.lease, context('ours'))
        if (op === 'sessions.leases') return registry.leases('ours')
        if (op === 'sessions.list') return registry.list()
        if (op === 'apps.top') return { name: target.bundle, pid: 42 }
        if (op === 'devices.list') return { devices: [{ ...target, state: 'ready' }], errors: [] }
        if (op === 'apps.info') return { label: 'SP Check', bundleName: target.bundle, versionName: '1.0.0', mainAbility: 'EntryAbility' }
        writes.push(op)
        return { completed: true }
      },
    }
    const phone = new Device(target, [], client)
    Object.assign(phone, { pid: 42, installed: '1.0.0', inventory: async () => {} })
    const other = () => registry.start(target, context('other'), open)
    if (timing === 'before start') {
      await other()
      await assert.rejects(phone.start(), /another|shared/i)
    } else {
      await phone.start()
      if (timing === 'after start') {
        await other()
        await assert.rejects(phone.release(), /another|shared|active/i)
      } else {
        await phone.release()
        await other()
      }
    }
    await assert.rejects(cleanup(client, [phone], step), /Cleanup incomplete/)
    assert.deepEqual(writes, [])
    assert.equal(registry.leases('ours').length, 0)
    assert.equal(registry.leases('other').length, 1)
    assert.equal(registry.get(registry.leases('other')[0].sessionId).state, 'running')
  })
}

test('cleanup reconciles only this client’s lost lease and refuses an unknown uninstall replay', async () => {
  const { cleanup } = await load('runner')
  const leases = [{ deviceKey: 'target', leaseId: 'our-lease', sessionId: 'on-screen' }]
  const client = {
    async sameInstance() {},
    async cli(op) { assert.equal(op, 'sessions.leases'); return leases.slice() },
  }
  let removed = 0
  const d = {
    platform: 'ios', device: 'target', installed: '1.0.0',
    async release() {
      assert.equal(this.lease.leaseId, 'our-lease')
      this.lease = undefined
      leases.pop()
    },
    async appAction(op) {
      assert.equal(op, 'uninstall')
      this.uninstallSent = true
      removed++
      throw Error('outcome unknown')
    },
    async inventory() { throw Error('State requires inspection') },
  }
  await assert.rejects(cleanup(client, [d], step), /Cleanup incomplete/)
  assert.equal(leases.length, 0)
  await assert.rejects(cleanup(client, [d], step), /Cleanup incomplete/)
  assert.equal(removed, 1)
})

test('layout failure identifies the interrupted platform without touching unowned windows', async () => {
  const { Desktop } = await load('desktop')
  const { summary } = await load('result')
  const phone = { platform: 'ios', device: 'device-id', lease: { sessionId: 'our-session', leaseId: 'our-lease' } }
  const session = { ...phone.lease, deviceKey: phone.device, state: 'disconnected' }
  const leases = [{ ...session }]
  const sessions = [session]
  const writes = []
  const desktop = new Desktop({ client: { async cli(op, args) {
    if (op === 'mirrors.layout') return { layout: 'independent' }
    if (op === 'sessions.list') return sessions
    if (op === 'sessions.leases') return leases
    writes.push(args)
    throw Error('unexpected change')
  } } })
  const rejected = message => assert.rejects(desktop.layouts([phone]), error => {
    assert.deepEqual(summary(error), [message])
    assert.deepEqual(writes, [])
    return true
  })
  await rejected('ios mirror disconnected before layout change')
  session.state = 'running'
  leases[0].sessionId = 'different'
  await rejected('ios mirror lease missing before layout change')
  leases[0].sessionId = session.sessionId
  sessions.push({ sessionId: 'other', state: 'running' })
  await rejected('Unexpected additional mirror before layout change')
})

test('a lost layout reply remains visible when the original mode cannot be safely restored', async () => {
  const { Desktop } = await load('desktop')
  const { summary, VerificationError } = await load('result')
  const phone = { platform: 'ios', device: 'device', lease: { sessionId: 'one', leaseId: 'mine' } }
  const session = { ...phone.lease, deviceKey: phone.device, state: 'running' }
  const writes = []
  const desktop = new Desktop({ client: { async cli(op, args) {
    if (op === 'mirrors.layout') return { layout: writes.at(-1) || 'merged' }
    if (op === 'sessions.list' || op === 'sessions.leases') return [session]
    assert.equal(op, 'mirrors.arrange')
    writes.push(args.layout)
    session.state = 'disconnected'
    throw new VerificationError('Layout response lost')
  } } })
  await assert.rejects(desktop.layouts([phone]), error => {
    assert.deepEqual(summary(error), ['Layout response lost', 'ios mirror disconnected before layout change'])
    assert.deepEqual(writes, ['independent'])
    return true
  })
})

test('side-by-side checks distinguish touching edges, overlap and missing windows', async () => {
  const { separate } = await load('desktop')
  const a = { visible: true, x: -320, width: 320, height: 580 }
  const b = { ...a, x: 0 }
  assert.ok(separate([a, b], 2))
  assert.ok(!separate([a, { ...b, x: -1 }], 2))
  assert.ok(!separate([a], 2))
  assert.ok(!separate([a, { ...b, merged: true }], 2))
})

test('cleanup waits for late shutdown without replaying an unconfirmed release', async () => {
  const { cleanup } = await load('runner')
  const lease = { deviceKey: 'three', leaseId: 'ours', sessionId: 'closing' }
  const calls = []
  let state = 'error'
  let leases = [lease]
  const client = {
    async sameInstance() {},
    async cli(op) {
      calls.push(op)
      if (op === 'sessions.leases') {
        const result = leases
        leases = []
        return result
      }
      assert.equal(op, 'sessions.list')
      const result = [{ sessionId: 'closing', deviceKey: 'three', state }]
      state = 'stopped'
      return result
    },
  }
  const phone = {
    platform: 'harmony', device: 'three', installed: '1.0.0', lease, releaseSent: 'ours',
    async release() { assert.fail('Duplicate release') },
    async appAction(operation) {
      assert.equal(this.lease, undefined)
      calls.push(operation)
    },
    async inventory(installed) { assert.equal(installed, false) },
  }
  await cleanup(client, [phone], step)
  assert.deepEqual(calls, ['sessions.leases', 'sessions.leases', 'sessions.list',
    'sessions.leases', 'sessions.list', 'uninstall', 'sessions.leases'])
})

test('restoring a device waits for the overview read before leaving the panel', async () => {
  const { Desktop } = await load('desktop')
  const events = []
  let current = 'three'
  const picker = {
    async inputValue() { return current },
    async selectOption(value) { current = value; events.push('selected') },
  }
  const desktop = new Desktop({ page: { keyboard: { async press() {} } }, client: {} })
  desktop.panel = 'devices'
  desktop.previous = 'android:one'
  desktop.go = async name => {
    events.push(name)
    return {
      locator(selector) {
        if (selector === '#workspace-device') return picker
        return { async waitFor() { events.push(selector.includes(':enabled') ? 'idle' : 'loaded') } }
      },
    }
  }
  await desktop.restore()
  assert.deepEqual(events, ['overview', 'selected', 'idle', 'loaded', 'devices'])
  assert.equal(current, desktop.previous)
})

test('storage checks distinguish cache-only clearing, unsupported devices and data loss', async () => {
  const { storage } = await load('scenarios')
  async function exercise(platform, cacheResult) {
    const actions = []
    const record = Object.assign((_, perform) => perform(), { skip: name => actions.push(name + ' skipped') })
    const launches = ['F1 C1 P1', ...cacheResult, 'F0 C0 P0']
    await storage({
      platform,
      async layout() { return { flags: 'F0 C0 P0' } },
      async start() { actions.push('start') },
      async tap(name) { actions.push(name); return { flags: 'F1 C1 P1' } },
      async release() { actions.push('release') },
      async appAction(op) { actions.push(op) },
      async install(index) { actions.push('install ' + index) },
      async launch() { return { flags: launches.shift() } },
      async identity() { return { supportsCleanCache: cacheResult.length > 0 } },
    }, record)
    assert.deepEqual(launches, [])
    return actions
  }
  const before = ['start', 'Mark', 'release', 'stop', 'install 1']
  assert.deepEqual(await exercise('android', []), [...before, 'android clear cache skipped', 'stop', 'clear-data'])
  for (const platform of ['android', 'harmony']) {
    assert.deepEqual(await exercise(platform, ['F1 C0 P1']), [...before, 'stop', 'clear-cache', 'stop', 'clear-data'])
    await assert.rejects(exercise(platform, ['F0 C0 P0']), /wrong data/)
  }
})

test('Harmony refuses to replace any installed fixture, including a locally signed bundle', async () => {
  const { targets } = await load('config')
  const { Device } = await load('device')
  for (const harmonyBundle of [undefined, 'com.example.testhap']) {
    const [target] = targets({ ...config, harmonyBundle }, ['harmony'])
    const seen = []
    const client = {
      async sameInstance() {},
      async cli(op) {
        seen.push(op)
        if (op === 'devices.list') return { devices: [{ ...target, state: 'ready' }], errors: [] }
        if (op === 'devices.capabilities') {
          return { ...target, capabilities: new Proxy({}, { get: () => ({ available: true }) }) }
        }
        if (op === 'apps.list') return ['user.app', target.bundle]
        throw Error('Unexpected operation ' + op)
      },
    }
    await assert.rejects(new Device(target, [], client).preflight(), /already installed/)
    assert.deepEqual(seen, ['devices.list', 'devices.capabilities', 'apps.list', 'apps.list'])
  }
})

test('iPhone input checks focus and exact content even for same-length substitutions', async () => {
  const { keyboard } = await load('scenarios')
  const values = ['SP', 'SPSP 中文-726!', 'SPSP 中文-726', 'SPSP 中文-726Test726',
    'SPSP 中文-726Test72', 'SPSP 中文-726Test72\n', 'SPSP 中文-726Test72\n\t']
  async function run(change) {
    let index = 0
    const next = async () => {
      const text = values[index++]
      const digest = createHash('sha256').update(change === 'wrong' && index > 1
        ? text.replace('中文', 'xx') : text).digest('base64')
      const label = change === 'blur' && index > 1 ? 'Focus OFF' :
        ['Focus ON', text.length, Number(text.includes('\n')), Number(text.includes('\t')), digest].join(' ')
      return { label: pattern => pattern.test(label) ? label : undefined }
    }
    await keyboard({ tap: next, input: next })
    assert.equal(index, values.length)
  }
  await run()
  await assert.rejects(run('wrong'), /content/)
  await assert.rejects(run('blur'), /focused/)
})

async function replugFixture(t, change = () => {}) {
  const { replugHarmony } = await load('scenarios')
  const { targets, check } = await load('config')
  const { Device } = await load('device')
  t.mock.method(console, 'log', () => {}) // Do not prompt for a real USB change in this test.
  const [target] = targets(config, ['harmony'])
  const peers = ['android', 'ios'].map(platform => ({
    platform, device: config.devices[platform], lease: { sessionId: platform },
  }))
  const calls = []
  const reads = []
  let now = 0, sequence = 0
  const state = {
    target: { ...target, state: 'ready', connectionGeneration: 1 },
    old: { deviceKey: target.key, sessionId: 'old', state: 'stopped' },
    peers: peers.map(d => ({ deviceKey: d.device, sessionId: d.lease.sessionId, state: 'running', revision: 2 })),
    info: { label: 'SP Check', bundleName: target.bundle, versionName: '1.0.1', mainAbility: 'EntryAbility' },
    pid: 91, poll: 0, taps: 7,
  }
  const client = {
    async sameInstance() { calls.push('same instance') },
    async cli(op, args) {
      if (op === 'devices.list') {
        state.poll++
        state.devices = [2, 4, 5].includes(state.poll) ? [] : [state.target]
        state.errors = []
        change(state)
        return state
      }
      if (op === 'sessions.list') return [state.old, ...state.peers]
      if (op === 'sessions.start') {
        calls.push('start')
        return { sessionId: 'new', leaseId: 'ours', deviceKey: target.key, created: true }
      }
      if (op === 'sessions.wait') return { state: 'running', deviceKey: target.key }
      if (op === 'apps.info') return state.info
      if (op === 'apps.top') return { name: target.bundle, pid: state.pid }
      if (op === 'input.tap') {
        calls.push('Tap ' + state.taps++)
        assert.deepEqual(args, { session: 'new', frame: 'frame-3', x: 45, y: 20 })
        return { observationToken: 'after-tap' }
      }
      assert.equal(op, 'layout.dump')
      reads.push(now)
      if (state.failure) check(false, state.failure)
      const title = state.obscured ? 'USB' : target.title
      return { bytes: '<root bounds="[0,0][100,200]" text="' + title +
        '"><button bounds="[0,0][90,40]" text="Tap ' + state.taps + '"/></root>' }
    },
  }
  const desktop = { async checkJpeg() { calls.push('JPEG') } }
  const phone = Object.assign(new Device(target, [], client), {
    lease: { sessionId: 'old' }, installed: '1.0.1', pid: state.pid,
    async release() { calls.push('release'); state.releaseReads = reads.length; this.lease = undefined },
    async frame() { return { sequence: ++sequence, frameId: 'frame-' + sequence, width: 100, height: 200 } },
  })
  const clock = { now: () => now, wait: async ms => { now += ms } }
  return { phone, calls, reads, state, run: () => replugHarmony([phone, ...peers], desktop, clock) }
}

test('Harmony replug waits for two absences, stopped old session and stable USB mode before two fixture reads', async t => {
  const f = await replugFixture(t, s => {
    s.old.state = s.poll === 6 ? 'running' : 'stopped'
    // The USB picker can cover the app despite an unchanged foreground PID.
    s.obscured = s.poll < 17
    if (s.poll === 17) s.devices = []
    if (s.poll === 19) s.target.connectionGeneration++
  })
  await f.run()
  assert.equal(f.state.releaseReads, 3) // covered once, then visible twice
  assert.ok(f.reads[0] >= 6 * 650 + 5000)
  assert.ok(f.reads[1] >= 18 * 650 + 5000)
  assert.ok(f.reads[2] > f.reads[1])
  assert.equal(f.calls.filter(c => c === 'JPEG').length, 2)
  assert.deepEqual(f.calls.filter(c => !['JPEG', 'same instance'].includes(c)), ['release', 'start', 'Tap 7'])
})

test('transient Harmony reads restart the stability window without replaying writes', async t => {
  const f = await replugFixture(t, s => {
    s.failure = s.poll === 15 ? 'layout.dump failed (UNAVAILABLE)' : undefined
  })
  await f.run()
  assert.ok(f.reads[2] >= f.reads[1] + 5000)
  assert.equal(f.calls.filter(c => c === 'start').length, 1)
})

for (const [reason, change] of [
  [/Cannot prove Harmony disconnection/, s => { s.errors = [{ platform: 'harmony' }] }],
  [/ambiguous/i, s => { s.devices.push(s.target) }],
  [/Other mirror interrupted/, s => { s.peers[0].state = 'stopped' }],
  [/restarted/, s => { s.pid++ }],
  [/identity changed/, s => { s.info.versionName = '2.0.0' }],
  [/Wrong foreground fixture/, s => { s.obscured = true }],
  [/inspect state/, s => { s.failure = 'layout.dump failed (TIMEOUT) — inspect state before another run' }],
  [/Timed out/, s => { s.devices = [s.target] }],
  [/old mirror shutdown/, s => { s.old.state = 'running' }],
  [/connection changed/, s => { if (s.releaseReads) s.target.connectionGeneration++ }],
]) {
  test('Harmony replug refuses an unsafe restart ' + reason, async t => {
    const f = await replugFixture(t, change)
    await assert.rejects(f.run(), reason)
    assert.ok(!f.calls.includes('start'))
    assert.ok(!f.calls.includes('Tap 7'))
  })
}

test('Harmony replug catches a peer that returned to running between polls', async t => {
  const f = await replugFixture(t, s => { if (s.poll === 11) s.peers[1].revision += 2 })
  await assert.rejects(f.run(), /Other mirror interrupted/)
  assert.ok(!f.calls.includes('release'))
})

test('Harmony replug checks peers again after acquiring the new mirror before sending input', async t => {
  const f = await replugFixture(t)
  const start = f.phone.start.bind(f.phone)
  f.phone.start = async generation => { await start(generation); f.state.peers[0].state = 'stopped' }
  await assert.rejects(f.run(), /Other mirror interrupted/)
  assert.ok(!f.calls.includes('Tap 7'))
})

for (const phase of ['start', 'frame', 'tap frame', 'final foreground check']) {
  test('Harmony replug aborts without input when the connection changes during ' + phase, async t => {
    const f = await replugFixture(t)
    const start = f.phone.start.bind(f.phone)
    const frame = f.phone.frame.bind(f.phone)
    f.phone.start = async generation => {
      await start(generation)
      if (phase === 'start') f.state.target.connectionGeneration++
    }
    f.phone.frame = async () => {
      assert.notEqual(phase, 'start', 'Must reject a changed generation before taking frames')
      const result = await frame()
      if ((phase === 'frame' && result.sequence === 2) || (phase === 'tap frame' && result.sequence === 3)) {
        f.state.target.connectionGeneration++
      }
      if (phase === 'final foreground check' && result.sequence === 3) {
        const foreground = f.phone.foreground.bind(f.phone)
        f.phone.foreground = async () => { await foreground(); f.state.target.connectionGeneration++ }
      }
      return result
    }
    await assert.rejects(f.run(), /connection changed/)
    assert.equal(f.calls.filter(c => c === 'start').length, 1)
    assert.equal(f.phone.lease.sessionId, 'new', 'Keep the owned session for cleanup')
    assert.equal(f.state.taps, 7)
  })
}

test('Harmony replug never replays an unconfirmed release or a lost start', async t => {
  for (const operation of ['release', 'start']) {
    const f = await replugFixture(t)
    let attempts = 0
    f.phone[operation] = async () => { attempts++; throw Error('unconfirmed') }
    await assert.rejects(f.run(), /unconfirmed/)
    assert.equal(attempts, 1)
    assert.ok(!f.calls.includes('Tap 7'))
  }
})

test('an unconfirmed rotation does not trigger an automatic input retry', async () => {
  const { Device } = await load('device')
  const writes = []
  const client = { async cli(op) { writes.push(op); throw Error('unknown outcome') } }
  const phone = new Device({ platform: 'ios' }, [], client)
  phone.lease = { sessionId: 'temporary' }
  phone.foreground = async () => {}
  await assert.rejects(phone.input('tap', { frame: 'current', x: 8, y: 4 }, { rotation: true }), /unknown/)
  assert.deepEqual(writes, ['input.tap'])
})

test('cancellation ignores piped input and removes its signal listeners', async () => {
  const { watchCancellation } = await load('result')
  const input = new (require('node:stream').PassThrough)()
  const listeners = () => ['SIGINT', 'SIGTERM'].map(signal => process.listenerCount(signal))
  const before = listeners()
  const close = watchCancellation({ cancel: () => assert.fail('unexpected cancellation') }, input)
  try {
    input.end('q\n')
    assert.equal(input.listenerCount('data'), 0)
    assert.deepEqual(listeners(), before.map(n => n + 1))
  } finally { close() }
  assert.deepEqual(listeners(), before)
})

for (const mode of ['interactive', 'interrupt']) {
  test('Playwright launcher and device checks handle ' + mode + ' cancellation separately', async t => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'sp-cancel-'))
    t.after(() => fs.rm(dir, { recursive: true, force: true }))
    const probe = path.join(__dirname, 'fixtures/device-cancellation.mjs')
    const result = spawnSync(process.execPath, [probe, dir, mode], { encoding: 'utf8', timeout: 15000 })
    assert.ifError(result.error)
    const normal = mode === 'interactive'
    assert.equal(result.status, normal ? 1 : 130, result.stderr)
    const [folder] = await fs.readdir(dir)
    const saved = JSON.parse(await fs.readFile(path.join(dir, folder, 'report.json'), 'utf8'))
    assert.ok(saved.cancelled && !saved.passed)
    assert.equal(saved.finished, normal)
    assert.equal(saved.steps[0].running, !normal)
    assert.deepEqual(saved.steps.map(s => s.name), normal ? ['fixture', 'cleanup'] : ['fixture'])
    if (normal) assert.ok(saved.steps.every(s => s.passed))
    else assert.match(result.stderr, /cleanup may be incomplete/i)
  })
}

test('live reports survive an interruption and cancellation still permits cleanup', async t => {
  const { progress } = await load('result')
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'sp-report-'))
  t.after(() => fs.rm(dir, { recursive: true, force: true }))
  const run = progress({ mode: 'live', steps: [], passed: false }, dir)
  const read = async () => JSON.parse(await fs.readFile(run.file, 'utf8'))
  assert.equal((await read()).finished, false)
  await run.step('install', async () => {
    const current = await read()
    assert.equal(current.passed, false)
    assert.equal(current.steps[0].running, true)
    run.cancel()
  })
  await assert.rejects(run.step('input', async () => assert.fail('cancelled')), /cancelled/)
  run.step.skip('cache', 'unsupported')
  const partial = await read()
  assert.ok(partial.cancelled && !partial.finished && partial.steps.at(-1).skipped)
  assert.ok(partial.steps[0].passed && !partial.steps[0].running)
  await run.teardown('remove owned fixture', async () => {})
  assert.throws(() => run.finish(), /cancelled/)
  const saved = await read()
  assert.ok(saved.finished && saved.cancelled && !saved.passed && saved.steps.at(-1).passed)
  assert.deepEqual(await fs.readdir(path.dirname(run.file)), ['report.json'])
})

test('loss of the report directory blocks further work without preventing cleanup', async t => {
  const { progress } = await load('result')
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'sp-report-'))
  t.after(() => fs.rm(dir, { recursive: true, force: true }))
  const run = progress({ mode: 'live', steps: [], passed: false }, dir)
  await fs.rm(path.dirname(run.file), { recursive: true })
  let cleaned = false
  await assert.rejects(run.step('install', async () => assert.fail('no report')), /report/)
  await run.teardown('release', async () => { cleaned = true })
  assert.ok(cleaned)
  assert.throws(() => run.finish(), /report/)
})

test('scenario and teardown failures remain separate and reports omit raw tool messages', async () => {
  const { steps, summary, VerificationError, withCleanup } = await load('result')
  const report = { steps: [] }
  const record = steps(report)
  const privateText = 'sensitive detail from a device'
  record.skip('android clear cache', 'not supported')
  await assert.rejects(withCleanup(
    () => record('input', async () => { throw new VerificationError('not acknowledged') }),
    () => record('desktop shutdown', async () => { throw Error(privateText) })
  ), error => {
    assert.ok(error instanceof AggregateError)
    assert.equal(error.errors.length, 2)
    assert.equal(error.errors[1].message, privateText)
    assert.deepEqual(summary(error), ['not acknowledged', 'Unexpected error (see local console)'])
    return true
  })
  assert.equal(report.steps[0].skipped, true)
  assert.equal(report.steps[1].passed, false)
  assert.equal(report.steps[2].passed, false)
  assert.ok(!JSON.stringify(report).includes(privateText))
})

test('workflow device verification requires explicit separate targets and never falls through to broader writes', async () => {
  const { options } = await load('config')
  const flags = ['--workflows', '--platform', 'android', '--platform', 'harmony']
  for (const args of [
    flags, ['--run', '--workflows'], ['--workflows', '--run', '--platform', 'android'],
    ['--list', ...flags], ['--run', '--replug', ...flags], ['--run', '--phone-mcp', ...flags],
  ]) assert.throws(() => options(args))
  assert.equal(options(['--run', ...flags]).workflows, true)
  const plan = execFileSync(process.execPath, [path.resolve(__dirname, '../script/verify-devices.mjs'),
    '--plan', ...flags], { encoding: 'utf8' })
  assert.match(plan, /android \+ harmony SP Check only.*parallel.*assertions.*record and replay.*inventory/)
  assert.doesNotMatch(plan, /upgrade|WebViews|replug|ios|PASS/)
})

test('parallel setup waits for every device before cleanup even if one fails immediately', async () => {
  const { together } = await load('workflows')
  const { withCleanup } = await load('result')
  const events = []
  const pending = Promise.withResolvers()
  const operation = withCleanup(() => together(['a', 'b', 'c'], phone => {
    events.push(phone)
    if (phone === 'b') throw Error('install unconfirmed')
    if (phone === 'a') return pending.promise.then(() => events.push('installed'))
    return Promise.reject(Error('not in foreground'))
  }), () => events.push('cleanup'))
  const rejected = assert.rejects(operation, error => {
    assert.ok(error instanceof AggregateError)
    assert.deepEqual(error.errors.map(e => e.message), ['install unconfirmed', 'not in foreground'])
    return true
  })
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(events, ['a', 'b', 'c'])
  pending.resolve()
  await rejected
  assert.deepEqual(events, ['a', 'b', 'c', 'installed', 'cleanup'])
})

test('an original recording can hit only the same visible SP Check counter in portrait', async () => {
  const { checkRecordedTap } = await load('workflows')
  const button = { text: 'Tap 2', bounds: [40, 80, 80, 120] }
  const ui = { width: 120, height: 200, wide: false, taps: 2, nodes: [button] }
  const tap = { action: 'tap', x: 0.5, y: 0.5, orientation: 'portrait' }
  const recording = { version: 1, steps: [tap] }
  checkRecordedTap(ui, recording)
  for (const step of [{...tap, x: 0.1}, {...tap, y: 0.9}, {...tap, orientation: 'landscape'},
    {...tap, label: 'Other'}, {...tap, action: 'key'}, {...tap, delayMs: 1000}]) {
    assert.throws(() => checkRecordedTap(ui, { version: 1, steps: [step] }))
  }
  assert.throws(() => checkRecordedTap(ui, { version: 1, steps: [tap, tap] }))
  assert.throws(() => checkRecordedTap({...ui, wide: true}, recording))
  assert.throws(() => checkRecordedTap({...ui, taps: 1}, recording))
  assert.throws(() => checkRecordedTap({...ui, nodes: [button, {...button, bounds: [10, 40, 30, 60]}]}, recording))
})

test('the intentional mismatch requires one success and only the expected per-phone assertion failures', async () => {
  const { checkBatch } = await load('workflows')
  const phones = [{platform:'android',device:'a'}, {platform:'ios',device:'i'}, {platform:'harmony',device:'h'}]
  const actions = ['assert_text', 'assert_text']
  const steps = [{action:'assert_text',index:1,ok:true},{action:'assert_text',index:2,ok:true}]
  const fail = [{action:'assert_text', index:1, ok:false, code:'ASSERTION_FAILED'}]
  const ios = {device:'i',passed:false,skipped:1,steps:fail}
  const rows = [{device:'a',passed:true,skipped:0,steps},ios,{...ios,device:'h'}]
  const verify = (results) => checkBatch({total:3,succeeded:1,passed:false,results},phones,actions,true)
  verify(rows)
  assert.throws(() => verify(rows.slice().reverse()))
  for (const invalid of [{skipped:0}, {steps:[{...fail[0],code:'TIMEOUT'}]}, {cleanupFailed:true}, {passed:true}]) {
    assert.throws(() => verify([rows[0],{...ios,...invalid},rows[2]]))
  }
})

test('native desktop recording maps the fixture center inside a letterboxed canvas', async () => {
  const { canvasPoint } = await load('workflow-desktop')
  const ui = { width: 120, height: 240, nodes: [{ text: 'Tap 4', bounds: [80, 20, 100, 40] }] }
  const portrait = { width: 240, height: 480, left: 10, top: 20, boxWidth: 400, boxHeight: 400 }
  assert.deepEqual(canvasPoint(ui, 'Tap 4', portrait), { x: 260, y: 70 })
  assert.deepEqual(canvasPoint(ui, 'Tap 4', {...portrait, boxWidth: 100}), { x: 85, y: 145 })
  assert.throws(() => canvasPoint(ui, 'Tap 4', {...portrait, boxHeight: 0}))
  assert.throws(() => canvasPoint(ui, 'Tap 4', {...portrait, width: 480, height: 240}))
  assert.throws(() => canvasPoint(ui, 'Tap 7', portrait))
})

test('desktop recorder uses only the ready canvas from the selected mirror type', async () => {
  const { surfaceInfo } = await load('workflow-desktop')
  const canvas = { width: 390, height: 844,
    getBoundingClientRect: () => ({ left: 2, top: 6, width: 195, height: 422 }) }
  const target = { key: 'test', state: 'ready' }
  const native = { target, state: 'running' }
  const info = { key: target.key, width: canvas.width, height: canvas.height,
    left: 2, top: 6, boxWidth: 195, boxHeight: 422 }
  const main = { getScreencastTarget: async () => target, nativeMirrorInfo: async () => native }
  const doc = selector => ({ querySelector: value => selector === value ? canvas : null })
  const harmony = doc('[data-loading="false"][data-failed="false"] > canvas')
  const usb = doc('canvas[data-unavailable="false"]')
  assert.deepEqual(await surfaceInfo('screencast', main, harmony), info)
  assert.deepEqual(await surfaceInfo('native-mirror', main, usb), info)
  native.videoMode = 'video-starting'
  assert.equal(await surfaceInfo('native-mirror', main, usb), undefined)
  native.videoMode = 'video'
  assert.equal(await surfaceInfo('screencast', main, usb), undefined)
  assert.equal(await surfaceInfo('native-mirror', main, harmony), undefined)
  assert.equal(await surfaceInfo('main', {}, {}, true), undefined)
  target.state = 'offline'
  native.state = 'disconnected'
  assert.equal(await surfaceInfo('screencast', main, harmony), undefined)
  assert.equal(await surfaceInfo('native-mirror', main, usb), undefined)
  assert.equal(await surfaceInfo('screencast', main, {}, true), target.key)
  assert.equal(await surfaceInfo('native-mirror', main, {}, true), target.key)
})

test('desktop recorder drops points before a video refit and samples the new geometry', async () => {
  const { counterSample } = await load('workflow-desktop')
  const phone = { device: 'chosen', foreground: async () => {} }
  const ui = { width: 100, height: 200, nodes: [{ text: 'Tap 4', bounds: [40, 80, 60, 120] }] }
  const first = { key: phone.device, width: 200, height: 400, top: 0, left: 0, boxWidth: 100, boxHeight: 200 }
  const second = { ...first, width: 150, height: 300, boxWidth: 150, boxHeight: 300 }
  const frames = [first, second, second, second, {...second, key: 'other'}]
  const sample = () => counterSample(async () => frames.shift(), phone, async () => ui)
  assert.equal(await sample(), undefined)
  assert.deepEqual(await sample(), { video: second, point: { x: 75, y: 150 } })
  await assert.rejects(sample, /Unexpected SP Check mirror/)
})
