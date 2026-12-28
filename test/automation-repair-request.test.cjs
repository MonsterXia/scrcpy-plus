// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const load = require('./helpers/load-automation.cjs')
const { missingLocator, readRepairReply, repairRequest } = load('src/common/automation/workflowRepair.ts')
const original = { label: 'Next', role: 'Button' }
const choice = { id: 'selected', label: 'Continue', role: 'Button' }
const preview = {
  index: 2, original, choices: [choice, { id: 'hidden', label: 'Cancel', role: 'Button' }],
}
const selected = ['selected']

test('only a missing named tap with a definite non-dispatch is a repairable locator', () => {
  const failed = { action: 'tap', index: 2, code: 'NOT_FOUND', outcome: 'not-started', ok: false }
  const row = { passed: false, steps: [{ ok: true }, failed] }
  const script = { version: 1, steps: [{ action: 'type', variable: 'private' }, { action: 'tap', ...original, delayMs: 50 }] }
  assert.deepEqual(missingLocator(row, script), { index: 2, original })
  for (const change of [{ index: 1 }, { action: 'type' }, { outcome: 'completed' }, { outcome: 'unknown' },
    { code: 'AMBIGUOUS_TARGET' }, { code: 'UNAVAILABLE' }, { code: 'CANCELLED' }]) {
    assert.equal(missingLocator({ ...row, steps: [{ ...failed, ...change }] }, script), undefined)
  }
  assert.equal(missingLocator({ ...row, cleanupFailed: true }, script), undefined)
  script.steps[1] = { action: 'tap', x: 0.1, y: 0.2 }
  assert.equal(missingLocator(row, script), undefined)
  const resource = { resourceId: 'org.example.app:id/next' }
  script.steps[1] = { action: 'tap', ...resource }
  assert.deepEqual(missingLocator(row, script), { index: 2, original: resource })
})

test('repair sharing only includes the chosen locator data, with no device context or script', () => {
  const extra = { device: 'private', text: 'secret', bounds: [12, 34, 56, 78], frame: 'image', variables: {} }
  const data = { ...preview, ...extra, original: { ...original, ...extra }, choices: [{ ...choice, ...extra }, preview.choices[1]] }
  const task = 'Choose one'
  assert.deepEqual(JSON.parse(repairRequest(data, selected, task)), { task, original, choices: [choice] })
  for (const ids of [[], ['other'], ['selected', 'selected'], ['selected', 'stale']])
    assert.equal(repairRequest(preview, ids, task), '')
  const choices = Array.from({ length: 6 }, (_, i) => ({ ...choice, id: String(i) }))
  assert.equal(repairRequest({ ...preview, choices }, choices.map(c => c.id), task), '')
})

test('the client can choose a shared ID and explain it, never replace the step or request a write', () => {
  const reply = { id: 'selected', reason: 'Continue is the renamed Next button.' }
  const text = JSON.stringify(reply)
  assert.deepEqual(readRepairReply(text, preview, selected), { choice, reason: reply.reason })
  assert.equal(readRepairReply(text, preview, ['hidden']), undefined)
  assert.equal(readRepairReply(text, { ...preview, choices: [{ ...choice, id: 'new-preview' }] }, selected), undefined)
  for (const malformed of ['{}', 'null', '[', ' '.repeat(1024) + text])
    assert.equal(readRepairReply(malformed, preview, selected), undefined)
  for (const change of [{ id: 'hidden' }, { reason: ' ' }, { reason: 'x'.repeat(241) },
    { reason: 'a\u202eb' }, { run: true }, { x: 0.5, y: 0.5 }, { steps: [] }, { label: 'Cancel' }]) {
    assert.equal(readRepairReply(JSON.stringify({ ...reply, ...change }), preview, selected), undefined)
  }
})
