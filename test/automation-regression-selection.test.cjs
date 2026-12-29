// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const load = require('./helpers/load-automation.cjs')
const { editSelection, regressionPayload } = load('src/renderer/main/components/devices/regressionSelection.ts')
const saved = ['First', 'Second', 'Other'].map(name => ({
  name: name + ' private', groupId: 'private', folder: 'private',
  script: { version: 1, steps: [{ action: 'assert_text', text: 'private' }] },
}))
const rows = saved.map((_, index) => ({
  index, duplicate: index === 0, matches: [{ term: 'private', line: 3 }, { term: 'private', line: 3 }],
  current: [{ failed: 0 }, { failed: 2, issueId: 'private' }],
  previous: [{ failed: 1, version: 'private' }, { failed: 1 }],
}))

test('manual edits reorder the selected subset without mutating suggestions or adding duplicates', () => {
  const start = rows.slice(0, 2)
  const up = editSelection(start, rows[1], 'up')
  assert.deepEqual(up, [rows[1], rows[0]])
  assert.deepEqual(start, rows.slice(0, 2))
  assert.equal(editSelection(up, rows[1], 'up'), up)
  assert.equal(editSelection(up, rows[0], 'down'), up)
  assert.equal(editSelection(up, rows[2], 'remove'), up)
  const add = editSelection(up, rows[2], 'add')
  assert.equal(editSelection(add, rows[2], 'add'), add)
  assert.deepEqual(editSelection(editSelection(add, rows[0], 'remove'), rows[1], 'down'), [rows[2], rows[1]])
})

test('the exact preview shares only ordinal evidence and individually opted-in script names', () => {
  const plan = [rows[2], rows[0]]
  const json = regressionPayload(plan, saved, true, new Set())
  assert.doesNotMatch(json, /private/)
  assert.deepEqual(JSON.parse(json), [1, 2].map(order => ({
    order, steps: 1, changeLines: [3], historyUsed: true, failedRuns: 1, possibleEarlierFailedRuns: 2,
    sharedContent: order === 2,
  })))
  const named = JSON.parse(regressionPayload(plan, saved, true, new Set([0, 1])))
  assert.equal(named[0].name, undefined)
  assert.equal(named[1].name, saved[0].name)
  delete named[1].name
  assert.deepEqual(named, JSON.parse(json))
})
