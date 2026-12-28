// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { test } = require('node:test')
const { JSDOM } = require('jsdom')
const load = require('./helpers/load-automation.cjs')
const { WorkflowExport } = load('src/main/automation/workflowExport.ts')
const { React, setup, load: render } = require('./helpers/workspace-renderer.cjs')

const time = Date.UTC(2026, 1, 1)
const pkg = 'com.example.app'
const project = {
  apps: { check: { android: pkg, harmony: 'org.example.app' } },
  controls: { next: { android: { resourceId: pkg + ':id/next' }, harmony: { label: 'Next' } } },
}
const steps = [
  { action: 'open_app', app: 'check' },
  { action: 'assert_app', platform: 'ios', name: 'com.example.application' },
  { action: 'assert_text', text: 'private assertion' },
]
const trace = (processName, first, start = time, end = time) =>
  ({ time: start, end, processName, kind: 'crash', lines: [first, 'sensitive data', '    at <frame>'] })

function fixture(script = steps, platform = 'android') {
  let generation = 5
  const app = project.apps.check[platform]
  const output = new WorkflowExport()
  const device = 'private target'
  const row = { device, passed: false, skipped: 0, steps: script.flatMap((step, i) => {
    if (step.platform && step.platform !== platform) return []
    const ok = i + 1 < script.length
    return [{ action: step.action, index: i + 1, ok, code: ok ? undefined : 'ASSERTION_FAILED' }]
  }) }
  const report = { results: [row], passed: false, total: 1, succeeded: 0 }
  const runInfo = { id: 6, eligible: [] }
  const start = time - 50
  const end = time + 50
  const records = [trace(app + 'lication', 'other app'), trace(app + ':', 'unnamed'),
    trace(app + ':bad:extra', 'invalid child'), trace(app, 'match A'),
    trace(app + ':worker', 'match B'), trace(app, 'outside', time - 60000),
    trace(app, 'late last line', time, time + 60000)]
  const source = {
    read: async target => {
      assert.deepEqual(target, { device, platform, generation: 5 })
      return target.generation === generation ? {
        source: platform === 'android' ? 'Logcat' : 'HiLog',
        token: String(generation), conditions: 'filter',
        rows: records.map(t => ({ time: t.time, text: t.lines.join('\n') })),
        traces: records,
      } : 'unavailable'
    },
    current: token => String(generation) === token,
  }
  const scopes = new Map([[0, { start, end, target: { device, platform, generation } }]])
  output.capture(report, script, runInfo, undefined, { scopes, source, project })
  const read = async () => (await output.readLogs({ runId: 6, row: 0 })).issueLogs
  return { row, report, runInfo, output, read, reconnect() { generation++ } }
}

test('the app is resolved from executed original indices on the bound platform, never from a similar process', async () => {
  for (const platform of ['android', 'harmony']) {
    const { read, reconnect, output } = fixture(steps, platform)
    const { traces, application, token } = await read()
    assert.deepEqual(application, { name: project.apps.check[platform], index: 1 })
    assert.deepEqual(traces.map(t => t.lines[0]), ['match A', 'match B', 'outside', 'late last line'])
    const draft = { row: 0, runId: 6, command: 'preview-issue', logs: { token, text: 'match A' }, description: '' }
    const { issueText } = await output.issue(draft)
    assert.doesNotMatch(issueText, /match B|sensitive|other app|private/)
    reconnect()
    await assert.rejects(output.issue({ ...draft, command: 'save-issue' }, async () => true), { code: 'NOT_FOUND' })
    assert.equal(await read(), 'unavailable')
  }
  for (const script of [[steps[2]], [steps[0], { action: 'home' }, steps[2]]]) {
    const { application, traces } = await fixture(script).read()
    assert.equal(application, undefined)
    assert.deepEqual(traces, [])
  }
  const { application } = await fixture([{ action: 'tap', resourceId: pkg + ':id/check' }]).read()
  assert.deepEqual(application, { name: pkg, index: 1 })
})

test('a mapped Android resource ID supersedes a previous target, while a label supplies no package', async () => {
  const script = [{ action: 'open_app', name: 'com.prior.app' }, { action: 'tap', control: 'next' }]
  const android = await fixture(script).read()
  assert.deepEqual(android.application, { name: pkg, index: 2 })
  assert.equal(android.traces[0].lines[0], 'match A')
  const harmony = await fixture(script, 'harmony').read()
  assert.deepEqual(harmony.application, { name: 'com.prior.app', index: 1 })
  assert.deepEqual(harmony.traces, [])
})

test('candidates are unselected and time bounded, and only checked edits join the manual description', async t => {
  const createRoot = setup()
  const { row, output } = fixture()
  let written
  const main = { phoneWorkflow: value => value.command === 'issue-logs' ? output.readLogs(value) :
    output.issue(value, async (html, check) => { check(); written = html; return true }) }
  const { WorkflowIssue } = render('src/renderer/main/components/devices/WorkflowIssue.tsx',
    { 'common/util': load('src/common/util.ts') }, { main, getComputedStyle })
  const root = createRoot(document.body.appendChild(document.createElement('div')))
  t.after(() => React.act(async () => root.unmount()))
  await React.act(async () => root.render(React.createElement(WorkflowIssue,
    { index: 0, runId: 6, row, verdict: 'assertionFailed', platform: 'android',
      script: { version: 1, project, steps } })))
  const find = q => document.querySelector(q)
  const click = el => React.act(async () => el.click())
  const set = (el, value) => React.act(async () => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set.call(el, value)
    el.dispatchEvent(new window.Event('input', { bubbles: true }))
  })
  const preview = () => click(find('[data-action="flow-issue-preview"]'))
  const revise = () => click(find('[data-action="flow-issue-save"]').nextElementSibling)
  const body = () => find('[data-flow="issue"] pre').textContent
  await click(find('[data-action="flow-issue"]'))
  await set(find('textarea'), 'my note')
  await click(find('[data-flow="issue-logs"] input'))
  const candidates = () => Array.from(document.querySelectorAll('details[data-trace]'))
  assert.equal(candidates().length, 2)
  assert.match(find('[data-flow="issue-logs"]').textContent, /does not establish the cause/)
  assert.equal(find('details[data-trace] :checked'), null)
  await preview()
  assert.match(body(), /my note/)
  assert.doesNotMatch(body(), /match A|match B|other app|sensitive|late last line/)
  await revise()
  const mode = find('[data-flow="issue-logs"] select')
  const choose = value => React.act(async () => {
    mode.value = value
    mode.dispatchEvent(new window.Event('change', { bubbles: true }))
  })
  await choose('logs')
  assert.match(find('[data-flow="issue-logs"] textarea').value, /other app/)
  await choose('traces')
  assert.equal(find('details[data-trace] :checked'), null)
  await preview()
  assert.doesNotMatch(body(), /other app|match A|match B|sensitive/)
  await revise()
  const [first, second] = candidates()
  await click(first.querySelector('summary'))
  await click(first.querySelector('input'))
  await click(second.querySelector('input'))
  assert.ok(mode.disabled)
  await set(first.querySelector('textarea'), 'x'.repeat(2097152))
  assert.ok(find('[data-action="flow-issue-preview"]').disabled)
  await set(first.querySelector('textarea'), 'match A\n    at <frame>')
  assert.ok(!find('[data-action="flow-issue-preview"]').disabled)
  assert.ok(find('input[type=datetime-local]').disabled)
  await click(second.querySelector('input'))
  await preview()
  assert.match(body(), /my note[\s\S]+match A\n    at <frame>/)
  assert.doesNotMatch(body(), /sensitive|match B|outside|late last line|other app|private/)
  assert.ok(find('[data-flow="reproduction"]'))
  await click(find('[data-action="flow-issue-save"]'))
  assert.equal(new JSDOM(written).window.document.querySelector('pre').textContent, body())
  await revise()
  await set(first.querySelector('textarea'), '')
  assert.equal(first.querySelector('input').checked, false)
  await preview()
  assert.doesNotMatch(body(), /match A|match B|sensitive/)
})
