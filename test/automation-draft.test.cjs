// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const load = require('./helpers/load-automation.cjs')
const { inspectDraft, maxDraftLength } = load('src/common/automation/workflowDraft.ts')
const { DesktopWorkflow } = load('src/main/automation/desktopWorkflow.ts')
const view = ['view']
const all = ['view', 'input', 'launch']
const workflow = (...steps) => ({ version: 1, steps })
const read = workflow({ action: 'assert_text', text: 'Ready' })
const type = { action: 'type', variable: 'query' }
const launch = { action: 'open_app', name: 'Fixture' }
const args = (script = read) => ({ script: JSON.stringify(script), input: true, launch: true })

function setup(t) {
  const disk = new Map()
  const device = t.mock.fn(() => assert.fail('Drafts must not touch devices'))
  let access = all
  const draftAccess = t.mock.fn(() => access)
  const desktop = new DesktopWorkflow({
    draftAccess,
    historyStore: { getForUpdate: device, set: device },
    recorder: { refresh: device, finish() {} },
    ready: device,
    call: device,
    canRecord: device,
    store: {
      get: key => disk.get(key),
      set: (key, value) => disk.set(key, structuredClone(value)),
    },
  })
  t.after(() => {
    desktop.reset()
    assert.equal(device.mock.callCount(), 0)
  })
  return {
    desktop, disk, draftAccess,
    grant: next => { access = next },
    submit: (params = args(), session = 'first') => desktop.submitDraft(params, session),
    list: async () => (await desktop.handle({ command: 'drafts' })).drafts,
    reject: id => desktop.handle({ command: 'reject-draft', id }),
    save: (id, script = read, name = 'check') => desktop.handle({ command: 'save-draft', id, name, script }),
  }
}

test('offline review validates and saves the full test project without accessing a device', async t => {
  const { submit, list, save, disk, desktop } = setup(t)
  const script = require('../docs/scrcpy-plus/automation/sp-check-project.json')
  const invalid = { ...script, project: { apps: { check: { ios: 'private value' } } } }
  assert.deepEqual(inspectDraft(invalid, all).errors, ['project'])
  assert.throws(() => submit(args(invalid)), { code: 'INVALID_ARGUMENT', message: 'project' })
  assert.equal(inspectDraft(script, all).valid, true)
  const { id } = submit(args(script))
  assert.deepEqual((await list())[0].script, script)
  assert.deepEqual(await save(id, invalid), { error: 'INVALID_ARGUMENT' })
  assert.equal(disk.size, 0)
  const saved = [{ name: 'check', script }]
  assert.deepEqual(await save(id, script), { drafts: [], saved })
  assert.deepEqual(disk.get('scripts'), saved)
  const { folders } = await desktop.handle({ command: 'new-folder', name: 'Projects', parent: '' })
  const destination = folders[0].id
  await desktop.handle({ command: 'edit-script', name: 'check', folder: '', newName: 'SP Check', destination })
  const restored = await desktop.handle({ command: 'list' })
  assert.deepEqual(restored.saved, [{ name: 'SP Check', folder: destination, script }])
})

test('offline inspection reports every step, its side effects and distinct variable names', () => {
  const script = workflow(type, type, launch, ...read.steps)
  assert.deepEqual(inspectDraft(script, all), {
    valid: true,
    errors: [],
    variables: ['query'],
    steps: [
      { index: 1, action: 'type', access: 'input', parsed: type, errors: [] },
      { index: 2, action: 'type', access: 'input', parsed: type, errors: [] },
      { index: 3, action: 'open_app', access: 'launch', parsed: launch, errors: [] },
      { index: 4, action: 'assert_text', access: 'view', parsed: read.steps[0], errors: [] },
    ],
  })
  const invalid = inspectDraft({
    version: 2,
    devices: [],
    steps: [
      { action: 'tap' }, { ...type, variable: 'constructor' }, { action: 'shell' },
      { action: 'pause', ms: 0 }, { ...type, variable: '1name' }, launch,
    ],
  }, view)
  assert.equal(invalid.valid, false)
  assert.deepEqual(invalid.errors, ['version', 'fields'])
  assert.deepEqual(invalid.steps.map(step => step.errors), [
    ['invalid', 'permission'], ['variable', 'permission'], ['invalid'],
    ['invalid'], ['variable', 'permission'], ['permission'],
  ])
  assert.deepEqual(invalid.variables, [])
  assert.deepEqual(invalid.steps.filter(s => s.parsed).map(s => s.parsed), [launch])
  assert.deepEqual(inspectDraft(workflow(), view).errors, ['steps'])
  const tooMany = inspectDraft(workflow(...Array(101).fill(type)), all)
  assert.deepEqual(tooMany.errors, ['steps'])
  assert.equal(tooMany.steps.length, 100)
})

test('submission rejects invalid contents and both sources of denied access without queueing or disclosing data', async t => {
  const { submit, grant, list, disk } = setup(t)
  for (const params of [
    { ...args(), script: '{"private":' }, { ...args(), script: ' '.repeat(maxDraftLength + 1) },
    { ...args(), input: 'yes' }, { ...args(), clientId: 'other' }, args({ ...read, version: 2 }),
    args({ ...read, variables: { query: 'private' } }), args(workflow({ ...type, private: true })),
    args(workflow({ ...type, variable: 'constructor' })), args(workflow({ action: 'shell' })),
  ]) {
    assert.throws(() => submit(params), error => {
      assert.doesNotMatch(error.message, /private/i)
      return error.code === 'INVALID_ARGUMENT'
    })
  }
  assert.throws(() => submit({ ...args(workflow(type)), input: false }), { code: 'UNAUTHORIZED' })
  grant(view)
  assert.throws(() => submit(args(workflow(type, launch))), { code: 'UNAUTHORIZED', message: /Step 1.*Step 2/ })
  grant([])
  assert.throws(() => submit(), { code: 'UNAUTHORIZED' })
  assert.deepEqual(await list(), [])
  assert.equal(disk.size, 0)
})

test('counting pending drafts does not request review permissions or persist a script', async t => {
  const { desktop, submit, grant, draftAccess, disk, reject } = setup(t)
  const { id } = submit()
  grant([])
  draftAccess.mock.resetCalls()
  assert.equal(desktop.pendingDrafts, 1)
  assert.equal(desktop.pendingDrafts, 1)
  assert.equal(draftAccess.mock.callCount(), 0)
  assert.equal(disk.size, 0)
  assert.deepEqual(await reject(id), { drafts: [] })
})

test('one pending proposal per client, with desktop rejection isolated by unique ID and no implicit save', async t => {
  const { submit, list, reject, save, disk, desktop } = setup(t)
  assert.equal(desktop.pendingDrafts, 0)
  const first = submit()
  assert.deepEqual(first, { pending: true, id: first.id })
  assert.throws(() => submit(args(workflow(type))), { code: 'BUSY' })
  const second = submit(args(workflow(launch)), 'second')
  assert.equal(desktop.pendingDrafts, 2)
  const drafts = await list()
  assert.deepEqual(drafts.map(item => item.script), [read, workflow(launch)])
  assert.notEqual(first.id, second.id)
  assert.equal(Object.hasOwn(drafts[0], 'clientId'), false)
  assert.deepEqual(await reject(first.id), { drafts: [drafts[1]] })
  assert.equal(desktop.pendingDrafts, 1)
  const replacement = submit()
  assert.notEqual(replacement.id, first.id)
  assert.deepEqual(await save(first.id), { error: 'NOT_FOUND' })
  assert.deepEqual(await reject(first.id), { error: 'NOT_FOUND' })
  assert.deepEqual((await list()).map(item => item.id), [second.id, replacement.id])
  desktop.reset()
  assert.equal(desktop.pendingDrafts, 0)
  assert.deepEqual(await list(), [])
  assert.equal(disk.size, 0)
})

test('save rechecks current and original grants, validates edits, never overwrites or persists bindings', async t => {
  const { submit, list, save, grant, disk, desktop } = setup(t)
  const { id } = submit(args(workflow(type)))
  grant(view)
  assert.deepEqual((await list())[0].allow, view)
  assert.deepEqual(await save(id, workflow(type)), { error: 'UNAUTHORIZED' })
  assert.deepEqual(await save(id, { ...read, variables: {} }), { error: 'INVALID_ARGUMENT' })
  assert.equal(desktop.pendingDrafts, 1)
  assert.equal(disk.size, 0)
  const edited = workflow({ action: 'assert_text', text: 'Done' })
  const saved = [{ script: edited, name: 'check' }]
  assert.deepEqual(await save(id, edited), { drafts: [], saved })
  assert.equal(desktop.pendingDrafts, 0)
  assert.deepEqual(disk.get('scripts'), saved)
  const next = submit()
  grant(all)
  assert.deepEqual(await save(next.id, workflow(launch), 'other'), { error: 'UNAUTHORIZED' })
  assert.deepEqual(await save(next.id), { error: 'BUSY' })
  assert.deepEqual(await desktop.handle({
    command: 'save-draft', id: next.id, name: 'check', script: read, replace: true,
  }), { error: 'INVALID_ARGUMENT' })
  assert.deepEqual(disk.get('scripts'), saved)
  assert.equal((await list())[0].id, next.id)
  await save(next.id, read, 'other')
  assert.deepEqual(disk.get('scripts'), [...saved, { name: 'other', script: read }])
  assert.deepEqual(await list(), [])
})

test('reviewed drafts save to the library root without replacing a nested namesake or a folder', async t => {
  const { desktop, submit, save, list, disk } = setup(t)
  const { folders } = await desktop.handle({ command: 'new-folder', name: '归档', parent: '' })
  const nested = { name: 'check', script: workflow(type), folder: folders[0].id }
  await desktop.handle({ command: 'save', ...nested })
  const { id } = submit()
  assert.deepEqual(await save(id, read, '归档'), { error: 'BUSY' })
  assert.equal((await list())[0].id, id)
  const saved = [nested, { name: 'check', script: read }]
  assert.deepEqual(await save(id), { drafts: [], saved })
  assert.deepEqual(disk.get('scripts'), { version: 2, entries: saved, folders })
})

test('pending drafts are bounded and expire even if the timer has not fired yet', async t => {
  const { submit, list, save, disk, desktop } = setup(t)
  const now = Date.now()
  t.mock.method(Date, 'now', () => now)
  for (let i = 0; i < 8; i++) submit(args(), 'session-' + i)
  assert.throws(() => submit(), { code: 'BUSY' })
  const [draft] = await list()
  assert.equal(draft.expiresAt, now + 15 * 60 * 1000)
  Date.now.mock.mockImplementation(() => draft.expiresAt - 1)
  assert.equal(desktop.pendingDrafts, 8)
  Date.now.mock.mockImplementation(() => draft.expiresAt)
  assert.equal(desktop.pendingDrafts, 0)
  assert.deepEqual(await save(draft.id), { error: 'NOT_FOUND' })
  assert.deepEqual(await list(), [])
  assert.equal(submit(args(), 'session-0').pending, true)
  assert.equal(disk.size, 0)
})

test('recordings require review, respect collisions and leave no handoff metadata in the library', async t => {
  const { submit, list, save, reject, grant, disk } = setup(t)
  const recording = workflow({ action: 'tap', label: 'Next', role: 'Button' }, type)
  const offer = { ...args(recording), source: 'recording' }
  assert.throws(() => submit({ ...offer, recordingId: 'external' }), { code: 'INVALID_ARGUMENT' })
  assert.throws(() => submit({ ...offer, source: 'trusted' }), { code: 'INVALID_ARGUMENT' })
  grant(view)
  assert.throws(() => submit(offer), { code: 'UNAUTHORIZED' })
  grant(all)
  const pending = submit(offer)
  assert.equal((await list())[0].source, 'recording')
  assert.deepEqual(await reject(pending.id), { drafts: [] })
  assert.equal(disk.size, 0)
  await save(submit().id)
  const { id } = submit(offer)
  assert.deepEqual(await save(id, recording), { error: 'BUSY' })
  assert.equal((await list())[0].id, id)
  await save(id, recording, 'new name')
  assert.deepEqual(disk.get('scripts'), [
    { name: 'check', script: read },
    { name: 'new name', script: recording },
  ])
})
