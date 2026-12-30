// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { JSDOM } = require('jsdom')
const path = require('node:path')
const fs = require('node:fs/promises')
const os = require('node:os')
const load = require('./helpers/load-automation.cjs')
const { WorkflowExport, reportHtml } = load('src/main/automation/workflowExport.ts')
const { DesktopWorkflow } = load('src/main/automation/desktopWorkflow.ts')
const fixture = require('./helpers/workflow-fixture.cjs')
const { PNG } = require('pngjs')

test('link preview and saved HTML preserve the receipt and page verdict without retaining untrusted data', async () => {
  const secret = 'notes://private.example/page?token=synthetic-query'
  const steps = [{ action: 'open_link', app: 'privateAlias', url: secret, marker: 'privateMarker' }]
  const results = [
    ['accepted', 'matched'], ['accepted', 'wrongApp'], ['unknown', 'unavailable'], [secret, secret],
  ].map(([receipt, state], i) => ({
    device: 'device-key-' + i, passed: i === 0, elapsedMs: 20, skipped: 0,
    steps: [{ index: 1, action: 'open_link', ok: i === 0, elapsedMs: 20, message: secret,
      outcome: i < 2 ? 'completed' : 'unknown', link: { receipt, state, foreground: secret, detail: secret } }],
  }))
  const exporter = new WorkflowExport()
  exporter.capture({ results, elapsedMs: 25 }, steps, { id: 7 })
  const { preview } = await exporter.handle('preview-report', 7)
  let saved
  const response = await exporter.handle('save-report', 7, async html => { saved = html; return true })
  assert.equal(response.exportStatus, 'saved')
  const labels = preview.devices.map(row => row.steps[0].result)
  assert.match(labels[0], /accepted.*page text verified/)
  assert.match(labels[1], /accepted.*Another app/)
  assert.match(labels[2], /No reliable receipt.*Cannot verify this page/)
  assert.equal(labels[3], labels[2])
  for (const label of labels) assert.ok(saved.includes(label))
  for (const row of [1, 2]) {
    const { issueText } = await exporter.issue({ command: 'preview-issue', runId: 7, row, description: '' })
    assert.ok(issueText.includes(labels[row]))
    assert.doesNotMatch(issueText, /device-key|private|synthetic-query|notes:|token=/)
  }
  assert.doesNotMatch(JSON.stringify([preview, saved]), /device-key|private|synthetic-query|notes:|token=/)
})

test('a checkpoint stays available for comparison but out of the preview and file', async () => {
  const metadata = { width: 2, height: 4, sequence: 2, rotation: 0, generation: 1, capturedAt: Date.now() }
  const png = PNG.sync.write(new PNG({ ...metadata, fill: true }))
  const { run, handle } = fixture(['android:private'], async op => {
    if (op === 'apps.top') return { name: 'org.private' }
  }, async () => ({ metadata, png }))
  const { runInfo, checkpoint } = await run([{ action: 'assert_app', name: 'org.private' }], { checkpoint: 1 })
  assert.equal(checkpoint.runId, runInfo.id)
  assert.equal(checkpoint.frames[0].shot.status, 'captured')
  const { preview } = await handle({ command: 'preview-report', runId: runInfo.id })
  const sensitive = /private|checkpoint|metadata|capturedAt|png|data:image|<img/i
  assert.doesNotMatch(JSON.stringify(preview), sensitive)
  let file
  const saved = await handle({ command: 'save-report', runId: runInfo.id }, async html => {
    file = html
    return true
  })
  assert.equal(saved.exportStatus, 'saved')
  assert.doesNotMatch(file, sensitive)
})

test('mixed workflow previews and HTML identify sources without disclosing emulator aliases or device keys', async () => {
  const exporter = new WorkflowExport()
  const results = ['emulator', 'device', 'private-unrecognized'].map((source, i) => ({
    source, device: i ? 'android:private-usb' : 'android:emulator:emulator-5554@private-token',
    passed: true, elapsedMs: 2, skipped: 0, steps: [{ index: 1, action: 'observe', ok: true, elapsedMs: 2 }],
  }))
  exporter.capture({ results, elapsedMs: 5 }, [{ action: 'observe' }], { id: 8 })
  const { preview } = await exporter.handle('preview-report', 8)
  assert.deepEqual(preview.devices.map(row => row.name), ['Device 1 · Emulator', 'Device 2 · Physical device', 'Device 3'])
  const html = reportHtml(preview)
  assert.match(html, /Device 1 · Emulator/)
  assert.match(html, /Device 2 · Physical device/)
  assert.doesNotMatch(JSON.stringify(preview) + html, /android:|emulator-5554|private/)
})

test('mixed outcomes export only aliases, timings and structured results in a standalone text-only file', async () => {
  const secret = 'private-account@example.org C:\\private\\input.png <img src="https://example.org">'
  const steps = [{ action: 'type', variable: 'input1' }, { action: 'assert_text', text: secret }]
  const results = [
    {}, { code: 'ASSERTION_FAILED' }, { code: 'CANCELLED' },
    { outcome: 'unknown' }, { outcome: 'completed' }, { cleanupFailed: true },
  ].map(({ code, outcome, cleanupFailed }, i) => {
    const skipped = code === 'CANCELLED' || outcome ? 1 : 0
    return {
      device: 'device-key-' + i, name: secret, message: secret, screen: { bytes: [66], elements: [secret] },
      passed: i === 0, elapsedMs: 12, skipped, cleanupFailed,
      steps: steps.slice(0, 2 - skipped).map(({ action }, j) => ({
        index: j + 1, action, ok: j + skipped === 0 || !(code || outcome), elapsedMs: 6,
        ...(j + skipped === 1 && { code, outcome }), message: secret, text: secret,
      })),
    }
  })
  const exporter = new WorkflowExport()
  exporter.capture({ results, elapsedMs: 25, variables: { input1: secret } }, steps, { id: 3, retryOf: 1 })
  const { preview } = await exporter.handle('preview-report', 3)
  assert.equal(preview.devices.length, 6)
  assert.doesNotMatch(JSON.stringify(preview), /device-key|private|https:|input1|elements|bytes/)
  let saved
  assert.equal((await exporter.handle('save-report', 3, async (html) => {
    saved = html
    return true
  })).exportStatus, 'saved')
  assert.equal(saved, reportHtml(preview))
  const { document } = new JSDOM(saved).window
  assert.equal(document.querySelectorAll('section').length, 6)
  assert.equal(document.querySelectorAll('li.failed').length, 4)
  assert.equal(document.querySelectorAll('script,img,link,iframe,object,svg,[src],[href]').length, 0)
  assert.doesNotMatch(saved, /device-key|private|https:|input1|elements|bytes|@import|url\(/)
  assert.match(saved, /default-src 'none'/)
  for (const label of ['Device 6', 'Failed assertion', 'Run stopped', 'Outcome unknown', 'Executed, screen unavailable', '12 ms', '6 ms'])
    assert.ok(document.body.textContent.includes(label), label)
  assert.equal(preview.devices[5].notes.length, 2)
  assert.equal(preview.devices[2].notes.length, 2)
  assert.match(preview.devices[2].notes[0], /1/)

  const special = '中文 <script>alert(1)</script> & "text"'
  preview.devices[0].name = special
  preview.devices[0].steps[0].action = special
  const escaped = new JSDOM(reportHtml(preview)).window.document
  assert.equal(escaped.querySelector('script'), null)
  assert.equal(escaped.querySelector('li span').textContent, special)
  assert.ok(escaped.querySelector('h2').textContent.includes(special))
})

test('IPC rejects unsolicited output and stale runs, cancellation and failures never expose paths', async () => {
  const flows = new DesktopWorkflow({
    recorder: {}, ready: async () => true, call: async () => ({ devices: [] }),
  })
  const run = () => flows.handle({
    command: 'run', devices: ['android:fixture'], script: { version: 1, steps: [{ action: 'observe' }] },
  })
  const { runInfo } = await run()
  const save = { command: 'save-report', runId: runInfo.id }
  let writes = 0
  const writer = async () => { writes++; return true }
  assert.equal((await flows.handle(save, writer)).error, 'INVALID_ARGUMENT')
  assert.ok((await flows.handle({ ...save, command: 'preview-report' })).preview)
  assert.equal((await flows.handle({ ...save, html: 'untrusted' }, writer)).error, 'INVALID_ARGUMENT')
  assert.deepEqual(await flows.handle(save, async () => false), { exportStatus: 'cancelled' })
  assert.deepEqual(await flows.handle(save, async () => { throw Error('private path') }), { exportStatus: 'failed' })
  await run()
  assert.equal((await flows.handle(save, writer)).error, 'INVALID_ARGUMENT')
  assert.equal(writes, 0)
})

test('native save requires the current owner and HTML extension, writes atomically and propagates filesystem errors', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'workflow-report-'))
  t.after(() => fs.rm(dir, { recursive: true, force: true }))
  const filePath = path.join(dir, 'report.html')
  let selection = { canceled: true, filePath }
  const quality = load('src/main/lib/qualityExports.ts')
  const exportsList = () => quality.getQualityExports({ signal: new AbortController().signal })
  const { saveWorkflowReport } = load('src/main/automation/saveWorkflowReport.ts', {
    '../lib/qualityExports': quality,
    electron: {
      BrowserWindow: { fromWebContents: () => ({ isDestroyed: () => false }) },
      dialog: { showSaveDialog: async () => selection },
    },
  })
  const save = (owner = () => {}) => saveWorkflowReport({}, '中文 & English', owner)
  assert.equal(await save(), false)
  assert.deepEqual(await fs.readdir(dir), [])
  selection = { filePath: filePath + '.exe' }
  await assert.rejects(save())
  selection = { filePath: path.join(dir, 'missing', 'report.html') }
  await assert.rejects(save())
  selection = { filePath }
  await assert.rejects(save(() => { throw Error('Changed owner') }))
  assert.deepEqual(await fs.readdir(dir), [])
  assert.deepEqual(await exportsList(), [])
  assert.equal(await save(), true)
  assert.equal(await fs.readFile(filePath, 'utf8'), '中文 & English')
  assert.deepEqual(await fs.readdir(dir), ['report.html'])
  const [{ at }] = await exportsList()
  assert.ok(Number.isSafeInteger(at))
  assert.deepEqual(await exportsList(), [{ source: 'workflow', at, available: true }])
  await fs.rename(filePath, path.join(dir, 'moved.html'))
  assert.deepEqual(await exportsList(), [{ source: 'workflow', at, available: false }])
})
