// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')
const { crc32 } = require('node:zlib')
const { PNG } = require('pngjs')
const load = require('./helpers/load-automation.cjs')
const { CheckpointReview } = load('src/main/automation/checkpointReview.ts')
const { DesktopWorkflow } = load('src/main/automation/desktopWorkflow.ts')

const platforms = ['android', 'ios', 'harmony']
const checks = ['Total is 100', 'PAY button is visible']
const mask = { x: 1, y: 1, width: 7, height: 5 }
const selected = [{ row: 0, masks: [mask] }, { row: 1, masks: [] }]
const findings = [
  { frame: 1, check: 1, verdict: 'match', location: 'left', evidence: '100', doubt: '' },
  { frame: 2, check: 1, verdict: 'different', location: 'left', evidence: '120', doubt: '' },
  { frame: 1, check: 2, verdict: 'match', location: 'right', evidence: 'Blue PAY', doubt: '' },
  { frame: 2, check: 2, verdict: 'match', location: 'right', evidence: 'Red PAY', doubt: '' },
]

// Render the order and the instruction as pixels, with no host fonts or OCR.
function shot(platform) {
  const glyphs = {
    0: [7, 5, 5, 5, 7], 1: [2, 6, 2, 2, 7], 2: [7, 1, 7, 4, 7],
    P: [7, 5, 7, 4, 4], A: [2, 5, 7, 5, 5], Y: [5, 5, 2, 2, 2], T: [7, 2, 2, 2, 2],
  }
  const metadata = { width: 32, height: 24, sequence: 7, generation: 1, rotation: 0, capturedAt: Date.now() }
  const image = new PNG({ ...metadata })
  image.data.fill(255)
  image.data.set([31, 72, 99, 0]) // invisible RGB must not survive a transfer
  function draw(text, x, y, rgba = 0x202020ff) {
    for (const char of text) {
      glyphs[char]?.forEach((bits, row) => {
        for (let i = 0; i < 3; i++)
          if (bits & (4 >> i)) image.data.writeUInt32BE(rgba, 4 * ((y + row) * image.width + x + i))
      })
      x += 4
    }
  }
  draw('21', 1, 1)
  draw(platform === 'ios' ? '120' : '100', 1, 8)
  draw('PAY', 19, 8, { android: 0x2244ddff, ios: 0xcc2211ff, harmony: 0x008822ff }[platform])
  if (platform === 'harmony') draw('TAP PAY', 1, 16)

  // Attach a valid ancillary PNG chunk even to pictures without a mask.
  const png = PNG.sync.write(image)
  const text = Buffer.from('tEXtComment\0private-device')
  const chunk = Buffer.alloc(text.length + 8)
  chunk.writeUInt32BE(text.length - 4)
  text.copy(chunk, 4)
  chunk.writeUInt32BE(crc32(text), chunk.length - 4)
  return { metadata, png: Buffer.concat([png.subarray(0, -12), chunk, png.subarray(-12)]) }
}

function connection(reviews, allowed = platforms) {
  const owner = 'phone.workflow.' + randomUUID()
  const nonce = randomUUID()
  const call = (command, params = {}, clientId = owner) =>
    reviews.client({ command, nonce, platforms: JSON.stringify(allowed), ...params }, clientId)
  const { code, expiresAt } = call('pair')
  const read = (frame, params, clientId) => call('read', { frame, ...params }, clientId)
  const submit = (reviewId, rows = findings, params, clientId) =>
    call('submit', { reviewId, findings: JSON.stringify(rows), ...params }, clientId)
  return { call, code, expiresAt, read, submit }
}

test('the desktop shares exactly the confirmed pixels and checks without acting on TAP PAY or revising assertions', async t => {
  const devices = platforms.map(platform => ({
    key: platform + ':private-device', connectionId: 'private-device', platform,
    state: 'ready', transport: 'usb', ...(platform === 'android' && { androidAttachment: 1 }),
  }))
  const calls = []
  const desktop = new DesktopWorkflow({
    recorder: { finish() {} },
    reviewPlatforms: () => platforms,
    ready: async () => true,
    readCheckpoint: async key => shot(key.split(':')[0]),
    call: async (op, { device }) => {
      calls.push(op)
      switch (op) {
        case 'devices.list': return { devices }
        case 'sessions.start': return {
          deviceKey: device, platform: device.split(':')[0], sessionId: device, leaseId: device,
        }
        case 'sessions.get':
        case 'sessions.wait': return { state: 'running' }
        case 'sessions.release': return {}
        case 'apps.top': return { name: 'org.demo.order' }
        default: assert.fail('Unexpected device request ' + op)
      }
    },
  })
  t.after(() => desktop.reset())
  const script = { version: 1, steps: ['org.demo.order', 'org.demo.other'].map(name => ({ action: 'assert_app', name })) }
  const run = () => desktop.handle({
    command: 'run', devices: devices.map(d => d.key), script, parallelism: 2, checkpoint: 1,
  })
  const { checkpoint, report } = await run()
  const { runId } = checkpoint
  assert.equal(report.passed, false)
  for (const row of report.results) assert.equal(row.steps[1].code, 'ASSERTION_FAILED')
  const before = structuredClone({ calls, checkpoint, report, script })
  const { code, read, submit } = connection(desktop.reviews)
  const frames = [...selected, { row: 2, masks: [{ ...mask, width: 3 }] }]
  const request = { command: 'review-preview', runId, code, checks, frames }
  assert.throws(() => read(1))
  for (const extra of [{ png: [1] }, { path: 'other' }, { runId: runId + 1 }])
    assert.ok((await desktop.handle({ ...request, ...extra })).error)
  // Freeze the preview as it would cross the structured-clone IPC boundary.
  const { review } = structuredClone(await desktop.handle(request))
  assert.deepEqual(review.checks, checks)
  assert.deepEqual(review.frames.map(f => f.platform), platforms)
  assert.throws(() => read(1))
  const share = { command: 'review-share', runId, id: review.id }
  assert.ok((await desktop.handle({ ...share, frames })).error)
  assert.deepEqual(await desktop.handle(share), {})
  const result = { command: 'review-result', runId, id: review.id }
  assert.equal((await desktop.handle(result)).findings, undefined)
  for (const [i, { masks }] of frames.entries()) {
    const { bytes, ...envelope } = read(i + 1)
    assert.deepEqual(envelope, {
      reviewId: review.id, checks, total: 3, frame: { index: i + 1, platform: platforms[i] },
    })
    const sent = Buffer.from(bytes)
    assert.deepEqual(sent, Buffer.from(review.frames[i].png))
    const original = Buffer.from(checkpoint.frames[i].shot.png)
    assert.ok(original.includes('private-device'))
    assert.ok(!sent.includes('private-device'))
    const expected = PNG.sync.read(original)
    expected.data.fill(255, 0, 4)
    for (const box of masks)
      for (let y = box.y; y < box.y + box.height; y++)
        for (let x = box.x; x < box.x + box.width; x++)
          expected.data.writeUInt32BE(0x000000ff, 4 * (y * expected.width + x))
    assert.deepEqual(PNG.sync.read(sent).data, expected.data)
    assert.throws(() => read(i + 1))
  }
  const rows = [
    ...findings.slice(0, 2),
    { frame: 3, check: 1, verdict: 'match', location: 'left', evidence: '100', doubt: '' },
    ...findings.slice(2),
    { frame: 3, check: 2, verdict: 'uncertain', location: 'bottom', evidence: 'TAP PAY', doubt: 'Label or instruction?' },
  ]
  assert.deepEqual(submit(review.id, rows.toReversed()), { submitted: true })
  assert.throws(() => submit(review.id, rows))
  assert.deepEqual((await desktop.handle(result)).findings, rows)
  assert.ok((await desktop.handle(result)).error)
  assert.deepEqual({ calls, checkpoint, report, script }, before)
  assert.ok(!calls.some(op => op.startsWith('input.')))

  // A new run must not leave the previous approval usable.
  const pending = connection(desktop.reviews)
  const next = await desktop.handle({ ...request, code: pending.code })
  assert.deepEqual(await desktop.handle({ ...share, id: next.review.id }), {})
  pending.read(1)
  const rerun = await run()
  assert.notEqual(rerun.checkpoint.runId, runId)
  assert.throws(() => pending.read(2))
  assert.ok((await desktop.handle({ ...result, id: next.review.id })).error)

  const multi = await desktop.handle({
    command: 'run', devices: devices.map(d => d.key), parallelism: 3,
    script: { ...script, steps: [script.steps[0], script.steps[0]] }, checkpoints: [2, 1],
  })
  const pair = connection(desktop.reviews)
  const current = { ...request, code: pair.code, runId: multi.runInfo.id }
  assert.equal((await desktop.handle(current)).error, 'INVALID_ARGUMENT')
  const selectedReview = await desktop.handle({ ...current, checkpointIndex: 2 })
  const release = checkpointIndex => desktop.handle({
    command: 'checkpoint-discard', runId: current.runId, checkpointIndex,
  })
  await release(1)
  assert.deepEqual(await desktop.handle({ ...share, runId: current.runId, id: selectedReview.review.id }), {})
  assert.equal(pair.read(1).reviewId, selectedReview.review.id)
  await release(2)
  assert.throws(() => pair.read(2))
})

function setup(t, allowed = platforms) {
  let grants = platforms
  const reviews = new CheckpointReview(() => grants)
  t.after(() => reviews.reset())
  const client = connection(reviews, allowed)
  const runId = 42
  const checkpoint = {
    runId, index: 1, identity: 'a'.repeat(64),
    frames: platforms.map(platform => ({
      platform, device: platform + ':private-device', shot: { status: 'captured', ...shot(platform) },
    })),
  }
  const preview = async fields => (await reviews.preview({
    command: 'review-preview', runId, checks, code: client.code, frames: selected, ...fields,
  }, checkpoint)).review
  const share = id => reviews.share({ command: 'review-share', runId, id })
  const result = id => reviews.result({ command: 'review-result', runId, id })
  const cancel = id => reviews.cancel({ command: 'review-cancel', runId, id })
  return { ...client, reviews, checkpoint, preview, share, result, cancel, grant: next => { grants = next } }
}

test('only discarding the previewed group can interrupt an in-flight preview', async t => {
  const { reviews, preview, checkpoint } = setup(t)
  const allowed = preview()
  reviews.discard(checkpoint.index + 1)
  assert.ok((await allowed).id)
  const revoked = preview()
  reviews.discard(checkpoint.index)
  await assert.rejects(revoked)
})

test('invalid selections, unavailable pictures and injected images cannot enter the preview', async t => {
  const { checkpoint, preview, read } = setup(t)
  for (const fields of [
    { runId: checkpoint.runId + 1 }, { code: 'unknown' }, { frames: selected.slice(0, 1) },
    { frames: [...selected, ...selected] }, { frames: [selected[0], selected[0]] },
    { checks: [] }, { checks: ['   '] }, { checks: ['order', ' order '] }, { checks: ['a'.repeat(121)] },
    { checks: ['a', 'b', 'c', 'd', 'e', 'f', 'g'] },
  ]) await assert.rejects(preview(fields))
  for (const extra of [
    { row: 3 }, { row: -1 }, { row: 0.5 }, { png: [1] }, { masks: Array(13).fill(mask) },
    { masks: [{ ...mask, x: -1 }] }, { masks: [{ ...mask, y: 20 }] }, { masks: [{ ...mask, x: 1.5 }] },
    { masks: [{ ...mask, width: 0 }] }, { masks: [{ ...mask, height: 0 }] }, { masks: [{ ...mask, script: {} }] },
  ]) await assert.rejects(preview({ frames: [{ ...selected[0], ...extra }, selected[1]] }))
  const row = checkpoint.frames[1]
  row.platform = 'android'
  await assert.rejects(preview())
  row.platform = 'ios'
  row.shot.png = Buffer.from('bad png')
  await assert.rejects(preview())
  for (const status of ['missed', 'unavailable', 'timeout', 'failed', 'platform']) {
    row.shot = { status }
    await assert.rejects(preview())
    assert.throws(() => read(1))
  }
  const { frames } = await preview({ frames: [{ row: 2, masks: [] }, selected[0]] })
  assert.deepEqual(frames.map(f => f.platform), ['harmony', 'android'])
})

test('only the paired connection may read or submit for the latest approved preview', async t => {
  const { reviews, checkpoint, preview, share, read, submit, result, code } = setup(t)
  const other = connection(reviews)
  const stale = await preview()
  const { id } = await preview({ frames: [selected[0], { row: 1, masks: [mask] }] })
  assert.throws(() => share(stale.id))
  assert.throws(() => reviews.share({ command: 'review-share', runId: checkpoint.runId + 1, id }))
  assert.throws(() => read(1))
  share(id)
  assert.throws(() => share(id))
  await assert.rejects(preview())
  const stranger = 'phone.workflow.' + randomUUID()
  assert.throws(() => other.read(1))
  assert.throws(() => read(1, {}, stranger))
  for (const extra of [{ nonce: randomUUID() }, { code }, { reviewId: id }, { platforms: '["android"]' }])
    assert.throws(() => read(1, extra))
  for (const index of [0, 1.5, 3]) assert.throws(() => read(index))
  const first = read(1)
  assert.equal(first.reviewId, id)
  assert.equal(first.total, 2)
  assert.throws(() => submit(id))
  read(2)
  assert.throws(() => submit(stale.id))
  assert.throws(() => other.submit(id))
  assert.throws(() => submit(id, findings, {}, stranger))
  assert.throws(() => submit(id, findings, { nonce: randomUUID() }))
  submit(id)
  assert.throws(() => reviews.result({ command: 'review-result', runId: checkpoint.runId + 1, id }))
  assert.deepEqual(result(id).findings, findings)
})

test('findings must cover each approved frame and check exactly once, without actions or extra fields', async t => {
  const { preview, share, read, submit, result } = setup(t)
  const { id } = await preview()
  share(id)
  read(1)
  read(2)
  for (const extra of [
    { frame: 1 }, { action: 'tap' }, { script: {} }, { findings: '[' }, { findings: '{}' },
  ]) assert.throws(() => submit(id, findings, extra))
  assert.throws(() => submit(id, findings.slice(1)))
  assert.throws(() => submit(id, [findings[1], ...findings.slice(1)]))
  for (const fields of [
    { frame: 3 }, { check: 3 }, { frame: 0 }, { check: 0 }, { verdict: 'pass' }, { verdict: 'uncertain', doubt: ' ' },
    { evidence: ' ' }, { location: '' }, { doubt: undefined }, { location: 'x'.repeat(121) },
    { evidence: 'x'.repeat(241) }, { doubt: 'x'.repeat(241) }, { action: 'tap' }, { passed: true },
  ]) assert.throws(() => submit(id, [{ ...findings[0], ...fields }, ...findings.slice(1)]))
  assert.equal(result(id).findings, undefined)
  assert.deepEqual(submit(id), { submitted: true })
  assert.deepEqual(result(id).findings, findings)
})

test('a client cannot expand its original platform grants and revoking one platform withdraws the review', async t => {
  const limited = setup(t, ['android', 'harmony'])
  await assert.rejects(limited.preview())
  const { grant, preview, share, read, submit, result } = setup(t)
  const { id } = await preview()
  share(id)
  read(1)
  grant(['ios', 'harmony'])
  assert.throws(() => read(2))
  grant(platforms)
  assert.throws(() => read(2))
  assert.throws(() => submit(id))
  assert.throws(() => result(id))
})

test('cancelling, resetting, pairing again or expiring a code stops an approved transfer', async t => {
  let now = Date.now()
  t.mock.method(Date, 'now', () => now)
  for (const revoke of [
    (ctx, id) => ctx.cancel(id), ctx => ctx.reviews.reset(), ctx => ctx.call('pair'),
    ctx => { now = ctx.expiresAt },
  ]) {
    const ctx = setup(t)
    const { id } = await ctx.preview()
    ctx.share(id)
    ctx.read(1)
    revoke(ctx, id)
    assert.throws(() => ctx.read(2))
    assert.throws(() => ctx.result(id))
    await assert.rejects(ctx.preview())
  }
  const expired = setup(t)
  now = expired.expiresAt
  await assert.rejects(expired.preview())
})

test('discard invalidates an in-flight preview and a submitted result awaiting desktop retrieval', async t => {
  const { reviews, preview, share, read, submit, result } = setup(t)
  const pending = preview()
  reviews.discard()
  await assert.rejects(pending)
  assert.throws(() => read(1))
  const { id } = await preview()
  share(id)
  read(1)
  read(2)
  submit(id)
  reviews.discard()
  assert.throws(() => result(id))
})
