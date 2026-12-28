// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { test } = require('node:test')
const { JSDOM } = require('jsdom')
const load = require('./helpers/load-automation.cjs')
const fixture = require('./helpers/workflow-fixture.cjs')

const devices = ['android:one', 'android:two', 'ios:aaaaaaaa']
const steps = [{ action: 'assert_app', name: 'app.example' }]
const message = 'FATAL EXCEPTION: main\nsecret line\n    at <frame>'
const redacted = message.replace('secret line\n', '')
function simulation() {
  const reads = []
  let token = 0
  let now
  const state = fixture(devices, async (op, key) => {
    if (op === 'apps.top') {
      if (key === devices[1]) now = Date.now()
      return { name: 'app.other' }
    }
  }, undefined, undefined, undefined, {
    read: async target => {
      reads.push(target)
      if (target.device !== devices[1] || target.generation !== 13) return 'unavailable'
      return { token: String(++token), source: 'Logcat', conditions: 'private filter', rows: [
        { time: now - 60000, text: 'outside' },
        { time: now, text: message },
        { time: now + 60000, text: 'later' },
      ] }
    },
    current: id => String(token) === id,
  })
  for (const target of state.devices) target.model = 'Same model'
  state.devices[1].androidAttachment = 13
  return { ...state, reads, reconnect() { token++ } }
}

test('the failed row owns a transient connection and window, never other rows or subsequent runs', async () => {
  const { run, handle, calls, reads, reconnect } = simulation()
  const { report, runInfo } = await run(steps)
  const count = calls.length
  assert.deepEqual(reads, [])
  const request = { command: 'issue-logs', runId: runInfo.id, row: 1 }
  for (const row of [0, 2]) assert.equal((await handle({ ...request, row })).issueLogs, 'unavailable')
  for (const change of [{ runId: -1 }, { row: -1 }, { row: 1.5 }, { device: devices[0] }])
    assert.equal((await handle({ ...request, ...change })).error, 'INVALID_ARGUMENT')
  const { issueLogs } = await handle(request)
  assert.deepEqual(reads.map(r => [r.device, r.generation]), [[devices[0], 1], [devices[1], 13]])
  assert.equal(issueLogs.source, 'Logcat')
  assert.equal(issueLogs.rows[1].text, message)
  assert.ok(issueLogs.start <= issueLogs.end && issueLogs.end <= Date.now())
  const draft = { ...request, command: 'preview-issue', description: 'my note',
    logs: { token: issueLogs.token, text: redacted } }
  assert.equal((await handle({ ...draft, row: 0 })).error, 'NOT_FOUND')
  for (const logs of [{}, { token: 1 }, { ...draft.logs, text: '' }, { ...draft.logs, text: 'x'.repeat(2097153) },
    { ...draft.logs, rows: issueLogs.rows }])
    assert.equal((await handle({ ...draft, logs })).error, 'INVALID_ARGUMENT')
  const { issueText } = await handle(draft)
  assert.ok(issueText.includes(redacted))
  assert.doesNotMatch(issueText, /secret|outside|later|private filter|android:|Same model/)
  const save = { ...draft, command: 'save-issue' }
  assert.equal((await handle({ ...save, logs: { ...draft.logs, text: message } }, async () => true)).error, 'INVALID_ARGUMENT')
  let written
  assert.equal((await handle(save, async (html, checkLogs) => {
    checkLogs()
    written = html
    return true
  })).exportStatus, 'saved')
  assert.equal(new JSDOM(written).window.document.querySelector('pre').textContent, issueText)
  assert.equal((await handle(save, async (_html, checkLogs) => {
    reconnect()
    checkLogs()
    return true
  })).exportStatus, 'failed')
  assert.equal((await handle(draft)).error, 'NOT_FOUND')
  const plain = { ...draft, logs: undefined }
  assert.doesNotMatch((await handle(plain)).issueText, /EXCEPTION/)
  assert.equal((await handle({ ...plain, command: 'save-issue' }, async () => true)).exportStatus, 'saved')
  assert.equal(calls.length, count)
  assert.doesNotMatch(JSON.stringify(report), /EXCEPTION|private filter|generation|[0-9]{13}/)
  await run(steps)
  assert.equal((await handle(request)).error, 'INVALID_ARGUMENT')
})

test('a project alias confirms the same attachment after lease acquisition and rejects a replacement', async () => {
  for (const replaced of [false, true]) {
    const device = 'android:two'
    const calls = []
    let confirmed = false
    let checks = 0
    const state = fixture([device], async op => {
      if (op === 'sessions.wait') confirmed = true
      if (op === 'devices.list' && confirmed && ++checks === 2 && replaced)
        state.devices[0].androidAttachment++
      if (op === 'apps.top') return { name: 'app.other' }
    }, undefined, undefined, undefined, {
      read: async target => {
        calls.push(target.generation)
        return { token: 'bound', source: 'Logcat', conditions: '', rows: [] }
      },
      current: () => true,
    })
    const available = { supported: true, available: true }
    state.devices[0].capabilities = { 'sessions.start': available, 'apps.top': available }
    const { runInfo, report } = await state.run([], { script: {
      version: 1, project: { apps: { app: { android: 'app.example' } } },
      steps: [{ action: 'assert_app', app: 'app' }],
    } })
    assert.equal(report.results[0].steps[0].code, replaced ? 'NOT_FOUND' : 'ASSERTION_FAILED')
    const { issueLogs } = await state.handle({ command: 'issue-logs', row: 0, runId: runInfo.id })
    assert.equal(replaced ? issueLogs : issueLogs.source, replaced ? 'unavailable' : 'Logcat')
    assert.deepEqual(calls, replaced ? [] : [1])
  }
})

test('platform skips do not become failures or shift the step linked to a log buffer', async () => {
  const { run, handle, reads } = simulation()
  const { report, runInfo } = await run([
    { action: 'pause', ms: 1, platform: 'harmony' },
    { ...steps[0], platform: 'android' },
  ])
  assert.equal(report.results[2].noApplicableSteps, true)
  assert.equal(report.results[1].steps[0].index, 2)
  const request = { command: 'issue-logs', runId: runInfo.id }
  assert.equal((await handle({ ...request, row: 2 })).error, 'INVALID_ARGUMENT')
  assert.equal((await handle({ ...request, row: 1 })).issueLogs.source, 'Logcat')
  assert.deepEqual(reads.map(r => r.device), [devices[1]])
})

test('the draft applies a UTC window to complete records, preserves edits and supports an empty selection', async t => {
  const { React, setup, load: render } = require('./helpers/workspace-renderer.cjs')
  const createRoot = setup()
  const { run, handle } = simulation()
  const { runInfo, report } = await run(steps)
  const { WorkflowResults } = render('src/renderer/main/components/devices/WorkflowResults.tsx',
    { 'common/util': load('src/common/util.ts') }, { main: { phoneWorkflow: handle }, getComputedStyle })
  const root = createRoot(document.body.appendChild(document.createElement('div')))
  t.after(() => React.act(async () => root.unmount()))
  await React.act(async () => root.render(React.createElement(WorkflowResults, {
    runInfo, report, script: { version: 1, steps }, name: key => key,
  })))
  const click = el => React.act(async () => el.click())
  await click(document.querySelectorAll('[data-action="flow-issue"]')[1])
  const select = q => document.querySelector('[data-flow="issue-logs"] ' + q)
  const toggle = select('input[type=checkbox]')
  await click(toggle)
  assert.equal(select('textarea').value, message)
  assert.match(toggle.closest('[data-flow]').textContent, /UTC/)
  async function set(el, value) {
    await React.act(async () => {
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set.call(el, value)
      el.dispatchEvent(new window.Event('input', { bubbles: true }))
    })
  }
  const first = select('input[type=datetime-local]')
  const original = first.value
  await set(first, '2000-01-01T00:00')
  assert.equal(select('textarea').value, 'outside\n' + message)
  await set(first, '2099-01-01T00:00')
  assert.equal(select('textarea'), null)
  await set(first, original)
  await set(select('textarea'), redacted)
  assert.equal(first.disabled, true)
  const preview = () => click(document.querySelector('[data-action="flow-issue-preview"]'))
  await preview()
  const text = () => document.querySelector('[data-flow="issue"] pre').textContent
  assert.ok(text().includes(redacted))
  assert.doesNotMatch(text(), /secret|private filter|outside|later/)
  const templates = document.querySelector('[data-issue-templates]')
  await React.act(async () => {
    templates.open = true
    templates.dispatchEvent(new window.Event('toggle'))
  })
  const template = () => document.querySelector('[data-issue-preview]').textContent
  assert.match(template(), /Selected log excerpt/)
  assert.doesNotMatch(template(), /EXCEPTION|secret|private filter|outside|later/)
  await click(Array.from(document.querySelectorAll('button')).find(button => button.textContent === 'Back to editing'))
  assert.equal(select('textarea').value, redacted)
  await click(toggle)
  await preview()
  assert.doesNotMatch(text(), /EXCEPTION/)
  assert.match(template(), /No attachments selected/)
})
