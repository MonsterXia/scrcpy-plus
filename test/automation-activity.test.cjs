// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')
const { setTimeout: delay } = require('node:timers/promises')
const load = require('./helpers/load-automation.cjs')
const { trackAutomation } = load('src/main/automation/phoneClients.ts')

const context = extra => ({
  clientId: 'cli:PRIVATE', signal: new AbortController().signal, deadline: Date.now() + 5000, ...extra,
})
const call = (tracked, operation, params = {}, c = context()) => tracked.dispatch({
  apiVersion: 1, requestId: 'PRIVATE.request', clientId: c.clientId, operation, params, timeoutMs: 5000,
}, c)
const success = data => ({ ok: true, data })
const sessions = {
  leases: () => [],
  get: sessionId => ({ sessionId, platform: 'android', name: 'PRIVATE.same', deviceKey: 'android:PRIVATE.1' }),
}
const declaration = () => ({
  tool: 'phone_tap', callId: randomUUID(), mode: 'simple', allow: ['view', 'input'],
  platforms: ['android'], locator: 'id', purpose: 'navigate',
})

test('activity isolates declared intent and grants from actual permissions and observed evidence', async () => {
  const activityClaim = declaration()
  const c = context({ activityClaim })
  const tracked = trackAutomation(async () => success({ bytes: Buffer.from('PRIVATE'), text: 'PRIVATE' }), sessions)
  const { activity } = tracked
  await call(tracked, 'input.tap', { session: 'PRIVATE.session', frame: 'PRIVATE.frame', x: 8888, y: 9999 }, c)
  const [tap] = activity
  assert.equal(tap.required, 'input')
  assert.equal(tap.basis, undefined)
  assert.equal(tap.frame, undefined)
  assert.match(tap.claim.group, /^[0-9a-f]{12}$/)
  const { callId, ...safe } = activityClaim
  assert.deepEqual(tap.claim, { ...safe, group: tap.claim.group })
  const device = 'android:PRIVATE.1'
  await call(tracked, 'apps.start', { device, bundle: 'PRIVATE.bundle', ability: 'PRIVATE' }, c)
  const [start] = activity
  assert.equal(start.device, tap.device)
  assert.equal(start.claim.group, tap.claim.group)
  assert.equal(start.required, 'launch')
  assert.match(start.app, /^[0-9a-f]{12}$/)
  await call(tracked, 'apps.stop', { device, bundle: 'PRIVATE.bundle' }, context({ activityClaim: declaration() }))
  assert.notEqual(activity[0].claim.group, tap.claim.group)
  assert.equal(activity[0].required, 'manage')
  assert.equal(activity[0].app, start.app)
  activityClaim.allow.push('PRIVATE')
  activityClaim.platforms.push('PRIVATE')
  await call(tracked, 'shell.run', { command: 'PRIVATE', device }, c)
  assert.equal(activity[0].claim, undefined)
  assert.equal(activity[0].required, 'shell')
  await call(tracked, 'input.text', { session: 'PRIVATE', text: 'PRIVATE' },
    context({ activityClaim: { ...declaration(), purpose: 'PRIVATE' } }))
  assert.equal(activity[0].claim, undefined)
  await call(tracked, 'apps.install', { device, path: 'PRIVATE' })
  assert.equal(activity[0].app, undefined)
  await call(tracked, 'workflow.review', { findings: 'PRIVATE' })
  assert.equal(activity[0].required, undefined)
  for (const op of ['PRIVATE', 'constructor', '__proto__', 'service.status', 'doctor', 'schema', 'sessions.get', 'sessions.wait'])
    await call(tracked, op)
  assert.equal(activity.length, 7)
  assert.deepEqual(Object.keys(tap).sort(),
    ['claim', 'device', 'id', 'ok', 'operation', 'platform', 'receipt', 'required', 'session', 'time'])
  assert.ok(!JSON.stringify(activity).includes(callId))
  assert.doesNotMatch(JSON.stringify(activity), /PRIVATE|bytes|clipboard|params/)
})

test('same-name devices stay distinct and delayed responses keep the original session target', async () => {
  const slow = Promise.withResolvers()
  const device = 'android:PRIVATE.1'
  let deviceKey = device
  const tracked = trackAutomation(async r => r.operation === 'input.key' ? slow.promise : success({}), {
    ...sessions, get: id => ({ ...sessions.get(id), deviceKey }),
  })
  await call(tracked, 'apps.list', { device })
  const [first] = tracked.activity
  const pending = call(tracked, 'input.key', { session: 'PRIVATE.1', key: 'home' })
  deviceKey = 'android:PRIVATE.2'
  await call(tracked, 'input.text', { session: 'PRIVATE.2', text: 'PRIVATE.clipboard' })
  const [second] = tracked.activity
  slow.resolve(success({}))
  await pending
  const [delayed] = tracked.activity
  assert.match(delayed.device, /^[0-9a-f]{12}$/)
  assert.equal(delayed.device, first.device)
  assert.notEqual(delayed.device, second.device)
  assert.notEqual(delayed.session, second.session)
  assert.equal(second.platform, 'android')
  assert.doesNotMatch(JSON.stringify(tracked.activity), /PRIVATE/)
})

test('only successful, matching, non-stale capture and layout reads supply observation evidence', async () => {
  const bytes = Buffer.from('PRIVATE')
  const session = 'PRIVATE.session'
  const frame = { frameId: 'PRIVATE.frame', sessionId: session, mimeType: 'image/png', stale: false }
  const artifact = { artifactId: 'PRIVATE.artifact', byteLength: bytes.byteLength }
  let response
  const tracked = trackAutomation(async () => success(response), sessions)
  for (const [operation, data, basis] of [
    ['screen.capture', { bytes, frame }, 'frame'],
    ['screen.capture', { bytes, frame: { ...frame, stale: true } }, undefined],
    ['screen.capture', { bytes, frame: { ...frame, sessionId: 'PRIVATE.other' } }, undefined],
    ['screen.capture', { bytes: new Uint8Array(), frame }, undefined],
    ['screen.snapshot', { bytes, artifact: { ...artifact, mimeType: 'image/png' } }, 'frame'],
    ['layout.dump', { bytes, artifact: { ...artifact, mimeType: 'application/xml' } }, 'layout'],
    ['layout.dump', { bytes, artifact: { ...artifact, mimeType: 'PRIVATE' } }, undefined],
    ['layout.dump', { bytes, artifact: { ...artifact, byteLength: 2, mimeType: 'application/xml' } }, undefined],
    ['layout.dump', { artifact: { mimeType: 'application/json' } }, undefined],
  ]) {
    response = data
    await call(tracked, operation, operation === 'screen.capture' ? { session } : { device: 'android:PRIVATE' })
    const [row] = tracked.activity
    assert.equal(row.receipt, 'read')
    assert.equal(row.basis, basis)
    if (operation !== 'screen.capture' || !basis) assert.equal(row.frame, undefined)
  }
  assert.doesNotMatch(JSON.stringify(tracked.activity), /PRIVATE|bytes|artifact/)
})

test('rejections, uncertain and completed writes have distinct receipts and only known error codes', async () => {
  let result
  const tracked = trackAutomation(async () => result, sessions)
  for (const [code, outcome, receipt] of [
    ['UNAUTHORIZED', 'not-started', 'denied'],
    ['OUTCOME_UNKNOWN', undefined, 'unknown'],
    ['INTERNAL', 'unknown', 'unknown'],
    ['UNAVAILABLE', 'completed', 'completed'],
    ['CANCELLED', 'not-started', 'failed'],
    ['TIMEOUT', 'not-started', 'failed'],
    ['CANCELLED', 'unknown', 'unknown'],
    ['TIMEOUT', 'unknown', 'unknown'],
    ['INVALID_ARGUMENT', 'not-started', 'failed'],
    ['PRIVATE', 'PRIVATE', 'failed'],
  ]) {
    result = { ok: false, error: { code, outcome, message: 'PRIVATE' } }
    await call(tracked, 'input.text', { session: 'PRIVATE', text: 'PRIVATE' })
    const [row] = tracked.activity
    assert.equal(row.ok, false)
    assert.equal(row.receipt, receipt)
    assert.equal(row.code, code === 'PRIVATE' ? 'INTERNAL' : code)
    assert.equal(row.basis, undefined)
  }
  assert.doesNotMatch(JSON.stringify(tracked.activity), /PRIVATE|message/)
})

test('a late success cannot overwrite cancellation, and clearing also discards pending requests and old aliases', async () => {
  const late = Promise.withResolvers()
  const tracked = trackAutomation(async r => r.operation === 'input.tap' ? late.promise : success({}), sessions)
  const signal = new AbortController()
  const params = { session: 'PRIVATE', frame: 'PRIVATE', x: 1, y: 1 }
  const pending = call(tracked, 'input.tap', params, context({ signal: signal.signal }))
  signal.abort({ code: 'TIMEOUT', message: 'PRIVATE' })
  const [timeout] = tracked.activity
  assert.equal(timeout.receipt, 'unknown')
  assert.equal(timeout.code, 'TIMEOUT')
  const other = call(tracked, 'input.tap', params)
  tracked.clearActivity()
  assert.deepEqual(tracked.activity, [])
  await call(tracked, 'input.key', { session: 'PRIVATE', key: 'home' })
  late.resolve(success({}))
  await Promise.all([pending, other])
  assert.equal(timeout.receipt, 'unknown')
  assert.equal(tracked.activity.length, 1)
  assert.notEqual(tracked.activity[0].session, timeout.session)
  assert.notEqual(tracked.activity[0].device, timeout.device)
  assert.equal(tracked.activity[0].operation, 'input.key')
})

test('clear preserves idle lease cleanup but suppresses old failures, including malformed lease targets', async () => {
  const released = []
  const tracked = trackAutomation(async () => success({}), {
    leases: clientId => [{ leaseId: clientId, sessionId: { key: 'PRIVATE' } }],
    async releaseLease(id) { released.push(id); throw new Error('PRIVATE') },
  }, 5)
  const c = context({ clientId: 'phone.' + randomUUID() })
  await call(tracked, 'sessions.list', {}, c)
  tracked.clearActivity()
  await delay(30)
  assert.deepEqual(released, [c.clientId])
  assert.deepEqual(tracked.activity, [])
  await call(tracked, 'sessions.list', {}, c)
  await delay(30)
  assert.deepEqual(released, [c.clientId, c.clientId])
  assert.equal(tracked.activity[0].operation, 'sessions.release')
  assert.equal(tracked.activity[0].code, 'INTERNAL')
  assert.equal(tracked.activity[0].session, undefined)
  assert.doesNotMatch(JSON.stringify(tracked.activity), /PRIVATE/)
})
