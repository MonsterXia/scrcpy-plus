// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const load = require('./helpers/load-automation.cjs')
const { parseProject, projectSchema } = load('src/common/automation/workflowProject.ts')
const { parseWorkflow } = load('src/common/automation/workflow.ts')
const { workflowLibrary, importScripts } = load('src/main/automation/workflowLibrary.ts')
const { readProject, selectScripts, writeProject } = load('src/main/automation/projectFiles.ts')
const { automationTools, PhoneAutomation } = load('src/mcp/workflowTools.ts')
const { WorkflowDrafts } = load('src/main/automation/workflowDraft.ts')
const { runCli } = load('src/cli/index.ts', { '../automation/phoneClient': { phoneClient: assert.fail } })

const mappings = {
  apps: { store: { android: 'org.demo.shop', ios: 'org.demo.store' } },
  controls: {
    title: { android: { label: 'Order' } },
    pay: { ios: { label: 'Pay' }, android: { resourceId: 'org.demo.shop:id/pay' } },
    cancel: { harmony: { role: 'Button', label: 'Cancel' } },
  },
}
const rule = { platforms: ['android', 'harmony', 'ios'], exceptions: ['ios'] }
const page = { app: 'store', anchor: 'title', controls: { pay: rule, cancel: { platforms: ['harmony'] } } }
const project = { ...mappings, entries: { checkout: page } }
const script = { version: 1, project, steps: [{ action: 'observe' }] }
const invalid = { code: 'INVALID_ARGUMENT' }

test('optional entry pages copy independent platform lists without requiring complete device mappings', () => {
  for (const legacy of [{ apps: {} }, mappings]) assert.deepEqual(parseProject(legacy), legacy)
  const source = structuredClone(script)
  const parsed = parseWorkflow(source, ['view'])
  source.project.entries.checkout.controls.pay.platforms.pop()
  source.project.entries.checkout.controls.pay.exceptions.push('android')
  delete source.project.entries.checkout.controls.cancel
  assert.deepEqual(parsed, script)
})

test('page, app, anchor and control aliases must resolve locally and rules have a closed set of fields', () => {
  const reject = entries => assert.throws(() => parseProject({ ...mappings, entries }), invalid)
  for (const value of [
    undefined, null, [], {}, { '': page }, { constructor: page }, { ['__proto__']: page }, { 'bad key': page },
    { checkout: null }, { checkout: { ...page, extra: true } }, { checkout: { ...page, app: 'toString' } },
    { checkout: { ...page, anchor: 'missing' } }, { checkout: { ...page, controls: {} } },
    { checkout: { ...page, controls: { title: rule } } }, { checkout: { ...page, controls: { missing: rule } } },
    { checkout: { ...page, controls: { hasOwnProperty: rule } } },
  ]) reject(value)
  assert.throws(() => parseProject({ apps: mappings.apps, entries: project.entries }), invalid)
  const inherited = Object.create({ apps: mappings.apps })
  assert.throws(() => parseProject(Object.assign(inherited, { controls: mappings.controls, entries: project.entries })), invalid)
  for (const value of [
    null, [], {}, { exceptions: ['ios'] }, { ...rule, note: 'private' },
    { platforms: 'ios' }, { platforms: [] }, { platforms: [undefined] }, { platforms: Array(1) },
    { platforms: ['other'] }, { platforms: ['ios', 'ios'] },
    { ...rule, exceptions: undefined }, { ...rule, exceptions: [] }, { ...rule, exceptions: ['android', 'android'] },
    { platforms: ['android'], exceptions: ['ios'] },
  ]) reject({ checkout: { ...page, controls: { pay: value } } })
})

test('entry page and control limits permit exactly 30 each', () => {
  const keys = Array.from({ length: 30 }, (_, i) => 'entry' + i)
  const controls = Object.fromEntries(keys.map(k => [k, mappings.controls.pay]))
  const full = { ...page, controls: Object.fromEntries(keys.map(k => [k, rule])) }
  const value = {
    apps: mappings.apps, controls: { ...mappings.controls, ...controls },
    entries: Object.fromEntries(keys.map(k => [k, full])),
  }
  assert.deepEqual(parseProject(value), value)
  assert.throws(() => parseProject({ ...value, entries: { ...value.entries, extra: page } }), invalid)
  full.controls.cancel = rule
  assert.throws(() => parseProject(value), invalid)
})

function library() {
  const store = new Map()
  return { store, edit: request => workflowLibrary(store, request), list: () => workflowLibrary(store, { command: 'list' }).saved }
}

test('save, edit and reload entry pages without corrupting a saved script on invalid replacement', () => {
  const f = library()
  const save = { command: 'save', name: 'Order', script }
  f.edit(save)
  const updated = structuredClone(script)
  delete updated.project.entries.checkout.controls.pay.exceptions
  f.edit({ ...save, script: updated, replace: true })
  f.edit({ command: 'edit-script', name: 'Order', folder: '', newName: 'Payment', destination: '' })
  const broken = structuredClone(updated)
  delete broken.project.controls.title
  assert.throws(() => f.edit({ ...save, name: 'Payment', script: broken, replace: true }), invalid)
  assert.deepEqual(f.list(), [{ name: 'Payment', script: updated }])
})

test('sharing only includes entries with selected mappings and refuses sensitive or edited invalid projects', async t => {
  const parent = await fs.mkdtemp(path.join(os.tmpdir(), 'plus-entries-'))
  t.after(() => fs.rm(parent, { recursive: true, force: true }))
  const name = 'Order'
  const preview = (mappings, source = script) => selectScripts([{ name, script: source }], '', [{ name, mappings }])
  assert.doesNotMatch(JSON.stringify(preview(false)), /checkout|entries|org\.demo/)
  const snapshot = preview(true)
  assert.doesNotMatch(snapshot.scripts[0].text, /checkout|entries|org\.demo/)
  await writeProject(parent, snapshot, () => {})
  const manifest = path.join(parent, 'scrcpy-plus-project', 'project.json')
  const { entries } = await readProject(manifest)
  const f = library()
  importScripts(f.store, '', [name], entries)
  assert.deepEqual(f.list(), [{ name, script }])
  const edited = JSON.parse(snapshot.manifest)
  edited.scripts[0].project.entries.checkout.controls.pay.exceptions = ['private-value']
  await fs.writeFile(manifest, JSON.stringify(edited))
  await assert.rejects(readProject(manifest), invalid)
  const sensitive = structuredClone(script)
  sensitive.project.controls.title.android.label = 'android:private-device'
  assert.throws(() => preview(true, sensitive), invalid)
  assert.doesNotMatch(JSON.stringify(preview(false, sensitive)), /private-device/)
})

const malformed = { ...script, project: { ...project, entries: { checkout: { ...page, anchor: 'privateBadAlias' } } } }

test('CLI validation checks entry references offline without echoing the supplied values', async () => {
  for (const [value, expected] of [[script, 0], [malformed, 2]]) {
    let output = ''
    const code = await runCli(['workflow', 'validate', '--file', '-', '--json'], {
      signal: new AbortController().signal, stdin: [JSON.stringify(value)],
      stdout: s => { output += s }, stderr: assert.fail,
    })
    assert.equal(code, expected)
    assert.equal(JSON.parse(output).ok, expected === 0)
    assert.doesNotMatch(output, /privateBadAlias|checkout|org\.demo/)
  }
})

test('MCP advertises entry rules, preserves them in a view-only draft and rejects bad references before delivery', async t => {
  const policy = { mode: 'automation', allow: ['view'], platforms: ['android', 'harmony', 'ios'] }
  const tools = automationTools(policy)
  for (const schema of [
    tools.phone_test.parameters.project, tools.phone_replay.parameters.recording.properties.project,
    tools.phone_draft.parameters.script.properties.project,
  ]) assert.deepEqual(schema, projectSchema)
  const pages = projectSchema.properties.entries
  const controls = pages.additionalProperties.properties.controls
  assert.deepEqual([pages.minProperties, pages.maxProperties, controls.minProperties, controls.maxProperties], [1, 30, 1, 30])
  const fields = controls.additionalProperties.properties
  for (const list of [fields.platforms, fields.exceptions]) {
    assert.equal(list.uniqueItems, true)
    assert.deepEqual(list.items.enum, policy.platforms)
  }

  const drafts = new WorkflowDrafts(() => policy.allow)
  const calls = []
  const mcp = new PhoneAutomation(async (op, params, context) => {
    calls.push(op)
    return drafts.submit(params, context.clientId)
  }, policy, assert.fail, assert.fail)
  t.after(() => { mcp.close(); drafts.clear() })
  const run = (tool, params) => mcp.run(tool, params, 5000, new AbortController().signal)
  const devices = ['android:fixture']
  await assert.rejects(run('phone_test', { devices, project: malformed.project, steps: script.steps }), invalid)
  await assert.rejects(run('phone_replay', { devices, recording: malformed }), invalid)
  await assert.rejects(run('phone_draft', { script: malformed }), invalid)
  assert.deepEqual(calls, [])
  const { id } = await run('phone_draft', { script })
  assert.deepEqual(calls, ['workflow.draft'])
  assert.deepEqual(drafts.get(id).script, script)
})
