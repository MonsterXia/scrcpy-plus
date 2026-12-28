// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const load = require('./helpers/load-automation.cjs')
const fixture = require('./helpers/workflow-fixture.cjs')
const Store = load('src/main/lib/JsonFileStore.ts', { 'fs-extra': require('fs-extra') }).default
const { historyView } = load('src/common/automation/workflowHistory.ts')

const keys = ['android:private1', 'android:private2']
const top = { action: 'assert_app', name: 'org.private' }
const steps = [top, { action: 'type', variable: 'privateInput' }]
const variables = { privateInput: 'do not persist' }
const history = { command: 'history' }
const enable = { command: 'set-history-limit', limit: 20 }
const clear = { command: 'clear-history' }

function profile(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plus-history-'))
  t.after(() => fs.rmSync(dir, { force: true, recursive: true }))
  return path.join(dir, 'history.json')
}

test('local history is opt-in, retains distinct retries across restarts and omits private data', async t => {
  const file = profile(t)
  let fixed = false
  const sent = []
  const simulate = async (op, key, params) => {
    if (op === 'apps.top') return { name: fixed || key === keys[0] ? top.name : 'org.other' }
    if (op === 'layout.dump') return {
      artifact: { mimeType: 'application/xml', width: 16, height: 24 },
      bytes: Buffer.from('<hierarchy><node text="private" bounds="[0,0][16,24]"/></hierarchy>'),
    }
    if (op === 'screen.capture') return {
      frame: { sessionId: key, frameId: 'private', width: 16, height: 24, stale: false },
      bytes: Buffer.from('private'),
    }
    if (op === 'input.text') {
      sent.push(params.text)
      return { observationToken: 'typed' }
    }
  }
  const open = () => fixture(keys, simulate, undefined, new Store(file))
  const { run, handle } = open()
  assert.deepEqual((await handle(history)).history, { limit: 0, entries: [] })
  await run([top])
  assert.equal(fs.existsSync(file), false)
  assert.equal((await handle(enable)).history.limit, 20)
  const first = await run([top])
  assert.equal(first.runInfo.eligible.length, 1)
  fixed = true
  await run([top], { retryOf: first.runInfo.id, devices: [keys[1]] })
  await run([{ name: top.name, action: top.action }])
  await run([{ ...top, name: 'org.other' }])
  fixed = false
  await run(steps, { variables })
  await run([{ action: 'pause', ms: 1 }])
  const other = open()
  const { history: saved, currentVersion } = await other.handle({ ...history, script: { version: 1, steps: [top] } })
  assert.equal(saved.limit, 20)
  const [original, retry, same, changed, type, unchecked] = saved.entries
  assert.equal(saved.entries.length, 6)
  assert.equal(original.verified, 1)
  assert.equal(original.failed, 1)
  assert.deepEqual(original.failures, [1])
  assert.equal(retry.verified, 1)
  assert.equal(retry.retryOf, original.id)
  assert.notEqual(retry.id, original.id)
  assert.equal(same.version, original.version)
  assert.equal(currentVersion, same.version)
  assert.notEqual(changed.version, original.version)
  assert.equal(type.skipped, 1)
  assert.equal(type.verified, 1)
  assert.deepEqual(sent, [variables.privateInput])
  assert.equal(unchecked.executed, 2)
  assert.equal(unchecked.verified, 0)
  const all = historyView(saved, '', 0, 'all')
  assert.deepEqual(all.total, { verified: 5, executed: 2, failed: 4, cancelled: 0, unrun: 0 })
  assert.equal(all.assessed, 9)
  assert.equal(all.rate, 55.6)
  assert.equal(all.skipped, 1)
  assert.equal(all.peak, Math.max(...saved.entries.map(e => e.elapsedMs)))
  assert.deepEqual(historyView(saved, currentVersion, 0, 'initial').rows, [same, original])
  assert.deepEqual(historyView(saved, '', 0, 'retry').rows, [retry])
  assert.equal(historyView(saved, unchecked.version, 0, 'all').rate, undefined)
  assert.deepEqual(historyView(saved, '', unchecked.startedAt + 1, 'all').rows, [])
  assert.doesNotMatch(fs.readFileSync(file, 'utf8'), /private|do not persist|android|org\.other|input|device|text|screenshot|logs|messages/i)

  const more = await other.run([top])
  await other.run([top], { retryOf: more.runInfo.id, devices: [keys[1]] })
  const last = (await other.handle(history)).history.entries
  assert.equal(last.at(-1).retryOf, last.at(-2).id)
  assert.ok(last.at(-2).id > unchecked.id)
  await other.handle({ ...enable, limit: 0 })
  await other.run([top])
  assert.deepEqual((await open().handle(history)).history.entries, last)
  assert.deepEqual((await other.handle(clear)).history.entries, [])
  assert.deepEqual((await open().handle(history)).history, { limit: 0, entries: [] })
})

test('opt-in history links failed and verified reproductions by the validated issue ID alone', async t => {
  const file = profile(t)
  const issueId = 'd74ecb34-f205-4389-bd64-385dc97eb170'
  const reproduction = { issueId, platform: 'android', total: 2, indices: [1, 2], uncertain: false }
  const script = { version: 1, steps: [top, top], reproduction }
  const run = { command: 'run', devices: [keys[0]], script, parallelism: 1, variables: {} }
  let fixed = false
  const open = (filename = file) => fixture([keys[0]], async op => {
    if (op === 'apps.top') return { name: fixed ? top.name : 'org.other' }
  }, undefined, new Store(filename))
  const flow = open()
  await flow.handle(run)
  assert.equal(fs.existsSync(file), false)
  await flow.handle(enable)
  const first = await flow.handle(run)
  assert.equal(first.runInfo.issueId, issueId)
  fixed = true
  await flow.handle({ ...run, retryOf: first.runInfo.id })
  await flow.run(script.steps)
  const [failed, passed, unrelated] = (await open().handle(history)).history.entries
  assert.equal(failed.failed, 1)
  assert.equal(passed.verified, 1)
  assert.equal(passed.retryOf, failed.id)
  assert.equal(failed.issueId, issueId)
  assert.equal(passed.issueId, issueId)
  assert.equal(Object.hasOwn(unrelated, 'issueId'), false)
  const another = open(profile(t))
  await another.handle(enable)
  await another.handle(run)
  const [separate] = (await another.handle(history)).history.entries
  assert.equal(separate.issueId, failed.issueId)
  assert.equal(separate.verified, 1)
  assert.equal(separate.retryOf, undefined)
  const raw = fs.readFileSync(file, 'utf8')
  assert.doesNotMatch(raw, /private|android|reproduction|indices|uncertain|assert_app|device/i)
  const data = JSON.parse(raw)
  data.history.entries[0].issueId = issueId.replace('-4389-', '-1389-')
  fs.writeFileSync(file, JSON.stringify(data))
  assert.deepEqual(await open().handle(history), { error: 'INVALID_ARGUMENT' })
})

test('cancellation distinguishes the active device from work still in the queue', async t => {
  let signalStarted
  const started = new Promise(resolve => { signalStarted = resolve })
  const flow = fixture(keys, async (op, _, params, context) => {
    if (op === 'apps.top') {
      signalStarted()
      await new Promise(resolve => context.signal.addEventListener('abort', resolve, { once: true }))
      return { name: top.name }
    }
  }, undefined, new Store(profile(t)))
  await flow.handle(enable)
  const running = flow.run([top, top], { parallelism: 1 })
  await started
  assert.equal((await flow.handle(clear)).error, 'BUSY')
  assert.equal((await flow.handle({ ...enable, limit: 0 })).error, 'BUSY')
  await flow.cancel()
  await running
  const [row] = (await flow.handle(history)).history.entries
  assert.equal(row.cancelled, 1)
  assert.equal(row.unrun, 1)
  assert.equal(row.skipped, 3)
  assert.equal(row.failed, 0)
  assert.deepEqual(row.failures, [])
  assert.equal(historyView({ entries: [row] }, '', 0, 'all').rate, undefined)
})

test('the main process owns all summaries, retention, and missing retry sources', async t => {
  const file = profile(t)
  const { run, handle } = fixture([keys[0]], async op => {
    if (op === 'apps.top') return { name: 'org.other' }
  }, undefined, new Store(file))
  for (const request of [
    { ...history, entries: [] }, { ...history, script: {} }, { ...enable, limit: -1 },
    { ...enable, limit: '20' }, { ...enable, limit: 1000 }, { ...clear, value: true },
  ]) assert.equal((await handle(request)).error, 'INVALID_ARGUMENT')
  const before = await run([top])
  await handle({ ...enable, limit: 50 })
  await run([top], { retryOf: before.runInfo.id })
  assert.equal((await handle(history)).history.entries[0].retryOf, null)
  for (let i = 0; i < 20; i++) await run([top])
  const reduced = (await handle(enable)).history
  assert.equal(reduced.entries.length, 20)
  assert.equal(reduced.entries[0].id, 2)
  const recent = await run([top])
  assert.equal((await handle(history)).history.entries[0].id, 3)
  await handle(clear)
  await run([top], { retryOf: recent.runInfo.id })
  const rows = (await handle(history)).history.entries
  assert.equal(rows.length, 1)
  assert.equal(rows[0].retryOf, null)
})

test('unreadable or failed history never changes execution, retry eligibility or the live report', async () => {
  const broken = {
    getForUpdate: () => ({ limit: 20, entries: [] }),
    set() { throw Error('private path') },
  }
  const { run, handle } = fixture([keys[0]], async op => {
    if (op === 'apps.top') return { name: 'org.other' }
  }, undefined, broken)
  const result = await run([top])
  assert.equal(result.historyFailed, true)
  assert.equal(result.report.results[0].steps[0].code, 'ASSERTION_FAILED')
  assert.equal(result.runInfo.eligible.length, 1)
  assert.ok((await handle({ command: 'preview-report', runId: result.runInfo.id })).preview)
  assert.deepEqual(await handle(clear), { error: 'INTERNAL' })
  broken.getForUpdate = () => ({ limit: 20, entries: [{ version: 'private' }] })
  assert.ok((await handle(history)).error)
  assert.equal((await run([top])).historyFailed, true)
})
