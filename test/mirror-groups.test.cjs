// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { test } = require('node:test')
const load = require('./helpers/load-automation.cjs')
const { readGroups, matchMember, linkMirrorGroup, validGroupId, presetLimit, replacePanePresets } = load('src/common/mirrorGroup.ts')
const { restoreGroup } = load('src/main/window/restoreGroup.ts')
const phone = (id, extra) => ({ platform: 'android', name: 'Phone', key: 'android:' + id, state: 'ready', ...extra })
const id = suffix => 'android/android:' + suffix
const groupId = '90fa81b6-83de-428b-8ae6-c3721ae8a990'
const otherId = '10c4a05d-8d21-4212-9842-57c114215647'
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

test('explicit linking assigns one local UUID without rewriting unrelated or filtered group data', () => {
  const pair = { name: ' Pair ', ids: [id('a'), id('b')], layout: 'merged', extra: 'preserve' }
  const raw = [null, { invalid: true }, pair, { name: 'Other', ids: [id('c')], layout: 'independent', id: otherId }]
  const before = structuredClone(raw)
  const [group] = readGroups(raw)
  const linked = linkMirrorGroup(raw, group, groupId)
  assert.deepEqual(raw, before)
  assert.deepEqual(linked, [null, raw[1], { ...pair, id: groupId }, raw[3]])
  assert.deepEqual(readGroups(linked), [{ ...group, id: groupId }, raw[3]])
  assert.equal(linkMirrorGroup(linked, readGroups(linked)[0], groupId), linked)
  assert.equal(readGroups([{ ...linked[2], name: 'Renamed' }])[0].id, groupId)
})

test('a stale, ambiguous, deleted or recreated group cannot acquire the old reference', () => {
  const pair = { name: 'Pair', ids: [id('a'), id('b')], layout: 'independent' }
  const linked = { ...pair, id: groupId }
  const other = { ...linked, name: 'Other' }
  assert.equal(validGroupId(groupId), true)
  for (const invalid of [null, 1, {}, 'Pair', groupId + 'x', '00000000-0000-0000-0000-000000000000']) {
    assert.equal(validGroupId(invalid), false)
    assert.deepEqual(readGroups([{ ...pair, id: invalid }]), [pair])
    assert.throws(() => linkMirrorGroup([pair], pair, invalid))
  }
  for (const raw of [null, [], [other], [pair], [{ ...pair, id: otherId }],
    [{ ...linked, layout: 'merged' }], [{ ...linked, ids: pair.ids.toReversed() }],
    [linked, { ...pair, name: ' Pair ' }], [linked, other]]) {
    assert.throws(() => linkMirrorGroup(raw, linked, groupId))
  }
  assert.throws(() => linkMirrorGroup([linked], linked, otherId))
  assert.throws(() => linkMirrorGroup([linked], pair, groupId))
  assert.throws(() => linkMirrorGroup([pair, other], pair, groupId))
  assert.deepEqual(readGroups([linked, other]).map(group => group.id), [undefined, undefined])
  assert.deepEqual(readGroups([linked, { ...pair, name: ' Pair ' }]), [pair])
})

const views = { name: 'Devices', layout: 'independent', ids: [id('a'), id('b'), 'harmony/device'] }
const grid = { name: 'Grid', layout: 'grid', ids: views.ids.toReversed() }
const row = { name: '横排', layout: 'row', ids: [...views.ids] }
const column = { name: 'Tall', layout: 'column', ids: [views.ids[1], views.ids[2], views.ids[0]] }

test('old groups need no migration and a workflow link survives preset add, rename and deletion', () => {
  const raw = [null, { invalid: true }, { ...views, extra: 'keep' }, { ...views, name: 'Other', id: otherId }]
  const before = structuredClone(raw)
  const [legacy] = readGroups(raw)
  assert.deepEqual(legacy, views)
  const added = replacePanePresets(raw, legacy, [grid, row, column])
  assert.deepEqual(raw, before)
  assert.deepEqual(added[2], { ...raw[2], presets: [grid, row, column] })
  const linked = linkMirrorGroup(added, readGroups(added)[0], groupId)
  const [current] = readGroups(linked)
  assert.deepEqual(current, { ...views, id: groupId, presets: [grid, row, column] })
  const renamed = [{ ...grid, name: 'Square' }, column]
  const updated = replacePanePresets(linked, current, renamed)
  assert.deepEqual(updated[2], { ...raw[2], id: groupId, presets: renamed })
  assert.deepEqual(linked[2].presets, [grid, row, column])
  assert.deepEqual(replacePanePresets(updated, readGroups(updated)[0], []),
    [raw[0], raw[1], { ...raw[2], id: groupId }, raw[3]])
})

test('only named layouts with a complete permutation of stable members are retained', () => {
  const invalid = [
    null, {}, { ...grid, layout: 'merged' }, { ...row, layout: 'column ' },
    ...[' ', 'x'.repeat(41), 'line\nbreak', 'x\u0000y', '\u202e'].map(name => ({ ...grid, name })),
    ...[[], views.ids.slice(1), [...views.ids, id('c')], [id('b'), id('a'), id('c')],
      [id('a'), id('b'), id('a')], [id('a'), id('b'), 'android/android:usb:1:2'], Array(1)]
      .map(ids => ({ ...grid, ids })),
  ]
  assert.deepEqual(readGroups([{ ...views, ids: Array(1) }]), [])
  for (const presets of [null, 'layout', {}, [], invalid]) {
    assert.deepEqual(readGroups([{ ...views, presets }]), [views])
  }
  for (const preset of invalid) assert.throws(() => replacePanePresets([views], views, [preset]))
  const saved = { ...grid, name: ' Grid ', sessionId: 'ignore', permission: 'ignore' }
  const raw = [{ ...views, presets: [...invalid, saved, { ...row, name: grid.name }, row, column] }]
  assert.deepEqual(readGroups(raw), [{ ...views, presets: [grid, row, column] }])
  const clean = replacePanePresets([views], views, [saved])
  assert.deepEqual(clean, [{ ...views, presets: [grid] }])
  assert.notEqual(clean[0].presets[0].ids, saved.ids)
  assert.notEqual(readGroups(raw)[0].presets[0].ids, saved.ids)
  assert.equal(presetLimit, 64)
  const many = Array.from({ length: presetLimit + 1 }, (_, i) => ({ ...grid, name: String(i) }))
  assert.deepEqual(readGroups([{ ...views, presets: many }])[0].presets, many.slice(0, presetLimit))
  for (const presets of [many, null, {}, [grid, saved]]) {
    assert.throws(() => replacePanePresets([views], views, presets))
  }
})

test('preset edits refuse stale snapshots and ambiguous or partially hidden storage', () => {
  const saved = { ...views, id: groupId, presets: [row, grid] }
  const [snapshot] = readGroups([saved])
  for (const raw of [
    null, [], [views], [{ ...saved, id: otherId }], [{ ...saved, name: 'Renamed' }],
    [{ ...saved, layout: 'merged' }], [{ ...saved, ids: views.ids.toReversed() }],
    [saved, { id: groupId }], [saved, { name: ' Devices ' }],
    ...[undefined, [], [row], [grid, row], [row, column, grid], [row, { ...grid, name: 'New' }],
      [row, { ...grid, layout: 'column' }], [row, { ...grid, ids: column.ids }]]
      .map(presets => [{ ...saved, presets }]),
  ]) assert.throws(() => replacePanePresets(raw, snapshot, []))
  for (const item of [
    { ...views, id: 'invalid' }, { ...views, presets: {} }, { ...views, presets: [row, row] },
    { ...views, presets: [grid, null] }, { ...views, presets: Array(presetLimit + 1).fill(grid) },
  ]) {
    const raw = [item]
    assert.throws(() => replacePanePresets(raw, readGroups(raw)[0], [column]))
  }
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

test('a preset is validated before starting and applies only eligible entries in preview order', async () => {
  const f = fixture()
  const reversed = { ...f.request, members: f.request.members.toReversed() }
  for (const invalid of [{ paneLayout: 'spotlight' }, { paneLayout: 'row', layout: 'independent' }, { paneLayout: null }]) {
    await assert.rejects(restoreGroup({ ...reversed, ...invalid }, f.ops))
  }
  assert.deepEqual(f.calls, [])
  const result = await restoreGroup({ ...reversed, paneLayout: 'column' }, f.ops)
  assert.deepEqual(result.failed, [id('c')])
  assert.deepEqual(f.calls.at(-1), ['layout', ['android:b', 'android:a']])
})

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
