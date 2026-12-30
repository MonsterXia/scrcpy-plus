// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const load = require('./helpers/load-automation.cjs')
const { DesktopWorkflow } = load('src/main/automation/desktopWorkflow.ts')
const { PhoneAutomation } = load('src/mcp/workflowTools.ts')
const { AutomationSessions } = load('src/main/automation/sessions.ts')
const devices = ['android:a', 'android:b', 'android:c']
const policy = { mode: 'automation', platforms: ['android'], allow: ['view', 'input'] }
const app = { action: 'assert_app', name: 'org.example' }

// Exercise the actual parsers, controller, runner and service leases. Replace
// the transport so that completion order and cancellation can be controlled.
function fixture(t, hook = {}) {
  const sessions = new AutomationSessions('workflow-test')
  const starts = [], releases = [], closed = [], reads = [], writes = []
  const inventory = hook.inventory ?? devices.map((key, index) => ({
    key, name: key, platform: 'android', state: 'ready', transport: 'usb', connectionId: key.slice(8),
    androidAttachment: index + 1,
  }))
  const call = async (operation, params, context) => {
    const { clientId, clientRole } = context
    switch (operation) {
      case 'devices.list': {
        const workflowEmulators = inventory.filter(row => row.transport === 'emulator')
        const devices = clientRole === 'workflow' ? inventory : inventory.filter(row => row.transport !== 'emulator')
        return { devices, ...(clientRole !== 'workflow' && workflowEmulators.length && { workflowEmulators }) }
      }
      case 'sessions.start': {
        const target = inventory.find(({ key }) => key === params.device)
        const result = await sessions.start(target, context, async () => {
          const id = sessions.register(target, { close: async () => { closed.push(target.key) } }, false)
          sessions.setState(id, 'running')
        })
        starts.push({ clientId, clientRole, device: params.device, lease: result.leaseId })
        hook.started?.(target)
        return result
      }
      case 'sessions.wait': return sessions.wait(params.session, 'running', context)
      case 'sessions.get': {
        const current = sessions.get(params.session)
        hook.get?.(current.deviceKey)
        return current
      }
      case 'sessions.release': {
        const device = starts.find(s => s.lease === params.lease)?.device
        releases.push({ clientId, clientRole, device, lease: params.lease })
        const result = await sessions.releaseLease(params.lease, context)
        await hook.release?.(device)
        return result
      }
      case 'apps.top':
        reads.push(params.device)
        return { name: await hook.app?.(params.device) ?? app.name }
      case 'layout.dump': return {
        artifact: { mimeType: 'application/xml', width: 80, height: 80 },
        bytes: Buffer.from('<hierarchy rotation="0"><node class="Button" text="OK" bounds="[0,0][80,80]"/></hierarchy>'),
      }
      case 'screen.capture': return {
        frame: { sessionId: params.session, frameId: 'f', width: 80, height: 80, stale: false },
        bytes: hook.bytes ?? Uint8Array.of(1),
      }
      case 'input.tap':
        sessions.requireLease(params.session, clientId)
        writes.push(clientId)
        return { observationToken: 'ack' }
      default: writes.push(operation); throw Error('Unexpected operation ' + operation)
    }
  }
  const abort = new AbortController()
  const desktop = new DesktopWorkflow({ call, recorder: {}, ready: async () => true })
  const automation = new PhoneAutomation(call, hook.policy ?? policy, bytes => bytes, async () => {})
  t.after(() => automation.close())
  const mcp = (tool, args) => automation.run(tool, args, 600000, abort.signal)
  let cli
  const run = async (entry, steps, parallelism = 2, keys = devices) => {
    const script = { version: 1, steps }
    if (entry === 'desktop') return (await desktop.handle({ command: 'run', script, devices: keys, parallelism })).report
    if (entry === 'MCP') return mcp('phone_replay', { recording: script, devices: keys, parallelism })
    if (entry === 'phone_test') return mcp('phone_test', { steps, devices: keys, parallelism })
    cli ??= load('src/cli/index.ts', { '../automation/phoneClient': { phoneClient: () => call } })
    let output = ''
    const code = await cli.runCli([
      'workflow', 'run', '--file', '-', '--json', '--parallelism', String(parallelism),
      ...keys.flatMap(key => ['--device', key]),
    ], { signal: abort.signal, stdin: [JSON.stringify(script)], stdout: s => { output += s }, stderr: assert.fail })
    const result = JSON.parse(output)
    assert.equal(result.ok, true)
    assert.equal(code, abort.signal.aborted ? 130 : result.data.passed ? 0 : 1)
    return result.data
  }
  const cancel = entry => entry === 'desktop' ? desktop.handle({ command: 'cancel' }) : abort.abort()
  function checkCleanup(keys) {
    const byDevice = (a, b) => a.device.localeCompare(b.device)
    const scripts = starts.filter(row => row.clientRole === 'workflow')
    assert.deepEqual(scripts.map(row => row.device).sort(), keys)
    assert.equal(new Set(scripts.map(row => row.clientId)).size, keys.length)
    assert.deepEqual([...releases].sort(byDevice), [...scripts].sort(byDevice))
    for (const row of scripts) {
      assert.match(row.clientId, /^phone\.workflow\.[a-f0-9-]{36}$/)
      assert.deepEqual(sessions.leases(row.clientId), [])
      assert.equal(sessions.workflowTarget(row.device), undefined)
    }
  }
  return { run, cancel, checkCleanup, mcp, starts, releases, closed, reads, writes, sessions, call, desktop }
}

for (const entry of ['desktop', 'CLI', 'MCP']) {
  test(entry + ' preserves request order, the failed assertion and per-device cleanup after a later device finishes first', async t => {
    const last = Promise.withResolvers()
    const f = fixture(t, {
      async app(device) {
        if (device === devices[0]) await last.promise
        if (device === devices[1]) return 'wrong'
      },
      release(device) {
        if (device === devices[2]) last.resolve()
        if (device === devices[1]) throw Error('Cleanup receipt lost')
      },
    })
    const report = await f.run(entry, [app, app])
    assert.deepEqual(f.releases.map(row => row.device), [devices[1], devices[2], devices[0]])
    assert.deepEqual(report.results.map(row => row.device), devices)
    assert.ok(report.results.every(row => !Object.hasOwn(row, 'source')))
    assert.equal(report.succeeded, 2)
    assert.equal(report.passed, false)
    const failed = report.results[1]
    assert.equal(failed.steps[0].code, 'ASSERTION_FAILED')
    assert.equal(failed.skipped, 1)
    assert.equal(failed.cleanupFailed, true)
    assert.deepEqual(f.reads, [devices[0], devices[1], devices[2], devices[2], devices[0]])
    f.checkCleanup(devices)
  })

  for (const code of ['CANCELLED', 'TIMEOUT']) {
    test(entry + ' stops active and queued steps on ' + code + ' and releases only the acquired lease', async t => {
      const reading = Promise.withResolvers(), resume = Promise.withResolvers()
      const f = fixture(t, { app: () => { reading.resolve(); return resume.promise } })
      let now = Date.now()
      t.mock.method(Date, 'now', () => now)
      const running = f.run(entry, [app, { action: 'home' }], 1)
      await reading.promise
      if (code === 'CANCELLED') await f.cancel(entry)
      else now += 600001
      resume.resolve(app.name)
      const report = await running
      assert.equal(report.succeeded, 0)
      assert.deepEqual(report.results.map(row => [row.steps[0].code, row.skipped]), devices.map(() => [code, 1]))
      assert.deepEqual(f.reads, devices.slice(0, 1))
      assert.deepEqual(f.writes, [])
      assert.deepEqual(f.closed, devices.slice(0, 1))
      f.checkCleanup(devices.slice(0, 1))
    })
  }

  test(entry + ' releases only its own leases and keeps an existing MCP interactive mirror usable', async t => {
    const f = fixture(t)
    const device = devices[0]
    const first = await f.mcp('phone_observe', { device })
    const [manual] = f.starts
    assert.equal(manual.clientRole, 'interactive')
    const result = await f.run(entry, [app])
    assert.equal(result.passed, true)
    f.checkCleanup(devices)
    assert.deepEqual([...f.closed].sort(), devices.slice(1))
    assert.equal(f.sessions.leases(manual.clientId)[0].leaseId, manual.lease)
    const tap = id => f.mcp('phone_tap', { device, id })
    // Only the same MCP connection has access to the previous observation.
    if (entry === 'MCP') await assert.rejects(tap(first.elements[0].id), { code: 'INVALID_ARGUMENT' })
    const fresh = await f.mcp('phone_parallel', { devices: [device], step: { action: 'observe' } })
    const id = fresh.results[0].screen.elements[0].id
    assert.notEqual(id, first.elements[0].id)
    assert.equal((await tap(id)).action, 'completed')
    assert.deepEqual(f.writes, [manual.clientId])
    assert.equal(f.starts.length, 4)
    assert.equal(f.releases.length, 3)
  })
}

test('MCP preserves the failed assertion when its diagnostic image exceeds the remaining run budget', async t => {
  const bytes = new Uint8Array(16 * 1024 * 1024)
  const f = fixture(t, { bytes, app: device => device === devices[2] ? 'wrong' : app.name })
  const report = await f.mcp('phone_test', { devices, steps: [app], parallelism: 1, image: true })
  assert.deepEqual(report.results.map(row => row.screen.bytes?.byteLength), [bytes.length, bytes.length, undefined])
  const failed = report.results[2]
  assert.equal(failed.screen.imageOmitted, true)
  assert.equal(failed.steps[0].code, 'ASSERTION_FAILED')
  assert.equal(failed.passed, false)
  f.checkCleanup(devices)
})

function emulator(port, attachment) {
  const connectionId = 'emulator-' + port
  const key = 'android:emulator:' + connectionId + '@00000000-0000-4000-8000-' + String(attachment).padStart(12, '0')
  return { key, workflowKey: key, name: 'Pixel', state: 'ready', platform: 'android', transport: 'emulator',
    source: 'emulator', connectionId, androidAttachment: attachment, transientIdentity: true }
}
function mixedTargets() {
  const usb = { key: 'android:physical', connectionId: 'physical', androidAttachment: 3,
    state: 'ready', name: 'Pixel', platform: 'android', transport: 'usb' }
  const inventory = [emulator(5660, 1), emulator(5662, 2), usb]
  return { inventory, keys: inventory.map(row => row.key) }
}

test('CLI and automation MCP preview local instances separately and never promote them to interactive devices', async t => {
  const { inventory, keys } = mixedTargets()
  const f = fixture(t, { inventory })
  const { runCli } = load('src/cli/index.ts', {
    '../automation/client': {
      resolveClientId: async () => 'cli',
      callAutomation: async request => ({ ok: true, data: await f.call(request.operation, request.params, request) }),
    },
  })
  let output = ''
  const signal = new AbortController().signal
  const io = { signal, stdout: text => { output += text }, stderr: assert.fail }
  assert.equal(await runCli(['devices', 'list', '--json'], io), 0)
  const list = JSON.parse(output).data
  assert.deepEqual(list.devices.map(row => row.key), keys.slice(2))
  assert.deepEqual(list.workflowEmulators.map(row => row.key), keys.slice(0, 2))
  output = ''
  assert.equal(await runCli(['workflow', 'run', '--help'], io), 0)
  assert.match(output, /workflowEmulators/)
  const preview = await f.mcp('phone_list', {})
  assert.deepEqual(preview.devices.map(row => row.device), keys.slice(2))
  assert.deepEqual(preview.workflowEmulators, inventory.slice(0, 2).map(row => ({
    device: row.key, name: row.name, serial: row.connectionId, source: 'emulator', platform: 'android', state: 'ready',
  })))
  const ios = fixture(t, { inventory, policy: { ...policy, platforms: ['ios'] } })
  assert.deepEqual(await ios.mcp('phone_list', {}), { devices: [] })
  const device = keys[0]
  await assert.rejects(f.mcp('phone_observe', { device }), { code: 'INVALID_ARGUMENT' })
  await assert.rejects(f.mcp('phone_record', { command: 'start', device }), { code: 'INVALID_ARGUMENT' })
  await assert.rejects(f.mcp('phone_parallel', { devices: keys, step: app }), { code: 'INVALID_ARGUMENT' })
  const { PhoneController } = load('src/automation/phone.ts')
  const simple = new PhoneController(f.call, ['android'])
  t.after(() => simple.close())
  inventory.splice(1)
  assert.deepEqual(await simple.run('phone_list', {}, Date.now() + 5000, signal), { devices: [] })
  await assert.rejects(simple.run('phone_observe', {}, Date.now() + 5000, signal), { code: 'UNAVAILABLE' })
  assert.deepEqual(f.starts, [])
})

for (const entry of ['desktop', 'CLI', 'MCP', 'phone_test']) {
  test(entry + ' runs a script on two same-model AVDs and a USB device with independent leases', async t => {
    const { inventory, keys } = mixedTargets()
    const f = fixture(t, { inventory })
    const report = await f.run(entry, [{ action: 'pause', ms: 1 }, app], 3, keys)
    assert.equal(report.passed, true)
    assert.deepEqual(report.results.map(row => row.device), keys)
    assert.deepEqual(report.results.map(row => row.source), ['emulator', 'emulator', 'device'])
    assert.deepEqual([...f.reads].sort(), keys)
    f.checkCleanup(keys)
  })

  test(entry + ' fails only the queued stale key when an emulator number is reused', async t => {
    const { inventory, keys } = mixedTargets()
    const f = fixture(t, { inventory, release(device) {
      if (device === keys[0]) inventory[1] = emulator(5662, 4)
    } })
    const report = await f.run(entry, [app, app], 1, keys)
    assert.deepEqual(report.results.map(row => row.passed), [true, false, true])
    assert.equal(report.results[1].device, keys[1])
    assert.equal(report.results[1].source, 'emulator')
    assert.equal(report.results[1].steps[0].code, 'NOT_FOUND')
    assert.equal(report.results[1].skipped, 1)
    assert.deepEqual(f.reads, [keys[0], keys[0], keys[2], keys[2]])
    f.checkCleanup([keys[0], keys[2]])
    const replacement = inventory[1].key
    const stale = await f.run(entry, [app], 1, [keys[1], keys[1].split('@')[0]])
    assert.ok(stale.results.every(row => row.steps[0].code === 'NOT_FOUND'))
    assert.equal(f.starts.length, 2)
    assert.equal((await f.run(entry, [app], 1, [replacement])).passed, true)
    assert.equal(f.reads.at(-1), replacement)
  })
}

test('a connection change while starting an unscoped script blocks the first action and releases the lease', async t => {
  const { inventory, keys } = mixedTargets()
  const f = fixture(t, { inventory, started(target) {
    if (target.key === keys[0]) inventory[0] = emulator(5660, 5)
  } })
  const result = await f.run('phone_test', [app], 1, keys)
  assert.deepEqual(result.results.map(row => row.passed), [false, true, true])
  assert.equal(result.results[0].steps[0].code, 'NOT_FOUND')
  assert.deepEqual(f.reads, keys.slice(1))
  f.checkCleanup(keys)
})

test('a running session cannot mask an emulator restart between steps or redirect a queued write', async t => {
  const { inventory, keys } = mixedTargets()
  const f = fixture(t, { inventory, app() { inventory[0] = emulator(5660, 6) } })
  const report = await f.run('MCP', [app, { action: 'home' }], 1, [keys[0]])
  assert.equal(report.results[0].steps[0].ok, true)
  assert.equal(report.results[0].steps[1].code, 'NOT_FOUND')
  assert.deepEqual(f.writes, [])
  f.checkCleanup([keys[0]])
})

test('a final pause detects a lost AVD while another AVD and USB target still finish', async t => {
  const { inventory, keys } = mixedTargets()
  const f = fixture(t, { inventory, get(device) {
    if (device === keys[0]) inventory[0] = emulator(5660, 7)
  } })
  const report = await f.run('phone_test', [{ action: 'pause', ms: 1 }], 3, keys)
  assert.deepEqual(report.results.map(row => row.passed), [false, true, true])
  assert.equal(report.results[0].steps[0].code, 'NOT_FOUND')
  f.checkCleanup(keys)
})

test('preflight and anonymous JUnit retain source labels without issuing a lease or exporting instance keys', async t => {
  const { inventory, keys } = mixedTargets()
  const f = fixture(t, { inventory })
  const result = await f.mcp('phone_test', { devices: keys, steps: [{ action: 'pause', ms: 1 }], requireAssertions: true })
  assert.ok(result.preflight.some(row => row.reason === 'missing-assertion'))
  assert.deepEqual(result.results.map(row => row.source), ['emulator', 'emulator', 'device'])
  const { workflowJUnit } = load('src/cli/junit.ts')
  const xml = workflowJUnit(result)
  assert.match(xml, /Emulator 1.*Emulator 2.*Device 3/)
  assert.doesNotMatch(xml, /android:|physical|5660|5662|Pixel/)
  assert.deepEqual(f.starts, [])
})

test('failed emulator rows never authorize desktop retries, even while still attached', async t => {
  const { inventory, keys } = mixedTargets()
  const f = fixture(t, { inventory, app: () => 'wrong' })
  const request = { command: 'run', devices: keys, script: { version: 1, steps: [app] } }
  const { runInfo } = await f.desktop.handle(request)
  assert.deepEqual(runInfo.eligible.map(row => row.device), keys.slice(2))
  const denied = await f.desktop.handle({ ...request, retryOf: runInfo.id, devices: [keys[0]] })
  assert.equal(denied.error, 'INVALID_ARGUMENT')
  f.checkCleanup(keys)
})
