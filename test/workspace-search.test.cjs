// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { test } = require('node:test')
const { observable, runInAction } = require('mobx')
const { setup, load, React } = require('./helpers/workspace-renderer.cjs')
const createRoot = setup()
const { act } = React
const directory = 'src/renderer/main/components/'
const twins = ['alpha', 'beta'].map((id, index) => ({
  platform: 'android', key: 'android:' + id, connectionId: id, name: 'Twins',
  transport: 'usb', state: 'ready', androidAttachment: index + 1,
}))

async function fixture(t, devices = twins, locale = 'en-US') {
  const names = {
    ...require('../src/share/common/langs/' + locale + '.json'),
    ...require('../src/common/langs/' + locale + '.json'),
  }
  const calls = [], jumps = []
  const store = observable({
    targets: devices, discoveryErrors: [], application: { sysBundle: false },
    panel: 'devices', overviewTarget: null,
    selectOverviewTarget(key) { calls.push(key); this.overviewTarget = this.targets.find(d => d.key === key); return true },
    selectPanel(page) { calls.push(page); this.panel = page },
  })
  const main = {
    setMainStore: async () => {},
    getMainStore: async () => devices.map(phone => ({
      id: phone.platform + '/' + phone.key, alias: '实验室', favorite: false,
    })),
    getDevices: async () => ({ targets: store.targets, errors: [] }),
  }
  const cache = new Map()
  const source = file => load(directory + file, {
    '../../store': store, 'common/util': { t: key => names[key] },
    'share/renderer/lib/util': {},
  }, { main }, cache)
  const Search = source('workspace/WorkspaceSearch.tsx').default
  const { indexApps, connectionKey, useAppFilter, ApplicationJump } = source('application/appSearch.ts')
  const host = document.body.appendChild(document.createElement('div'))
  const root = createRoot(host)
  t.after(async () => { await act(async () => root.unmount()); host.remove() })
  await act(async () => root.render(React.createElement(Search, { onJump: app => jumps.push(app) })))
  const input = () => host.querySelector('[role=combobox]')
  const key = (key, options = {}) => act(async () => (input() || document.activeElement).dispatchEvent(
    new window.KeyboardEvent('keydown', { bubbles: true, cancelable: true, key, ...options }),
  ))
  const type = value => act(async () => {
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(input(), value)
    input().dispatchEvent(new window.Event('input', { bubbles: true }))
  })
  const rows = () => Array.from(host.querySelectorAll('[role=option]'), el => el.textContent)
  const index = (phone, apps) => indexApps(connectionKey(phone), apps)
  return { host, root, store, calls, jumps, main, input, key, type, rows, index, useAppFilter, ApplicationJump, names }
}

test('Ctrl/Cmd+K, empty workspace, keyboard selection and restoration', async t => {
  const f = await fixture(t, [])
  const trigger = f.host.querySelector('button')
  trigger.focus()
  const closed = f.host.appendChild(document.createElement('dialog'))
  closed.setAttribute('aria-modal', 'true')
  await f.key('k', { altKey: true, ctrlKey: true })
  assert.equal(f.input(), null)
  await f.key('k', { metaKey: true })
  assert.equal(document.activeElement, f.input())
  assert.ok(f.host.textContent.includes(f.names.targetNotConnected))
  await f.key('Tab')
  assert.equal(document.activeElement.textContent, f.names.close)
  await f.key('Escape')
  assert.equal(document.activeElement, trigger)
  await f.key('K', { ctrlKey: true })
  await f.key('ArrowUp')
  await f.key('Enter')
  assert.deepEqual(f.calls, ['settings'])
})

test('assistant search works offline in both languages and preserves the separate settings link', async t => {
  for (const locale of ['en-US', 'zh-CN']) {
    const f = await fixture(t, [], locale)
    for (const label of [f.names.workspaceAssistant, f.names.settings]) {
      await f.key('k', { ctrlKey: true })
      await f.type(label)
      await f.key('ArrowDown')
      await f.key('Enter')
    }
    assert.deepEqual(f.calls, ['assistant', 'settings'])
    await act(async () => f.root.unmount())
  }
})

test('quality analysis opens from offline search', async t => {
  const f = await fixture(t, [])
  await f.key('k', { ctrlKey: true })
  await f.type(f.names.workspaceQuality)
  await f.key('ArrowDown')
  await f.key('Enter')
  assert.deepEqual(f.calls, ['quality'])
})

test('test projects are searchable offline without opening a script or loading a phone', async t => {
  const f = await fixture(t, [], 'zh-CN')
  await f.key('k', { ctrlKey: true })
  await f.type(f.names.workspaceProjects)
  await f.key('ArrowDown')
  await f.key('Enter')
  assert.deepEqual(f.calls, ['projects'])
})

test('the device tools hub is searchable in both locales even without a connected phone', async t => {
  for (const language of ['en-US', 'zh-CN']) {
    const f = await fixture(t, [], language)
    await f.key('k', { ctrlKey: true })
    await f.type(f.names.workspaceDeviceTools)
    await f.key('ArrowDown')
    await f.key('Enter')
    assert.deepEqual(f.calls, ['tools'])
    await act(async () => f.root.unmount())
  }
})

test('duplicate aliases require a choice, then navigate to the selected device only', async t => {
  const f = await fixture(t, twins, 'zh-CN')
  await f.key('k', { ctrlKey: true })
  await f.type('实验室')
  assert.equal(f.rows().length, 2)
  assert.ok(f.rows()[1].includes('实验室 · 2 — Twins'))
  await f.key('Enter')
  assert.deepEqual(f.calls, [])
  await f.key('ArrowDown')
  await f.key('ArrowDown')
  await f.key('Enter', { isComposing: true })
  assert.deepEqual(f.calls, [])
  await f.key('Enter')
  assert.deepEqual(f.calls, [twins[1].key, 'overview'])
})

test('reordering, removal and new attachments cannot redirect an existing choice', async t => {
  const f = await fixture(t)
  await f.key('k', { ctrlKey: true })
  await f.type('Logcat')
  assert.equal(f.rows().length, 2)
  await f.key('ArrowDown')
  await act(async () => runInAction(() => { f.store.targets = [twins[1]] }))
  await f.key('Enter')
  assert.ok(f.host.querySelector('[role=alert]'))
  await act(async () => runInAction(() => { f.store.targets = twins }))
  await f.key('Enter')
  assert.deepEqual(f.calls, [])
  await f.key('ArrowUp')
  f.main.getDevices = async () => ({ targets: [{ ...twins[1], androidAttachment: 99 }], errors: [] })
  await f.key('Enter')
  assert.deepEqual(f.calls, [])
  assert.ok(f.host.querySelector('[role=alert]'))
})

test('Esc cancels an in-flight tool jump, and a failed backend never navigates', async t => {
  const f = await fixture(t)
  await f.key('k', { ctrlKey: true })
  await f.type('Logcat')
  await f.key('ArrowUp')
  let finish
  f.main.getDevices = () => new Promise(resolve => { finish = resolve })
  await f.key('Enter')
  await f.key('Escape')
  await act(async () => finish({ targets: twins, errors: [] }))
  assert.deepEqual(f.calls, [])
  await f.key('k', { ctrlKey: true })
  await f.type('Logcat')
  await f.key('ArrowDown')
  f.main.getDevices = async () => ({ targets: twins, errors: ['android'] })
  await f.key('Enter')
  assert.deepEqual(f.calls, [])
  assert.ok(f.host.querySelector('[role=alert]'))
})

test('local app results include each owner and recheck the exact package and user only on commit', async t => {
  const f = await fixture(t)
  const app = { id: 'org.example.notes', name: 'Notes', user: '10' }
  const beta = { ...app, id: app.id + '.beta' }
  for (const phone of twins) f.index(phone, [app, beta])
  const reads = []
  f.main.getBundles = async (key, system, query) => {
    reads.push([key, query.androidUserId])
    return { names: [app.id, beta.id], scope: { platform: 'android', androidUserId: app.user } }
  }
  await f.key('k', { ctrlKey: true })
  await f.type('NOTES')
  assert.equal(f.rows().length, 4)
  assert.ok(f.rows()[2].includes('实验室 · 2'))
  await f.type('ORG.EXAMPLE')
  await f.key('ArrowUp')
  await f.key('ArrowUp')
  assert.deepEqual(reads, [])
  await f.key('Enter')
  assert.deepEqual(reads, [[twins[1].key, app.user]])
  assert.deepEqual(f.calls, [twins[1].key, 'application'])
  const jump = f.jumps[0]
  function Filter() {
    const filter = f.useAppFilter(jump.connection, app.user)
    return [app, beta].filter(item => filter.matches(item.id, item.name)).map(item => item.id).join(',')
  }
  await act(async () => f.root.render(React.createElement(f.ApplicationJump.Provider, { value: jump }, React.createElement(Filter))))
  assert.equal(f.host.textContent, app.id)
})

test('missing package, changed Android user and duplicate device keys fail closed', async t => {
  const f = await fixture(t)
  const app = { id: 'org.notes', name: 'Notes', user: '10' }
  f.index(twins[0], [app])
  await f.key('k', { ctrlKey: true })
  await f.type(app.id)
  for (const [names, androidUserId] of [[['org.notes.beta'], '10'], [[app.id], '11']]) {
    f.main.getBundles = async () => ({ names, scope: { platform: 'android', androidUserId } })
    await f.key('ArrowDown')
    await f.key('Enter')
    assert.ok(f.host.querySelector('[role=alert]'))
  }
  await act(async () => runInAction(() => { f.store.targets = [twins[0], twins[0]] }))
  assert.deepEqual(f.rows(), [])
  assert.deepEqual(f.calls, [])
})

test('cached apps and validation follow the current system-app setting across devices', async t => {
  const f = await fixture(t)
  const app = { id: 'org.notes', name: 'Notes', user: '10', system: true }
  runInAction(() => { f.store.application.sysBundle = true })
  f.index(twins[0], [app])
  f.index(twins[1], [{ ...app, system: false }])
  await f.key('k', { ctrlKey: true })
  await f.type(app.id)
  assert.equal(f.rows().length, 2)
  await f.key('ArrowDown')
  await act(async () => runInAction(() => { f.store.application.sysBundle = false }))
  assert.equal(f.rows().length, 1)
  assert.ok(f.rows()[0].includes('实验室 · 2'))
  await f.key('Enter')
  assert.deepEqual(f.calls, [])
  const requests = []
  f.main.getBundles = async (key, system) => {
    requests.push([key, system])
    return { names: [app.id], scope: { platform: 'android', androidUserId: app.user } }
  }
  await f.key('ArrowDown')
  await f.key('Enter')
  assert.deepEqual(requests, [[twins[1].key, false]])
  assert.deepEqual(f.calls, [twins[1].key, 'application'])
})

const harmony = ['first', 'second'].map(key => ({
  platform: 'harmony', key, name: 'Twins', connectionId: key, transport: 'usb', state: 'ready', connectionGeneration: 1,
}))
const click = (f, selector) => act(async () => f.host.querySelector(selector).click())

test('browse all local guides without discovery or device actions and restore the same query and selection', async t => {
  const f = await fixture(t, [], 'zh-CN')
  const opener = f.host.querySelector('button')
  opener.focus()
  let discoveries = 0
  f.main.getDevices = () => { discoveries++; throw Error('offline') }
  await f.key('k', { metaKey: true })
  await f.type('offline help')
  const rows = [...f.host.querySelectorAll('[data-guide]')]
  assert.equal(rows.length, 17)
  for (const row of rows) {
    const key = row.dataset.guide
    await f.key('ArrowDown')
    assert.equal(f.input().getAttribute('aria-activedescendant'), row.id)
    await f.key('Enter')
    const guide = f.host.querySelector('[data-guide-open]')
    assert.equal(guide.dataset.guideOpen, key)
    assert.ok(guide.querySelector('p[id]').textContent.length > 10)
    if (key === 'contrast') assert.match(guide.querySelector('[data-guide-requires]').textContent, /Android.+WDA/)
    if (key === 'connection') assert.ok(guide.textContent.includes(f.names.diagTitle))
    assert.ok(document.activeElement.hasAttribute('data-guide-back'))
    if (['ports', 'remote', 'layout', 'ocr', 'contrast', 'localization', 'ios', 'connection'].includes(key)) {
      assert.ok(guide.querySelector('[data-guide-requires]'))
      assert.equal(f.host.querySelector('[data-guide-jump]'), null)
    }
    await f.key('Escape')
    assert.equal(f.input(), document.activeElement)
    assert.equal(f.input().value, 'offline help')
    assert.equal(f.input().getAttribute('aria-activedescendant'), row.id)
  }
  await f.key('Escape')
  assert.equal(document.activeElement, opener)
  assert.equal(discoveries, 0)
  assert.deepEqual(f.calls, [])
  assert.deepEqual(f.jumps, [])
})

test('locating a subfeature focuses the exact control without activating it', async t => {
  const f = await fixture(t, [])
  let actions = 0
  for (const [page, keys] of [['settings', ['theme', 'language', 'hdc', 'mcp']], ['devices', ['package', 'automation']]]) {
    const panel = f.host.appendChild(document.createElement('section'))
    panel.id = 'panel-' + page
    for (const key of keys) {
      const control = panel.appendChild(document.createElement('button'))
      control.dataset.searchTarget = key
      control.onclick = () => actions++
      await f.key('k', { ctrlKey: true })
      await f.type('离线帮助')
      await click(f, '[data-guide="' + key + '"]')
      assert.equal(f.calls.length, 0)
      await click(f, '[data-guide-jump]')
      assert.deepEqual(f.calls.splice(0), [page])
      assert.equal(document.activeElement, control)
    }
  }
  assert.equal(actions, 0)
})

test('Harmony guides verify the chosen device, reject changed generations and never activate the tool', async t => {
  const f = await fixture(t, [...twins, ...harmony])
  const panel = f.host.appendChild(document.createElement('section'))
  panel.id = 'panel-overview'
  const button = panel.appendChild(document.createElement('button'))
  button.dataset.searchTarget = 'ports'
  let clicks = 0, reads = 0
  button.onclick = () => clicks++
  f.main.getDevices = async () => {
    reads++
    return { targets: [harmony[0], { ...harmony[1], connectionGeneration: reads === 1 ? 2 : 1 }], errors: [] }
  }
  await f.key('k', { ctrlKey: true })
  await f.type('端口不通')
  assert.equal(f.rows().length, 2)
  await f.key('ArrowUp')
  await f.key('Enter')
  assert.equal(reads, 0)
  assert.match(f.host.querySelector('[data-guide-open]').textContent, /HarmonyOS · 实验室 · 2/)
  await click(f, '[data-guide-jump]')
  assert.ok(f.host.querySelector('[role=alert]'))
  assert.equal(f.input(), document.activeElement)
  await f.key('Enter')
  assert.deepEqual(f.calls, [])
  await f.key('ArrowUp')
  await f.key('Enter')
  await click(f, '[data-guide-jump]')
  assert.deepEqual(f.calls, ['second', 'overview'])
  assert.equal(document.activeElement, button)
  assert.equal(reads, 2)
  assert.equal(clicks, 0)
})

test('cancel verification and expire the open guide if its device is replaced, without selecting a fallback', async t => {
  const f = await fixture(t, harmony)
  await f.key('k', { ctrlKey: true })
  await f.type('remote control')
  await f.key('ArrowDown')
  await f.key('Enter')
  let finish
  f.main.getDevices = () => new Promise(resolve => { finish = resolve })
  await click(f, '[data-guide-jump]')
  await f.key('Escape')
  await act(async () => finish({ targets: harmony, errors: [] }))
  assert.equal(f.input(), document.activeElement)
  await f.key('Enter')
  assert.ok(f.host.querySelector('[data-guide-open]'))
  await act(async () => runInAction(() => { f.store.targets[0] = { ...harmony[0], connectionGeneration: 3 } }))
  assert.ok(f.host.querySelector('[role=alert]'))
  await f.key('Enter')
  assert.equal(f.input(), document.activeElement)
  await act(async () => runInAction(() => { f.store.discoveryErrors = ['harmony'] }))
  await click(f, '[data-guide="remote"]')
  assert.ok(f.host.textContent.includes(f.names.searchGuideHarmony))
  assert.equal(f.host.querySelector('[data-guide-jump]'), null)
  assert.deepEqual(f.calls, [])
})
