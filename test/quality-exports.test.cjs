// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { test } = require('node:test')
const path = require('node:path')
const load = require('./helpers/load-automation.cjs')

const file = n => path.resolve('private-fixture', 'report-' + n + '.html')
const owner = { signal: new AbortController().signal }
const stat = { dev: 1n, ino: 2n, size: 3n, mtimeNs: 4n, isFile: () => true }
const session = lstat => load('src/main/lib/qualityExports.ts', { 'node:fs/promises': { lstat } })

test('only the five newest distinct export destinations are checked, with no paths on the wire or after restart', async () => {
  const calls = []
  const lstat = async (name, options) => {
    calls.push([name, options])
    return stat
  }
  const { rememberQualityExport, getQualityExports } = session(lstat)
  rememberQualityExport('mirror', 'relative.html')
  for (let i = 0; i < 6; i++) rememberQualityExport('workflow', file(i))
  rememberQualityExport('visual', file(3))
  assert.equal(calls.length, 7)
  calls.length = 0
  await assert.rejects(getQualityExports(owner, file(8)))
  assert.deepEqual(calls, [])
  const rows = await getQualityExports(owner)
  assert.deepEqual(calls, [3, 5, 4, 2, 1].map(i => [file(i), { bigint: true }]))
  assert.deepEqual(rows.map(({ source }) => source), ['visual', 'workflow', 'workflow', 'workflow', 'workflow'])
  for (const row of rows) {
    assert.deepEqual(Object.keys(row).sort(), ['at', 'available', 'source'])
    assert.ok(Number.isSafeInteger(row.at))
    assert.equal(row.available, true)
  }
  assert.deepEqual(await session(lstat).getQualityExports(owner), [])
  assert.equal(calls.length, 5)
})

test('replacement, links, changes and read failures stay unavailable without exposing a filesystem error', async () => {
  const files = new Map()
  const { rememberQualityExport, getQualityExports } = session(async name => {
    if (!files.has(name)) throw Error('Cannot inspect ' + name)
    return files.get(name)
  })
  for (let i = 0; i < 5; i++) {
    if (i !== 0) files.set(file(i), stat)
    rememberQualityExport('mirror', file(i))
  }
  files.set(file(0), stat)
  files.delete(file(1))
  files.set(file(2), { ...stat, ino: 8n })
  files.set(file(3), { ...stat, mtimeNs: 9n })
  files.set(file(4), { ...stat, isFile: () => false })
  const rows = await getQualityExports(owner)
  assert.equal(rows.length, 5)
  for (const { at } of rows) assert.ok(Number.isSafeInteger(at))
  assert.deepEqual(rows, rows.map(({ at }) => ({ source: 'mirror', at, available: false })))
})

test('a retired workspace cannot finish the query or request another filesystem check', async () => {
  const controller = new AbortController()
  let calls = 0
  const { rememberQualityExport, getQualityExports } = session(async () => {
    if (++calls === 2) controller.abort()
    return stat
  })
  rememberQualityExport('mirror', file(0))
  await assert.rejects(getQualityExports(controller), { name: 'AbortError' })
  await assert.rejects(getQualityExports(controller), { name: 'AbortError' })
  assert.equal(calls, 2)
})
