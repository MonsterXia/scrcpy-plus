// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const load = require('./helpers/load-automation.cjs')
const { parseDraft } = load('src/common/automation/workflowDraft.ts')
const { isAssertion } = load('src/common/automation/workflowVerdict.ts')
const { workflowRequirements } = load('src/common/automation/workflowProject.ts')
const { automationTools } = load('src/mcp/workflowTools.ts')
const { selectScripts, writeProject, readProject } = load('src/main/automation/projectFiles.ts')
const { runCli } = load('src/cli/index.ts', { '../automation/phoneClient': { phoneClient: assert.fail } })

const wait = { action: 'wait_clickable', control: 'save' }
const script = {
  version: 1,
  project: { apps: {}, controls: { save: { ios: { label: 'Done' }, android: { resourceId: 'org.demo:id/save' } } } },
  steps: [{ ...wait, platform: 'ios' }, { ...wait, platform: 'android', timeoutMs: 60000 }],
}

test('view access permits a mapped wait in scripts and drafts, without granting input or verifying an assertion', () => {
  assert.equal(isAssertion(wait), false)
  assert.deepEqual(workflowRequirements(script, 'fixture', 'ios', true), [
    { device: 'fixture', reason: 'missing-assertion' },
  ])
  assert.deepEqual(parseDraft(script, ['view']), script)
  assert.throws(() => parseDraft(script, ['input']), { code: 'UNAUTHORIZED' })
  const tap = { action: 'tap', control: wait.control }
  assert.throws(() => parseDraft({ ...script, steps: [wait, tap] }, ['view']), { code: 'UNAUTHORIZED' })
  const tools = automationTools({ allow: ['view'], platforms: ['android', 'harmony', 'ios'] })
  const rule = schema => schema.oneOf.find(r => r.properties.action.enum.includes(wait.action))
  assert.equal(rule(tools.phone_parallel.parameters.step), undefined)
  for (const steps of [
    tools.phone_test.parameters.steps, tools.phone_replay.parameters.recording.properties.steps,
    tools.phone_draft.parameters.script.properties.steps,
  ]) {
    const { required, properties, additionalProperties } = rule(steps.items)
    assert.deepEqual(required, ['action', 'control'])
    assert.equal(additionalProperties, false)
    assert.deepEqual(properties.timeoutMs, { type: 'integer', minimum: 1, maximum: 60000 })
  }
})

test('offline CLI validation accepts a bounded mapped wait and rejects ambiguous or invalid fields', async () => {
  async function validate(step) {
    let output = ''
    const code = await runCli(['workflow', 'validate', '--file', '-', '--json'], {
      signal: new AbortController().signal, stdin: [JSON.stringify({ ...script, steps: [step] })],
      stdout: text => { output += text }, stderr: assert.fail,
    })
    return [code, JSON.parse(output).ok]
  }
  for (const step of [...script.steps, { ...wait, timeoutMs: 1 }])
    assert.deepEqual(await validate(step), [0, true])
  for (const extra of [
    { control: undefined }, { control: 'constructor' }, { label: 'Done' }, { x: 0, y: 0 },
    { timeoutMs: 0 }, { timeoutMs: 60001 }, { timeoutMs: 1.5 }, { timeoutMs: '50' },
  ]) assert.deepEqual(await validate({ ...wait, ...extra }), [2, false])
})

test('portable project import restores wait aliases, platforms and timeouts and revalidates edited files', async t => {
  const parent = await fs.mkdtemp(path.join(os.tmpdir(), 'plus-clickable-'))
  t.after(() => fs.rm(parent, { recursive: true, force: true }))
  const name = 'Save'
  const snapshot = selectScripts([{ name, script }], '', [{ name, mappings: true }])
  await writeProject(parent, snapshot, () => {})
  const directory = path.join(parent, 'scrcpy-plus-project')
  const manifest = path.join(directory, 'project.json')
  const { entries } = await readProject(manifest)
  assert.deepEqual(entries[0].script, script)
  const edited = { version: 1, steps: [{ ...wait, timeoutMs: -1 }] }
  await fs.writeFile(path.join(directory, entries[0].file), JSON.stringify(edited))
  await assert.rejects(readProject(manifest), { code: 'INVALID_ARGUMENT' })
})
