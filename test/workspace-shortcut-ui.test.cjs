// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { test } = require('node:test')
const { observable, runInAction } = require('mobx')
const { setup, load, React } = require('./helpers/workspace-renderer.cjs')
const createRoot = setup()
const { act } = React
const target = { key: 'android:alpha', name: 'Twin', connectionId: 'alpha', platform: 'android',
  transport: 'usb', androidAttachment: 8, state: 'ready' }
const pkg = 'org.test.notes'
const favorites = 'appFavorites/["android","android:alpha","10"]'
const mirror = { kind: 'mirror', chord: 'Ctrl+Shift+1', deviceLabel: 'Twin', deviceId: 'android/android:alpha' }
const app = { ...mirror, kind: 'app', chord: 'Ctrl+Shift+2', bundleId: pkg, androidUserId: '10' }

async function fixture(t, saved = []) {
  const settings = new Map([['workspaceShortcuts', saved], [favorites, [pkg]]])
  const store = observable({ panel: 'overview', overviewTarget: target, targets: [target],
    discoveryErrors: [], overviewTargetIsFallback: false })
  const calls = [], alerts = []
  const main = {
    getMainStore: async key => settings.get(key),
    setMainStore: async (key, value) => settings.set(key, structuredClone(value)),
    getDevices: async () => ({ targets: store.targets, errors: [] }),
    getBundles: async () => ({ names: [pkg], scope: { platform: 'android', androidUserId: '10' } }),
    runWorkspaceShortcut: async (item, device) => { calls.push([item, device]); return 'started' },
  }
  const Shortcuts = load('src/renderer/main/components/workspace/WorkspaceShortcuts.tsx', {
    '../../store': store,
    'common/util': { t: key => key },
    'share/renderer/lib/util': { notify: message => alerts.push(message) },
  }, { main }).default
  const host = document.body.appendChild(document.createElement('div'))
  const root = createRoot(host)
  t.after(async () => { await act(async () => root.unmount()); host.remove() })
  const render = key => act(async () => root.render(React.createElement(Shortcuts, { key })))
  const trigger = () => host.querySelector('[data-action=workspace-shortcuts]')
  const get = (id, selector) => host.querySelector('[data-shortcut-target="' + id + '"] ' + selector)
  const click = node => act(async () => node.click())
  const key = (digit, element = window, props = {}) => act(async () => element.dispatchEvent(new window.KeyboardEvent(
    'keydown', { key: digit === 1 ? '!' : String(digit), code: 'Digit' + digit, ctrlKey: true,
      shiftKey: true, cancelable: true, bubbles: true, ...props })))
  const edit = (id, digit, props) => key(digit, get(id, 'input'), props)
  const save = id => click(get(id, '[data-action=save-shortcut]'))
  const clear = id => click(get(id, '[data-action=clear-shortcut]'))
  const update = changes => act(async () => runInAction(() => Object.assign(store, changes)))
  await render('initial')
  return { store, settings, bindings: () => settings.get('workspaceShortcuts'), main, calls, alerts, host,
    get, edit, key, save, clear, click, open: () => click(trigger()), update, render }
}

test('edit, restore and independently clear shortcuts for a device and its Android user favorite', async t => {
  const f = await fixture(t)
  await f.open()
  await f.edit('mirror', 1)
  await f.save('mirror')
  await f.edit(pkg, 2)
  await f.save(pkg)
  assert.deepEqual(f.bindings().map(b => [b.chord, b.kind, b.androidUserId]), [
    ['Ctrl+Shift+1', 'mirror', undefined], ['Ctrl+Shift+2', 'app', '10'],
  ])
  await f.edit('mirror', 4)
  await f.save('mirror')
  await f.render('new-window')
  await f.key(1)
  await f.key(2)
  await f.key(4)
  assert.deepEqual(f.calls.map(([b, d]) => [b.kind, d.androidAttachment]), [['app', 8], ['mirror', 8]])
  await f.open()
  await f.clear('mirror')
  assert.equal(f.bindings().length, 1)
  await f.clear(pkg)
  assert.deepEqual(f.bindings(), [])
})

test('warn about reserved, invalid, search and duplicate chords without changing saved values', async t => {
  const f = await fixture(t, [mirror])
  await f.open()
  for (const [options, message] of [
    [{ code: 'F4', key: 'F4', altKey: true }, 'shortcutReserved'],
    [{ code: 'KeyI', key: 'I' }, 'shortcutReserved'],
    [{ code: 'KeyB', key: 'b', ctrlKey: false, shiftKey: false }, 'shortcutInvalid'],
    [{ code: 'KeyK', key: 'k', shiftKey: false }, 'shortcutSearchConflict'],
    [{}, 'shortcutConflict'],
  ]) {
    await f.edit(pkg, 1, options)
    assert.equal(f.host.querySelector('[role=alert]').textContent, message)
    assert.equal(f.get(pkg, '[data-action=save-shortcut]').disabled, true)
  }
  assert.deepEqual(f.bindings(), [mirror])
})

test('ignore editing, composition, modal overlays and repeated keys, keep the exact registered target', async t => {
  const f = await fixture(t, [mirror, app])
  const input = f.host.appendChild(document.createElement('input'))
  await f.key(1, input)
  await f.key(1, window, { isComposing: true })
  await f.key(1, window, { repeat: true })
  await f.open()
  await f.key(1)
  assert.equal(f.calls.length, 0)
  await f.click(f.host.querySelector('footer button'))
  const other = { ...target, key: 'android:beta', connectionId: 'beta' }
  await f.update({ overviewTarget: other, targets: [other, target], panel: 'devices' })
  await f.key(1)
  await f.key(1)
  assert.equal(f.calls.length, 1)
  assert.equal(f.calls[0][1].key, target.key)
  assert.equal(f.calls[0][1].androidAttachment, 8)
})

test('never dispatch offline, ambiguous, transient, fallback, or incomplete discovery targets', async t => {
  const f = await fixture(t, [app])
  for (const targets of [[], [target, target], [{ ...target, state: 'offline' }], [{ ...target, transientIdentity: true }],
    [{ ...target, key: 'android:other', connectionId: 'other' }], [{ ...target, androidAttachment: undefined }]]) {
    await f.update({ targets })
    await f.key(2)
  }
  await f.update({ targets: [target], discoveryErrors: ['android'] })
  await f.key(2)
  assert.equal(f.calls.length, 0)
  assert.equal(f.alerts.length, 7)
  await f.update({ discoveryErrors: [], overviewTargetIsFallback: true })
  await f.open()
  assert.equal(f.get('mirror', 'input'), null)
  await f.click(f.host.querySelector('[data-action=clear-shortcut]'))
  assert.equal(f.bindings().length, 0)
})

test('a changed user, withdrawn favorite or new attachment invalidates a draft', async t => {
  const f = await fixture(t)
  await f.open()
  await f.edit(pkg, 2)
  const original = f.main.getBundles
  f.main.getBundles = async () => ({ names: [pkg], scope: { platform: 'android', androidUserId: '11' } })
  await f.save(pkg)
  assert.equal(f.host.querySelector('[role=alert]').textContent, 'shortcutUnavailable')
  f.main.getBundles = original
  f.settings.set(favorites, [])
  await f.save(pkg)
  assert.equal(f.bindings().length, 0)
  f.main.getDevices = async () => ({ targets: [{ ...target, androidAttachment: 9 }], errors: [] })
  await f.edit('mirror', 1)
  await f.save('mirror')
  assert.equal(f.bindings().length, 0)
})

test('the developer tools accelerator is rejected when loaded from disk', async t => {
  const f = await fixture(t, [{ ...mirror, chord: 'Ctrl+Shift+I' }])
  await f.key(1, window, { code: 'KeyI', key: 'I' })
  assert.equal(f.calls.length, 0)
  await f.open()
  assert.equal(f.host.querySelector('[role=alert]').textContent, 'shortcutLoadError')
})
