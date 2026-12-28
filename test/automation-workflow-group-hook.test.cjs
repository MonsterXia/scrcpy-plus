// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { React, setup, load } = require('./helpers/workspace-renderer.cjs')
const createRoot = setup()
const { groupConnection } = load('src/common/automation/workflowRetry.ts')

async function fixture(t) {
  const targets = ['alpha', 'bravo'].map(connectionId => ({
    key: 'android:' + connectionId, connectionId, platform: 'android',
    transport: 'usb', state: 'ready', androidAttachment: 1,
  }))
  const keys = targets.map(target => target.key)
  const store = {
    groups: keys.map(key => ({ name: key, ids: ['android/' + key], layout: 'merged' })),
    async getMainStore() { return structuredClone(this.groups) },
    async setMainStore(_, groups) { this.groups = structuredClone(groups) },
  }
  const { useWorkflowGroup } = load('src/renderer/main/components/devices/useWorkflowGroup.ts', {}, { main: store })
  const root = createRoot(document.createElement('div'))
  t.after(() => React.act(async () => root.unmount()))
  const initial = []
  let result
  function Probe({ active, reproduction }) {
    result = useWorkflowGroup(active, reproduction ? [keys[0]] : initial, keys, targets, [], !reproduction)
    return null
  }
  const render = (active = true, reproduction = false) =>
    React.act(async () => root.render(React.createElement(Probe, { active, reproduction })))
  const view = () => result.view(key => key)
  const choose = index => React.act(async () => view().choose(view().groups[index]))
  await render()
  await choose(0)
  assert.ok(store.groups[0].id)
  assert.equal(result.groupId, store.groups[0].id)
  assert.deepEqual([...result.devices], [keys[0]])
  return {
    store, targets, keys, render, choose, view, get current() { return result },
    select: key => React.act(async () => result.select([key])),
  }
}

test('a failed legacy group ID write keeps the previously linked group and its selection', async t => {
  const f = await fixture(t)
  let attempted
  f.store.setMainStore = async (_, groups) => {
    attempted = groups[1].id
    throw Error('write failed')
  }
  await f.choose(1)
  assert.ok(attempted)
  assert.equal(f.store.groups[1].id, undefined)
  assert.equal(f.view().problem, 'write')
  assert.equal(f.view().selected, 0)
  assert.equal(f.current.groupId, f.store.groups[0].id)
  assert.deepEqual([...f.current.devices], [f.keys[0]])
})

test('manual picks after a group is deleted survive leaving and reopening the panel', async t => {
  const f = await fixture(t)
  await f.render(false)
  f.store.groups.shift()
  await f.render()
  assert.equal(f.view().problem, 'missing')
  assert.equal(f.current.devices.length, 0)
  await f.select(f.keys[1])
  await f.render(false)
  await f.render()
  assert.deepEqual([...f.current.devices], [f.keys[1]])
  assert.equal(f.current.connections, undefined)
})

test('switching projects cannot reconfirm a replacement Android attachment', async t => {
  const f = await fixture(t)
  const first = f.current.groupId
  f.store.groups[1].id = window.crypto.randomUUID()
  f.targets[0].androidAttachment++
  await f.render()
  assert.equal(f.current.devices.length, 0)
  await React.act(async () => f.current.load(f.store.groups[1].id))
  assert.deepEqual([...f.current.devices], [f.keys[1]])
  await React.act(async () => f.current.load(first))
  assert.equal(f.view().members[0].status, 'confirm')
  assert.equal(f.current.devices.length, 0)
  await f.select(f.keys[0])
  assert.deepEqual([...f.current.devices], [f.keys[0]])
  assert.equal(f.view().members[0].status, 'ready')
  assert.deepEqual([...f.current.connections], [groupConnection(f.targets, f.keys[0])])
})

test('reproduction scripts require an explicit selection even with a linked group or a device list selection', async t => {
  const f = await fixture(t)
  await React.act(async () => f.current.load(f.current.groupId, undefined, false))
  await f.render(true, true)
  assert.equal(f.current.devices.length, 0)
  assert.equal(f.view().members[0].status, 'ready')
  await React.act(async () => f.current.load())
  await f.render(false, true)
  await f.render(true, true)
  assert.equal(f.current.devices.length, 0)
  await f.select(f.keys[0])
  assert.deepEqual([...f.current.devices], [f.keys[0]])
})

test('a ninth member that changed cannot fill the vacancy of a disconnected member', async t => {
  const f = await fixture(t)
  const id = f.current.groupId
  for (let i = 2; i < 9; i++) {
    f.targets.push({ ...f.targets[0], key: 'android:serial' + i, connectionId: 'serial' + i })
    f.keys.push(f.targets.at(-1).key)
  }
  f.store.groups[0].ids = f.keys.map(key => 'android/' + key)
  await React.act(async () => f.current.load(id))
  assert.deepEqual([...f.current.devices], f.keys.slice(0, 8))
  f.targets[0].state = 'offline'
  f.targets[8].androidAttachment++
  await React.act(async () => f.current.load(id))
  assert.deepEqual([...f.current.devices], f.keys.slice(1, 8))
  assert.equal(f.view().members[8].status, 'confirm')
})
