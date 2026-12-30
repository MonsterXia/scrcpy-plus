// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { setup, load, React } = require('./helpers/workspace-renderer.cjs')
const { act } = React
const createRoot = setup()
const phone = { key: 'one', name: 'Phone', platform: 'android', transport: 'usb', state: 'ready', androidAttachment: 1 }
const active = { deviceKey: phone.key, platform: phone.platform, state: 'running', firstMirror: { generation: 1, phase: 'operated' } }

async function guide(t, overrides = {}) {
  const writes = [], calls = []
  const main = { async setMainStore(...args) { writes.push(args) } }
  const { default: Guide, sameAttachment } = load('src/renderer/main/components/devices/FirstMirror.tsx',
    { 'common/util': { t: key => key } }, { main })
  const host = document.body.appendChild(document.createElement('div'))
  const root = createRoot(host)
  t.after(async () => { await act(async () => root.unmount()); host.remove() })
  const query = selector => host.querySelector(selector)
  const button = action => query('[data-action="first-mirror-' + action + '"]')
  const props = {
    targets: [], sessions: [], errors: [], busy: false, open: true, unavailable: false,
    toggle(open) { render({ open }) }, label: key => key,
    start: device => calls.push(['start', device.key]), focus: session => calls.push(['focus', session.deviceKey]),
    demo: () => calls.push('demo'), diagnose: platform => calls.push(['diagnose', platform]),
  }
  function render(values) {
    Object.assign(props, values)
    root.render(React.createElement(Guide, props))
  }
  const update = values => act(async () => render(values))
  const click = node => act(async () => { assert.ok(node); node.click() })
  const choose = platform => click(query('[data-first-platform="' + platform + '"]'))
  const phase = () => query('[data-first-mirror]')?.dataset.firstPhase
  await update(overrides)
  return { phase, update, choose, query, button, click, calls, writes, main, sameAttachment }
}

test('multiple phones require a choice and disconnect cannot silently switch phones', async t => {
  const other = { ...phone, key: 'two' }
  const f = await guide(t, { targets: [phone, other], sessions: [active] })
  await f.choose('android')
  assert.equal(f.button('start'), null)
  assert.equal(f.button('finish'), null)
  const select = f.query('select')
  await act(async () => {
    select.value = 'two'
    select.dispatchEvent(new window.Event('change', { bubbles: true }))
  })
  assert.equal(f.phase(), 'ready')
  assert.deepEqual(f.calls, [])
  await f.click(f.button('start'))
  assert.deepEqual(f.calls, [['start', 'two']])
  await f.update({ targets: [phone] })
  assert.equal(f.phase(), 'lost')
  assert.equal(f.button('finish'), null)
  await f.update({ targets: [other] })
  assert.equal(f.phase(), 'ready')
  assert.ok(f.sameAttachment(other, [phone, other]))
  for (const invalid of [[], [other, other], [phone], [{ ...other, androidAttachment: 2 }],
    [{ ...other, state: 'unauthorized' }], [{ ...other, ambiguousIdentity: true }]])
    assert.equal(f.sameAttachment(other, invalid), false)
})

test('display and control evidence must belong to a current, unique, running GUI', async t => {
  const f = await guide(t, { targets: [phone] })
  await f.choose('android')
  for (const [session, phase] of [[{ ...active, firstMirror: undefined }, 'waiting'],
    [{ ...active, firstMirror: { generation: 2, phase: 'operated' } }, 'waiting'],
    [{ ...active, state: 'authorizing' }, 'authorize'], [{ ...active, state: 'starting' }, 'waiting'],
    [{ ...active, cleanupOnly: true }, 'lost'], [{ ...active, platform: 'ios' }, 'lost'],
    [{ ...active, state: 'error' }, 'lost'], [{ ...active, state: 'stopping' }, 'lost']]) {
    await f.update({ sessions: [session] })
    assert.equal(f.phase(), phase)
    assert.equal(f.button('finish'), null)
    assert.equal(!!f.button('start'), session.state === 'error')
  }
  await f.update({ sessions: [active, active] })
  assert.equal(f.phase(), 'lost')
  await f.update({ sessions: [active], errors: ['android'] })
  assert.equal(f.phase(), 'lost')
  await f.update({ errors: ['ios'], unavailable: true })
  assert.equal(f.phase(), 'lost')
  await f.update({ unavailable: false })
  assert.equal(f.phase(), 'operated')
  for (const extra of [{ ambiguousIdentity: true }, { state: 'offline' }, { androidAttachment: 0 },
    { androidAttachment: 1.25 }, { state: 'unauthorized' }]) {
    await f.update({ targets: [{ ...phone, ...extra }] })
    assert.equal(f.button('finish'), null)
  }
  assert.deepEqual(f.calls, [])
})

test('demo, diagnostics and focusing never advance the guide, skip writes one boolean and restores focus', async t => {
  const f = await guide(t, { targets: [{ ...phone, transport: 'emulator' }, { ...phone, platform: 'ios', transport: 'receiver' }] })
  await f.choose('ios')
  await f.click(f.button('demo'))
  await f.click(f.button('diagnose'))
  assert.equal(f.phase(), 'connect')
  await f.choose('android')
  assert.equal(f.phase(), 'connect')
  await f.update({ targets: [phone], sessions: [{ ...active, firstMirror: { generation: 1, phase: 'painted' } }] })
  await f.click(f.button('focus'))
  assert.equal(f.phase(), 'painted')
  assert.deepEqual(f.calls, ['demo', ['diagnose', 'ios'], ['focus', 'one']])
  assert.deepEqual(f.writes, [])
  await f.click(f.button('skip'))
  assert.deepEqual(f.writes, [['firstMirrorDismissed', true]])
  assert.equal(document.activeElement, f.button('open'))
  await f.click(f.button('open'))
  assert.equal(document.activeElement.dataset.firstPlatform, 'android')
  assert.equal(f.phase(), 'choose')
  f.main.setMainStore = async () => { throw Error('read-only') }
  await f.click(f.button('skip'))
  assert.ok(f.query('[role="alert"]'))
  assert.ok(f.button('open'))
})

test('only new profiles open the guide automatically and failed preference reads stay untouched', async () => {
  for (const [saved, open] of [[{}, true], [{ firstMirrorDismissed: true }, false],
    [{ panel: 'devices' }, false], [{ panel: 'overview' }, false], [{ failed: 'panel' }, false],
    [{ failed: 'firstMirrorDismissed' }, false]]) {
    const writes = []
    const store = load('src/renderer/main/store/index.ts', {
      '../../lib/util': { setMainStore(key) { writes.push(key) } },
      'share/renderer/store/BaseStore': class {}, 'share/renderer/lib/util': { setMemStore() {} },
      './settings': { Settings: class {} }, './application': { Application: class {} },
      './process': { Process: class {} }, './layout': { Layout: class {} },
    }, {
      setTimeout: () => 0,
      main: {
        async getMainStore(key) { if (key === saved.failed) throw Error('read failed'); return saved[key] },
        async getDevices() { return { targets: [], errors: [] } },
      },
    }).default
    await new Promise(setImmediate)
    assert.equal(store.ready, true)
    assert.equal(store.firstMirrorOpen, open)
    assert.equal(writes.includes('firstMirrorDismissed'), false)
    assert.equal(store.panel, saved.panel ?? 'devices')
  }
})
