// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { test } = require('node:test')
const load = require('./helpers/load-automation.cjs')
const { readGroups, matchMember } = load('src/common/mirrorGroup.ts')
const { restoreGroup } = load('src/main/window/restoreGroup.ts')
const phone = (id, extra) => ({ platform: 'android', name: 'Phone', key: 'android:' + id, state: 'ready', ...extra })
const id = suffix => 'android/android:' + suffix
const session = (suffix, state = 'running') => ({
  platform: 'android', deviceKey: 'android:' + suffix, id: 'window-' + suffix, state,
})

test('group storage restores only a validated name, unique IDs and layout', () => {
  const group = { name: ' Pair ', ids: [id('a'), id('b')], layout: 'merged' }
  const bad = [{ ids: [] }, { ids: [id('a'), id('a')] }, { ids: ['android/android:usb:a:1:2'] },
    { ids: ['ios/android:b'] }, { name: ' ' }, { name: 'X'.repeat(41) }, { layout: 'side-by-side' }]
  assert.deepEqual(readGroups([null, ...bad.map(entry => ({ ...group, ...entry })),
    { ...group, token: 'never', session: 'never', inputs: ['never'] }, group]), [{ ...group, name: 'Pair' }])
})

test('matching never substitutes the same model or treats incomplete or occupied devices as startable', () => {
  const match = (targets, sessions = []) => matchMember(id('a'), targets, sessions)
  assert.equal(match([phone('other')]).status, 'missing')
  assert.equal(match([phone('a'), phone('a')]).status, 'ambiguous')
  assert.equal(match([phone('a', { ambiguousIdentity: true })]).status, 'ambiguous')
  assert.equal(match([phone('a', { state: 'unauthorized' })]).status, 'unauthorized')
  assert.equal(match([phone('a', { state: 'offline' })]).status, 'unavailable')
  for (const state of ['error', 'waiting', 'disconnected', 'stopping']) {
    assert.equal(match([phone('a')], [session('a', state)]).status, 'occupied')
  }
  assert.equal(match([phone('a')], [{ ...session('a'), cleanupOnly: true }]).status, 'occupied')
  assert.equal(match([phone('a')], [session('a', 'running')]).status, 'running')
  assert.equal(match([phone('a')], [session('a', 'authorizing')]).status, 'starting')
  assert.deepEqual(match([phone('a')]).member.id, id('a'))
})

function fixture() {
  const targets = ['a', 'b', 'c', 'other'].map(key => phone(key))
  const sessions = [session('a'), session('other')]
  const calls = []
  const ops = {
    current: key => targets.find(target => target.key === key),
    sessions: () => sessions,
    async start(key) {
      calls.push(['start', key])
      if (key === 'android:c') throw Error('failed')
      sessions.push(session('b', 'starting'))
    },
    layout: keys => calls.push(['layout', keys]),
  }
  const request = { layout: 'merged', members: ['a', 'b', 'c'].map(key =>
    matchMember(id(key), targets, sessions).member) }
  return { targets, sessions, calls, ops, request }
}

test('partial failure preserves successful windows, never relaunches existing members and excludes unrelated ones', async () => {
  const f = fixture()
  assert.deepEqual(await restoreGroup(f.request, f.ops), { failed: [id('c')], layoutFailed: false })
  assert.deepEqual(f.calls, [['start', 'android:b'], ['start', 'android:c'], ['layout', ['android:a', 'android:b']]])
  assert.deepEqual(f.sessions.map(item => item.id), ['window-a', 'window-other', 'window-b'])
})

test('group restoration skips members that start closing after the preview or during startup', async () => {
  const f = fixture()
  f.request.members.pop()
  f.sessions[0].state = 'stopping'
  const start = f.ops.start
  f.ops.start = async key => {
    await start(key)
    f.sessions.at(-1).state = 'stopping'
  }
  assert.deepEqual(await restoreGroup(f.request, f.ops), { failed: [id('a'), id('b')], layoutFailed: false })
  assert.deepEqual(f.calls, [['start', 'android:b']])
})

test('new window, changed generation or authorization after preview cannot start or trigger a global layout', async () => {
  const f = fixture()
  f.sessions[0].id = 'replacement'
  f.targets[1].connectionGeneration = 2
  f.targets[2].state = 'unauthorized'
  assert.equal((await restoreGroup(f.request, f.ops)).failed.length, 3)
  assert.deepEqual(f.calls, [])
  for (const members of [[], [f.request.members[0], f.request.members[0]], [null], [{ id: 'phone' }]]) {
    await assert.rejects(restoreGroup({ layout: 'merged', members }, f.ops))
  }
  assert.deepEqual(f.calls, [])
})

test('an error or replaced window before layout is skipped and layout errors retain all other sessions', async () => {
  const f = fixture()
  f.request.members.pop()
  const start = f.ops.start
  f.ops.start = async key => {
    await start(key)
    f.sessions.at(-1).state = 'error'
  }
  f.ops.layout = keys => { f.calls.push(['layout', keys]); throw Error('unavailable') }
  assert.deepEqual(await restoreGroup(f.request, f.ops), { failed: [id('b')], layoutFailed: true })
  assert.deepEqual(f.calls.at(-1), ['layout', ['android:a']])
  assert.equal(f.sessions.length, 3)
})
