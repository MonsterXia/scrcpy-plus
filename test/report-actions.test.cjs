// SPDX-License-Identifier: MIT
const test = require('node:test')
const assert = require('node:assert/strict')
const { reportActions: actions } = require('./helpers/load-automation.cjs')('src/main/automation/reportActions.ts')
function mirror() {
  const sent = []
  return { sent, isDestroyed: () => false, send: (...args) => sent.push(args) }
}
const key = (keyCode = 3) => ({ type: 'key', keyCode })

test('recording requires consent on each live mirror and late acknowledgements cannot cross generations', () => {
  const a = mirror(), b = mirror()
  assert.equal(actions.native(a, key()), undefined)
  assert.equal(actions.snapshot(a), undefined)
  assert.equal(actions.start(a, () => false), false)
  let connected = true
  assert.ok(actions.start(a, () => connected))
  assert.ok(actions.start(b, () => true))
  actions.native(a, key())()
  actions.harmonyKey(b, 2)()
  const late = actions.native(a, key(24))
  actions.native(a, key(4)) // queued without confirmation
  const before = actions.snapshot(a)
  assert.deepEqual(before.steps.map(s => s.kind), ['home'])
  assert.ok(actions.valid(a, before.token))
  assert.equal(actions.valid(b, before.token), false)
  connected = false
  assert.equal(actions.valid(a, before.token), false)
  assert.equal(actions.snapshot(a), undefined)
  assert.deepEqual(a.sent, [['reportRecordingStopped']])
  assert.ok(actions.start(a, () => true))
  late()
  assert.equal(actions.valid(a, before.token), false)
  assert.deepEqual(actions.snapshot(a).steps, [])
  assert.deepEqual(actions.snapshot(b).steps.map(s => s.kind), ['back'])
  const prior = actions.snapshot(b)
  actions.stop(b)
  assert.equal(actions.snapshot(b), undefined)
  assert.equal(actions.valid(b, prior.token), false)
  assert.deepEqual(b.sent, [['reportRecordingStopped']])
})

test('bounded history contains relative time, coarse geometry and redacted placeholders only', () => {
  const sender = mirror()
  actions.start(sender, () => true)
  const secret = 'fixture-password'
  actions.harmonyInput(sender, { type: 'text', text: secret, clipboard: secret })()
  actions.native(sender, { type: 'text', text: secret, variable: secret })()
  actions.harmonyInput(sender, { type: 'keys', keys: [2054] })()
  actions.touch(sender, 'down', .5, .5)()
  actions.touch(sender, 'cancel', .5, .5)()
  actions.touch(sender, 'up', .5, .5)()
  actions.touch(sender, 'down', .20142, .765)()
  actions.touch(sender, 'up', .8, 1)()
  const preview = actions.snapshot(sender)
  assert.deepEqual(preview.steps.map(s => s.kind), ['input', 'swipe'])
  assert.deepEqual(Object.keys(preview.steps[0]).sort(), ['kind', 'ms'])
  assert.doesNotMatch(JSON.stringify(preview.steps), /fixture-password|clipboard|variable|2054/)
  assert.deepEqual(preview.steps[1].geometry, [20.1, 76.5, 80, 100])
  assert.ok(preview.steps.every(s => s.ms >= 0 && s.ms < Date.now()))
  for (let i = 0; i < 52; i++) actions.native(sender, key())()
  assert.equal(preview.steps.length, 2, 'frozen preview')
  const latest = actions.snapshot(sender)
  assert.equal(latest.steps.length, 50)
  assert.ok(latest.steps.every(s => s.kind === 'home'))
})
