// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const { PNG } = require('pngjs')
const load = require('./helpers/load-automation.cjs')
const { CheckpointBaselines } = load('src/main/automation/checkpointBaselines.ts')
const { VisualReports } = load('src/main/automation/visualReports.ts')

const invalid = { code: 'INVALID_ARGUMENT' }
const original = { x: 1, y: 1, width: 3, height: 2 }
const moved = { ...original, x: 4, y: 3 }
const fixed = { ...original, name: 'Fixed', threshold: '0' }
const rule = { ...fixed, control: 'payButton', name: 'Pay' }
const anchors = { payButton: original, secondary: 'ambiguous', unusedAlias: moved }
const metadata = { width: 8, height: 6, rotation: 0, capturedAt: 1700000000000 }
const png = PNG.sync.write(new PNG(metadata))
const checkpoint = points => ({
  identity: 'a'.repeat(64), script: 'b'.repeat(64), runId: 1, index: 3,
  frames: points.map(anchors => ({
    device: 'android:private', platform: 'android', anchors, shot: { status: 'captured', metadata, png },
  })),
})

async function setup(t) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'visual-anchors-'))
  t.after(() => fs.rm(directory, { recursive: true, force: true }))
  const store = new CheckpointBaselines(directory)
  const reports = new VisualReports(directory, store)
  return { directory, store, reports }
}

test('only a matching, resolved control from the selected baseline frame can be bound', async t => {
  const { directory, store } = await setup(t)
  const { id, revision } = await store.save(checkpoint([undefined, anchors]), 1, 'Original')
  for (const fields of [
    { control: 'secondary' }, { control: 'unknown' }, { control: 'toString' }, { control: 'constructor' },
    { control: 'unusedAlias' }, { x: 0 }, { y: 2 }, { width: 2 }, { height: 3 }, { label: 'private' },
  ]) await assert.rejects(store.updateRegions(id, revision, [], [{ ...rule, ...fields }]), invalid)
  await assert.rejects(store.updateRegions(id, revision, [{ ...original, control: 'payButton' }]), invalid)
  const saved = await store.updateRegions(id, revision, [], [rule, fixed])
  assert.deepEqual(saved.info.anchors, anchors)
  assert.deepEqual(saved.info.critical, [rule, fixed])
  assert.deepEqual(await new CheckpointBaselines(directory).read(id), saved)
  const legacy = await store.save(checkpoint([undefined]), 0, 'No mapping', id)
  assert.equal(Object.hasOwn(legacy.info, 'anchors'), false)
  assert.equal(Object.hasOwn(legacy.info, 'critical'), false)
  await assert.rejects(store.updateRegions(id, legacy.revision, [], [rule]), invalid)
  const edited = await store.updateRegions(id, legacy.revision, [], [fixed])
  assert.deepEqual(await store.read(id), edited)
})

test('anchor metadata is bounded, checked and covered by the baseline checksum', async t => {
  const { directory, store } = await setup(t)
  for (const bad of [
    { payButton: 'private' }, { 'bad key': original }, { payButton: { ...original, x: 6 } },
    { payButton: { ...original, text: 'private' } }, { payButton: null },
    Object.fromEntries(Array.from({ length: 101 }, (_, i) => ['c' + i, original])),
  ]) assert.throws(() => store.save(checkpoint([bad]), 0, 'Invalid'), invalid)
  const { id } = await store.save(checkpoint([anchors]), 0, 'Original')
  const file = path.join(directory, id + '.spb')
  const bytes = await fs.readFile(file)
  const end = bytes.indexOf(10)
  const header = JSON.parse(bytes.toString('utf8', 0, end))
  header.info.anchors.payButton = moved
  await fs.writeFile(file, Buffer.concat([Buffer.from(JSON.stringify(header)), bytes.subarray(end)]))
  await assert.rejects(store.read(id), invalid)
})

test('retention binds each local count to the current frame and unions masks in both positions', async t => {
  const { directory, store, reports } = await setup(t)
  const { id, revision } = await store.save(checkpoint([anchors]), 0, 'Original')
  // (1,1) and (4,3) hide the same aligned pixel. (5,3) hides another.
  const regions = [[1, 1], [4, 3], [5, 3]].map(([x, y]) => ({ x, y, width: 1, height: 1 }))
  const edited = await store.updateRegions(id, revision, regions, [rule, fixed])
  const current = checkpoint([anchors, { ...anchors, payButton: moved }])
  const aligned = { changed: 2, total: 4, rawChanged: 3, position: moved }
  const staticCounts = { changed: 0, total: 5, rawChanged: 0 }
  const request = {
    command: 'visual-keep', id, revision: edited.revision, runId: 1, frame: 1, version: '1.2',
    threshold: '0', changed: 0, total: 45, rawChanged: 0, tolerance: { red: 1, green: 0, blue: 0 },
    local: [aligned, staticCounts], cells: Array(48).fill(0),
  }
  const keep = (fields, group = current) => reports.handle({ ...request, ...fields }, () => group)
  for (const patch of [
    { position: original }, { position: undefined }, { position: { ...moved, label: 'private' } },
    { changed: 4 }, { rawChanged: 5 }, { total: 5 }, { total: 3 }, { reason: 'missing' },
  ]) await assert.rejects(keep({ local: [{ ...aligned, ...patch }, staticCounts] }), invalid)
  await assert.rejects(keep({ frame: 0 }), invalid)
  await assert.rejects(keep({ local: [aligned, { ...staticCounts, position: original }] }), invalid)
  for (const payButton of ['missing', 'ambiguous', 'truncated', 'orientation', 'generation', 'unstable', 'unavailable']) {
    await assert.rejects(keep({}, checkpoint([anchors, { payButton }])), invalid)
  }
  // Even a position matching the live control cannot make a resized or
  // out-of-bounds control comparable, or bypass same-position subset checks.
  for (const position of [original, { ...moved, x: 6 }, { ...moved, width: 2 }]) {
    const counts = { ...aligned, total: position === original ? 5 : 4, position }
    await assert.rejects(keep({ local: [counts, staticCounts] }, checkpoint([anchors, { payButton: position }])), invalid)
  }
  assert.deepEqual(await keep({}), { retained: true })
  const stationary = [{ ...staticCounts, position: original }, staticCounts]
  assert.deepEqual(await keep({ frame: 0, version: '1.3', local: stationary }), { retained: true })
  await store.delete(id)
  const restarted = new VisualReports(directory, new CheckpointBaselines(directory))
  const { visuals } = await restarted.handle({ command: 'visual-list' })
  assert.equal(visuals.length, 2)
  const row = visuals.find(v => v.version === '1.2')
  assert.equal(row.replaced, true)
  assert.deepEqual(row.critical, [rule, fixed])
  assert.deepEqual(row.local, request.local)
  assert.deepEqual(visuals.find(v => v.version === '1.3').local, stationary)
  assert.doesNotMatch(JSON.stringify(visuals), /unusedAlias|secondary|private|anchors/)
  const { visualPreview } = await restarted.handle({
    command: 'preview-visual-report', choices: [{ id: row.id, note: false, map: false }],
  })
  assert.doesNotMatch(visualPreview.html, /payButton|unusedAlias|secondary|private/)
})

test('a control moving up and left into a fully masked area cannot yield a retained verdict', async t => {
  const { store, reports } = await setup(t)
  const first = await store.save(checkpoint([{ payButton: moved }]), 0, 'Original')
  const masked = await store.updateRegions(first.id, first.revision, [original], [{ ...rule, ...moved }])
  const current = checkpoint([anchors])
  const keep = (revision, total, area) => reports.handle({
    command: 'visual-keep', id: first.id, revision, runId: 1, frame: 0, version: '1.0',
    threshold: '0', changed: 0, total, local: [{ changed: 0, total: area, position: original }],
  }, () => current)
  await assert.rejects(keep(masked.revision, 42, 0), invalid)
  await assert.rejects(keep(masked.revision, 42, 6), invalid)
  const clear = await store.updateRegions(first.id, masked.revision, [])
  assert.deepEqual(await keep(clear.revision, 48, 6), { retained: true })
})

test('maximum-length aliases, escaped strings and both full sets of rules fit the bounded header', async t => {
  const { directory, store, reports } = await setup(t)
  const names = Array.from({ length: 100 }, (_, i) => String(i).padStart(48, 'c'))
  const current = checkpoint([Object.fromEntries(names.map(key => [key, original]))])
  const first = await store.save(current, 0, '\u0001'.repeat(120))
  const critical = names.slice(0, 16).map(control => ({ ...rule, name: '\ud800'.repeat(48), control, threshold: '100.00' }))
  const regions = Array(16).fill(moved)
  const saved = await store.updateRegions(first.id, first.revision, regions, critical)
  assert.deepEqual(await new CheckpointBaselines(directory).read(first.id), saved)
  const local = critical.map(() => ({ position: original, total: 6, changed: 0, rawChanged: 0 }))
  await reports.handle({
    command: 'visual-keep', id: saved.id, revision: saved.revision, runId: 1, frame: 0, version: '图'.repeat(48),
    threshold: '0', changed: 0, total: 42, rawChanged: 0, tolerance: { red: 1, green: 1, blue: 1 }, local,
  }, () => current)
  const { visuals } = await reports.handle({ command: 'visual-list' })
  assert.deepEqual(visuals[0].local, local)
})
