// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const load = require('./helpers/load-automation.cjs')
const { parseDraft } = load('src/common/automation/workflowDraft.ts')
const { workflowRequirements } = load('src/common/automation/workflowProject.ts')
const { automationTools, PhoneAutomation } = load('src/mcp/workflowTools.ts')
const { selectScripts, writeProject, readProject } = load('src/main/automation/projectFiles.ts')
const { runCli } = load('src/cli/index.ts', { '../automation/phoneClient': { phoneClient: assert.fail } })

const action = 'wait_gone'
const control = { action, control: 'progress', platform: 'ios', timeoutMs: 60000 }
const text = { action, text: 'Loading', platform: 'android' }
const script = {
  version: 1,
  project: { apps: {}, controls: { progress: { ios: { role: 'ActivityIndicator' } } } },
  steps: [control, text],
}

test('both wait_gone targets require view permission and neither satisfies strict assertion coverage', () => {
  assert.deepEqual(parseDraft(script, ['view']), script)
  for (const step of script.steps) {
    assert.throws(() => parseDraft({ ...script, steps: [step] }, ['input']), { code: 'UNAUTHORIZED' })
    assert.deepEqual(workflowRequirements(script, 'fixture', step.platform, true), [
      { device: 'fixture', reason: 'missing-assertion' },
    ])
  }
})

test('MCP offers either target for scripts but only literal text for phone_parallel', async t => {
  const policy = { mode: 'automation', allow: ['view'], platforms: ['android', 'harmony', 'ios'] }
  const tools = automationTools(policy)
  function targets(schema) {
    const variants = schema.oneOf.filter(rule => rule.properties.action.enum.includes(action))
    return variants.map(({ properties, required, additionalProperties }) => {
      assert.equal(additionalProperties, false)
      assert.deepEqual(properties.timeoutMs, { type: 'integer', minimum: 1, maximum: 60000 })
      assert.deepEqual(required, ['action', properties.text ? 'text' : 'control'])
      assert.notEqual(!!properties.text, !!properties.control)
      return required[1]
    }).sort()
  }
  for (const steps of [
    tools.phone_test.parameters.steps, tools.phone_replay.parameters.recording.properties.steps,
    tools.phone_draft.parameters.script.properties.steps,
  ]) assert.deepEqual(targets(steps.items), ['control', 'text'])
  assert.deepEqual(targets(tools.phone_parallel.parameters.step), ['text'])
  const connection = new PhoneAutomation(assert.fail, policy, assert.fail, assert.fail)
  t.after(() => connection.close())
  await assert.rejects(connection.run('phone_parallel', { devices: ['ios:fixture'], step: control },
    1000, new AbortController().signal), { code: 'INVALID_ARGUMENT' })
})

test('offline validation requires exactly one wait_gone target and a bounded integer timeout', async () => {
  async function validate(step) {
    let output = ''
    const code = await runCli(['workflow', 'validate', '--file', '-', '--json'], {
      signal: new AbortController().signal, stdin: [JSON.stringify({ ...script, steps: [step] })],
      stdout: value => { output += value }, stderr: assert.fail,
    })
    return [code, JSON.parse(output).ok]
  }
  for (const step of [control, text, { ...text, timeoutMs: 1 }])
    assert.deepEqual(await validate(step), [0, true])
  for (const step of [
    { action }, { ...control, text: 'Loading' }, { ...control, control: 'constructor' }, { ...text, text: ' ' },
    { ...text, label: 'Loading' }, { ...text, timeoutMs: 0 }, { ...control, timeoutMs: 60001 },
    { ...control, timeoutMs: 1.5 }, { ...text, timeoutMs: '50' },
  ]) assert.deepEqual(await validate(step), [2, false])
})

test('portable import preserves both wait_gone variants and rejects a file mixing text and control', async t => {
  const parent = await fs.mkdtemp(path.join(os.tmpdir(), 'plus-gone-'))
  t.after(() => fs.rm(parent, { recursive: true, force: true }))
  const name = 'Loading'
  const snapshot = selectScripts([{ name, script }], '', [{ name, mappings: true }])
  await writeProject(parent, snapshot, () => {})
  const directory = path.join(parent, 'scrcpy-plus-project')
  const manifest = path.join(directory, 'project.json')
  const { entries } = await readProject(manifest)
  assert.deepEqual(entries[0].script, script)
  const edited = { version: 1, steps: [{ ...control, text: 'Loading' }] }
  await fs.writeFile(path.join(directory, entries[0].file), JSON.stringify(edited))
  await assert.rejects(readProject(manifest), { code: 'INVALID_ARGUMENT' })
})
