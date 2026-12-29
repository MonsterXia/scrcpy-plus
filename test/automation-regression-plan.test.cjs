// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const load = require('./helpers/load-automation.cjs')
const { regressionPlan } = load('src/common/automation/regressionPlan.ts')

function script(name, ...steps) {
  return { name, script: { version: 1, steps: steps.length ? steps : [{ action: 'home' }] } }
}

function entry(id, version, counts = {}) {
  return {
    id, version, startedAt: id * 1000, elapsedMs: 25, steps: 2, assertions: true, failures: [], skipped: 0,
    failed: 0, cancelled: 0, unrun: 0, verified: 0, executed: 0, ...counts,
  }
}

const failed = { failed: 1, failures: [2] }
const old = 'a'.repeat(64)
const changed = 'b'.repeat(64)
const other = 'c'.repeat(64)

test('renames match content, replacements keep their own outcomes and missing history stays selectable', () => {
  const before = entry(1, old, { ...failed, successor: changed })
  const after = entry(2, changed, { verified: 1 })
  const renamed = entry(3, other, failed)
  const history = { limit: 20, entries: [before, after, renamed] }
  const scripts = [script('Never run'), script('Edited'), script('Renamed')]
  const items = regressionPlan(scripts, ['new', changed, other], history, '', 0, 'all')
  assert.deepEqual(items.map(row => row.index), [2, 1, 0])
  assert.deepEqual(items.map(row => row.recommended), [true, true, false])
  assert.deepEqual(items[0].current, [renamed])
  assert.deepEqual(items[1].previous, [before])
  assert.deepEqual(items[1].current, [after])
  assert.equal(items[1].current[0].failed, 0)
  assert.deepEqual(items[2].current, [])
  assert.deepEqual(items[2].previous, [])
  assert.deepEqual(history.entries, [before, after, renamed])
})

test('history range and attempt filters precede ranking, including retries whose original expired', () => {
  const entries = [
    entry(1, old, { ...failed, successor: changed }),
    entry(2, changed, failed),
    entry(3, changed, { retryOf: null, cancelled: 1 }),
    entry(4, changed, { retryOf: 2, unrun: 1 }),
    entry(5, changed, { verified: 1 }),
  ]
  const read = (since, attempts) => regressionPlan(
    [script('Cart')], [changed], { limit: 20, entries }, '', since, attempts,
  )[0]
  assert.deepEqual(read(2000, 'initial').current.map(row => row.id), [5, 2])
  assert.deepEqual(read(2000, 'initial').previous, [])
  assert.equal(read(2000, 'initial').recommended, true)
  assert.deepEqual(read(0, 'retry').current.map(row => row.id), [4, 3])
  assert.deepEqual(read(0, 'retry').previous, [])
  assert.equal(read(0, 'retry').recommended, false)
  assert.equal(read(3000, 'all').recommended, false)
  assert.equal(read(6000, 'all').current.length, 0)
})

test('disabled and unavailable history do not use retained records or block manual selection', () => {
  const scripts = [script('Cart'), script('Orders')]
  const versions = [old, changed]
  const retained = { limit: 0, get entries() { assert.fail('retained entries must not be read') } }
  for (const history of [undefined, retained, { limit: 20, entries: [] }]) {
    const manual = regressionPlan(scripts, versions, history, '', 0, 'all')
    assert.deepEqual(manual.map(row => row.index), [0, 1])
    assert.ok(manual.every(row => !row.recommended && !row.current.length && !row.previous.length))
    const byText = regressionPlan(scripts, versions, history, 'Orders', 0, 'all')
    assert.deepEqual(byText.map(row => row.index), [1, 0])
    assert.deepEqual(byText[0].matches, [{ source: 'name', term: 'Orders', line: 1 }])
  }
})

test('duplicate script versions retain the ambiguity and ties follow the library order', () => {
  const saved = [script('Unused'), script('One'), script('Two'), script('Three')]
  const entries = [entry(1, old, failed), entry(2, other, { cancelled: 1 })]
  const items = regressionPlan(saved, [changed, old, old, other], { limit: 20, entries }, '', 0, 'all')
  assert.deepEqual(items.map(row => [row.index, row.duplicate, row.recommended]), [
    [1, true, true], [2, true, true], [0, false, false], [3, false, false],
  ])
  assert.deepEqual(items[0].current, items[1].current)
  const replaced = { limit: 20, entries: [entry(1, changed, { ...failed, successor: old })] }
  const ambiguous = regressionPlan(saved, [changed, old, old, other], replaced, '', 0, 'all')
  assert.ok(ambiguous.filter(item => item.duplicate).every(item => !item.previous.length && !item.recommended))
  assert.deepEqual(saved.map(x => x.name), ['Unused', 'One', 'Two', 'Three'])
})

test('change matches retain one-based lines, original terms and steps across punctuation and languages', () => {
  const saved = script('登录测试', { action: 'type', variable: 'password' },
    { action: 'tap', control: 'confirmOrder' }, { action: 'assert_text', text: '支付完成' })
  const summary = '修复登录失败。\r\n\r\nORDer: 新增支付，order / 支付'
  const [row] = regressionPlan([saved], [old], undefined, summary, 0, 'all')
  assert.equal(row.recommended, true)
  assert.deepEqual(row.matches, [
    { source: 'name', term: '登录', line: 1 },
    { source: 'control', term: 'ORDer', step: 2, line: 3 },
    { source: 'assertion', term: '支付', step: 3, line: 3 },
  ])
})

test('only explicit target fields supply terms and large repeated matches are bounded', () => {
  for (const [target, source] of [
    [{ action: 'assert_app', name: 'com.example.checkout' }, 'app'],
    [{ action: 'open_app', app: 'checkout' }, 'app'],
    [{ action: 'tap', resourceId: 'org.demo:id/checkout_total' }, 'control'],
    [{ action: 'wait_clickable', control: 'checkoutButton' }, 'control'],
    [{ action: 'wait_gone', text: 'checkout' }, 'label'],
    [{ action: 'tap', label: 'checkout' }, 'label'],
    [{ action: 'assert_not_text', text: 'checkout' }, 'assertion'],
  ]) {
    const [item] = regressionPlan([script('Test', target)], [old], undefined, 'CHECKOUT', 0, 'all')
    assert.deepEqual(item.matches, [{ source, term: 'CHECKOUT', step: 1, line: 1 }])
  }
  const [bounded] = regressionPlan([script('Cart orders balance payments')], [old], undefined,
    'cart orders balance payments\n'.repeat(1000), 0, 'all')
  assert.equal(bounded.matches.length, 3)
  assert.ok(bounded.matches.every(m => m.line === 1))
})

test('generic words, substrings, input data and unreferenced project details never suggest a script', () => {
  const hidden = () => assert.fail('sensitive data accessed')
  const saved = script('New screen test', { action: 'type', get variable() { hidden() } },
    { action: 'tap', label: 'Repayment' }, { action: 'tap', resourceId: 'org.private:id/ok' })
  Object.defineProperty(saved.script, 'reproduction', { get: hidden })
  Object.defineProperty(saved.script, 'project', { get: hidden })
  Object.defineProperty(saved, 'groupId', { get: hidden })
  const [item] = regressionPlan([saved], [old], undefined, 'new test screen, pay 一 4 x private', 0, 'all')
  assert.equal(item.recommended, false)
  assert.deepEqual(item.matches, [])
})
