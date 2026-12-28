// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { React, setup, load } = require('./helpers/workspace-renderer.cjs')
const code = 'src/renderer/main/components/devices/'
const language = { 'common/util': { t: (key, args) => key + (args ? JSON.stringify(args) : '') } }
const sample = (n, rss = 32) => ({
  time: n * 2000, end: n * 2000 + 200,
  sample: { state: 'ok', start: '9', hz: 100, ticks: n * 50, uptime: n * 2, rss: rss * 1024 },
})

test('the timeline covers long runs, keeps early peaks, locates read midpoints and never bridges a missing sample', () => {
  const { workflowTrend } = require('./helpers/load-automation.cjs')(code + 'workflowTrend.ts')
  const samples = Array.from({ length: 140 }, (_, i) => sample(i))
  samples[0] = sample(0, 128)
  samples[2].sample = { state: 'unavailable' }
  const { axis, points, nearest } = workflowTrend({ samples, steps: [{ start: 0, end: 300000 }] })
  assert.equal(axis.length, 140)
  assert.equal(axis[0], 100 * 100 / 300000)
  assert.equal(axis[139], 100 * 278100 / 300000)
  assert.equal(nearest(1100), 0)
  assert.equal(nearest(1101), 1)
  assert.equal(nearest(4000), 2)
  assert.equal(points.at(-1).memory, 128)
  assert.equal(points.at(-2).cpu, 25)
  assert.equal(points.at(-3).memory, undefined)
  assert.equal(points.at(-4).cpu, undefined)
  assert.equal(points.at(-5).cpu, 25)
  const empty = workflowTrend({ samples: [], steps: [{ start: 1, end: 1 }] })
  assert.equal(empty.nearest(1), -1)
  assert.equal(empty.position(1), 50)
})

test('the failed device is selected first, clicking steps moves the cursor and cancelled runs show no fake points', async t => {
  const createRoot = setup()
  const root = createRoot(document.body.appendChild(document.createElement('div')))
  t.after(() => React.act(async () => root.unmount()))
  const { WorkflowPerformance } = load(code + 'WorkflowPerformance.tsx', language)
  const steps = [{ action: 'pause' }, { action: 'assert_text' }]
  const row = { device: 'a', bundle: 'org.example', runId: 11,
    steps: [{ index: 1, start: 0, end: 800, state: 'ok' }], samples: [sample(0)] }
  const failed = { ...row, device: 'b',
    steps: [...row.steps, { index: 2, start: 900, end: 2300, state: 'failed' }],
    samples: [sample(0, 64), { ...sample(1), sample: { state: 'changed' } }] }
  const cancelled = { ...row, device: 'c', steps: [{ ...row.steps[0], state: 'cancelled' }], samples: [] }
  await React.act(async () => root.render(React.createElement(WorkflowPerformance,
    { steps, timelines: [row, failed, cancelled], name: key => key })))
  const find = selector => document.querySelector(selector)
  assert.ok(find('[data-flow-timeline="b"] [data-flow-step="2"][aria-pressed="true"]'))
  assert.equal(document.querySelectorAll('svg [data-step-marker="2"][data-state="failed"]').length, 3)
  assert.equal(find('[data-reading="memory"]').textContent, '—')
  assert.match(find('[role="status"]').textContent, /"offset":"-200","error":100/)
  assert.match(document.body.textContent, /flowSampleChanged/)
  await React.act(async () => find('[data-flow-step="1"]').click())
  assert.equal(find('[data-reading="memory"]').textContent, '64.0')
  await React.act(async () => [...document.querySelectorAll('button')].find(b => b.textContent === 'c').click())
  assert.ok(find('[data-flow-timeline="c"] svg [data-state="cancelled"]'))
  assert.match(document.body.textContent, /flowSampleMissing/)
  assert.equal(find('input[type="range"]'), null)
  assert.equal(find('[data-reading="memory"]').textContent, '—')
})

test('foreground preview drops a retired attachment and stops outstanding reads exactly once', async t => {
  const createRoot = setup()
  const root = createRoot(document.body.appendChild(document.createElement('div')))
  const a = { key: 'android:one', platform: 'android', state: 'ready', androidAttachment: 1 }
  const b = { ...a, key: 'android:two', androidAttachment: 2 }
  const pending = Promise.withResolvers()
  const calls = []
  const result = { sample: sample(0).sample, bundle: 'org.example',
    target: { generation: 1, user: '0', uid: '10001', pid: 23, name: 'org.example' } }
  const main = { async androidLab(request) {
    calls.push(request)
    if (request.command === 'read') return request.key === b.key ? pending.promise : result
  } }
  const { WorkflowPerformancePicker } = load(code + 'WorkflowPerformancePicker.tsx', language, { main, crypto })
  let selected = []
  const render = targets => React.act(async () => root.render(React.createElement(WorkflowPerformancePicker,
    { targets, name: key => key, selected, onChange: value => { selected = value } })))
  const click = selector => React.act(async () => document.querySelector(selector).click())
  await render([a, b])
  assert.equal(calls.length, 0)
  await click('[data-action="flow-sample-apps"]')
  await click('[data-flow-sample="android:one"]')
  assert.equal(selected[0].attachment, 1)
  await render([{ ...a, androidAttachment: 3 }])
  assert.equal(selected.length, 0)
  await React.act(async () => pending.resolve(result))
  assert.equal(document.querySelector('[data-flow-sample]'), null)
  await React.act(async () => root.unmount())
  const ids = command => calls.filter(c => c.command === command).map(c => c.id).sort()
  assert.equal(ids('read').length, 2)
  assert.deepEqual(ids('stop'), ids('read'))
})
