// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { JSDOM } = require('jsdom')
const { PNG } = require('pngjs')
const fixture = require('./helpers/workflow-fixture.cjs')
const load = require('./helpers/load-automation.cjs')
const { WorkflowExport } = load('src/main/automation/workflowExport.ts')

const size = { width: 16, height: 24 }
const image = new PNG(size)
image.data.fill(255)
const original = PNG.sync.write(image)
image.data.fill(0, 0, 3)
const copy = PNG.sync.write(image)
const url = bytes => 'data:image/png;base64,' + bytes.toString('base64')
const steps = [
  { action: 'type', variable: 'privateInput' },
  { action: 'assert_app', name: 'org.private' },
  { action: 'pause', ms: 1 },
]

function setup() {
  return fixture(['android:one', 'android:two', 'android:three'], async (op, key) => {
    if (op === 'layout.dump') return {
      artifact: { ...size, mimeType: 'application/xml' },
      bytes: Buffer.from('<hierarchy><node text="private" bounds="[0,0][16,24]"/></hierarchy>'),
    }
    if (op === 'input.text') return { observationToken: 'applied' }
    if (op === 'apps.top') return { name: key === 'android:two' ? 'org.other' : 'org.private' }
    if (op === 'screen.capture') return {
      frame: { ...size, sessionId: key, frameId: 'current', stale: false }, bytes: original,
    }
  })
}

test('a single reviewed failure exports only its structured result, description and edited copy', async () => {
  const { run, calls, handle } = setup()
  const options = { captureFailures: true, variables: { privateInput: 'private-binding' } }
  const { runInfo, report, failureImages } = await run(steps, options)
  assert.deepEqual(report.results.map(r => r.passed), [true, false, true])
  assert.equal(failureImages.length, 1)
  const count = calls.length
  const request = {
    command: 'preview-issue', row: 1, runId: runInfo.id, description: '<script>中文 & text</script>',
  }
  const plain = await handle(request)
  assert.match(plain.issueText, /Screenshot not selected/)
  assert.deepEqual(runInfo.missingImages, {})
  assert.match((await handle({ ...request, omitted: 'released' })).issueText, /cleared when you left/)
  for (const change of [{ row: 0 }, { row: 2 }, { row: -1 }, { row: 1.5 }, { row: '1' },
    { screenshot: url(original) }, { screenshot: 'https://invalid.test' },
    { screenshot: url(copy), omitted: 'broken' }, { omitted: 'unknown' }, { html: 'injected' }, { description: 'a'.repeat(16001) }]) {
    assert.equal((await handle({ ...request, ...change })).error, 'INVALID_ARGUMENT')
  }
  request.screenshot = url(copy)
  const save = { ...request, command: 'save-issue' }
  const writes = []
  const writer = async html => { writes.push(html); return true }
  assert.equal((await handle(save, writer)).error, 'INVALID_ARGUMENT')
  const { issueText } = await handle(request)
  for (const expected of ['Run ' + runInfo.id, 'Failed step 2', 'ASSERTION_FAILED', 'Failed assertion',
    'Skipped 1', 'Annotated copy', request.description]) assert.ok(issueText.includes(expected), expected)
  for (const change of [{ description: 'late edit' }, { screenshot: undefined }])
    assert.equal((await handle({ ...save, ...change }, writer)).error, 'INVALID_ARGUMENT')
  assert.equal((await handle(save, async () => false)).exportStatus, 'cancelled')
  assert.equal((await handle(save, writer)).exportStatus, 'saved')
  assert.equal(writes.length, 1)
  const doc = new JSDOM(writes[0]).window.document
  assert.equal(doc.querySelector('pre').textContent, issueText)
  assert.equal(doc.querySelector('script'), null)
  assert.equal(doc.querySelector('img').src, url(copy))
  assert.ok(!writes[0].includes(url(original)))
  assert.doesNotMatch(writes[0], /private|android:|org.other|Device [13]/)
  assert.equal(calls.length, count)
  assert.deepEqual(failureImages[0].png, Uint8Array.from(original))
  const { preview } = await handle({ command: 'preview-report', runId: runInfo.id })
  assert.equal(preview.devices.length, 3)
  assert.doesNotMatch(JSON.stringify(preview), /private|android:|script>|png|Annotated/)
  const next = await run(steps, { ...options, captureFailures: false })
  assert.equal((await handle(save, writer)).error, 'INVALID_ARGUMENT')
  const current = { ...request, runId: next.runInfo.id }
  assert.equal((await handle(current)).error, 'INVALID_ARGUMENT')
  assert.match((await handle({ ...current, screenshot: undefined })).issueText, /were off/)
})

test('a platform exclusion cannot open an issue or hide a later failed step', async () => {
  const { run, handle } = setup()
  const excluded = { action: 'assert_text', text: 'private', platform: 'ios' }
  const request = { command: 'preview-issue', row: 1, description: '' }
  const skipped = await run([excluded])
  assert.equal(skipped.report.results[1].noApplicableSteps, true)
  assert.equal((await handle({ ...request, runId: skipped.runInfo.id })).error, 'INVALID_ARGUMENT')
  const failed = await run([excluded, steps[1]], { captureFailures: true })
  assert.equal(failed.failureImages[0].index, 2)
  const { issueText } = await handle({ ...request, runId: failed.runInfo.id })
  assert.match(issueText, /Failed step 2/)
  assert.match(issueText, /ASSERTION_FAILED/)
  assert.match(issueText, /Screenshot not selected/)
  assert.doesNotMatch(issueText, /Failed step 1|private|android:/)
})

test('missing or mismatched images never substitute another step or device, including cleanup failures', async () => {
  const output = new WorkflowExport()
  const result = { device: 'one', passed: false, skipped: 1,
    steps: [{ index: 2, action: 'assert_app', ok: false, code: 'ASSERTION_FAILED', message: 'private' }] }
  const results = [result, { ...result, steps: [], cleanupFailed: true },
    { ...result, steps: [{ index: 1, action: 'type', ok: false, code: 'OUTCOME_UNKNOWN', outcome: 'unknown' }] }]
  output.capture({ results }, steps, { id: 42 }, [
    { device: 'two', index: 2, png: original }, { device: 'one', index: 1, png: original },
  ])
  const request = { command: 'preview-issue', runId: 42, description: '' }
  for (const [row, pattern] of [/No screenshot available/, /session release/, /Outcome unknown/].entries()) {
    const { issueText } = await output.issue({ ...request, row })
    assert.match(issueText, pattern)
    assert.doesNotMatch(issueText, /private/)
    await assert.rejects(output.issue({ ...request, row, screenshot: url(copy) }))
  }
})

test('after leaving automation the draft and preview agree that the failure image was released', async t => {
  const { React, setup: setupDom, load: render } = require('./helpers/workspace-renderer.cjs')
  const createRoot = setupDom()
  const { run, handle, calls } = setup()
  const { runInfo, report } = await run(steps, { captureFailures: true, variables: { privateInput: 'private' } })
  const before = calls.length
  const { WorkflowResults } = render('src/renderer/main/components/devices/WorkflowResults.tsx',
    { 'common/util': load('src/common/util.ts') }, { main: { phoneWorkflow: handle }, getComputedStyle })
  const root = createRoot(document.body.appendChild(document.createElement('div')))
  t.after(() => React.act(async () => root.unmount()))
  // The hidden editor retained the result and run info but discarded its image array.
  await React.act(async () => root.render(React.createElement(WorkflowResults, {
    runInfo, report, script: { version: 1, steps }, name: key => key,
  })))
  const button = action => document.querySelector('[data-action="flow-issue' + action + '"]')
  assert.equal(document.querySelectorAll('[data-action="flow-issue"]').length, 1)
  await React.act(async () => button('').click())
  const note = () => document.querySelector('[data-flow="issue"]').textContent
  assert.match(note(), /cleared when you left/)
  assert.equal(button('-attach'), null)
  assert.equal(document.querySelector('[data-issue-templates]'), null)
  await React.act(async () => button('-preview').click())
  assert.ok(button('-save'))
  assert.match(note(), /cleared when you left/)
  assert.doesNotMatch(note(), /private|android:/)
  const templates = document.querySelector('[data-issue-templates]')
  await React.act(async () => {
    templates.open = true
    templates.dispatchEvent(new window.Event('toggle'))
  })
  const template = templates.querySelector('[data-issue-preview]').textContent
  assert.ok(template.includes('Run ' + runInfo.id))
  assert.match(template, /Failed step 2/)
  assert.match(template, /ASSERTION_FAILED/)
  assert.match(template, /No attachments selected/)
  assert.doesNotMatch(template, /private|android:|org.other|Device [13]|data:image/)

  const change = (field, value) => React.act(async () => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value').set.call(field, value)
    field.dispatchEvent(new window.Event(field.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }))
  })
  await change(templates.querySelector('select'), 'jira')
  for (const name of ['title', 'expected', 'actual'])
    await change(templates.querySelector('[data-issue-field=' + name + ']'), 'draft ' + name)
  await React.act(async () => button('-save').nextElementSibling.click())
  assert.equal(document.querySelector('[data-issue-templates]'), null)
  await change(document.querySelector('[data-flow="issue"] textarea'), 'updated description')
  await React.act(async () => button('-preview').click())
  const restored = document.querySelector('[data-issue-templates]')
  assert.ok(restored.open)
  assert.equal(restored.querySelector('select').value, 'jira')
  const revised = restored.querySelector('[data-issue-preview]').textContent
  for (const field of ['draft title', 'draft expected', 'draft actual', 'updated description'])
    assert.ok(revised.includes(field), field)
  const review = document.querySelector('details[data-flow=reproduction]')
  assert.equal(review.querySelector('input'), null)
  assert.doesNotMatch(note(), /org\.private/)
  await React.act(async () => {
    review.open = true
    review.dispatchEvent(new window.Event('toggle'))
  })
  assert.match(review.textContent, /org\.private/)
  assert.doesNotMatch(review.textContent, /privateInput|android:/)
  const save = review.querySelector('[data-action=flow-export-repro]')
  assert.ok(save.disabled)
  for (const index of [2, 1])
    await React.act(async () => review.querySelector('[data-repro-step="' + index + '"]').click())
  assert.equal(save.disabled, false)
  const file = JSON.parse(review.querySelector('[data-flow=repro-preview]').textContent)
  assert.deepEqual(file.reproduction.indices, [1, 2])
  assert.ok(revised.includes(file.reproduction.issueId))
  assert.deepEqual(file.steps, [{ action: 'type', variable: 'input1' }, steps[1]])
  assert.doesNotMatch(revised, /org\.private/)
  assert.equal(calls.length, before)
})
