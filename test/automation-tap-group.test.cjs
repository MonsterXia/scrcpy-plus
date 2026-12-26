// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { TapGroup } = require('./helpers/load-automation.cjs')('src/main/automation/tapGroup.ts')
const fixture = () => require('./helpers/tap-fixture.cjs')(TapGroup)
const statuses = state => state.rows.map(r => r.status)

test('only the shown single click can be confirmed, once per original mirror', async () => {
  const f = fixture()
  Object.assign(f.screens[1], { scaledWidth: 180, scaledHeight: 360 })
  const { token, rows } = await f.preview()
  assert.ok(token)
  assert.deepEqual(rows.map(r => r.point), Array(3).fill({ x: 180, y: 550 }))
  await f.confirm('wrong')
  await assert.rejects(f.send('confirm', { token, text: 'rejected' }))
  assert.deepEqual(f.writes, [])
  const [reply] = await Promise.all([f.confirm(token), f.confirm(token)])
  assert.deepEqual(statuses(reply), ['sent', 'sent', 'sent'])
  await f.confirm(token)
  assert.deepEqual(f.writes, f.members.map(m => [m.key, 180, 550]))
  await f.send('stop')
  assert.deepEqual(f.released, f.members.map(m => m.key))
})

test('malformed members, non-taps and out of bounds points never dispatch', async () => {
  const f = fixture()
  for (const members of [[f.members[0]], [f.members[0], f.members[0]], [, f.members[0]]])
    await assert.rejects(f.send('start', { members }))
  const { observation } = await f.start()
  for (const command of ['swipe', 'clipboard', 'type']) await assert.rejects(f.send(command))
  await assert.rejects(f.send('preview', { observation, point: { x: -1, y: 1 } }))
  assert.deepEqual(f.writes, [])
})

for (const [reason, mutate] of [
  ['geometry', s => { s.width *= 2; s.height *= 2 }],
  ['geometry', s => { s.frameRotation = 180 }],
  ['busy', s => { s.blocked = 'busy' }],
  ['disconnected', s => { s.invalid = 'disconnected' }],
  ['taken', s => { s.invalid = 'taken' }],
  ['changed', s => { s.text = 'Cancel' }],
  ['unavailable', s => { s.truncated = true }],
]) test('preflight excludes a single follower: ' + reason, async () => {
  const f = fixture()
  mutate(f.screens[1])
  const preview = await f.preview()
  assert.deepEqual(statuses(preview), ['ready', reason, 'ready'])
  await f.confirm(preview.token)
  assert.deepEqual(f.writes.map(([key]) => key), [f.members[0].key, f.members[2].key])
})

test('a landscape Android display uses hierarchy rotation even without a packet angle', async () => {
  const f = fixture()
  f.screens.forEach((s, i) => Object.assign(s, { width: 720, height: 360, y: 180,
    rotation: i ? 0 : 1, frameRotation: i ? 90 : 0 }))
  const preview = await f.preview({ x: 200, y: 200 })
  assert.deepEqual(statuses(preview), ['ready', 'ready', 'ready'])
  f.screens[0].rotation = 3
  const reply = await f.confirm(preview.token)
  assert.equal(reply.rows[0].status, 'geometry')
  assert.equal(f.writes.length, 0)
})

for (const operation of ['pause', 'stop', 'close', 'leave', 'disconnect', 'takeover', 'page']) {
  test(operation + ' before first write cancels queued targets without replay', async () => {
    const f = fixture()
    const gate = Promise.withResolvers(), started = Promise.withResolvers()
    f.screens.forEach(s => { s.before = () => { started.resolve(); return gate.promise } })
    const { token } = await f.preview()
    const dispatched = f.confirm(token)
    await started.promise
    if (operation === 'close') f.service.reset()
    else if (operation === 'page') f.screens[1].pixels = Buffer.from([9])
    else if (operation === 'disconnect') f.screens[1].invalid = 'disconnected'
    else if (operation === 'takeover') f.screens[1].invalid = 'taken'
    else if (operation === 'leave') await f.send('leave', { key: f.screens[1].key })
    else await f.send(operation)
    gate.resolve()
    await dispatched
    await f.confirm(token)
    assert.deepEqual(f.writes.map(([key]) => key), ['pause', 'stop', 'close'].includes(operation)
      ? [] : [f.members[0].key, f.members[2].key])
  })
}

test('an expired preview or confirmation is never dispatched', async t => {
  const f = fixture()
  const { token } = await f.preview()
  const now = Date.now()
  t.mock.method(Date, 'now', () => now + 16000)
  assert.deepEqual(statuses(await f.confirm(token)), ['expired', 'expired', 'expired'])
  const { observation } = await f.send('refresh')
  Date.now.mock.mockImplementation(() => now + 47000)
  const reply = await f.send('preview', { observation, point: { x: 180, y: 550 } })
  assert.equal(reply.token, undefined)
  assert.deepEqual(f.writes, [])
})

test('changed primary after confirmation vetoes the group, lost receipt cannot be replayed', async () => {
  const f = fixture()
  const { token } = await f.preview()
  f.screens[0].pixels = Buffer.from([10])
  assert.equal((await f.confirm(token)).rows[0].status, 'changed')
  assert.deepEqual(f.writes, [])
  const { observation } = await f.send('refresh')
  const next = await f.send('preview', { observation, point: { x: 180, y: 550 } })
  f.screens[1].unknown = true
  assert.deepEqual(statuses(await f.confirm(next.token)), ['sent', 'unknown', 'sent'])
  await f.confirm(next.token)
  await f.send('refresh')
  assert.equal(f.writes.length, 3)
  assert.ok(f.released.includes(f.members[1].key))
})
