// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')
const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const { PNG } = require('pngjs')
const load = require('./helpers/load-automation.cjs')
const modulePath = 'src/main/automation/checkpointBaselines.ts'
const { CheckpointBaselines } = load(modulePath)
const { approvalLimit, approvalReasonLimit } = load('src/common/automation/checkpointBaseline.ts')
const invalid = { code: 'INVALID_ARGUMENT' }
const active = () => true
const screen = { width: 6, height: 4, rotation: 0 }
const origin = { x: 0, y: 0, width: 2, height: 2 }
const moved = { ...origin, x: 4 }
const mask = { ...origin, y: 2 }
const fixed = { ...moved, y: 2, name: 'Fixed', threshold: '0.25' }
const button = { ...origin, control: 'submit', name: 'Submit', threshold: '0' }
const reason = 'Approved redesign'

function checkpoint(box, color) {
  const image = new PNG({ ...screen })
  image.data.fill(color)
  return {
    index: 3, script: 'a'.repeat(64), identity: 'b'.repeat(64), runId: color,
    frames: [{ device: 'android:private', platform: 'android', anchors: { submit: box },
      shot: { status: 'captured', metadata: { ...screen, capturedAt: 1700000000000 + color }, png: PNG.sync.write(image) } }],
  }
}

function result(saved, current, version = 'Build 2') {
  const { info: { index, note, regions = [], critical } } = saved
  const { anchors, platform, shot } = current.frames[0]
  return {
    id: randomUUID(), baselineId: saved.id, revision: saved.revision, version, script: current.script,
    index, note, regions, ...screen, platform, capturedAt: shot.metadata.capturedAt,
    changed: 20, total: 20, threshold: '0.1',
    ...(critical && { critical, local: critical.map(rule =>
      ({ ...(rule.control && { position: anchors[rule.control] }), changed: 4, total: 4 })) }),
  }
}

async function fixture(t) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'baseline-approval-'))
  t.after(() => fs.rm(directory, { force: true, recursive: true }))
  const store = new CheckpointBaselines(directory)
  const initial = await store.save(checkpoint(origin, 1), 0, 'Build 1')
  const saved = await store.updateRegions(initial.id, initial.revision, [mask], [button, fixed])
  const file = path.join(directory, saved.id + '.spb')
  const current = checkpoint(moved, 2)
  return { directory, store, saved, current, file, before: result(saved, current) }
}

test('approval replaces only the reviewed pixels and keeps the old verdict, masks and tracked positions together', async t => {
  const { directory, store, saved, current, before, file } = await fixture(t)
  const other = await store.save(checkpoint(origin, 9), 0, 'Other')
  const approved = await store.approve(current, 0, before, reason, active)
  assert.equal(approved.id, saved.id)
  assert.notEqual(approved.revision, saved.revision)
  assert.deepEqual(approved.png, current.frames[0].shot.png)
  assert.deepEqual(approved.info, { ...saved.info, capturedAt: before.capturedAt, note: before.version,
    anchors: { submit: moved }, critical: [{ ...button, ...moved }, fixed] })
  const [entry] = approved.approvals
  assert.deepEqual(entry.before, before)
  assert.equal(entry.reason, reason)
  assert.equal(entry.revision, approved.revision)
  assert.ok(Number.isSafeInteger(entry.approvedAt))
  const restarted = new CheckpointBaselines(directory)
  assert.deepEqual(await restarted.read(saved.id), approved)
  assert.deepEqual(await restarted.read(other.id), other)
  assert.doesNotMatch(JSON.stringify([await restarted.list(), await restarted.headers()]), /Approved redesign|approvals/)
  const data = await fs.readFile(file)
  assert.doesNotMatch(data.toString('utf8', 0, data.indexOf(10)), /android:private|png|device|runId/)
  assert.deepEqual(data.subarray(data.indexOf(10) + 1), approved.png)
  await assert.rejects(restarted.approve(current, 0, before, reason, active), invalid)
  const edited = await restarted.updateRegions(saved.id, approved.revision, [mask])
  assert.deepEqual(edited.approvals, approved.approvals)
  const next = checkpoint(origin, 3)
  const second = await restarted.approve(next, 0, result(edited, next, 'Build 3'), 'Change again', active)
  assert.deepEqual(second.approvals[0], entry)
  assert.equal(second.approvals[1].before.revision, edited.revision)
  assert.equal(second.approvals[1].revision, second.revision)
  const manual = await restarted.save(next, 0, 'Manual', saved.id, second.revision)
  assert.deepEqual((await store.read(saved.id)).approvals, second.approvals)
  assert.equal(manual.info.critical, undefined)
})

test('stale revisions, mismatched frame conditions and unusable anchors never cross the commit boundary', async t => {
  const { store, saved, current, before, file } = await fixture(t)
  const original = await fs.readFile(file)
  const approve = (group, patch = {}, why = reason, frame = 0) =>
    store.approve(group, frame, { ...before, ...patch }, why, active)
  for (const patch of [
    { revision: 'c'.repeat(64) }, { note: 'Other' }, { platform: 'ios' }, { width: 8 }, { rotation: 180 },
    { index: 2 }, { script: 'c'.repeat(64) }, { capturedAt: 1 }, { version: ' ' }, { cells: Array(24).fill(0) },
    { changed: 0, total: 0 }, { regions: [origin] }, { critical: [button, { ...fixed, name: 'Changed' }] },
    { local: [{ ...before.local[0], position: origin }, before.local[1]] }, { injected: 'private' },
  ]) await assert.rejects(approve(current, patch), invalid)
  for (const why of ['', ' ', '\r', 'x\ny', 'x'.repeat(approvalReasonLimit + 1)])
    await assert.rejects(approve(current, {}, why), invalid)
  for (const patch of [{ height: 5 }, { rotation: 180 }, { capturedAt: 1 }]) {
    const group = checkpoint(moved, 2)
    Object.assign(group.frames[0].shot.metadata, patch)
    await assert.rejects(approve(group), invalid)
    await assert.rejects(store.save(group, 0, 'Manual', saved.id, 'e'.repeat(64)), invalid)
  }
  for (const box of ['missing', 'ambiguous', 'generation', origin, { ...moved, width: 1 }])
    await assert.rejects(approve(checkpoint(box, 2)), invalid)
  await assert.rejects(approve({ ...current, identity: 'c'.repeat(64) }), invalid)
  await assert.rejects(approve(current, {}, reason, 1), invalid)
  await assert.rejects(store.save({ ...current, index: 1 }, 0, 'Manual', saved.id, saved.revision), invalid)
  await assert.rejects(store.save(current, 0, 'Manual', undefined, saved.revision), invalid)
  let checks = 0
  await assert.rejects(store.save(current, 0, 'Manual', saved.id, saved.revision, () => ++checks === 1), invalid)
  assert.equal(checks, 2)
  assert.deepEqual(await fs.readFile(file), original)
})

test('a concurrent editor cannot replace the reviewed revision through another instance', async t => {
  const { store, directory, saved, current, before } = await fixture(t)
  const another = new CheckpointBaselines(path.join(directory, '.'))
  const first = store.approve(current, 0, before, reason, active)
  await assert.rejects(another.updateRegions(saved.id, saved.revision, []), { code: 'BUSY' })
  const after = await first
  await assert.rejects(another.save(current, 0, 'Stale', saved.id, saved.revision), invalid)
  assert.deepEqual(await another.read(saved.id), after)
})

test('cancellation, a newer file or an I/O failure during staging preserves the old or winning baseline', async t => {
  const { directory, saved, current, file, before, store } = await fixture(t)
  const original = await fs.readFile(file)
  const winner = await store.updateRegions(saved.id, saved.revision, [])
  const replacement = await fs.readFile(file)
  for (const failure of ['cancel', 'replace', 'write', 'rename']) {
    await fs.writeFile(file, original)
    let valid = true, staged = false
    const wrapped = {
      ...fs,
      async open(...args) {
        const handle = await fs.open(...args)
        if (args[1] === 'wx') {
          staged = true
          const close = handle.close.bind(handle)
          handle.close = async () => {
            await close()
            if (failure === 'cancel') valid = false
            if (failure === 'replace') await fs.writeFile(file, replacement)
          }
          if (failure === 'write') handle.writeFile = async () => { throw Error('disk full') }
        }
        return handle
      },
      async rename(...args) {
        if (failure === 'rename') throw Error('busy')
        return fs.rename(...args)
      },
    }
    const Isolated = load(modulePath, { 'node:fs/promises': wrapped }).CheckpointBaselines
    await assert.rejects(new Isolated(directory).approve(current, 0, before, reason, () => valid))
    assert.ok(staged)
    assert.deepEqual(await fs.readdir(directory), [saved.id + '.spb'])
    assert.deepEqual(await store.read(saved.id), failure === 'replace' ? winner : saved)
  }
})

test('approval history is bounded, checksum-protected and never silently truncated', async t => {
  const { store, saved, file } = await fixture(t)
  let latest = saved
  for (let i = 1; i <= approvalLimit; i++) {
    const next = checkpoint(i % 2 ? moved : origin, i + 1)
    latest = await store.approve(next, 0, result(latest, next, 'Build ' + i), reason, active)
    assert.equal(latest.approvals.length, i)
  }
  const next = checkpoint(moved, 100)
  await assert.rejects(store.approve(next, 0, result(latest, next), reason, active), invalid)
  assert.deepEqual(await store.read(saved.id), latest)
  const bytes = await fs.readFile(file)
  const end = bytes.indexOf(10)
  for (const corrupt of [
    header => { header.approvals[0].reason = 'New text' },
    header => { header.approvals.at(-1).revision = 'f'.repeat(64) },
    header => { header.approvals[0].before.note = 'Changed' },
    header => { delete header.approvals },
  ]) {
    const header = JSON.parse(bytes.toString('utf8', 0, end))
    corrupt(header)
    await fs.writeFile(file, Buffer.concat([Buffer.from(JSON.stringify(header) + '\n'), bytes.subarray(end + 1)]))
    await assert.rejects(store.read(saved.id), invalid)
  }
})
