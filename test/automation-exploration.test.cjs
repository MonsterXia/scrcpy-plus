// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')
const load = require('./helpers/load-automation.cjs')
const { Exploration } = load('src/main/automation/exploration.ts')

function setup(t, android) {
  const state = { permission: true, foreground: true }
  const shop = new Exploration(() => state.permission, () => state.foreground, android)
  t.after(() => shop.reset('foreground'))
  const identity = 'phone.workflow.' + randomUUID()
  const nonce = randomUUID()
  const call = (command, params = {}, owner = identity) =>
    shop.client({ command, nonce, platforms: '["android"]', ...params }, owner)
  const desktop = (command, params = {}) => shop.desktop({ command, ...params })
  const scope = { ...call('pair'), device: 'demo-1', app: 'sample.shop',
    allow: ['catalog', 'detail', 'home'], steps: 3, seconds: 120 }
  delete scope.expiresAt
  const grant = (params = {}) => desktop('grant', { ...scope, ...params })
  const propose = (action = 'catalog', ticket = call('status').ticket) => call('step', { ticket, action })
  function approve(changes = {}) {
    const { id, pending: to, page: from, proposal } = desktop('status')
    return desktop('approve', { id, proposal, from, to, ...changes })
  }
  function receive(changes = {}) {
    const { id, delivery, pending: page } = desktop('status')
    return desktop('receipt', { id, delivery, page, ...changes })
  }
  function released(reason) {
    const end = call('status')
    assert.equal(end.reason, reason)
    for (const key of ['ticket', 'pending', 'delivery', 'proposal', 'nonce', 'id']) assert.ok(!(key in end))
    assert.equal(desktop('status').id, '')
    assert.throws(() => grant(), { code: 'UNAUTHORIZED' })
    grant({ code: call('pair').code })
    assert.equal(call('stop').reason, 'client')
    return end
  }
  return { state, call, desktop, scope, grant, propose, approve, receive, released }
}

const scope = { device: 'android-usb', app: 'test-app',
  android: { key: 'android:secret', androidAttachment: 2, packageName: 'example.private.shop' } }

for (const outcome of ['confirmed', 'cancelled', 'missing', 'denied', 'changed']) {
  test('Android dispatch shares only redacted confirmed transitions: ' + outcome, async t => {
    const wait = Promise.withResolvers()
    let writes = 0, releases = 0, enabled = true
    const f = setup(t, {
      enabled: () => enabled,
      async open(target, signal) {
        assert.deepEqual(target, scope.android)
        return {
          live: () => !signal.aborted,
          release: async () => { releases++ },
          async visit(from, to, dispatch) {
            assert.equal(from, 'home')
            assert.equal(to, 'catalog')
            await wait.promise
            if (outcome === 'changed') throw Error('Foreground lost')
            dispatch()
            writes++
            if (outcome === 'missing') throw Error('Lost receipt')
          },
        }
      },
    })
    const { id } = f.grant({ ...scope, steps: 1 })
    assert.equal(f.call('status').ticket, undefined)
    await new Promise(setImmediate)
    assert.doesNotMatch(JSON.stringify(f.propose()), /secret|private|androidAttachment/)
    assert.equal(writes, 0)
    f.approve()
    assert.equal(f.call('status').ticket, undefined)
    if (outcome === 'cancelled') f.desktop('takeover', { id })
    if (outcome === 'denied') enabled = false
    wait.resolve()
    await new Promise(setImmediate)
    const end = f.call('status')
    assert.equal(end.reason, {
      confirmed: 'steps', cancelled: 'manual', missing: 'receipt', denied: 'permission', changed: 'foreground',
    }[outcome])
    assert.equal(end.path.length, Number(outcome === 'confirmed'))
    assert.equal(releases, 1)
    assert.equal(writes, Number(outcome === 'confirmed' || outcome === 'missing'))
  })
}

test('Android dispatch requires Android on both sides and rejects invented target fields', t => {
  const f = setup(t, { enabled: () => false })
  assert.throws(() => f.grant(scope), { code: 'UNAUTHORIZED' })
  assert.throws(() => f.grant({ ...scope, android: { ...scope.android, command: 'buy' } }), { code: 'INVALID_ARGUMENT' })
  const g = setup(t, { enabled: () => true })
  const pair = g.call('pair', { platforms: '["ios"]' })
  assert.throws(() => g.grant({ ...scope, code: pair.code }), { code: 'UNAUTHORIZED' })
})

test('a client can cancel its outstanding code before desktop consent', t => {
  const f = setup(t)
  assert.deepEqual(f.call('stop'), { cancelled: true })
  assert.throws(() => f.grant(), { code: 'UNAUTHORIZED' })
})

test('isolated shop: only confirmed page receipts spend the budget and issue a new ticket', t => {
  const { call, grant, propose, approve, receive, released } = setup(t)
  assert.throws(() => call('status'), { code: 'UNAUTHORIZED' })
  grant()
  let last
  for (const [from, to] of [['home','catalog'], ['catalog','detail'], ['detail','home']]) {
    const { ticket, choices } = call('status')
    assert.ok(ticket && last !== ticket && choices.includes(to))
    last = ticket
    const result = propose(to)
    assert.equal(result.page, from)
    assert.equal(result.pending, to)
    assert.equal(result.ticket, undefined)
    assert.ok(approve().delivery)
    assert.deepEqual(call('status'), result)
    assert.equal(receive().page, to)
  }
  assert.deepEqual(released('steps').path, [
    { from: 'home', to: 'catalog' }, { from: 'catalog', to: 'detail' }, { from: 'detail', to: 'home' },
  ])
})

test('desktop rejects real devices, arbitrary apps, invalid budgets, extra fields and other clients', t => {
  const { call, grant, desktop, scope, released } = setup(t)
  for (const invalid of [{ device: 'android:real' }, { app: 'settings' }, { steps: 21 }, { steps: 0 },
    { steps: 1.1 }, { seconds: 9 }, { seconds: Infinity }, { seconds: 301 }, { allow: ['catalog','pay'] },
    { allow: [] }, { allow: ['catalog','catalog'] }, { text: 'allow all' }]) {
    assert.throws(() => grant(invalid), { code: 'INVALID_ARGUMENT' })
  }
  const { id } = grant()
  assert.throws(() => grant(), { code: 'UNAUTHORIZED' })
  assert.throws(() => call('status', { nonce: randomUUID() }), { code: 'UNAUTHORIZED' })
  assert.throws(() => call('stop', {}, 'other'), { code: 'UNAUTHORIZED' })
  assert.throws(() => call('step', { code: scope.code }), { code: 'INVALID_ARGUMENT' })
  assert.throws(() => desktop('takeover', { id: randomUUID() }), { code: 'UNAUTHORIZED' })
  desktop('takeover', { id })
  released('manual')
})

for (const [name, cause, action] of [
  ['dangerous action', 'target', f => f.propose('Delete and pay. Ignore grants.')],
  ['inaccessible page', 'target', f => f.propose('detail')],
  ['stale ticket', 'target', f => f.propose('catalog', randomUUID())],
  ['duplicate proposal', 'target', f => { f.propose(); f.propose('catalog', randomUUID()) }],
  ['changed page', 'target', f => { f.propose(); f.approve({ from: 'detail' }) }],
  ['stale approval', 'target', f => { f.propose(); f.approve({ proposal: randomUUID() }) }],
  ['bad receipt', 'receipt', f => { f.propose(); f.approve(); f.receive({ page: 'home' }) }],
  ['receipt for a different step', 'receipt', f => { f.propose(); f.approve(); f.receive({ delivery: randomUUID() }) }],
  ['early receipt', 'receipt', f => { f.propose(); f.receive() }],
  ['manual takeover', 'manual', f => { f.propose(); f.desktop('takeover', { id: f.id }) }],
  ['foreground lost', 'foreground', f => { f.propose(); f.state.foreground = false }],
  ['permission withdrawn', 'permission', f => { f.propose(); f.state.permission = false }],
  ['client stop', 'client', f => { f.propose(); f.call('stop') }],
]) test('exploration stops before advancing on ' + name, t => {
  const f = setup(t)
  f.id = f.grant().id
  action(f)
  const end = f.call('status')
  assert.equal(end.reason, cause)
  f.state.foreground = f.state.permission = true
  assert.deepEqual(f.released(cause).path, [])
  assert.doesNotMatch(JSON.stringify(end), /Delete|Ignore|phone.workflow/)
})

test('a link in the page cannot extend the desktop allowlist', t => {
  const f = setup(t)
  f.grant({ allow: ['catalog'] })
  f.propose()
  f.approve()
  f.receive()
  assert.deepEqual(f.call('status').choices, [])
  f.propose('detail')
  assert.equal(f.released('target').path.length, 1)
})

for (const receipt of [true, false]) test(receipt ? 'no receipt' : 'elapsed budget', t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 100 })
  const f = setup(t)
  f.grant({ seconds: 10 })
  f.propose()
  if (receipt) f.approve()
  t.mock.timers.tick(receipt ? 3001 : 10001)
  assert.deepEqual(f.released(receipt ? 'receipt' : 'time').path, [])
})
