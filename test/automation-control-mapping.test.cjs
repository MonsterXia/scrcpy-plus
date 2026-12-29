// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const load = require('./helpers/load-automation.cjs')
const { parseWorkflow } = load('src/common/automation/workflow.ts')
const { mappedControl } = load('src/common/automation/workflowProject.ts')
const { phoneControlLayout, elementsFor } = load('src/automation/phoneLayout.ts')
const { mappedControlId } = load('src/automation/phoneSteps.ts')
const { automationTools } = load('src/mcp/workflowTools.ts')
const tap = { action: 'tap', control: 'ok', delayMs: 2 }

function lookup(nodes, selector = { role: 'Button' }) {
  const size = { width: 300, height: 400 }
  const layout = phoneControlLayout('android', {
    artifact: { ...size, mimeType: 'application/xml' },
    bytes: Buffer.from('<hierarchy rotation="0">' + nodes + '</hierarchy>'),
  })
  return mappedControlId({ ...size, layout, elements: elementsFor(layout, size, 1) }, selector)
}

test('a long package prefix cannot invent a role or hide another match', () => {
  const prefix = 'com.' + 'z'.repeat(109) + '.'
  const node = role => '<node class="' + prefix + role + '" clickable="true" bounds="[0,0][50,50]"/>'
  assert.throws(() => lookup(node('ButtonDisabled')), { code: 'NOT_FOUND' })
  assert.equal(lookup(node('Extra.Button')), 1)
  assert.throws(() => lookup(node('Extra.Button') + '<Button bounds="[0,60][50,90]"/>'),
    { code: 'AMBIGUOUS_TARGET' })
  assert.throws(() => lookup(node('A'.repeat(121))), { code: 'UNAVAILABLE' })
})

test('hidden control wrappers still count for ambiguity but cannot label a visible parent', () => {
  const target = '<Button text="Save" bounds="[0,0][50,50]"/>'
  const duplicate = '<Button visible="false"><Text text="Save"/></Button>'
  assert.throws(() => lookup(target + duplicate, { label: 'Save' }), { code: 'AMBIGUOUS_TARGET' })
  assert.throws(() => lookup('<Button bounds="[0,0][50,50]"><Text visible="false" text="Save"/></Button>',
    { label: 'Save' }), { code: 'NOT_FOUND' })
})

test('the iOS secure field mask is not a visible label', () => {
  const layout = phoneControlLayout('ios', {
    artifact: { mimeType: 'application/json' },
    bytes: Buffer.from(JSON.stringify({
      screenWidth: 300, screenHeight: 400, elements: [{
        type: 'XCUIElementTypeSecureTextField', label: 'Login PIN', rect: { x: 10, y: 10, width: 50, height: 40 },
      }],
    })),
  })
  const screen = { width: 300, height: 400, layout, elements: elementsFor(layout, layout, 1) }
  assert.throws(() => mappedControlId(screen, { label: 'SecureTextField' }), { code: 'NOT_FOUND' })
  assert.equal(mappedControlId(screen, { role: 'SecureTextField' }), 1)
})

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
    const exposed = schema => schema.oneOf.some(s => s.properties.control && s.properties.action.enum.includes('tap'))
    assert.equal(exposed(tools.phone_parallel.parameters.step), false)
    assert.equal(exposed(tools.phone_test.parameters.steps.items), allow.includes('input'))
    for (const schema of [tools.phone_replay.parameters.recording, tools.phone_draft.parameters.script]) {
      assert.equal(exposed(schema.properties.steps.items), allow.includes('input'))
      assert.ok(schema.properties.project.properties.controls)
    }
  }
})
