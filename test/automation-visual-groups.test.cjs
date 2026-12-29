// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const load = require('./helpers/load-automation.cjs')
const { groupChanges } = load('src/renderer/main/components/devices/changeGroups.ts')

function group(...rows) {
  const mask = Uint8Array.from(rows.join(''), value => Number(value === '#'))
  return groupChanges(mask, rows[0].length, rows.length, new AbortController().signal)
}

test('eight neighbors connect adjacent blocks and corners, keeping true area separate from bounds', async () => {
  const changes = await group(
    '..#.....###',
    '.#......###',
    '#..........',
    '.#.........',
    '..#.....###',
  )
  assert.equal(changes.count, 3)
  assert.deepEqual(changes.at(0), { x: 8, y: 0, width: 3, height: 2, area: 6 })
  assert.deepEqual(changes.at(1), { x: 0, y: 0, width: 3, height: 5, area: 5 })
  assert.deepEqual(changes.at(2), { x: 8, y: 4, width: 3, height: 1, area: 3 })
})

test('a gap separates icons, row edges never wrap, and equal areas stay in scan order', async () => {
  const changes = await group(
    '...##',
    '#....',
    '#....',
    '...##',
  )
  assert.equal(changes.count, 3)
  assert.deepEqual(changes.at(0), { x: 3, y: 0, width: 2, height: 1, area: 2 })
  assert.deepEqual(changes.at(1), { x: 0, y: 1, width: 1, height: 2, area: 2 })
  assert.deepEqual(changes.at(2), { x: 3, y: 3, width: 2, height: 1, area: 2 })
  for (const index of [-1, 3, 0.1, NaN]) assert.throws(() => changes.at(index), RangeError)
})

test('an unchanged image has no selection and malformed buffer sizes are rejected', async () => {
  const changes = await group('...', '...')
  assert.equal(changes.count, 0)
  assert.throws(() => changes.at(0), RangeError)
  for (const [width, height] of [[0, 1], [2, 3], [0.5, 8], [-2, -2]]) {
    await assert.rejects(groupChanges(new Uint8Array(4), width, height, new AbortController().signal))
  }
})

test('a solid image and a one-pixel-wide line traverse iteratively', async () => {
  const width = 512, height = 256
  const changes = await groupChanges(new Uint8Array(width * height).fill(1), width, height, new AbortController().signal)
  assert.equal(changes.count, 1)
  assert.deepEqual(changes.at(0), { x: 0, y: 0, width, height, area: width * height })
  const line = await group('#', '#', '#')
  assert.deepEqual(line.at(0), { x: 0, y: 0, width: 1, height: 3, area: 3 })
})

test('every isolated dot remains addressable even after many pages of larger regions', async () => {
  const width = 1024, height = 1024
  const mask = new Uint8Array(width * height)
  for (let y = 0; y < height; y += 2) {
    for (let x = 0; x < width; x += 2) mask[y * width + x] = 1
    mask[y * width + 1] = 1
  }
  const changes = await groupChanges(mask, width, height, new AbortController().signal)
  assert.equal(changes.count, 511 * 512)
  assert.deepEqual(changes.at(511), { x: 0, y: 1022, width: 3, height: 1, area: 3 })
  assert.deepEqual(changes.at(512), { x: 4, y: 0, width: 1, height: 1, area: 1 })
  assert.deepEqual(changes.at(changes.count - 1), { x: 1022, y: 1022, width: 1, height: 1, area: 1 })
})

test('cancellation rejects before starting and during a single large component', async () => {
  const controller = new AbortController()
  const mask = new Uint8Array(512 * 512).fill(1)
  const pending = groupChanges(mask, 512, 512, controller.signal)
  controller.abort()
  await assert.rejects(pending, { name: 'AbortError' })
  await assert.rejects(groupChanges(new Uint8Array(1), 1, 1, controller.signal), { name: 'AbortError' })
})
