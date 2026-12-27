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
  const inventory = devices.map((key, index) => ({
    key, name: key, platform: 'android', state: 'ready', transport: 'usb', connectionId: key.slice(8),
    androidAttachment: index + 1,
  }))
  const call = async (operation, params, context) => {
    const { clientId, clientRole } = context
    switch (operation) {
      case 'devices.list': return { devices: inventory }
      case 'sessions.start': {
        const target = inventory.find(({ key }) => key === params.device)
        const result = await sessions.start(target, context, async () => {
          const id = sessions.register(target, { close: async () => { closed.push(target.key) } }, false)
          sessions.setState(id, 'running')
        })
        starts.push({ clientId, clientRole, device: params.device, lease: result.leaseId })
        return result
      }
      case 'sessions.wait': return sessions.wait(params.session, 'running', context)
      case 'sessions.get': return sessions.get(params.session)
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
  const automation = new PhoneAutomation(call, policy, bytes => bytes, async () => {})
  t.after(() => automation.close())
  const mcp = (tool, args) => automation.run(tool, args, 600000, abort.signal)
  const run = async (entry, steps, parallelism = 2) => {
    const script = { version: 1, steps }
    if (entry === 'desktop') return (await desktop.handle({ command: 'run', script, devices, parallelism })).report
    if (entry === 'MCP') return mcp('phone_replay', { recording: script, devices, parallelism })
    const { runCli } = load('src/cli/index.ts', { '../automation/phoneClient': { phoneClient: () => call } })
    let output = ''
    const code = await runCli([
      'workflow', 'run', '--file', '-', '--json', '--parallelism', String(parallelism),
      ...devices.flatMap(key => ['--device', key]),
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
  return { run, cancel, checkCleanup, mcp, starts, releases, closed, reads, writes, sessions }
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
