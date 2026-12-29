// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const { PNG } = require('pngjs')
const fixture = require('./helpers/workflow-fixture.cjs')
const { visualSummary } = require('./helpers/load-automation.cjs')('src/common/automation/visualLabels.ts')

const devices = ['android:private-first', 'android:private-second']
const step = { action: 'assert_app', name: 'org.demo' }
const regions = [{ x: 0, y: 0, width: 1, height: 4 }]
const critical = [{ x: 0, y: 0, width: 2, height: 2, threshold: '0', name: 'Icon' }]
const reason = 'Approved new icon for the settings page'
const invalid = { error: 'INVALID_ARGUMENT' }

function simulate(directory) {
  let current = {}
  let capturedAt = 1700000000000
  const desk = fixture(devices, async op => {
    if (op === 'apps.top') return { name: step.name }
  }, async key => {
    if (current.missing) throw Error('No frame')
    const metadata = { width: 4, height: 4, sequence: 1, generation: 1, capturedAt: ++capturedAt,
      rotation: current.rotation ?? 0 }
    const image = new PNG(metadata)
    image.data.fill(255)
    if (current.changed && key === devices[1]) image.data[4 * 5] = 0
    return { metadata, png: PNG.sync.write(image) }
  }, undefined, directory)
  return {
    ...desk,
    capture: async (options = { changed: true }, single = false) => {
      current = options
      const result = await desk.run([step, step], single ? { checkpoint: 2 } : { checkpoints: [1, 2] })
      assert.equal(result.report.passed, true)
      return single ? result.checkpoint : result.checkpoints[1]
    },
    read: async id => (await desk.handle({ command: 'baseline-read', id })).baseline,
  }
}

async function setup(t) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'visual-approval-'))
  t.after(() => fs.rm(directory, { recursive: true, force: true }))
  const desk = simulate(directory)
  const { handle } = desk
  const original = await desk.capture({})
  const save = async (frame, checkpointIndex) => (await handle({
    command: 'baseline-save', frame, checkpointIndex, runId: original.runId, note: 'Build 1',
  })).baseline
  const otherDevice = await save(0, 2)
  const otherStep = await save(1, 1)
  const first = await save(1, 2)
  const { baseline } = await handle({
    command: 'baseline-regions', id: first.id, revision: first.revision, regions, critical,
  })
  const shot = await desk.capture()
  const comparison = {
    id: baseline.id, revision: baseline.revision, runId: shot.runId, checkpointIndex: 2, frame: 1, version: 'Build 2',
    threshold: '10', changed: 1, total: 12, rawChanged: 1, tolerance: { red: 1, green: 0, blue: 0 },
    local: [{ changed: 1, total: 2, rawChanged: 1 }],
  }
  const preview = fields => handle({ command: 'visual-approval-preview', ...comparison, reason, expected: true, ...fields })
  const start = async () => {
    const { approvalToken } = await preview()
    assert.ok(approvalToken)
    return approvalToken
  }
  const approve = (token, fields) => handle({ command: 'visual-approve', token, ...fields })
  return { ...desk, directory, baseline, otherDevice, otherStep, comparison, shot, preview, start, approve }
}

test('approval replaces only the selected device and step and retains the original verdict across restart', async t => {
  const { directory, calls, handle, read, baseline, otherDevice, otherStep, comparison, shot, start, approve } = await setup(t)
  const callCount = calls.length
  assert.deepEqual(await handle({ command: 'visual-keep', ...comparison }), { retained: true })
  const { visuals: [previous] } = await handle({ command: 'visual-list' })
  const history = path.join(directory, 'visual-history', previous.id + '.spv')
  const bytes = await fs.readFile(history)
  const token = await start()
  assert.deepEqual(await read(baseline.id), baseline)
  await handle({ command: 'checkpoint-discard', runId: shot.runId, checkpointIndex: 1 })
  const response = await approve(token)
  assert.equal(response.error, undefined)
  const next = response.baseline
  assert.equal(next.id, baseline.id)
  assert.notEqual(next.revision, baseline.revision)
  assert.equal(next.info.note, comparison.version)
  assert.deepEqual(next.info.regions, regions)
  assert.deepEqual(next.info.critical, critical)
  assert.deepEqual(next.png, Buffer.from(shot.frames[1].shot.png))
  assert.notDeepEqual(next.png, baseline.png)
  assert.deepEqual(await approve(token), invalid)
  assert.equal(calls.length, callCount)

  const reopened = simulate(directory)
  assert.deepEqual(await reopened.read(next.id), next)
  assert.deepEqual(await reopened.read(otherDevice.id), otherDevice)
  assert.deepEqual(await reopened.read(otherStep.id), otherStep)
  assert.deepEqual(await fs.readFile(history), bytes)
  assert.deepEqual((await reopened.handle({ command: 'visual-list' })).visuals, [{ ...previous, replaced: true }])
  const { visualPreview } = await reopened.handle({
    command: 'preview-visual-report', choices: [{ id: previous.id, note: true, map: false }],
  })
  assert.ok(!visualPreview.html.includes(reason))
  assert.equal(next.approvals.length, 1)
  const entry = next.approvals[0]
  assert.equal(entry.reason, reason)
  assert.equal(entry.revision, next.revision)
  assert.ok(Number.isSafeInteger(entry.approvedAt))
  const { before } = entry
  assert.equal(before.baselineId, baseline.id)
  assert.equal(before.revision, baseline.revision)
  assert.equal(before.note, baseline.info.note)
  assert.equal(before.version, comparison.version)
  assert.equal(before.capturedAt, shot.frames[1].shot.metadata.capturedAt)
  assert.deepEqual(before.tolerance, comparison.tolerance)
  assert.deepEqual(before.local, comparison.local)
  const summary = visualSummary(before, before.threshold, before.critical)
  assert.deepEqual([summary.global.status, summary.local[0].status, summary.status], ['pass', 'fail', 'fail'])
  assert.doesNotMatch(JSON.stringify(next.approvals), /android:private|png|cells|approvalToken/)
  assert.deepEqual(reopened.calls, [])
  assert.deepEqual(Buffer.from((await reopened.capture()).frames[1].shot.png), next.png)
})

test('preview requires a complete changed comparison, an explicit step and a reason', async t => {
  const { capture, preview, read, baseline, comparison, otherStep } = await setup(t)
  for (const fields of [
    { expected: false }, { expected: 1 }, { expected: undefined }, { version: '' }, { version: 'x'.repeat(49) },
    { reason: ' ' }, { reason: 'x'.repeat(241) }, { reason: 'one\ntwo' }, { reason: 3 },
    { checkpointIndex: undefined }, { checkpointIndex: 1 }, { frame: 2 }, { runId: comparison.runId - 1 },
    { id: otherStep.id, revision: otherStep.revision }, { revision: otherStep.revision },
    { threshold: '101' }, { total: 0 }, { local: [{ changed: 0, total: 0, rawChanged: 0 }] },
    { changed: 0, rawChanged: 0, local: [{ changed: 0, total: 2, rawChanged: 0 }] },
    { critical }, { regions }, { png: baseline.png }, { cells: [] }, { device: devices[0] },
  ]) assert.deepEqual(await preview(fields), invalid, Object.keys(fields).join(','))
  const legacy = await capture({ changed: true }, true)
  assert.deepEqual(await preview({ runId: legacy.runId, checkpointIndex: undefined }), invalid)
  for (const options of [{ missing: true }, { rotation: 180 }]) {
    const { runId } = await capture(options)
    assert.deepEqual(await preview({ runId }), invalid)
  }
  assert.deepEqual(await read(baseline.id), baseline)
})

test('cancelled or superseded tokens and attempts to switch targets leave every image intact', async t => {
  const { start, approve, handle, baseline, otherDevice, read } = await setup(t)
  const cancelled = await start()
  assert.deepEqual(await handle({ command: 'visual-approval-cancel', token: cancelled }), {})
  assert.deepEqual(await approve(cancelled), invalid)
  const old = await start()
  const current = await start()
  assert.notEqual(old, current)
  assert.deepEqual(await approve(old), invalid)
  for (const fields of [{ frame: 0 }, { id: otherDevice.id }, { checkpointIndex: 1 }, { reason: 'Different' }])
    assert.deepEqual(await approve(await start(), fields), invalid)
  assert.deepEqual(await read(baseline.id), baseline)
  assert.deepEqual(await read(otherDevice.id), otherDevice)
})

test('replacing a run, discarding its group or changing its baseline revision invalidates the preview', async t => {
  for (const change of ['run', 'group', 'revision']) {
    const { start, approve, handle, read, capture, baseline, comparison } = await setup(t)
    const token = await start()
    let untouched = baseline
    if (change === 'run') await capture()
    if (change === 'group') await handle({ command: 'checkpoint-discard', runId: comparison.runId, checkpointIndex: 2 })
    if (change === 'revision') {
      untouched = (await handle({
        command: 'baseline-regions', id: baseline.id, revision: baseline.revision, regions, critical,
      })).baseline
      assert.notEqual(untouched.revision, baseline.revision)
    }
    assert.deepEqual(await approve(token), invalid)
    assert.deepEqual(await read(baseline.id), untouched)
  }
})
