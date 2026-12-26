// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fixture = require('./helpers/workflow-fixture.cjs')
const load = require('./helpers/load-automation.cjs')
const { isAssertion, workflowVerdict, skippedAssertions } = load('src/common/automation/workflowVerdict.ts')

test('a 200px shift on the same display hits Cancel and only a next-page assertion detects it', async () => {
  const size = { width: 1080, height: 2400 }
  const buttons = [
    { label: '继续', y: 1800, page: '下一页' },
    { label: '取消', y: 2000, page: '已取消' },
  ]
  const tap = { action: 'tap', x: 0.5, y: buttons[0].y / size.height, orientation: 'portrait' }
  const check = { action: 'assert_text', text: '下一页' }
  const hits = []
  let shift = 0
  let page
  const { run } = fixture(['android:demo'], (op, key, params) => {
    if (op === 'sessions.start') page = undefined
    if (op === 'screen.capture') return {
      frame: { ...size, frameId: 'f', sessionId: key, stale: false }, bytes: new Uint8Array(),
    }
    if (op === 'layout.dump') {
      const nodes = page ? '<node text="' + page + '" bounds="[30,30][900,100]"/>' : buttons.map(({ y, label }) =>
        `<node class="Button" text="${label}" bounds="[100,${y - shift - 50}][980,${y - shift + 50}]"/>`,
      ).join('')
      return {
        artifact: { ...size, mimeType: 'application/xml' },
        bytes: Buffer.from('<hierarchy>' + nodes + '</hierarchy>'),
      }
    }
    if (op === 'input.tap') {
      const hit = buttons.find(({ y }) => Math.abs(params.y - (y - shift)) < 50 && params.x === 540)
      hits.push(hit.label)
      page = hit.page
      return { observationToken: 'tap' }
    }
  })
  const checked = [tap, check]
  const original = await run(checked)
  assert.equal(workflowVerdict(original.report.results[0], checked), 'verified')
  shift = 200
  const moved = await run([tap])
  assert.equal(moved.report.passed, true)
  assert.equal(workflowVerdict(moved.report.results[0], [tap]), 'executed')
  const failure = (await run(checked)).report.results[0]
  assert.deepEqual(hits, ['继续', '取消', '取消'])
  assert.equal(workflowVerdict(failure, checked), 'assertionFailed')
  assert.equal(failure.steps[1].code, 'ASSERTION_FAILED')
  assert.equal(failure.steps[1].index, 2)
})

test('verification never masks skipped assertions, uncertain dispatch, cancellation or cleanup errors', () => {
  const steps = ['observe', 'wait', 'pause', 'tap', 'assert_text', 'assert_not_text', 'assert_app']
    .map((action) => ({ action, ok: true }))
  assert.deepEqual(steps.map(isAssertion), [false, false, false, false, true, true, true])
  const success = { passed: true, steps }
  assert.equal(workflowVerdict(success, steps), 'verified')
  assert.equal(workflowVerdict({ ...success, passed: false, cleanupFailed: true }, steps), 'failed')
  for (const [error, expected] of [
    [{ code: 'CANCELLED' }, 'cancelled'],
    [{ code: 'TIMEOUT', outcome: 'unknown' }, 'unknown'],
    [{ code: 'CANCELLED', outcome: 'completed' }, 'completed'],
    [{ code: 'UNAVAILABLE' }, 'failed'],
  ]) {
    const row = { passed: false, skipped: 3, steps: [...steps.slice(0, 3), { action: 'tap', ok: false, ...error }] }
    assert.equal(workflowVerdict(row, steps), expected)
    assert.equal(skippedAssertions(row, steps), true)
  }
})
