// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const load = require('./helpers/load-automation.cjs')
const { availableConnections, describeGroup, selectGroup } = load('src/common/automation/workflowGroupSelection.ts')
const group = { name: 'Orders', layout: 'merged', ids: [
  'android/android:pixel', 'ios/ios:0123456789abcdef', 'harmony/fixture-h',
] }
function inventory() {
  return [
    { key: 'android:pixel', connectionId: 'pixel', platform: 'android', androidAttachment: 1 },
    { key: 'ios:0123456789abcdef', connectionId: '0123456789abcdef', platform: 'ios', connectionGeneration: 4 },
    { key: 'fixture-h', connectionId: 'fixture-h', platform: 'harmony', connectionGeneration: 5 },
  ].map(target => ({ ...target, transport: 'usb', state: 'ready', name: 'Same name' }))
}

test('local selection follows saved identity order without touching the tool target or sessions', () => {
  const targets = inventory()
  const tool = targets[1]
  const sessions = [{ id: 'open', deviceKey: tool.key, platform: tool.platform, state: 'running' }]
  const before = structuredClone({ targets, sessions })
  const picks = selectGroup(group, availableConnections([...targets].reverse(), sessions), new Map())
  assert.deepEqual([...picks.keys()], targets.map(t => t.key))
  const manual = [tool.key]
  const rows = describeGroup(group, targets, sessions, manual, picks, k => k)
  assert.deepEqual(rows.map(r => r.selected), [false, true, false])
  assert.deepEqual({ targets, sessions }, before)
})

test('do not silently select a replaced attachment, a conflicting identity or an absent member', () => {
  const targets = inventory()
  const confirmed = selectGroup(group, availableConnections(targets, []), new Map())
  targets[0].androidAttachment++
  targets[1].ambiguousIdentity = true
  targets.pop()
  const available = availableConnections(targets, [])
  assert.equal(selectGroup(group, available, confirmed).size, 0)
  assert.deepEqual(describeGroup(group, targets, [], [], confirmed, k => k).map(r => r.status),
    ['confirm', 'ambiguous', 'missing'])
  assert.notEqual(available.get(targets[0].key), confirmed.get(targets[0].key))
  assert.equal(availableConnections([...targets, { ...targets[0] }], []).size, 0)
})

test('association skips unavailable and generation-less devices but remembers members beyond the selection limit', () => {
  const targets = inventory()
  delete targets[0].androidAttachment
  delete targets[1].connectionGeneration
  targets[2].state = 'unauthorized'
  assert.equal(availableConnections(targets, []).size, 0)
  const many = Array.from({ length: 10 }, (_, i) => ({
    ...inventory()[0], connectionId: 'pixel' + i, key: 'android:pixel' + i,
  }))
  const saved = { ...group, ids: many.map(d => 'android/' + d.key) }
  const picks = selectGroup(saved, availableConnections(many, []), new Map())
  assert.deepEqual([...picks.keys()], many.map(t => t.key))
  many[8].androidAttachment++
  many.shift()
  assert.equal(selectGroup(saved, availableConnections(many, []), picks).has('android:pixel8'), false)
})
