// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const { randomUUID } = require('node:crypto')
const { PNG } = require('pngjs')
const { DOMParser } = require('@xmldom/xmldom')
const load = require('./helpers/load-automation.cjs')
const { checkpointIdentity, CheckpointBaselines } = load('src/main/automation/checkpointBaselines.ts')
const { deviceCapabilities } = load('src/common/automation/capabilities.ts')
const { AutomationFault } = load('src/common/automation/protocol.ts')
const device = 'android:privateDevice'
const check = { action: 'assert_app', name: 'private.app' }
const script = { version: 1, steps: [{ action: 'pause', ms: 1 }, check] }
const size = { width: 4, height: 2, rotation: 0 }
function image(change = 0) {
  const png = new PNG(size)
  png.data.fill(255)
  png.data[0] -= change
  return PNG.sync.write(png)
}

async function fixture(t, { regions, critical, content = script, index = 2 } = {}) {
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'private-visual-'))
  t.after(() => fs.rm(profile, { recursive: true, force: true }))
  const store = new CheckpointBaselines(path.join(profile, 'data', 'checkpoint-baselines'))
  let saved = await store.save({
    index, identity: checkpointIdentity(content, index),
    frames: [{ platform: 'android', shot: {
      status: 'captured', metadata: { ...size, capturedAt: 10 }, png: image(),
    } }],
  }, 0, 'Private baseline')
  if (regions || critical) saved = await store.updateRegions(saved.id, saved.revision, regions ?? [], critical)
  const args = ['--visual-checkpoint', String(index), '--visual-baseline', saved.id, '--visual-revision', saved.revision]
  const calls = []
  const cancel = new AbortController()
  async function run({
    flags = args, strict = true, extra = [], input = content, targets = [device], change = 0,
    missing, rotation = 0, app = check.name, onCapture, cleanup, validate = false, unavailable,
  } = {}) {
    const file = path.join(profile, randomUUID() + '.xml')
    const inventory = targets.map(key => {
      const item = {
        key, platform: 'android', transport: 'usb', state: 'ready', connectionId: key.split(':')[1], androidAttachment: 1,
      }
      item.capabilities = deviceCapabilities(item, new Set(['sessions.start', 'apps.top', 'screen.capture']))
      return item
    })
    let sequence = 0
    const call = async (op, params) => {
      calls.push(op)
      const key = params.device ?? params.session
      const session = { sessionId: key, deviceKey: key, platform: 'android', state: 'running', revision: 1 }
      switch (op) {
        case 'devices.list':
          if (unavailable) throw new AutomationFault('UNAVAILABLE', 'private error ' + key + profile)
          return { devices: inventory }
        case 'sessions.start': return { ...session, leaseId: key }
        case 'sessions.get': case 'sessions.wait': return session
        case 'sessions.release':
          if (cleanup) throw new AutomationFault('UNAVAILABLE', 'private cleanup')
          return {}
        case 'apps.top': return { name: app }
        case 'screen.capture':
          await onCapture?.(sequence)
          if (missing === key) throw new AutomationFault('UNAVAILABLE', 'private path ' + profile)
          return { frame: {
            ...size, rotation, sessionId: key, frameId: randomUUID(), sequence: ++sequence,
            generation: 1, displayRevision: 1, clock: 'host', capturedAt: Date.now(), stale: false, mimeType: 'image/png',
          }, bytes: image(change) }
        default: throw Error('Unexpected ' + op)
      }
    }
    const { runCli } = load('src/cli/index.ts', { '../automation/phoneClient': { phoneClient: () => call } })
    let stdout = ''
    const code = await runCli([
      'workflow', validate ? 'validate' : 'run', '--file', '-', '--profile', profile, '--json',
      ...validate ? [] : ['--junit', file, ...targets.flatMap(key => ['--device', key])],
      ...flags, ...strict ? ['--require-visual'] : [], ...extra,
    ], { signal: cancel.signal, stdin: [JSON.stringify(input)], stdout: text => { stdout += text }, stderr: assert.fail })
    const xml = await fs.readFile(file, 'utf8').catch(() => '')
    if (flags.length) assert.doesNotMatch(xml + stdout, /private|android:|\.spb|base64|image\/png|\\Users\\|\/tmp\//i)
    const suite = xml && new DOMParser().parseFromString(xml, 'application/xml').documentElement
    const data = JSON.parse(stdout).data
    return { code, data, row: data?.results?.[0], xml, suite }
  }
  return { run, store, saved, args, calls, cancel }
}

test('an identical checkpoint passes with separate anonymous operation, assertion and visual results', async t => {
  const { run, calls } = await fixture(t)
  const { code, data, row, xml, suite } = await run()
  assert.equal(code, 0)
  assert.equal(data.passed, true)
  assert.equal(data.visual.passed, true)
  assert.equal(Object.hasOwn(row, 'source'), false)
  for (const name of ['operations', 'assertions', 'visual']) {
    assert.equal(row[name].status, 'passed')
    assert.ok(xml.includes('classname="ScrcpyPlus.' + name + '"'))
  }
  assert.equal(row.visual.global.changed, 0)
  assert.equal(row.visual.global.total, 8)
  assert.equal(suite.getAttribute('tests'), '3')
  assert.equal(suite.getAttribute('failures'), '0')
  assert.equal(suite.getAttribute('errors'), '0')
  assert.equal(calls.at(-1), 'sessions.release')
  calls.length = 0
  const legacy = await run({ flags: [], strict: false })
  assert.equal(legacy.code, 0)
  assert.equal(legacy.row.device, device)
  assert.equal(legacy.suite.getAttribute('tests'), '1')
  assert.equal(legacy.data.visual, undefined)
  assert.ok(!calls.includes('screen.capture'))
})

test('a blocked visual run identifies emulator rows without publishing the temporary key or serial', async t => {
  const { run, calls, args } = await fixture(t)
  const emulator = 'android:emulator:emulator-5660@' + randomUUID()
  const { code, data, xml } = await run({ targets: [device, emulator], flags: [...args.slice(0, -1), '0'.repeat(64)] })
  assert.equal(code, 1)
  assert.deepEqual(calls, [])
  assert.deepEqual(data.results.map(row => row.source), ['device', 'emulator'])
  assert.match(xml, /Device 1 operations.*Emulator 2 operations/)
  assert.doesNotMatch(xml + JSON.stringify(data), /emulator-5660/)
})

test('advisory failures remain visible to JUnit, required limits and colors match the desktop boundaries', async t => {
  const { run } = await fixture(t)
  for (const strict of [true, false]) {
    const { code, data, row, xml, suite } = await run({ strict, change: 1 })
    assert.equal(code, strict ? 1 : 0)
    assert.equal(data.passed, !strict)
    assert.equal(data.workflowPassed, true)
    assert.equal(data.visual.passed, false)
    assert.equal(row.visual.status, 'failed')
    assert.equal(row.visual.global.percent, 12.5)
    assert.equal(suite.getAttribute('failures'), '1')
    assert.match(xml, /failure type="VISUAL_LIMIT"/)
  }
  const exact = await run({ change: 1, extra: ['--visual-limit', '12.50'] })
  assert.equal(exact.code, 0)
  const filtered = await run({ change: 1, extra: ['--visual-tolerance', '1,0,0'] })
  assert.equal(filtered.code, 0)
  assert.equal(filtered.row.visual.global.rawChanged, 1)
  assert.equal(filtered.row.visual.global.changed, 0)
})

test('per-device missing frames and orientation mismatches are errors even at 100%', async t => {
  const { run, calls } = await fixture(t)
  const other = 'android:privateOther'
  const { code, data, xml, suite } = await run({ targets: [device, other], missing: other, extra: ['--visual-limit', '100'] })
  assert.equal(code, 1)
  assert.equal(data.succeeded, 1)
  assert.equal(data.results[0].visual.status, 'passed')
  assert.equal(data.results[1].visual.reason, 'MISSING_IMAGE')
  assert.equal(suite.getAttribute('tests'), '6')
  assert.equal(suite.getAttribute('errors'), '1')
  assert.match(xml, /error type="MISSING_IMAGE"/)
  assert.equal(calls.filter(op => op === 'sessions.release').length, 2)
  const rotated = await run({ rotation: 90 })
  assert.equal(rotated.code, 1)
  assert.equal(rotated.row.visual.reason, 'BASELINE_ORIENTATION')
})

test('global and local full masks are unavailable and a stricter region can veto the global pass', async t => {
  const box = { x: 0, y: 0, width: 1, height: 1 }
  const critical = [{ ...box, name: 'private icon', threshold: '0' }]
  for (const regions of [[{ ...box, width: 4, height: 2 }], [box], []]) {
    const { run } = await fixture(t, { critical, regions })
    const { code, row, xml } = await run({ change: 10, extra: ['--visual-limit', '100'] })
    assert.equal(code, 1)
    assert.equal(row.visual.global.status, regions[0]?.width === 4 ? 'error' : 'passed')
    assert.equal(row.visual.regions[0].total, regions.length ? 0 : 1)
    assert.equal(row.visual.regions[0].status, regions.length ? 'error' : 'failed')
    assert.match(xml, regions.length ? /error type="NO_VALID_PIXELS"/ : /failure type="VISUAL_LIMIT"/)
  }
})

test('a known failure stays visible when a separate required region is fully masked', async t => {
  const box = { x: 1, y: 0, width: 1, height: 1 }
  const { run } = await fixture(t, { regions: [box], critical: [{ ...box, name: 'private area', threshold: '100' }] })
  const { row, code, suite } = await run({ change: 1 })
  assert.equal(code, 1)
  assert.equal(row.visual.status, 'failed')
  assert.equal(row.visual.regions[0].reason, 'NO_VALID_PIXELS')
  assert.equal(suite.getAttribute('failures'), '1')
})

test('strict invalid or missing revisions and mismatched scripts block before actions, replacements cannot pass', async t => {
  const { run, calls, args, store, saved } = await fixture(t)
  for (const config of [
    { flags: [...args.slice(0, -1), '0'.repeat(64)] },
    { flags: [...args.slice(0, 3), randomUUID(), ...args.slice(4)] },
    { input: { version: 1, steps: [check, check] } },
  ]) {
    const { code, row, suite } = await run(config)
    assert.equal(code, 1)
    assert.equal(row.operations.status, 'skipped')
    assert.equal(row.visual.status, 'error')
    assert.equal(suite.getAttribute('errors'), '1')
    assert.deepEqual(calls, [])
  }
  const replaced = await run({ onCapture: async seq => {
    if (!seq) await store.updateRegions(saved.id, saved.revision, [{ x: 1, y: 0, width: 1, height: 1 }])
  } })
  assert.equal(replaced.code, 1)
  assert.equal(replaced.row.visual.reason, 'BASELINE_CHANGED')
  const advisory = await run({ strict: false })
  assert.equal(advisory.code, 0)
  assert.equal(advisory.row.assertions.status, 'passed')
  assert.equal(advisory.row.visual.reason, 'BASELINE_UNAVAILABLE')
})

test('invalid, partial, duplicate or out-of-range flags never execute or publish', async t => {
  const { run, args, calls } = await fixture(t)
  for (const config of [
    { flags: [] }, { validate: true, strict: false }, { flags: [...args.slice(0, -1), '../private'] },
    { flags: ['--visual-checkpoint', '3', ...args.slice(2)] }, { extra: ['--visual-checkpoint', '2'] },
    { extra: ['--visual-limit', '100.001'] }, { extra: ['--visual-tolerance', '256,0,0'] },
    { extra: ['--visual-tolerance', '1,0'] }, { extra: ['--require-visual'] },
  ]) {
    const { code, xml } = await run(config)
    assert.equal(code, 2)
    assert.equal(xml, '')
  }
  assert.deepEqual(calls, [])
})

test('transport diagnostics during assertion preflight are withheld in both reports', async t => {
  const { run, calls } = await fixture(t)
  const { code, row, xml } = await run({ extra: ['--require-assertions'], unavailable: true })
  assert.equal(code, 1)
  assert.deepEqual(calls, ['devices.list'])
  assert.equal(row.operations.reason, 'WORKFLOW_ERROR')
  assert.equal(row.assertions.status, 'skipped')
  assert.equal(row.visual.reason, 'MISSING_IMAGE')
  assert.match(xml, /error type="WORKFLOW_ERROR"/)
})

test('assertion failures, cleanup failures and cancellation cannot be hidden by advisory mode', async t => {
  const { run, cancel, calls } = await fixture(t)
  const failed = await run({ app: 'other', strict: false })
  assert.equal(failed.code, 1)
  assert.equal(failed.row.operations.status, 'passed')
  assert.equal(failed.row.assertions.status, 'failed')
  assert.equal(failed.row.visual.reason, 'MISSING_IMAGE')
  assert.match(failed.xml, /failure type="ASSERTION_FAILED"/)
  const cleanup = await run({ cleanup: true, strict: false })
  assert.equal(cleanup.code, 1)
  assert.equal(cleanup.row.operations.reason, 'CLEANUP_FAILED')
  assert.equal(cleanup.row.visual.status, 'passed')
  const cancelled = await run({ onCapture: () => cancel.abort() })
  assert.equal(cancelled.code, 130)
  assert.equal(cancelled.data.passed, false)
  assert.equal(cancelled.row.visual.reason, 'CANCELLED')
  assert.equal(calls.at(-1), 'sessions.release')
})
