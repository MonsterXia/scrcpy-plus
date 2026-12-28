// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const path = require('node:path')
const os = require('node:os')
const { randomUUID } = require('node:crypto')
const load = require('./helpers/load-automation.cjs')
const { visualHistoryLimit } = load('src/common/automation/visualHistory.ts')
const source = 'src/main/automation/visualHistory.ts'
const { VisualHistory } = load(source)
const invalid = { code: 'INVALID_ARGUMENT' }

async function storage(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'visual-history-test-'))
  t.after(() => fs.rm(root, { recursive: true, force: true }))
  return path.join(root, 'history')
}

function input(n) {
  return {
    version: 'Build ' + n, script: '1'.repeat(64), index: 2, baselineId: randomUUID(),
    revision: 'a'.repeat(64), note: 'Original · 基准图', platform: 'android',
    width: 4, height: 3, rotation: 0, capturedAt: 1700000000000 + n,
    changed: 1, total: 9, threshold: '0.1', regions: [{ x: 0, y: 0, width: 1, height: 3 }],
    cells: [0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0],
  }
}

test('three versions of one checkpoint survive restart, sort by capture time and delete individually', async t => {
  const directory = await storage(t)
  const store = new VisualHistory(directory)
  assert.deepEqual(await store.list(), [])
  await assert.rejects(fs.stat(directory), { code: 'ENOENT' })
  const first = input(1)
  const a = await store.keep(first)
  const c = await store.keep({ ...input(3), baselineId: first.baselineId, revision: 'b'.repeat(64), note: 'Replaced' })
  const b = await store.keep({ ...input(2), baselineId: first.baselineId })
  const restarted = new VisualHistory(directory)
  assert.deepEqual(await restarted.list(), [c, b, a])
  assert.deepEqual(a, { ...first, id: a.id })
  await restarted.delete(b.id)
  assert.deepEqual(await store.list(), [c, a])
  await assert.rejects(store.delete(b.id), invalid)
  assert.equal((await fs.readdir(directory)).length, 2)
})

test('missing, truncated and rearranged maps retain their summaries, damaged summaries stay isolated', async t => {
  const directory = await storage(t)
  const store = new VisualHistory(directory)
  const a = await store.keep({ ...input(1), cells: undefined })
  const { cells, ...b } = await store.keep(input(2))
  const c = await store.keep(input(3))
  const file = path.join(directory, b.id + '.spv')
  const header = (await fs.readFile(file, 'utf8')).split('\n')[0]
  const moved = cells.toReversed()
  for (const map of ['', '[0,1,', JSON.stringify(moved), '1'.repeat(100000)]) {
    await fs.writeFile(file, header + '\n' + map)
    assert.deepEqual(await new VisualHistory(directory).list(), [c, b, a])
  }
  await fs.writeFile(file, 'broken')
  assert.deepEqual(await store.list(), [c, a])
  await fs.copyFile(path.join(directory, a.id + '.spv'), file)
  assert.deepEqual(await store.list(), [c, a])
})

test('refuses extra data, impossible counts, injected IDs and paths before writing anything', async t => {
  const directory = await storage(t)
  const store = new VisualHistory(directory)
  for (const fields of [
    { png: [1, 2] }, { variables: { user: 'private' } }, { path: '../x' }, { id: randomUUID() },
    { device: 'device:private' }, { script: 'name' }, { baselineId: '../../other' },
    { threshold: '-1' }, { changed: 2 }, { total: 10 }, { cells: [] }, { cells: [1] },
    { regions: [{ x: 0, y: 0, width: 1, height: 3, secret: 'private' }] },
  ]) await assert.rejects(store.keep({ ...input(1), ...fields }), invalid)
  for (const id of [null, {}, '../other', 'report.html', '']) await assert.rejects(store.delete(id), invalid)
  await assert.rejects(fs.stat(directory), { code: 'ENOENT' })
})

test('the limit never evicts a retained version and simultaneous edits cannot overfill the directory', async t => {
  const directory = await storage(t)
  const store = new VisualHistory(directory)
  for (let i = 1; i < visualHistoryLimit; i++) await store.keep(input(i))
  const saving = store.keep(input(visualHistoryLimit))
  await assert.rejects(store.keep(input(100)), { code: 'BUSY' })
  await assert.rejects(new VisualHistory(directory).keep(input(101)), { code: 'BUSY' })
  const latest = await saving
  const before = await store.list()
  assert.equal(before.length, visualHistoryLimit)
  await assert.rejects(store.keep(input(101)), invalid)
  assert.deepEqual(await store.list(), before)
  await store.delete(latest.id)
  await fs.writeFile(path.join(directory, latest.id + '.spv'), 'broken')
  await store.keep(input(102))
  assert.equal((await store.list()).length, visualHistoryLimit)
})

test('a failed rename leaves no visible or temporary record and releases the write lock', async t => {
  const directory = await storage(t)
  let fail = true
  const { VisualHistory: Simulated } = load(source, { 'node:fs/promises': {
    ...fs,
    async rename(from, to) {
      if (!fail) return fs.rename(from, to)
      assert.deepEqual(await new VisualHistory(directory).list(), [])
      fail = false
      throw Error('Cannot commit')
    },
  } })
  const store = new Simulated(directory)
  await assert.rejects(store.keep(input(1)), /Cannot commit/)
  assert.deepEqual(await fs.readdir(directory), [])
  const saved = await store.keep(input(2))
  assert.deepEqual(await store.list(), [saved])
})

test('ignores non-files and rejects a linked history directory', async t => {
  const directory = await storage(t)
  const target = directory + '-outside'
  const id = randomUUID()
  await fs.mkdir(path.join(target, id + '.spv'), { recursive: true })
  const local = new VisualHistory(target)
  assert.deepEqual(await local.list(), [])
  await assert.rejects(local.delete(id), invalid)
  await fs.symlink(target, directory, process.platform === 'win32' ? 'junction' : 'dir')
  const linked = new VisualHistory(directory)
  await assert.rejects(linked.list(), invalid)
  await assert.rejects(linked.keep(input(1)), invalid)
  await assert.rejects(linked.delete(id), invalid)
  assert.deepEqual(await fs.readdir(target), [id + '.spv'])
})
