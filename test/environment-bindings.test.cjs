// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { React, setup, load } = require('./helpers/workspace-renderer.cjs')
const createRoot = setup()
const { useWorkflowBindings } = load('src/renderer/main/components/devices/WorkflowVariables.tsx', {
  'common/util': { t: key => key },
})
const { variableTarget } = load('src/common/automation/workflowRetry.ts')

test('missing slots stay reserved, replacement devices and a fresh confirmation never inherit temporary data', async t => {
  const root = createRoot(document.createElement('div'))
  t.after(() => React.act(async () => root.unmount()))
  const device = { key: 'android:two', state: 'ready', platform: 'android', androidAttachment: 2 }
  const targets = [device]
  const dataset = {
    sensitive: ['secret'],
    rows: ['First', 'Second'].map(name => ({ name, values: { account: name.toLowerCase() } })),
  }
  const preset = { dataset, members: [
    { key: 'android:one' }, { key: device.key, identity: variableTarget(targets, device.key) },
  ] }
  let result
  function Probe({ assignment }) {
    result = useWorkflowBindings(targets, [device.key], ['account', 'secret'], assignment)
    return null
  }
  const render = assignment => React.act(async () => root.render(React.createElement(Probe, { assignment })))
  const enter = () => React.act(async () => result.update({ ...result.data, variables: { secret: 'temporary' } }))
  await render(preset)
  assert.equal(result.data.variableRows[0].values.account, 'second')
  assert.equal(result.ready, false)
  await enter()
  assert.equal(result.ready, true)
  await render({ ...preset })
  assert.equal(result.data.variables.secret, undefined)
  assert.equal(result.data.variableRows[0].values.account, 'second')
  await render(preset)
  await enter()
  device.androidAttachment++
  await render(preset)
  assert.equal(result.data.variables.secret, undefined)
  assert.equal(result.data.variableRows[0].values.account, undefined)
  assert.equal(result.ready, false)
  await React.act(async () => result.restore())
  assert.equal(result.data.variableRows[0].name, '')
  assert.equal(dataset.rows[1].values.account, 'second')
})
