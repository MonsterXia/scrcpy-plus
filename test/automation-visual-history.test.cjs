// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const { PNG } = require('pngjs')
const fixture = require('./helpers/workflow-fixture.cjs')
const load = require('./helpers/load-automation.cjs')
const { scriptVersion } = load('src/main/automation/workflowHistory.ts')

const keys = ['android:private-cable', 'ios:private-session']
const apps = { android: 'org.private.demo', ios: 'org.private.ios', harmony: 'org.private.other' }
const script = {
  version: 1, project: { apps: { check: apps } },
  steps: [{ action: 'type', variable: 'privateInput' }, { action: 'assert_app', app: 'check' }],
}
const note = '<script>alert("private-note")</script> & C:\\Users\\PrivateMock\\image'
const regions = [{ x: 0, y: 0, width: 1, height: 4 }]
const invalid = { error: 'INVALID_ARGUMENT' }
const choice = (id, map = false, note = false) => ({ id, map, note })

function simulate(directory) {
  const display = { width: 4, height: 4, rotation: 0 }
  let capturedAt = 1700000000000
  let pixel = -1
  const desk = fixture(keys, async (op, key) => {
    if (op === 'apps.top') return { name: apps[key.split(':')[0]] }
    if (op === 'screen.capture') return {
      frame: { sessionId: key, frameId: 'fixture', ...display, stale: false }, bytes: new Uint8Array([1]),
    }
    if (op === 'layout.dump') return {}
    if (op === 'input.text') return { observationToken: 'typed' }
  }, async () => {
    const image = new PNG({ ...display })
    image.data.fill(255)
    if (pixel >= 0) image.data[4 * pixel] = 0
    return { png: PNG.sync.write(image), metadata: { ...display, generation: 1, sequence: 1, capturedAt } }
  }, undefined, directory)
  for (const device of desk.devices) {
    device.capabilities = Object.fromEntries(['sessions.start', 'input.text', 'layout.dump', 'screen.capture', 'apps.top']
      .map(op => [op, { supported: true, available: true }]))
  }
  const { handle } = desk
  const capture = async (change, checkpoint = 2, project = script.project) => {
    pixel = change
    capturedAt++
    const result = await desk.run(script.steps, {
      script: { ...script, project }, checkpoint, variables: { privateInput: 'private-value-' + change },
    })
    assert.equal(result.report?.passed, true, JSON.stringify(result.report))
    assert.deepEqual(result.checkpoint.frames.map(row => row.shot.status), ['captured', 'captured'])
    return result.checkpoint
  }
  const list = async () => (await handle({ command: 'visual-list' })).visuals
  const preview = choices => handle({ command: 'preview-visual-report', choices })
  return { ...desk, capture, display, list, preview }
}

async function setup(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'visual-ipc-test-'))
  t.after(() => fs.rm(root, { recursive: true, force: true }))
  const directory = path.join(root, 'baselines')
  const desk = simulate(directory)
  const { runId } = await desk.capture(-1)
  const { baseline: first } = await desk.handle({ command: 'baseline-save', runId, frame: 0, note })
  const { baseline } = await desk.handle({
    command: 'baseline-regions', id: first.id, revision: first.revision, regions,
  })
  const keep = (runId, version, index, fields) => desk.handle({
    command: 'visual-keep', id: baseline.id, revision: baseline.revision, runId, frame: 0, version,
    threshold: '8.33', changed: 1, total: 12, cells: Array.from({ length: 16 }, (_, i) => Number(i === index)),
    ...fields,
  })
  return { ...desk, root, directory, first, baseline, keep }
}

test('visual history only accepts the selected step and retains it after a different group closes', async t => {
  const { run, handle, list, keep } = await setup(t)
  const { runInfo } = await run(script.steps, {
    script, checkpoints: [2, 1], variables: { privateInput: 'private' },
  })
  const keepStep = checkpointIndex => keep(runInfo.id, '1.0', 5, {
    checkpointIndex, changed: 0, cells: Array(16).fill(0),
  })
  assert.deepEqual(await keepStep(undefined), invalid)
  assert.deepEqual(await keepStep(1), invalid)
  await handle({ command: 'checkpoint-discard', runId: runInfo.id, checkpointIndex: 1 })
  assert.deepEqual(await keepStep(undefined), invalid)
  assert.deepEqual(await keepStep(2), { retained: true })
  await handle({ command: 'checkpoint-discard', runId: runInfo.id, checkpointIndex: 2 })
  assert.deepEqual(await keepStep(2), invalid)
  assert.deepEqual((await list()).map(row => row.index), [2])
})

test('retained versions keep the original script, checkpoint and baseline revision after edits or deletion', async t => {
  const { capture, handle, directory, list, keep, baseline } = await setup(t)
  const captured = []
  for (const pixel of [5, 6, 10]) {
    const run = await capture(pixel)
    captured.push(run.frames[0].shot.metadata.capturedAt)
    assert.deepEqual(await keep(run.runId, '1.0.' + captured.length, pixel), { retained: true })
  }
  const rows = await list()
  assert.deepEqual(rows.map(row => row.version), ['1.0.3', '1.0.2', '1.0.1'])
  assert.deepEqual(rows.map(row => row.capturedAt), captured.reverse())
  assert.deepEqual(rows.map(row => row.cells.indexOf(1)), [10, 6, 5])
  for (const row of rows) {
    assert.equal(row.script, scriptVersion(script))
    assert.equal(row.index, 2)
    assert.equal(row.baselineId, baseline.id)
    assert.equal(row.revision, baseline.revision)
    assert.deepEqual(row.regions, regions)
    assert.equal(row.note, note)
    assert.equal(row.replaced, false)
  }
  const restarted = simulate(directory)
  assert.deepEqual(await restarted.list(), rows)
  const { runId } = await capture(9)
  const { baseline: replacement } = await handle({ command: 'baseline-save', runId, frame: 0, note: 'Later', replace: baseline.id })
  assert.notEqual(replacement.revision, baseline.revision)
  assert.deepEqual(await keep(runId, '1.0.4', 9), invalid)
  const past = rows.map(row => ({ ...row, replaced: true }))
  assert.deepEqual(await restarted.list(), past)
  const remaining = [past[0], past[2]]
  assert.deepEqual(await restarted.handle({ command: 'visual-delete', id: rows[1].id }), { visuals: remaining })
  assert.deepEqual((await handle({ command: 'baseline-read', id: baseline.id })).baseline, replacement)
  await handle({ command: 'baseline-delete', id: baseline.id })
  assert.deepEqual(await restarted.list(), remaining)
  assert.deepEqual(restarted.calls, [])
})

test('retention binds every local count to the unmasked portion of its original critical region', async t => {
  const { capture, handle, directory, keep, baseline, preview } = await setup(t)
  const { runId } = await capture(5) // (1, 1) changed, column 0 ignored
  assert.deepEqual(await keep(runId, 'legacy', 5), { retained: true })
  const critical = [
    { x: 0, y: 0, width: 2, height: 2, name: '<b>private-icon</b>', threshold: '49.99' },
    { x: 2, y: 2, width: 2, height: 2, name: 'Badge', threshold: '0' },
  ]
  const local = [{ changed: 1, total: 2 }, { changed: 0, total: 4 }]
  const edit = (revision, rules) => handle({
    command: 'baseline-regions', id: baseline.id, revision, regions, critical: rules,
  })
  const { baseline: edited } = await edit(baseline.revision, critical)
  const fields = { revision: edited.revision, threshold: '8.34', local }
  for (const extra of [
    { critical }, { local: undefined }, { local: [local[0]] }, { local: local.toReversed() },
    { local: [{ ...local[0], total: 4 }, local[1]] }, { local: [{ ...local[0], changed: 2 }, local[1]] },
    { local: [local[0], { ...local[1], name: 'forged' }] },
  ]) assert.deepEqual(await keep(runId, 'invalid', 5, { ...fields, ...extra }), invalid)
  assert.deepEqual(await keep(runId, 'checked', 5, fields), { retained: true })
  const { baseline: hidden } = await edit(edited.revision, [{ ...critical[0], width: 1 }])
  assert.deepEqual(await keep(runId, 'stale', 5, fields), invalid)
  assert.deepEqual(await keep(runId, 'hidden', 5, {
    revision: hidden.revision, local: [{ changed: 0, total: 0 }],
  }), invalid)
  const rows = await simulate(directory).list()
  assert.equal(rows.length, 2)
  const row = rows.find(item => item.version === 'checked')
  assert.equal(row.replaced, true)
  assert.deepEqual(row.critical, critical)
  assert.deepEqual(row.local, local)
  const { visualPreview: plain } = await preview([choice(row.id)])
  assert.match(plain.html, /49\.99%/)
  assert.match(plain.html, /50%/)
  assert.doesNotMatch(plain.html, /private-icon|Badge|<svg/)
  const { visualPreview: named } = await preview([choice(row.id, false, true)])
  assert.match(named.html, /&lt;b&gt;private-icon&lt;\/b&gt;/)
  assert.doesNotMatch(named.html, /<svg/)
  const { visualPreview: mapped } = await preview([choice(row.id, true)])
  assert.match(mapped.html, /<svg/)
  assert.doesNotMatch(mapped.html, /private-icon|Badge/)
})

test('tolerance and both sets of counts survive restart without changing an earlier exact verdict', async t => {
  const { capture, handle, directory, keep, baseline } = await setup(t)
  const critical = [{ x: 0, y: 0, width: 2, height: 2, name: 'Icon', threshold: '49' }]
  const { baseline: { revision } } = await handle({
    command: 'baseline-regions', id: baseline.id, revision: baseline.revision, regions, critical,
  })
  // The red channel at (1, 1) changes by 255. The ignored column leaves two local pixels.
  const { runId } = await capture(5)
  const exact = { revision, local: [{ changed: 1, total: 2 }] }
  assert.deepEqual(await keep(runId, 'legacy', 5, exact), { retained: true })
  const tolerance = { red: 255, green: 17, blue: 23 }
  const local = [{ rawChanged: 1, changed: 0, total: 2 }]
  assert.deepEqual(await keep(runId, 'filtered', -1, {
    revision, tolerance, rawChanged: 1, changed: 0, local,
  }), { retained: true })
  const restarted = simulate(directory)
  const rows = await restarted.list()
  assert.equal(rows.length, 2)
  const legacy = rows.find(row => row.version === 'legacy')
  const filtered = rows.find(row => row.version === 'filtered')
  assert.equal(legacy.changed, 1)
  assert.deepEqual(legacy.local, exact.local)
  assert.deepEqual(filtered.tolerance, tolerance)
  assert.deepEqual(filtered.local, local)
  assert.equal(filtered.rawChanged, 1)
  assert.equal(filtered.changed, 0)
  assert.ok(filtered.cells.every(count => count === 0))
  const { visualPreview: before } = await restarted.preview([choice(legacy.id)])
  assert.match(before.html, /Visual check failed|视觉检查未通过/)
  const { visualPreview: after } = await restarted.preview([choice(filtered.id)])
  assert.match(after.html, /255\D+17\D+23/)
  assert.match(after.html, /8\.333333333%/)
  assert.match(after.html, /50%/)
  assert.match(after.html, /\b0%/)
  assert.match(after.html, /full image and all required regions passed|全图和所有关键区域均通过/)
})

test('retention rejects incomplete RGB settings and inconsistent raw, filtered or regional counts', async t => {
  const { capture, handle, keep, list, baseline } = await setup(t)
  const { runId } = await capture(5)
  const tolerance = { red: 1, green: 0, blue: 0 }
  for (const extra of [
    { tolerance }, { rawChanged: 1 }, { tolerance: null, rawChanged: 1 }, { tolerance: { red: 1 }, rawChanged: 1 },
    ...[0, 1.5, 13, '1'].map(rawChanged => ({ tolerance, rawChanged })),
    ...[{ red: -1 }, { green: 256 }, { blue: 0.5 }, { red: '1' }, { alpha: 1 }]
      .map(overrides => ({ tolerance: { ...tolerance, ...overrides }, rawChanged: 1 })),
    { tolerance: { ...tolerance, red: 0 }, rawChanged: 2 },
  ]) assert.deepEqual(await keep(runId, 'invalid', 5, extra), invalid)
  const { baseline: { revision } } = await handle({
    command: 'baseline-regions', id: baseline.id, revision: baseline.revision, regions,
    critical: [{ x: 0, y: 0, width: 2, height: 2, name: 'Icon', threshold: '0' }],
  })
  const counts = { changed: 1, total: 2 }
  const fields = { revision, tolerance, rawChanged: 1 }
  for (const item of [
    counts, { ...counts, rawChanged: 0 }, { ...counts, rawChanged: 2 },
    { ...counts, changed: 0, rawChanged: 1 }, // No pixel was filtered globally.
  ]) {
    assert.deepEqual(await keep(runId, 'invalid', 5, { ...fields, local: [item] }), invalid)
  }
  assert.deepEqual(await keep(runId, 'invalid', 5, { revision, local: [{ ...counts, rawChanged: 1 }] }), invalid)
  assert.deepEqual(await list(), [])
})

test('retention rejects stale captures, incompatible frames, changed mappings and injected data', async t => {
  const { first, capture, keep, display, handle, list } = await setup(t)
  const { runId } = await capture(5)
  for (const extra of [
    { frame: 1 }, { frame: 2 }, { frame: -1 }, { frame: 0.5 }, { runId: runId - 1 }, { id: '../other' },
    { revision: first.revision }, { version: '<script>' }, { version: 'private/path' }, { threshold: '101' },
    { total: 16 }, { changed: 2 }, { cells: [1] }, { cells: null }, { cells: [2, ...Array(15).fill(0)] },
    { local: [{ changed: 1, total: 2 }] },
    { cells: [1, ...Array(15).fill(0)] }, // This pixel belongs to the ignored column.
    { script: scriptVersion(script) }, { note: 'forged' }, { regions: [] }, { png: [1] }, { device: keys[0] },
  ]) assert.deepEqual(await keep(runId, '1.0.1', 5, extra), invalid)
  const changed = { apps: { check: { ...apps, harmony: 'org.private.changed' } } }
  assert.deepEqual(await keep((await capture(5, 2, changed)).runId, '1.0.2', 5), invalid)
  assert.deepEqual(await keep((await capture(5, 1)).runId, '1.0.3', 5), invalid)
  display.rotation = 180
  assert.deepEqual(await keep((await capture(5)).runId, '1.0.4', 5), invalid)
  display.rotation = 0
  const latest = await capture(5)
  const pending = keep(latest.runId, '1.0.5', 5)
  await handle({ command: 'checkpoint-discard', runId: latest.runId })
  assert.deepEqual(await pending, invalid)
  assert.deepEqual(await list(), [])
})

async function pair(t) {
  const desk = await setup(t)
  const { capture, keep, list } = desk
  await keep((await capture(5)).runId, '1.1.0', 5, { threshold: '8.34' })
  await keep((await capture(6)).runId, '1.2.0', 6, { cells: undefined })
  const [summary, mapped] = await list()
  assert.ok(!summary.cells && mapped.cells)
  return { ...desk, mapped, summary }
}

test('preview shares only selected fields, escapes notes and locates changes offline without a screenshot', async t => {
  const { mapped, summary, preview, root, baseline } = await pair(t)
  assert.deepEqual(await preview([choice(summary.id, true)]), invalid)
  const { visualPreview: plain } = await preview([choice(summary.id)])
  assert.match(plain.html, /1\.2\.0/)
  assert.doesNotMatch(plain.html, /1\.1\.0|private-note|PrivateMock|<svg|<figure/i)
  assert.match(plain.html, /8\.33%/)
  assert.match(plain.html, /Visual check failed|视觉检查未通过/)
  const { visualPreview: report } = await preview([choice(mapped.id, true), choice(summary.id, false, true)])
  const sections = [...report.html.matchAll(/<section>(.*?)<\/section>/gs)].map(match => match[1])
  assert.equal(sections.length, 2)
  assert.match(sections[0], /1\.1\.0/)
  assert.match(sections[0], /8\.34%/)
  assert.match(sections[0], /Visual check passed|视觉检查通过/)
  assert.match(sections[0], /viewBox="0 0 4 4"/)
  assert.match(sections[0], /d="M1 1h1v1h-1Z"/)
  assert.doesNotMatch(sections[0], /private-note|PrivateMock/)
  assert.match(sections[1], /&lt;script&gt;alert\(&quot;private-note&quot;\)&lt;\/script&gt; &amp;/)
  assert.doesNotMatch(sections[1], /<svg|<figure/)
  for (const { html } of [plain, report]) {
    assert.match(html, /Content-Security-Policy.*default-src 'none'/)
    assert.match(html, /Android · 4 × 4 · 0°/)
    assert.match(html, /Step 2|第 2 步/)
    assert.ok(html.includes(mapped.script.slice(0, 12)) && html.includes(mapped.revision.slice(0, 12)))
    assert.doesNotMatch(html, /<(img|script|iframe|object|link|embed)\b|\b(src|href)\s*=|@import|url\(|data:image/i)
    for (const secret of [...keys, ...Object.values(apps), root, 'privateInput', 'private-value-', mapped.script,
      mapped.revision, mapped.id, mapped.baselineId, Buffer.from(baseline.png).toString('base64')])
      assert.ok(!html.includes(secret))
  }
})

test('invalid choices and forged report requests cannot expose unselected material', async t => {
  const { handle, preview, mapped } = await pair(t)
  const item = choice(mapped.id)
  for (const choices of [
    null, [], Array(1), [null], [item, item], [choice('../other')], [{ id: mapped.id }],
    [{ ...item, map: 1 }], [{ ...item, note: 'false' }], [{ ...item, png: [1] }],
  ]) assert.deepEqual(await preview(choices), invalid)
  assert.deepEqual(await handle({ command: 'visual-list', path: '../other' }), invalid)
  assert.deepEqual(await handle({ command: 'visual-delete', id: '../other' }), invalid)
  const { visualPreview: { token } } = await preview([item])
  let calls = 0
  const save = async () => { calls++; return true }
  for (const fields of [{ token: 'other' }, { html: '<h1>other</h1>' }, { file: 'other.html' }])
    assert.deepEqual(await handle({ command: 'save-visual-report', token, ...fields }, save), invalid)
  await preview([choice(mapped.id, true)])
  assert.deepEqual(await handle({ command: 'save-visual-report', token }, save), invalid)
  assert.equal(calls, 0)
})

test('save uses exact preview bytes, respects cancellation and rechecks deletion after the file picker', async t => {
  const { root, mapped, preview, handle } = await pair(t)
  const filePath = path.join(root, 'offline.html')
  const { html, token } = (await preview([choice(mapped.id, true, true)])).visualPreview
  const request = { command: 'save-visual-report', token }
  let canceled = true
  let onDialog
  // Retain the real save/atomic write code and replace only the native dialog.
  const quality = load('src/main/lib/qualityExports.ts')
  const exportsList = () => quality.getQualityExports({ signal: new AbortController().signal })
  const { saveWorkflowReport } = load('src/main/automation/saveWorkflowReport.ts', {
    '../lib/qualityExports': quality,
    electron: {
      BrowserWindow: { fromWebContents: () => ({ isDestroyed: () => false }) },
      dialog: { async showSaveDialog() { await onDialog?.(); return { canceled, filePath } } },
    },
  })
  const save = (text, check) => saveWorkflowReport({}, text, check, 'visual')
  assert.deepEqual(await handle(request, save), { exportStatus: 'cancelled' })
  assert.deepEqual(await exportsList(), [])
  assert.deepEqual(await fs.readdir(root), ['baselines'])
  canceled = false
  assert.deepEqual(await handle(request, save), { exportStatus: 'saved' })
  const [{ at }] = await exportsList()
  assert.deepEqual(await exportsList(), [{ source: 'visual', at, available: true }])
  assert.deepEqual(await fs.readFile(filePath), Buffer.from(html))
  await fs.unlink(filePath)
  onDialog = () => handle({ command: 'visual-delete', id: mapped.id })
  assert.deepEqual(await handle(request, save), { exportStatus: 'failed' })
  assert.deepEqual(await exportsList(), [{ source: 'visual', at, available: false }])
  assert.deepEqual(await handle(request, save), invalid)
  assert.deepEqual(await fs.readdir(root), ['baselines'])
})
