// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const { PNG } = require('pngjs')
const load = require('./helpers/load-automation.cjs')
const fixture = require('./helpers/workflow-fixture.cjs')
const { baselineMatch, noteLimit, regionLimit, regionNameLimit } = load('src/common/automation/checkpointBaseline.ts')
const { parseWorkflow } = load('src/common/automation/workflow.ts')
const { checkpointIdentity } = load('src/main/automation/checkpointBaselines.ts')
const keys = ['ios:private-first', 'android:private-second']
const name = 'org.private.demo'
const step = { action: 'assert_app', name }
const steps = [step, step]
const note = 'Build A · 本地版本'

async function storage(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'checkpoint-test-'))
  t.after(() => fs.rm(root, { recursive: true, force: true }))
  return path.join(root, 'baselines')
}

function setup(directory, app = name) {
  const display = { width: 2, height: 4, rotation: 0 }
  const desk = fixture(keys, async (op, key) => {
    if (op === 'apps.top') return { name: app }
    if (op === 'layout.dump') return {}
    if (op === 'screen.capture') return {
      frame: { sessionId: key, frameId: 'fixture', ...display, stale: false }, bytes: new Uint8Array([1]),
    }
    if (op === 'input.text') return { observationToken: 'typed' }
  }, async key => {
    const image = new PNG({ ...display })
    image.data.fill(keys.indexOf(key) + 1)
    return {
      metadata: { ...display, sequence: 5, generation: 7, capturedAt: Date.now() },
      png: PNG.sync.write(image),
    }
  }, undefined, directory)
  const capture = async (script = steps, checkpoint = 1) => (await desk.run(script, { checkpoint })).checkpoint
  const save = (runId, fields = {}) => desk.handle({ command: 'baseline-save', runId, frame: 1, note, ...fields })
  const read = id => desk.handle({ command: 'baseline-read', id })
  const list = () => desk.handle({ command: 'baseline-list' })
  const remove = id => desk.handle({ command: 'baseline-delete', id })
  const update = ({ id, revision }, regions, fields) =>
    desk.handle({ command: 'baseline-regions', id, revision, regions, ...fields })
  return { ...desk, display, capture, save, read, list, remove, update }
}

test('multi-step baselines use explicit indices and closing one group never changes another group', async t => {
  const desk = setup(await storage(t))
  const { checkpoints, runInfo } = await desk.run(steps, { checkpoints: [2, 1] })
  const runId = runInfo.id
  const count = desk.calls.length
  const discard = checkpointIndex => desk.handle({ command: 'checkpoint-discard', runId, checkpointIndex })
  for (const checkpointIndex of [undefined, null, 0, -1, 1.1, '1', 3]) {
    assert.equal((await desk.save(runId, { checkpointIndex })).error, 'INVALID_ARGUMENT')
  }
  for (const index of [null, -1, 0, 1.1, '1']) assert.equal((await discard(index)).error, 'INVALID_ARGUMENT')
  assert.deepEqual(await discard(1), {})
  assert.deepEqual(await discard(1), {})
  assert.equal((await desk.save(runId, { checkpointIndex: 1 })).error, 'INVALID_ARGUMENT')
  assert.equal((await desk.save(runId)).error, 'INVALID_ARGUMENT')
  const { baseline } = await desk.save(runId, { checkpointIndex: 2 })
  assert.equal(baseline.info.index, 2)
  assert.equal(baseline.info.identity, checkpoints[1].identity)
  assert.equal(desk.calls.length, count)
  assert.deepEqual(await desk.handle({ command: 'checkpoint-discard', runId }), {})
  assert.equal((await desk.save(runId, { checkpointIndex: 2 })).error, 'INVALID_ARGUMENT')
  const another = await desk.run(steps, { checkpoints: [1, 2] })
  await discard(2)
  assert.equal((await desk.save(another.runInfo.id, { checkpointIndex: 2 })).baseline.info.index, 2)
  await desk.run(steps)
  assert.equal((await desk.save(another.runInfo.id, { checkpointIndex: 1 })).error, 'INVALID_ARGUMENT')
  assert.equal((await desk.save(another.runInfo.id, { checkpointIndex: 2 })).error, 'INVALID_ARGUMENT')
})

test('only the selected checkpoint and note survive restart, replacement and deletion need explicit IDs', async t => {
  const directory = await storage(t)
  const initial = setup(directory)
  const previous = await initial.capture()
  const first = await initial.capture()
  // A delayed close of the preceding dialog must not release the new run.
  await initial.handle({ command: 'checkpoint-discard', runId: previous.runId })
  assert.deepEqual(await initial.list(), { baselines: [] })
  await assert.rejects(fs.stat(directory), { code: 'ENOENT' })
  const { baseline } = await initial.save(first.runId, { note: '  ' + note + '  ' })
  const { id, info } = baseline
  assert.deepEqual(info, {
    identity: first.identity, index: 1, platform: 'android', note, ...initial.display,
    capturedAt: first.frames[1].shot.metadata.capturedAt,
  })
  assert.deepEqual(Buffer.from(baseline.png), Buffer.from(first.frames[1].shot.png))
  assert.equal(PNG.sync.read(Buffer.from(baseline.png)).data[0], 2)
  const restarted = setup(directory)
  assert.deepEqual(await restarted.list(), { baselines: [{ id, info }] })
  assert.deepEqual((await restarted.read(id)).baseline, baseline)
  assert.deepEqual(restarted.calls, [])
  assert.equal((await restarted.save(first.runId)).error, 'INVALID_ARGUMENT')
  const next = await restarted.capture()
  assert.equal(baselineMatch(info, next, 1), 'compatible')
  assert.equal(baselineMatch(info, next, 0), 'platform')
  const updated = await restarted.save(next.runId, { replace: id, frame: 0, note: 'Build B' })
  assert.equal(updated.baseline.id, id)
  assert.equal(updated.baseline.info.note, 'Build B')
  assert.equal(updated.baseline.info.platform, 'ios')
  assert.equal(PNG.sync.read(Buffer.from(updated.baseline.png)).data[0], 1)
  assert.deepEqual((await setup(directory).read(id)).baseline, updated.baseline)
  assert.deepEqual(await fs.readdir(directory), [id + '.spb'])
  assert.deepEqual(await restarted.remove(id), {})
  assert.deepEqual(await restarted.list(), { baselines: [] })
  assert.equal((await restarted.save(next.runId, { replace: id })).error, 'INVALID_ARGUMENT')
  assert.deepEqual(await fs.readdir(directory), [])
})

test('overlapping ignore regions survive restart without modifying the selected baseline PNG', async t => {
  const directory = await storage(t)
  const { capture, save, update, read } = setup(directory)
  const { runId } = await capture()
  const { baseline } = await save(runId)
  const { baseline: copy } = await save(runId)
  assert.deepEqual(baseline.info, copy.info)
  assert.notEqual(baseline.revision, copy.revision)
  const regions = [{ x: 0, y: 0, width: 2, height: 2 }, { x: 1, y: 1, width: 1, height: 3 }]
  assert.equal((await update(baseline, regions, { id: copy.id })).error, 'INVALID_ARGUMENT')
  const { baseline: edited } = await update(baseline, regions)
  assert.deepEqual(edited.info, { ...baseline.info, regions })
  assert.deepEqual(edited.png, baseline.png)
  assert.notEqual(edited.revision, baseline.revision)
  assert.deepEqual((await read(copy.id)).baseline, copy)
  const restarted = setup(directory)
  assert.deepEqual((await restarted.read(baseline.id)).baseline, edited)
  assert.equal((await restarted.update(baseline, [])).error, 'INVALID_ARGUMENT')
  const { baseline: cleared } = await restarted.update(edited, [])
  assert.deepEqual(cleared.info, baseline.info)
  assert.deepEqual(cleared.png, baseline.png)
  assert.equal((await update(baseline, regions)).error, 'INVALID_ARGUMENT')
  const { baseline: second } = await update(cleared, regions)
  const { baseline: replaced } = await save(runId, { replace: baseline.id })
  assert.deepEqual(replaced.info, baseline.info)
  assert.equal((await update(second, [])).error, 'INVALID_ARGUMENT')
  assert.equal((await update(cleared, regions)).error, 'INVALID_ARGUMENT')
  assert.deepEqual((await read(baseline.id)).baseline, replaced)
  assert.deepEqual(restarted.calls, [])
})

test('critical rules survive mask-only edits and restart, and clear explicitly or on replacement', async t => {
  const directory = await storage(t)
  const { capture, save, update, read } = setup(directory)
  const { runId } = await capture()
  const { baseline } = await save(runId)
  const rect = { x: 1, y: 1, width: 1, height: 3 }
  const rule = { ...rect, name: '图标', threshold: '0.01' }
  for (const critical of [
    null, Array(1), [null], Array(regionLimit + 1).fill(rule),
    ...[{ name: '  ' }, { name: 'a\nb' }, { name: '字'.repeat(regionNameLimit + 1) }, { threshold: 1 }, { threshold: '0.001' },
      { threshold: '100.01' }, { width: 2 }, { y: 0.5 }, { png: [1] }].map(fields => [{ ...rule, ...fields }]),
  ]) assert.equal((await update(baseline, [], { critical })).error, 'INVALID_ARGUMENT')
  assert.deepEqual((await read(baseline.id)).baseline, baseline)
  const critical = Array.from({ length: regionLimit }, (_, i) => ({
    ...rule, name: String(i).padStart(regionNameLimit, '图'), threshold: i ? '100.00' : '0',
  }))
  const { baseline: added } = await update(baseline, [], { critical })
  const regions = Array(regionLimit).fill({ ...rect, x: 0 })
  const { baseline: masked } = await update(added, regions)
  assert.deepEqual(masked.info, { ...baseline.info, critical, regions })
  assert.deepEqual(masked.png, baseline.png)
  assert.deepEqual((await setup(directory).read(baseline.id)).baseline, masked)
  assert.equal((await update(added, [], { critical: [] })).error, 'INVALID_ARGUMENT')
  const { baseline: cleared } = await update(masked, regions, { critical: [] })
  assert.deepEqual(cleared.info, { ...baseline.info, regions })
  const { baseline: edited } = await update(cleared, regions, { critical: [rule] })
  assert.deepEqual(edited.info.critical, [rule])
  const { baseline: replaced } = await save(runId, { replace: edited.id })
  assert.deepEqual(replaced.info, baseline.info)
})

test('v1 baselines without write stamps support region edits and reject concurrent or corrupted updates', async t => {
  const directory = await storage(t)
  const { save, capture, update, read } = setup(directory)
  const { baseline: { id, info, png } } = await save((await capture()).runId)
  const file = path.join(directory, id + '.spb')
  const digest = require('node:crypto').createHash('sha256').update(JSON.stringify(info)).update(png).digest('hex')
  const write = header => fs.writeFile(file, Buffer.concat([Buffer.from(JSON.stringify(header) + '\n'), png]))
  await write({ version: 1, info, digest })
  const { baseline } = await read(id)
  assert.deepEqual(baseline.png, png)
  const regions = [{ x: 1, y: 0, width: 1, height: 4 }]
  const saving = update(baseline, regions)
  assert.equal((await update(baseline, [])).error, 'BUSY')
  const { baseline: edited } = await saving
  assert.deepEqual((await read(id)).baseline.info.regions, regions)
  const bytes = await fs.readFile(file)
  const header = JSON.parse(bytes.toString('utf8', 0, bytes.indexOf(10)))
  header.info.regions[0].x = 0
  await write(header)
  assert.equal((await read(id)).error, 'INVALID_ARGUMENT')
  assert.equal((await update(edited, [])).error, 'INVALID_ARGUMENT')
})

test('region updates require a matching revision and bounded integer pixels with no extra data', async t => {
  const directory = await storage(t)
  const { save, capture, update, read, remove } = setup(directory)
  const { baseline } = await save((await capture()).runId, { note: '\u0001'.repeat(noteLimit) })
  const rect = { x: 0, y: 0, width: 2, height: 4 }
  for (const fields of [
    { id: '../other' }, { revision: undefined }, { revision: 0 }, { revision: '0'.repeat(64) },
    { png: baseline.png }, { note: 'other' }, { identity: 'other' }, { platform: 'ios' },
  ]) assert.equal((await update(baseline, [rect], fields)).error, 'INVALID_ARGUMENT')
  for (const regions of [
    undefined, null, {}, '[]', [null], [{}], [rect, undefined], Array(1), Array(regionLimit + 1).fill(rect),
    ...[{ x: -1 }, { y: -1 }, { x: 1 }, { y: 1 }, { width: 0 }, { height: -2 }, { x: 0.1 },
      { x: '0' }, { width: NaN }, { height: Infinity }, { png: [1] }].map(fields => [{ ...rect, ...fields }]),
  ]) assert.equal((await update(baseline, regions)).error, 'INVALID_ARGUMENT')
  assert.deepEqual((await read(baseline.id)).baseline, baseline)
  const regions = Array(regionLimit).fill(rect)
  const { baseline: edited } = await update(baseline, regions)
  assert.deepEqual((await read(baseline.id)).baseline.info.regions, regions)
  await remove(baseline.id)
  assert.equal((await update(edited, [])).error, 'INVALID_ARGUMENT')
  assert.deepEqual(await fs.readdir(directory), [])
})

test('comparison matches script parameters and step position independently of imported field order', async t => {
  // Exercise identity separately from the set of fields accepted by the script parser.
  const projectIdentity = check => checkpointIdentity({
    version: 1, project: { apps: { check } }, steps: [{ action: 'assert_app', app: 'check' }],
  }, 1)
  const project = projectIdentity({ android: name, ios: 'org.demo.ios' })
  assert.equal(project, projectIdentity({ ios: 'org.demo.ios', android: name }))
  assert.notEqual(project, projectIdentity({ android: 'org.another', ios: 'org.demo.ios' }))
  const directory = await storage(t)
  const { display, capture, save } = setup(directory)
  const first = await capture()
  const { baseline: { info } } = await save(first.runId)
  const reordered = await capture([{ name, action: 'assert_app' }, step])
  assert.equal(baselineMatch(info, reordered, 1), 'compatible')
  const moved = await capture(steps, 2)
  assert.notEqual(moved.identity, first.identity)
  assert.equal(baselineMatch(info, moved, 1), 'checkpoint')
  const other = setup(directory, 'org.another')
  const changed = await other.capture([{ ...step, name: 'org.another' }, { ...step, name: 'org.another' }])
  assert.equal(baselineMatch(info, changed, 1), 'checkpoint')
  const failed = await other.capture()
  assert.equal(baselineMatch(info, failed, 1), 'missing')
  assert.equal((await other.save(failed.runId)).error, 'INVALID_ARGUMENT')
  for (const [width, height, rotation, expected] of [
    [2, 4, 180, 'orientation'], [4, 2, 0, 'orientation'], [3, 5, 0, 'size'],
  ]) {
    Object.assign(display, { width, height, rotation })
    assert.equal(baselineMatch(info, await capture(), 1), expected)
  }
})

test('baseline files omit bindings, script contents and device keys, reports and scripts omit baselines', async t => {
  const directory = await storage(t)
  const { run, handle, save, update } = setup(directory)
  const script = { version: 1, steps: [{ action: 'type', variable: 'localInput' }, step] }
  const original = structuredClone(script)
  const { report, checkpoint } = await run(script.steps, { checkpoint: 2, variables: { localInput: 'demo-binding' } })
  assert.equal(report.passed, true)
  const { runId } = checkpoint
  const { baseline: originalImage } = await save(runId)
  const { baseline } = await update(originalImage, [{ x: 0, y: 0, width: 1, height: 1 }])
  const bytes = await fs.readFile(path.join(directory, baseline.id + '.spb'))
  for (const value of [...keys, name, 'demo-binding', 'localInput', 'assert_app', 'sequence', 'generation'])
    assert.ok(!bytes.includes(value), value)
  const { preview } = await handle({ command: 'preview-report', runId })
  assert.ok(preview)
  let html
  const output = await handle({ command: 'save-report', runId }, async text => {
    html = text
    return true
  })
  assert.equal(output.exportStatus, 'saved')
  assert.deepEqual(parseWorkflow(script), original)
  assert.throws(() => parseWorkflow({ ...script, baseline }))
  for (const value of [JSON.stringify(report), JSON.stringify(preview), html, JSON.stringify(script)]) {
    assert.doesNotMatch(value, /demo-binding|baseline|checkpoint|capturedAt|regions|data:image|<img/i)
    for (const item of [note, baseline.id, baseline.revision, checkpoint.identity]) assert.ok(!value.includes(item))
  }
})

test('a platform-excluded checkpoint cannot save or replace a baseline from another step', async t => {
  const { capture, save, read, list } = setup(await storage(t))
  const current = await capture([step, { ...step, platform: 'android' }], 2)
  assert.deepEqual(current.frames[0].shot, { status: 'platform' })
  assert.equal(current.frames[1].shot.status, 'captured')
  assert.equal((await save(current.runId, { frame: 0 })).error, 'INVALID_ARGUMENT')
  const { baseline } = await save(current.runId)
  assert.equal(baseline.info.index, 2)
  assert.equal(baseline.info.platform, 'android')
  assert.equal(baselineMatch(baseline.info, current, 0), 'missing')
  assert.equal((await save(current.runId, { frame: 0, replace: baseline.id })).error, 'INVALID_ARGUMENT')
  assert.equal((await list()).baselines.length, 1)
  assert.deepEqual((await read(baseline.id)).baseline, baseline)
})

test('a baseline never supplies an assertion failure attachment', async t => {
  const directory = await storage(t)
  const { run, save, handle } = setup(directory)
  const { checkpoint, runInfo } = await run([step, { action: 'assert_app', name: 'missing.example' }], { checkpoint: 1 })
  const { baseline } = await save(checkpoint.runId)
  const request = { command: 'preview-issue', row: 1, runId: runInfo.id, description: '' }
  const { issueText } = await handle(request)
  assert.match(issueText, /ASSERTION_FAILED/)
  assert.doesNotMatch(issueText, /Build A|baseline|data:image/i)
  const screenshot = 'data:image/png;base64,' + Buffer.from(baseline.png).toString('base64')
  assert.equal((await handle({ ...request, screenshot })).error, 'INVALID_ARGUMENT')
})

test('IPC refuses injected images, paths, forged run IDs, invalid fields and expired or discarded captures', async t => {
  const directory = await storage(t)
  const { run, capture, handle, save, remove, read } = setup(directory)
  const { runId } = await capture()
  for (const fields of [
    { runId: runId + 1 }, { runId: String(runId) }, { png: [1] }, { platform: 'ios' }, { identity: 'other' },
    { path: directory }, { replace: '../other' }, { replace: null }, { frame: -1 }, { frame: 2 },
    { frame: '0' }, { frame: 0.5 }, { note: '  ' }, { note: 'bad\nvalue' }, { note: 'a'.repeat(noteLimit + 1) },
  ]) assert.equal((await save(runId, fields)).error, 'INVALID_ARGUMENT')
  assert.equal((await read('../other')).error, 'INVALID_ARGUMENT')
  assert.equal((await remove('../other')).error, 'INVALID_ARGUMENT')
  const latest = await capture()
  assert.equal((await save(runId)).error, 'INVALID_ARGUMENT')
  assert.deepEqual(await handle({ command: 'checkpoint-discard', runId: latest.runId }), {})
  assert.equal((await save(latest.runId)).error, 'INVALID_ARGUMENT')
  const before = await capture()
  await run(steps)
  assert.equal((await save(before.runId)).error, 'INVALID_ARGUMENT')
  const unavailable = setup(undefined)
  assert.equal((await unavailable.save((await unavailable.capture()).runId)).error, 'INVALID_ARGUMENT')
  await assert.rejects(fs.stat(directory), { code: 'ENOENT' })
})

test('damaged or missing history cannot silently use current pixels and stays removable', async t => {
  const directory = await storage(t)
  const { capture, save, read, list, remove } = setup(directory)
  const { baseline: { id } } = await save((await capture()).runId)
  const file = path.join(directory, id + '.spb')
  const bytes = await fs.readFile(file)
  bytes[bytes.length - 1] ^= 1
  await fs.writeFile(file, bytes)
  await capture()
  assert.deepEqual(await read(id), { error: 'INVALID_ARGUMENT' })
  await fs.writeFile(file, 'broken')
  assert.deepEqual(await list(), { baselines: [{ id }] })
  assert.deepEqual(await read(id), { error: 'INVALID_ARGUMENT' })
  assert.deepEqual(await remove(id), {})
  assert.deepEqual(await read(id), { error: 'INVALID_ARGUMENT' })
  assert.deepEqual(await fs.readdir(directory), [])
})
