// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const load = require('./helpers/load-automation.cjs')
const { versionRun, canPair, comparable, compareRuns } = load('src/common/automation/versionComparison.ts')
const { LocalWorkflowHistory } = load('src/main/automation/workflowHistory.ts')

const script = { version: 1, steps: [
  { action: 'type', variable: 'privateInput' },
  { action: 'assert_text', text: 'privateCheck', platform: 'android' },
  { action: 'assert_app', name: 'org.private' },
] }
const old = { version: '1.0', versionCode: '10' }
const current = { version: '2.0', versionCode: '20' }

function device(platform, slot, version, failure) {
  const steps = []
  const platformSkips = []
  for (const [i, step] of script.steps.entries()) {
    const index = i + 1
    if (step.platform && step.platform !== platform) platformSkips.push({ index })
    else {
      const ok = failure !== index
      steps.push({ index, action: step.action, ok, code: ok ? undefined : 'ASSERTION_FAILED', input: 'privateValue' })
      if (!ok) break
    }
  }
  return {
    platform, device: platform + ':private-' + slot, steps, platformSkips, passed: !failure,
    skipped: script.steps.length - steps.length,
    smoke: { slot, platform, target: version, installed: version },
  }
}

function history() {
  let saved
  const local = new LocalWorkflowHistory({
    getForUpdate: () => structuredClone(saved),
    set: (_, data) => { saved = structuredClone(data) },
  })
  local.configure(20)
  let id = 0
  return (results, { retryOf, workflow = script, app = 'privateApp' } = {}) => {
    local.record(workflow, { results, elapsedMs: 1 }, { id: ++id, retryOf }, id,
      new Set(results.map(row => row.device)), app)
    return local.read().entries.at(-1)
  }
}

test('compare persisted versions by confirmed pairs, keeping both originals, skipped steps and missing platforms', () => {
  const save = history()
  const a = save([device('android', 1, old), device('ios', 2, old, 3), device('android', 3, old, 2)])
  const b = save([device('ios', 1, current), device('android', 2, current, 2),
    device('android', 3, current, 3), device('harmony', 4, current)])
  const before = structuredClone([a, b])
  assert.equal(compareRuns(a, b, [2, 0, 1], false), undefined)
  const { rows, counts } = compareRuns(a, b, [2, 0, 1], true)
  assert.deepEqual(counts, { new: 1, persistent: 1, fixed: 1, untested: 5, passed: 4 })
  assert.deepEqual(rows[0].steps[2], { index: 3, before: 'passed', after: 'failed', result: 'new' })
  assert.equal(rows[0].left.verdict, 'verified')
  assert.equal(rows[0].right.verdict, 'assertionFailed')
  assert.deepEqual(rows[1].steps[1], { index: 2, before: 'skipped', after: 'skipped', result: 'untested' })
  assert.equal(rows[1].steps[2].result, 'fixed')
  assert.equal(rows[2].steps[1].result, 'persistent')
  assert.equal(rows[2].steps[2].after, 'unrun')
  assert.equal(rows[3].left, undefined)
  assert.equal(rows[3].right.platform, 'harmony')
  assert.ok(rows[3].steps.every(step => step.result === 'untested'))
  assert.deepEqual([a, b], before)
  assert.doesNotMatch(JSON.stringify([a, b, rows]), /private|input|org\.|android:/i)
})

test('reject self, changed script, changed project app, missing evidence and the same build', () => {
  const save = history()
  const a = save([device('android', 1, old)])
  const b = save([device('android', 1, current)])
  const changed = { ...script, steps: [...script.steps.slice(0, 2), { ...script.steps[2], name: 'org.other' }] }
  for (const other of [a, save([device('android', 1, old)]),
    save([device('android', 1, current)], { workflow: changed }),
    save([device('android', 1, current)], { app: 'other' }),
    { ...b, appDigest: undefined }, { ...b, smoke: undefined }, { ...b, steps: 2 }]) {
    assert.equal(comparable(a, other), false)
    assert.equal(compareRuns(a, other, [0], true), undefined)
  }
  for (const patch of [{ reason: 'connection' }, { verdict: 'untested' }, { installed: old },
    { installed: undefined }, { target: { version: '2.0' } }, { steps: ['unknown', 'skipped', 'unrun'] }]) {
    const row = { ...b.smoke[0], ...patch }
    assert.equal(versionRun({ ...b, smoke: [row] }), false)
    assert.equal(canPair(a.smoke[0], row), false)
  }
  assert.ok(comparable(a, save([device('android', 1, { ...old, versionCode: '11' })])))
})

test('never infer identity from slots, reuse a device or compare across platforms', () => {
  const save = history()
  const a = save([device('android', 1, old), device('android', 2, old)])
  const b = save([device('ios', 1, current), device('android', 2, current)])
  for (const mapping of [[1], [0, 1], [1, 1], [3, 1], [1, NaN]]) {
    assert.equal(compareRuns(a, b, mapping, true), undefined)
  }
  const partial = compareRuns(a, b, [1, undefined], true)
  assert.equal(partial.counts.untested, 6)
  assert.equal(partial.rows[0].right.slot, 2)
  assert.equal(partial.rows[1].right, undefined)
  const none = compareRuns(a, b, [undefined, undefined], true)
  assert.equal(none.counts.untested, 12)
  assert.ok(none.rows.every(row => !row.left || !row.right))
  const noOverlap = save([device('ios', 1, current)])
  const missing = compareRuns(a, noOverlap, [undefined, undefined], true)
  assert.equal(missing.counts.untested, 9)
})

test('retry is a separate source and missing, interrupted or indeterminate steps cannot be recoveries', () => {
  const save = history()
  const a = save([device('android', 1, old, 2)])
  const b = save([device('android', 1, current, 2)])
  const retry = save([device('android', 1, current)], { retryOf: b.id })
  assert.equal(retry.retryOf, b.id)
  assert.equal(compareRuns(a, b, [0], true).counts.persistent, 1)
  assert.equal(compareRuns(a, retry, [0], true).counts.fixed, 1)
  assert.equal(comparable(b, retry), false)
  assert.equal(save([device('android', 1, current)], { retryOf: 100 }).retryOf, null)
  for (const state of ['unknown', 'cancelled', 'completed', 'skipped', 'unrun']) {
    const row = { ...retry.smoke[0], steps: ['passed', state, 'unrun'] }
    const result = compareRuns(a, { ...retry, smoke: [row] }, [0], true)
    assert.deepEqual(result.rows[0].steps[1], { index: 2, before: 'failed', after: state, result: 'untested' })
    assert.equal(result.counts.fixed, 0)
  }
})

test('history comparison requires fresh confirmation and only copies the visible, redacted results', async t => {
  const { React, setup, load } = require('./helpers/workspace-renderer.cjs')
  const root = setup()(document.body.appendChild(document.createElement('div')))
  t.after(() => React.act(async () => root.unmount()))
  const save = history()
  const a = save([device('android', 1, old)])
  const b = save([device('android', 1, current, 3)])
  const retry = save([device('android', 1, current)], { retryOf: b.id })
  a.smoke[0].device = 'android:private'
  b.smoke[0].input = 'privateValue'
  let copied
  const { VersionComparison } = load('src/renderer/main/components/devices/VersionComparison.tsx', {
    'common/util': { t: (key, args) => [key, ...Object.values(args ?? {})].join(' ') },
    'share/renderer/lib/clipboard': { copyText: async text => { copied = text; return true } },
  })
  await React.act(async () => root.render(React.createElement(VersionComparison, { entries: [a, b, retry] })))
  const find = selector => document.querySelector(selector)
  const choose = (selector, value) => React.act(async () => {
    const select = find(selector)
    select.value = value
    select.dispatchEvent(new window.Event('change', { bubbles: true }))
  })
  const click = selector => React.act(async () => find(selector).click())
  const confirm = '[data-flow="compare-confirm"]'
  const show = '[data-action="compare-show"]'
  const report = '[data-flow="compare-report"]'
  await choose('[data-flow="compare-base"]', a.id)
  await choose('[data-flow="compare-next"]', b.id)
  assert.equal(find('[data-pair]').value, '')
  await choose('[data-pair]', '0')
  assert.equal(find(show).disabled, true)
  await click(confirm)
  await click(show)
  assert.equal(find(report), document.activeElement)
  assert.equal(find('[data-change="new"]').textContent, 'versionReportLine versionStep 3 versionStepOk flowFailed versionNew')
  await click('[data-action="compare-copy"]')
  assert.ok(copied.includes(find('[data-change="new"]').textContent))
  assert.doesNotMatch(copied, /private|android:|org\.|input/i)
  await choose('[data-pair]', '')
  assert.equal(find(confirm).checked, false)
  assert.equal(find(report), null)
  await click(confirm)
  await click(show)
  assert.equal(document.querySelectorAll('[data-change="untested"]').length, 6)
  await choose('[data-flow="compare-next"]', retry.id)
  assert.equal(find(confirm).checked, false)
  assert.equal(find(report), null)
  assert.match(find('[data-flow="compare-next"]').textContent, /historyRetried 3 2/)
})
