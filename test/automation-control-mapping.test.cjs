// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const load = require('./helpers/load-automation.cjs')
const { parseWorkflow } = load('src/common/automation/workflow.ts')
const { mappedControl } = load('src/common/automation/workflowProject.ts')
const { automationTools } = load('src/mcp/workflowTools.ts')
const tap = { action: 'tap', control: 'ok', delayMs: 2 }
const mapping = {
  android: { resourceId: 'org.example:id/confirm' },
  harmony: { label: '确认', role: 'Button' },
  ios: { role: 'Switch' },
}
function script(controls, step = tap) {
  return { version: 1, project: { apps: {}, controls }, steps: [step] }
}

test('control preview resolves an independent exact selector for each platform', () => {
  const source = structuredClone(script({ ok: mapping }))
  const parsed = parseWorkflow(source)
  source.project.controls.ok.harmony.label = 'changed'
  assert.deepEqual(parsed, script({ ok: mapping }))
  for (const [platform, selector] of Object.entries(mapping))
    assert.deepEqual(mappedControl(parsed.project, 'ok', platform), selector)
  assert.equal(mappedControl(parsed.project, 'constructor', 'android'), undefined)
  assert.equal(mappedControl(undefined, 'ok', 'ios'), undefined)
  assert.equal(mappedControl({ apps: {} }, 'ok', 'android'), undefined)
  const partial = script({ ok: { android: { label: 'Done' } } })
  assert.equal(mappedControl(parseWorkflow(partial).project, 'ok', 'ios'), undefined)
})

test('project locators are closed, bounded and cannot supply fallback coordinates', () => {
  const bad = value => assert.throws(() => parseWorkflow(value), { code: 'INVALID_ARGUMENT' })
  for (const selector of [
    null, {}, { x: 0.5, y: 0.5 }, { label: 'A', x: 1 }, { label: '  ' }, { role: 'abc\0' },
    { role: 0 }, { label: 'z'.repeat(121) }, { role: 'a'.repeat(121) },
    { resourceId: 'confirm' }, { ...mapping.android, role: 'Button' }, { ...mapping.android, label: 'foo' },
    { resourceId: 'org.example:id/' + 'a'.repeat(255) },
  ]) bad(script({ ok: { android: selector } }))
  for (const controls of [
    undefined, null, [], { constructor: mapping }, { ok: {} }, { ok: { desktop: mapping.ios } },
    { ok: { harmony: mapping.android } }, { ok: { ios: mapping.android } },
    Object.fromEntries(Array.from({ length: 101 }, (_, i) => ['c' + i, mapping])),
  ]) bad(script(controls))
  for (const extra of [{ control: '__proto__' }, { x: 0, y: 0 }, mapping.android, { label: 'A' }])
    bad(script({ ok: mapping }, { ...tap, ...extra }))
})

test('MCP advertises only permitted project actions and rejects mapped input without a grant', () => {
  const workflow = script({ ok: mapping })
  assert.throws(() => parseWorkflow(workflow, ['view']), { code: 'UNAUTHORIZED' })
  for (const allow of [['view'], ['view', 'input']]) {
    const tools = automationTools({ allow, platforms: ['android', 'ios', 'harmony'] })
    const exposed = schema => schema.oneOf.some(s => s.properties.control)
    assert.equal(exposed(tools.phone_parallel.parameters.step), false)
    assert.equal(exposed(tools.phone_test.parameters.steps.items), allow.includes('input'))
    for (const schema of [tools.phone_replay.parameters.recording, tools.phone_draft.parameters.script]) {
      assert.equal(exposed(schema.properties.steps.items), allow.includes('input'))
      assert.ok(schema.properties.project.properties.controls)
    }
  }
})
