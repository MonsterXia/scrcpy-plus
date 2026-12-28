// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const load = require('./helpers/load-automation.cjs')
const fixture = require('./helpers/workflow-fixture.cjs')
const { parseWorkflow } = load('src/common/automation/workflow.ts')
const { reproductionScript } = load('src/common/automation/reproduction.ts')
const { automationTools } = load('src/mcp/workflowTools.ts')

const source = {
  version: 1,
  project: { apps: { test: { android: 'org.sample', ios: 'org.example' }, other: { ios: 'org.private' } } },
  steps: [
    { action: 'type', variable: 'privateInput' },
    { action: 'tap', label: 'private button' },
    { action: 'type', variable: 'privateInput', delayMs: 200 },
    { action: 'type', variable: 'another' },
    { action: 'assert_app', app: 'test' },
  ],
}
const origin = {
  issueId: 'c83d549f-cd30-420b-9fb1-ebc810dd0677',
  platform: 'android', total: 5, indices: [1, 3, 4, 5], uncertain: true,
}

test('copied report hints match the actual device fields for ordinary and reproduction runs in both languages', async t => {
  const { setup, React, load: render } = require('./helpers/workspace-renderer.cjs')
  const createRoot = setup()
  const util = load('src/common/util.ts')
  const device = 'android:private-key'
  const script = { version: 1, steps: [{ action: 'home' }] }
  const report = {
    total: 1, passed: false, succeeded: 0, elapsedMs: 8,
    results: [{ device, passed: false, elapsedMs: 8, skipped: 0, steps: [
      { index: 1, action: 'home', ok: false, elapsedMs: 8, code: 'TIMEOUT', message: 'private detail' },
    ] }],
  }
  let json
  let allowed = true
  window.navigator.clipboard = { writeText: async data => {
    if (!allowed) throw Error('Denied')
    json = data
  } }
  const { WorkflowResults } = render('src/renderer/main/components/devices/WorkflowResults.tsx', { 'common/util': util })
  const root = createRoot(document.body.appendChild(document.createElement('div')))
  t.after(() => React.act(async () => root.unmount()))
  let id = 0
  for (const language of ['en-US', 'zh-CN']) {
    for (const numbered of [true, false]) {
      const runInfo = { id: ++id, ...(numbered && { issueId: origin.issueId }) }
      await React.act(async () => {
        util.i18n.locale(language)
        root.render(React.createElement(WorkflowResults, { report, script, runInfo, name: () => 'Demo' }))
      })
      const button = document.querySelector('[data-action="flow-report"]')
      const status = () => document.querySelector('[data-flow="report"] > p[role="status"]')?.textContent
      assert.equal(status(), undefined)
      assert.equal(button.title, util.t(numbered ? 'flowNumberedReportHint' : 'flowReportHint'))
      await React.act(async () => button.click())
      const data = JSON.parse(json)
      assert.equal(data.results[0].device, numbered ? util.t('flowAnonymousDevice', { number: 1 }) : device)
      assert.equal(data.issueId, runInfo.issueId)
      assert.equal(json.includes(device), !numbered)
      assert.equal(json.includes('private detail'), !numbered)
      assert.equal(data.results[0].steps[0].code, 'TIMEOUT')
      assert.equal(status(), util.t(numbered ? 'flowNumberedReportCopied' : 'flowReportCopied'))
      allowed = false
      await React.act(async () => button.click())
      assert.equal(status(), util.t('flowReportCopyFailed'))
      allowed = true
    }
  }
})

test('a late clipboard response cannot override the latest copy of a numbered preflight report', async t => {
  const { setup, React, load: render } = require('./helpers/workspace-renderer.cjs')
  const createRoot = setup()
  const util = load('src/common/util.ts')
  const { WorkflowResults } = render('src/renderer/main/components/devices/WorkflowResults.tsx', { 'common/util': util })
  const devices = ['android:private-one', 'ios:private-two']
  const report = {
    total: 2, passed: false, succeeded: 0, elapsedMs: 8,
    results: devices.map(device => ({ device, passed: false, elapsedMs: 0, steps: [], skipped: 1 })),
    preflight: [{ device: devices[1], reason: 'unsupported' }, { device: devices[0], reason: 'missing-app', key: 'demo' }],
  }
  const script = { version: 1, project: { apps: { demo: { harmony: 'org.example.demo' } } }, steps: [{ action: 'assert_app', app: 'demo' }] }
  const first = Promise.withResolvers()
  const writes = []
  window.navigator.clipboard = { writeText: async text => {
    writes.push(text)
    if (writes.length === 1) await first.promise
  } }
  const root = createRoot(document.body.appendChild(document.createElement('div')))
  t.after(() => React.act(async () => root.unmount()))
  await React.act(async () => {
    root.render(React.createElement(WorkflowResults, {
      report, script, runInfo: { id: 1, issueId: origin.issueId }, name: () => 'Demo',
    }))
  })
  const button = document.querySelector('[data-action="flow-report"]')
  const status = () => document.querySelector('[data-flow="report"] > p[role="status"]')?.textContent
  await React.act(async () => {
    button.click()
    button.click()
  })
  assert.equal(writes.length, 2)
  assert.equal(writes[0], writes[1])
  assert.doesNotMatch(writes[1], /private-|demo/)
  const data = JSON.parse(writes[1])
  const numbered = [1, 2].map(number => util.t('flowAnonymousDevice', { number }))
  assert.deepEqual(data.results.map(row => row.device), numbered)
  assert.deepEqual(data.preflight.map(row => row.device), numbered.slice().reverse())
  assert.equal(status(), util.t('flowNumberedReportCopied'))
  await React.act(async () => first.resolve())
  assert.equal(status(), util.t('flowNumberedReportCopied'))
})

test('selected original numbers keep assertions, shared input slots and only referenced project apps', () => {
  const snapshot = JSON.stringify(source)
  const file = reproductionScript(source, origin)
  assert.deepEqual(file.steps, [
    { action: 'type', variable: 'input1' },
    { action: 'type', variable: 'input1', delayMs: 200 },
    { action: 'type', variable: 'input2' },
    { action: 'assert_app', app: 'test' },
  ])
  assert.deepEqual(file.project, { apps: { test: source.project.apps.test } })
  assert.doesNotMatch(JSON.stringify(file), /private|another|other/)
  assert.equal(JSON.stringify(source), snapshot)
  assert.deepEqual(parseWorkflow(JSON.parse(JSON.stringify(file))), file)
  assert.throws(() => parseWorkflow(file, ['view']), { code: 'UNAUTHORIZED' })
  const tools = automationTools({ allow: ['view', 'input'] })
  assert.equal(tools.phone_replay.parameters.recording.properties.reproduction.additionalProperties, false)
})

test('a selected control keeps its cross-platform selectors without unrelated project data', () => {
  const accept = { ios: { label: 'Accept' }, android: { resourceId: 'org.sample:id/accept' } }
  const script = {
    version: 1, project: { apps: source.project.apps, controls: { accept, other: { ios: { label: 'private' } } } },
    steps: [{ action: 'tap', control: 'accept' }, { action: 'tap', control: 'other' }],
  }
  const file = reproductionScript(script, { ...origin, total: 2, indices: [1] })
  assert.deepEqual(parseWorkflow(file).project, { apps: {}, controls: { accept } })
  assert.doesNotMatch(JSON.stringify(file), /private|other/)
})

test('untrusted issue references cannot carry extra data, invalid IDs or out-of-order selections', async () => {
  const { handle, calls } = fixture(['android:sample'], assert.fail)
  for (const change of [
    { issueId: 'android:sample' }, { platform: 'target' }, { uncertain: 1 }, { total: 101 },
    { total: 4 }, { indices: [0] }, { indices: [] }, { indices: [1, 1] }, { indices: [2, 1] },
    { indices: [1.5] }, { indices: ['1'] }, { variables: { input1: 'private' } }, { device: 'sample' },
  ]) {
    const script = { ...source, reproduction: { ...origin, ...change } }
    assert.throws(() => parseWorkflow(script), { code: 'INVALID_ARGUMENT' })
    assert.deepEqual(await handle({ command: 'export-file', script }, undefined, { exportFile: assert.fail }),
      { error: 'INVALID_ARGUMENT' })
  }
  assert.equal(calls.length, 0)
})

test('a platform skip and the failing assertion retain their separate original step numbers', async () => {
  const { run, handle } = fixture(['android:sample'], async op => {
    if (op === 'apps.top') return { name: 'org.other' }
  })
  const script = { version: 1, steps: [
    { action: 'pause', ms: 1 },
    { action: 'tap', label: 'private', platform: 'ios' },
    { action: 'assert_app', name: 'org.expected', platform: 'android' },
  ] }
  const { runInfo, report } = await run(script.steps)
  const result = report.results[0]
  assert.deepEqual(result.platformSkips.map(step => step.index), [2])
  assert.deepEqual(result.steps.map(step => step.index), [1, 3])
  const { issueText, issueId } = await handle({
    command: 'preview-issue', runId: runInfo.id, row: 0, description: '',
  })
  assert.match(issueText, /Failed step 3/)
  const selected = reproductionScript(script, { issueId, total: 3, platform: result.platform,
    indices: result.steps.map(step => step.index), uncertain: false })
  assert.deepEqual(parseWorkflow(selected).steps, [script.steps[0], script.steps[2]])
  assert.deepEqual(selected.reproduction.indices, [1, 3])
  assert.doesNotMatch(JSON.stringify(selected), /private|android:sample/)
})

test('a reviewed issue, a fresh-profile failure and a verified fix share a reference but no bindings', async () => {
  const steps = [{ action: 'type', variable: 'privateInput' }, { action: 'assert_app', name: 'org.expected' }]
  let fixed = false
  const simulate = async (op, key) => {
    if (op === 'screen.capture') return {
      frame: { sessionId: key, frameId: 'private', width: 16, height: 24, stale: false },
      bytes: Buffer.from('private'),
    }
    if (op === 'layout.dump') return {
      artifact: { mimeType: 'application/xml', width: 16, height: 24 },
      bytes: Buffer.from('<hierarchy><node text="private" bounds="[0,0][16,24]"/></hierarchy>'),
    }
    if (op === 'input.text') return { observationToken: 'accepted' }
    if (op === 'apps.top') return { name: fixed ? 'org.expected' : 'org.private' }
  }
  const first = fixture(['android:original', 'android:other'], simulate)
  const { runInfo } = await first.run(steps, { variables: { privateInput: 'private binding' } })
  const start = first.calls.length
  const request = { command: 'preview-issue', runId: runInfo.id, row: 0, description: 'private description' }
  const { issueId, issueText } = await first.handle(request)
  assert.ok(issueId && issueText.includes(issueId))
  assert.equal((await first.handle(request)).issueId, issueId)
  assert.notEqual((await first.handle({ ...request, row: 1 })).issueId, issueId)
  const save = { ...request, command: 'save-issue' }
  await first.handle(request)
  assert.equal((await first.handle(save, async html => {
    assert.ok(html.includes(issueId))
    return true
  })).exportStatus, 'saved')
  const script = reproductionScript({ version: 1, steps }, {
    ...origin, issueId, total: 2, indices: [1, 2], uncertain: false,
  })
  const second = fixture(['android:receiver'], simulate)
  let content
  const files = {
    exportFile(value) { content = JSON.stringify(value); return { exportStatus: 'saved' } },
    importFile() { return { imported: parseWorkflow(JSON.parse(content)) } },
  }
  await first.handle({ command: 'export-file', script }, undefined, files)
  assert.doesNotMatch(content, /original|private|receiver|android:|data:image/)
  const { imported } = await second.handle({ command: 'import-file' }, undefined, files)
  assert.deepEqual(imported, script)
  assert.equal(first.calls.length, start)
  const run = { command: 'run', script: imported, devices: ['android:receiver'], variables: { input1: 'new binding' } }
  for (const change of [{ devices: [] }, { variables: {} }, { variables: { input1: '' } }])
    assert.equal((await second.handle({ ...run, ...change })).error, 'INVALID_ARGUMENT')
  assert.equal(second.calls.length, 0)
  for (fixed of [false, true]) {
    const result = await second.handle(run)
    assert.equal(result.report.passed, fixed)
    assert.equal(result.runInfo.issueId, issueId)
    const runId = result.runInfo.id
    if (!fixed) assert.equal((await second.handle({ ...request, runId })).issueId, issueId)
    const { preview } = await second.handle({ command: 'preview-report', runId })
    assert.ok(preview.run.includes(issueId))
    assert.equal(preview.devices[0].verdict, fixed ? 'Assertions passed' : 'Failed assertion')
    assert.doesNotMatch(JSON.stringify(preview), /private|receiver|android:|binding|org\.expected/)
  }
})
