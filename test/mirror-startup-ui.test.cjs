// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { test } = require('node:test')
const { observable, runInAction } = require('mobx')
const { setup, load, React } = require('./helpers/workspace-renderer.cjs')
const createRoot = setup(), { act } = React
const android = { key: 'android:privateSerial', connectionId: 'privateSerial', name: 'Phone', state: 'ready',
  platform: 'android', transport: 'usb', androidUsbSource: 'adb', androidAttachment: 1 }
const ios = { key: 'ios:abcd1234', connectionId: 'abcd1234', name: 'Phone', state: 'ready',
  platform: 'ios', transport: 'usb', connectionGeneration: 1 }
const harmony = { key: 'privateHdc', connectionId: 'privateHdc', name: 'privateHdc', state: 'ready',
  platform: 'harmony', transport: 'usb', connectionGeneration: 1 }
const targets = [android, ios, harmony]
const id = item => item.platform + '/' + item.key
const group = { name: 'Bedside', layout: 'merged', ids: [id(harmony), id(ios), id(android)] }
const uuid = '925ac4c7-3322-4371-8765-17b4f88f6b9d'
const off = { phase: 'off', members: [], layoutFailed: false }
const active = (phase, statuses) => ({
  phase, rule: { ids: group.ids, enabled: phase !== 'disabled', layout: 'merged', groupId: uuid },
  members: group.ids.map((id, i) => ({ id, status: statuses[i] })), layoutFailed: false,
})

async function fixture(t, initial = off) {
  const host = document.body.appendChild(document.createElement('div'))
  const root = createRoot(host), cache = new Map(), writes = [], timers = new Set()
  const store = observable({ targets, discoveryErrors: [], targetsError: false, refreshTargets: async () => true })
  const language = load('src/share/common/i18n.ts')
  language.init({ 'en-US': require('../src/common/langs/en-US.json'), 'zh-CN': require('../src/common/langs/zh-CN.json') })
  const mocks = { '../../store': store, 'common/util': language }
  const model = { state: initial, groups: [{ ...group, extraneous: 'privateFields' }] }
  const main = {
    getMainStore: async key => key === 'deviceProfiles' ?
      [{ id: id(android), alias: 'Kitchen', favorite: true }] : model.groups,
    mirrorStartup: async request => {
      if (request.action === 'read') return model.state
      writes.push(JSON.parse(JSON.stringify(request)))
      if (request.action === 'delete') model.state = off
      else if (request.action === 'disable') model.state = { ...model.state, phase: 'disabled',
        rule: { ...model.state.rule, enabled: false } }
      else if (request.group) {
        model.groups = [{ ...group, id: uuid }]
        model.state = active('next', ['ready', 'ready', 'ready'])
      } else model.state = { ...off, phase: 'next', rule: { ids: [request.device], enabled: true, layout: 'independent' },
        members: [{ id: request.device, status: 'ready' }] }
      return model.state
    },
  }
  const globals = { main, setTimeout: callback => { timers.add(callback); return callback }, clearTimeout: token => timers.delete(token) }
  const component = name => load('src/renderer/main/components/devices/' + name, mocks, globals, cache)
  await component('deviceProfiles.ts').loadProfiles()
  const MirrorStartup = component('MirrorStartup.tsx').default
  await act(async () => root.render(React.createElement(MirrorStartup, { disabled: false })))
  t.after(async () => { await act(async () => root.unmount()); host.remove(); assert.equal(timers.size, 0) })
  const get = name => host.querySelector('[data-' + name + ']')
  const click = name => act(async () => { get(name).focus(); get(name).click() })
  const select = value => act(async () => {
    get('startup-target').value = value
    get('startup-target').dispatchEvent(new window.Event('change', { bubbles: true }))
  })
  const update = values => act(async () => runInAction(() => Object.assign(store, values)))
  const escape = () => act(async () => document.activeElement.dispatchEvent(
    new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })))
  const poll = () => act(async () => {
    assert.equal(timers.size, 1)
    const [next] = timers
    timers.delete(next)
    next()
  })
  const states = name => Array.from(host.querySelectorAll('[data-startup-' + name + ']'),
    row => row.getAttribute('data-startup-' + name))
  const opener = host.querySelector('[data-action="mirror-startup"]')
  assert.equal(timers.size, 0)
  await act(async () => { opener.focus(); opener.click() })
  return { get, click, select, update, escape, poll, states, writes, opener, host, main, model, timers, language }
}

test('auto-start is opt-in and a device selection survives reordering but never transfers to a namesake', async t => {
  const f = await fixture(t)
  assert.equal(f.get('startup-phase').dataset.startupPhase, 'off')
  assert.equal(f.get('startup-save').disabled, true)
  assert.match(f.get('startup-device').textContent, /Kitchen.*Phone/)
  await f.select('d0')
  assert.deepEqual(f.states('preview'), ['ready'])
  assert.equal(f.get('startup-layout').dataset.startupLayout, 'independent')
  await f.update({ targets: [{ ...android, key: 'android:other', connectionId: 'other' }, ios] })
  assert.deepEqual(f.states('preview'), ['missing'])
  assert.equal(f.get('startup-target').value, '')
  assert.equal(f.get('startup-save').disabled, true)
  await f.update({ targets: [ios, android] })
  assert.equal(f.get('startup-target').value, 'd1')
  await act(async () => f.language.i18n.locale('zh-CN'))
  assert.equal(f.opener.textContent, '自动投屏')
  assert.match(f.get('startup-save').textContent, /保存并启用/)
  assert.deepEqual(f.writes, [])
  await f.click('startup-save')
  assert.deepEqual(f.writes, [{ action: 'save', device: id(android) }])
  assert.equal(f.get('startup-phase').dataset.startupPhase, 'next')
  assert.equal(document.activeElement, f.get('startup-phase'))
  assert.equal(f.get('startup-target').value, '')
  assert.match(f.get('startup-save').textContent, /替换规则/)
  assert.doesNotMatch(f.host.innerHTML, /privateSerial|privateHdc|abcd1234|privateFields/)
  await f.escape()
  assert.equal(document.activeElement, f.opener)
  assert.equal(f.timers.size, 0)
})

test('group preview requires all stable authorized devices in saved order and updates with discovery', async t => {
  const f = await fixture(t)
  await f.select('g0')
  assert.equal(f.get('startup-layout').dataset.startupLayout, 'merged')
  for (const [values, expected] of [
    [{ targets: [{ ...android, androidUsbSource: 'direct' }, ios, harmony] }, ['ready', 'ready', 'unauthorized']],
    [{ targets: [android, { ...ios, connectionGeneration: undefined }, harmony] }, ['ready', 'unavailable', 'ready']],
    [{ targets: [android, ios, { ...harmony, transientIdentity: true }] }, ['transient', 'ready', 'ready']],
    [{ targets: [android, ios, android] }, ['missing', 'ready', 'ambiguous']],
    [{ targets, discoveryErrors: ['ios'] }, ['ready', 'unavailable', 'ready']],
  ]) {
    await f.update(values)
    assert.deepEqual(f.states('preview'), expected)
    assert.equal(f.get('startup-save').disabled, true)
  }
  assert.deepEqual(f.writes, [])
  await f.update({ discoveryErrors: [] })
  assert.equal(f.get('startup-save').disabled, false)
  await f.click('startup-save')
  assert.deepEqual(f.writes, [{ action: 'save', group }])
  assert.match(f.get('startup-phase').textContent, /Bedside/)
  assert.doesNotMatch(f.host.innerHTML, /privateSerial|privateHdc|abcd1234|925ac4c7/)
  await f.select('g0')
  await f.click('startup-save')
  assert.deepEqual(f.writes[1], { action: 'save', group: { ...group, id: uuid } })
})

test('live startup reports, disable and confirmed delete keep keyboard focus and ignore a stale read', async t => {
  const f = await fixture(t, active('waiting', ['missing', 'unauthorized', 'ready']))
  assert.deepEqual(f.states('member'), ['missing', 'unauthorized', 'ready'])
  f.model.state = { ...active('attempted', ['failed', 'stopped', 'occupied']), layoutFailed: true }
  await f.poll()
  assert.deepEqual(f.states('member'), ['failed', 'stopped', 'occupied'])
  assert.match(f.get('startup-phase').textContent, /layout could not be applied/)
  const old = f.model.state
  const stale = Promise.withResolvers(), invoke = f.main.mirrorStartup
  f.main.mirrorStartup = request => request.action === 'read' ? stale.promise : invoke(request)
  await f.poll()
  f.main.mirrorStartup = invoke
  await f.click('startup-disable')
  await act(async () => stale.resolve(old))
  assert.equal(f.get('startup-phase').dataset.startupPhase, 'disabled')
  assert.equal(f.get('startup-disable'), null)
  await f.click('startup-delete')
  assert.equal(document.activeElement, f.get('confirm-cancel'))
  await f.escape()
  assert.equal(document.activeElement, f.get('startup-delete'))
  assert.deepEqual(f.writes, [{ action: 'disable' }])
  await f.click('startup-delete')
  await f.click('confirm-accept')
  assert.deepEqual(f.writes, [{ action: 'disable' }, { action: 'delete' }])
  assert.equal(f.get('startup-phase').dataset.startupPhase, 'off')
  await f.click('startup-close')
  assert.equal(document.activeElement, f.opener)
})

test('failed reads and saves never expose IPC errors, duplicate a write or report success', async t => {
  const f = await fixture(t)
  const invoke = f.main.mirrorStartup
  f.main.mirrorStartup = async () => { throw Error('privateSerial') }
  await f.poll()
  assert.equal(f.get('startup-target').disabled, true)
  assert.ok(f.host.querySelector('[role="alert"]'))
  f.main.mirrorStartup = invoke
  await f.poll()
  await f.select('d1')
  const result = Promise.withResolvers()
  let attempts = 0
  f.main.mirrorStartup = request => {
    if (request.action === 'read') return invoke(request)
    attempts++
    return result.promise
  }
  await act(async () => { f.get('startup-save').click(); f.get('startup-save').click() })
  assert.equal(attempts, 1)
  assert.equal(f.get('startup-close').disabled, true)
  await act(async () => result.reject(Error('privateSerial')))
  assert.ok(f.host.querySelector('[role="alert"]'))
  assert.equal(f.get('startup-phase').dataset.startupPhase, 'off')
  assert.equal(f.get('startup-target').value, 'd1')
  assert.doesNotMatch(f.host.innerHTML, /privateSerial/)
})

test('refresh after a stale group rejection requires reviewing the replacement before enabling', async t => {
  const f = await fixture(t, active('changed', ['ready', 'ready', 'ready']))
  await f.select('g0')
  const invoke = f.main.mirrorStartup
  f.main.mirrorStartup = async request => {
    if (request.action === 'save') throw Error('privateFields')
    return invoke(request)
  }
  await f.click('startup-save')
  assert.ok(f.host.querySelector('[role="alert"]'))
  assert.equal(f.get('startup-phase').dataset.startupPhase, 'changed')
  const replacement = { ...group, ids: [id(ios)], layout: 'independent' }
  f.model.groups = [replacement]
  f.main.mirrorStartup = invoke
  await f.click('startup-refresh')
  assert.equal(f.get('startup-target').value, '')
  assert.equal(f.get('startup-save').disabled, true)
  assert.deepEqual(f.writes, [])
  await f.select('g0')
  assert.equal(f.get('startup-layout').dataset.startupLayout, 'independent')
  assert.deepEqual(f.states('preview'), ['ready'])
  assert.match(f.get('startup-preview').textContent, /Device info available/)
})
