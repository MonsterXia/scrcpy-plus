// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { test } = require('node:test')
const { observable, runInAction } = require('mobx')
const { setup, load, React } = require('./helpers/workspace-renderer.cjs')
const createRoot = setup()
const { act } = React
const device = { key: 'android:pixel', name: 'Pixel', state: 'ready', platform: 'android',
  transport: 'usb', connectionId: 'pixel', androidAttachment: 1 }
const owner = 'android/' + device.key
const favorite = { owner, user: '10', id: 'com.example.app' }
const project = { folder: 'lab', name: 'Smoke', version: 'a'.repeat(64) }
const snapshot = () => ({ devices: [{ id: owner, name: device.name }], projects: [project] })
const plain = value => JSON.parse(JSON.stringify(value))

async function fixture(t, { targets = [device], saved = snapshot(), library = [project], layout = 'daily' } = {}) {
  const calls = [], picks = [], preferences = []
  const store = observable({
    panel: 'home', targets, ready: true, discoveryErrors: [],
    homePreferences: { layout, start: 'last' }, homeSaving: false, homeSaveFailed: false,
    async saveHomePreferences(value) {
      preferences.push(plain(value))
      this.homePreferences = value
    },
    selectPanel(page) { this.panel = page },
    selectOverviewTarget(key) { picks.push(key); return true },
  })
  const settings = new Map([['homeRecents', saved]])
  const main = {
    async getMainStore(key) { calls.push(key); return settings.get(key) },
    async setMainStore(key, value) { settings.set(key, plain(value)) },
    async getHomeFavorites() { calls.push('favorites'); return [favorite] },
    async phoneWorkflow(request) { calls.push(request.command); return { projects: library } },
    async getDevices() { calls.push('devices'); return { targets: store.targets, errors: [] } },
  }
  const cache = new Map()
  const source = file => load('src/renderer/main/components/home/' + file, {
    '../../store': store, 'common/util': { t: key => key }, 'share/renderer/lib/util': {},
  }, { main }, cache)
  const Home = source('Home.tsx').default
  const host = document.body.appendChild(document.createElement('div'))
  const root = createRoot(host)
  t.after(async () => { await act(async () => root.unmount()); host.remove() })
  const choose = selected => picks.push(plain(selected))
  await act(async () => root.render(React.createElement(Home, { onApp: choose, onProject: choose, onShortcut: choose })))
  const row = kind => host.querySelector('[data-home="' + kind + '"]')
  const click = kind => act(async () => row(kind).click())
  return { host, calls, store, main, row, click, picks, settings, preferences, recents: source('recents.ts') }
}

test('changing Home priorities and startup only rearranges the existing records', async t => {
  const saved = snapshot()
  saved.devices.unshift({ id: 'harmony/lab', name: 'Lab', mirroredAt: 10 },
    { id: 'harmony/recent', name: 'Recent' }, { id: 'harmony/latest', name: 'Latest', mirroredAt: 20 })
  const f = await fixture(t, { saved })
  const reads = f.calls.slice()
  const groups = () => [...f.host.querySelectorAll('[data-home-group]')].map(node => node.dataset.homeGroup)
  const names = () => [...f.host.querySelectorAll('[data-home="device"] strong')].map(node => node.textContent)
  const button = id => f.host.querySelector('[data-home-layout="' + id + '"]')
  assert.equal(button('daily').getAttribute('aria-pressed'), 'true')
  assert.deepEqual(groups(), ['devices', 'apps', 'projects'])
  assert.deepEqual(names(), ['Latest', 'Lab', 'Recent', 'Pixel'])
  await act(async () => button('testing').click())
  assert.equal(button('testing').getAttribute('aria-pressed'), 'true')
  assert.deepEqual(groups(), ['projects', 'devices', 'apps'])
  assert.deepEqual(names(), saved.devices.map(entry => entry.name))
  const start = f.host.querySelector('[data-home-start]')
  await act(async () => {
    start.value = 'devices'
    start.dispatchEvent(new window.Event('change', { bubbles: true }))
  })
  await act(async () => f.host.querySelector('[data-action="home-reset"]').click())
  assert.deepEqual(f.preferences, [
    { layout: 'testing', start: 'last' }, { layout: 'testing', start: 'devices' }, { layout: 'daily', start: 'last' },
  ])
  assert.equal(start.value, 'last')
  assert.deepEqual(names(), ['Latest', 'Lab', 'Recent', 'Pixel'])
  assert.deepEqual(f.calls, reads)
  assert.deepEqual(f.picks, [])
  assert.equal(f.store.panel, 'home')
  assert.deepEqual(f.settings.get('homeRecents'), saved)
})

test('Home shortcuts pass only a destination without picking a device or running a workflow', async t => {
  for (const [layout, destination] of [['daily', 'mirror'], ['testing', 'workflow']]) {
    const f = await fixture(t, { layout })
    const reads = f.calls.slice()
    assert.deepEqual(f.picks, [])
    await act(async () => f.host.querySelector('[data-home-shortcut="' + destination + '"]').click())
    assert.deepEqual(f.picks, [{ destination }])
    assert.equal(f.store.panel, 'devices')
    assert.deepEqual(f.calls, reads)
    assert.deepEqual(f.preferences, [])
    assert.deepEqual(f.settings.get('homeRecents'), snapshot())
  }
})

test('Home prevents edits before restoration and during a save, then exposes a failed save for retry', async t => {
  const f = await fixture(t)
  const button = f.host.querySelector('[data-home-layout="testing"]')
  const reset = f.host.querySelector('[data-action="home-reset"]')
  const start = f.host.querySelector('[data-home-start]')
  for (const state of [{ ready: false }, { ready: true, homeSaving: true }]) {
    await act(async () => runInAction(() => Object.assign(f.store, state)))
    for (const control of [button, reset, start]) assert.equal(control.getAttribute('aria-disabled'), 'true')
    await act(async () => {
      button.click()
      reset.click()
      start.value = 'home'
      start.dispatchEvent(new window.Event('change', { bubbles: true }))
    })
  }
  assert.deepEqual(f.preferences, [])
  await act(async () => runInAction(() => {
    f.store.homeSaving = false
    f.store.homeSaveFailed = true
  }))
  assert.equal(f.host.querySelector('[role="alert"]').textContent, 'settingsSaveFailed')
  assert.equal(button.getAttribute('aria-pressed'), 'false')
  await act(async () => button.click())
  assert.deepEqual(f.preferences, [{ layout: 'testing', start: 'last' }])
})

test('a later overview visit preserves the last mirror time without promoting non-mirror visits', async t => {
  const saved = snapshot()
  saved.devices[0].mirroredAt = 'not a timestamp'
  const f = await fixture(t, { saved })
  const { rememberDevice, readRecents } = f.recents
  assert.deepEqual(plain(await readRecents()), snapshot())
  rememberDevice(device, [device], true)
  const mirrored = plain(await readRecents()).devices[0]
  assert.ok(Number.isSafeInteger(mirrored.mirroredAt) && mirrored.mirroredAt > 0)
  const other = { ...device, key: 'android:other', name: 'Other', connectionId: 'other' }
  rememberDevice(other, [other, device])
  assert.deepEqual(plain(await readRecents()).devices, [{ id: 'android/android:other', name: 'Other' }, mirrored])
  rememberDevice(device, [other, device])
  assert.deepEqual(plain(await readRecents()).devices, [mirrored, { id: 'android/android:other', name: 'Other' }])
})

test('Home only reads local references and navigates to an exact Android profile without launching', async t => {
  const f = await fixture(t)
  assert.deepEqual(f.calls.sort(), ['deviceProfiles', 'favorites', 'home-projects', 'homeRecents'])
  await f.click('app')
  assert.equal(f.store.panel, 'application')
  assert.equal(f.picks[0], device.key)
  assert.equal(f.picks[1].id, favorite.id)
  assert.equal(f.picks[1].user, favorite.user)
  assert.deepEqual(f.calls.slice(4), ['favorites', 'devices', 'homeRecents'])
  assert.deepEqual(f.settings.get('homeRecents'), snapshot())
})

test('Home rejects new attachments on either side, revoked favorites, lost selection and late replies', async t => {
  const f = await fixture(t)
  const changed = { ...device, androidAttachment: 2 }
  f.main.getDevices = async () => ({ targets: [changed], errors: [] })
  await f.click('device')
  assert.ok(f.host.querySelector('[role=alert]'))
  f.main.getDevices = async () => {
    runInAction(() => { f.store.targets = [changed] })
    return { targets: [device], errors: [] }
  }
  await f.click('app')
  f.main.getHomeFavorites = async () => [{ ...favorite, user: '0' }]
  await f.click('app')
  f.main.getDevices = async () => {
    f.store.selectPanel('settings')
    return { targets: [changed], errors: [] }
  }
  await f.click('device')
  assert.equal(f.store.panel, 'settings')
  assert.deepEqual(f.picks, [])
})

test('Home disables offline, duplicate and ambiguous devices and never picks a namesake', async t => {
  const f = await fixture(t, { targets: [] })
  assert.ok(f.row('device').disabled && f.row('app').disabled)
  const other = { ...device, key: 'android:other', connectionId: 'other' }
  for (const targets of [[other], [device, other], [device, device], [{ ...device, ambiguousIdentity: true }],
    [{ ...device, state: 'unauthorized' }], [{ ...device, transientIdentity: true }]]) {
    await act(async () => runInAction(() => { f.store.targets = targets }))
    assert.ok(f.row('device').disabled && f.row('app').disabled)
  }
  assert.deepEqual(f.picks, [])
})

test('deleted, replaced and duplicate projects remain removable, with no script or variable requests', async t => {
  for (const library of [[], [{ ...project, version: 'b'.repeat(64) }], [project, { ...project, folder: '' }]]) {
    const f = await fixture(t, { library })
    assert.ok(f.row('project').disabled)
    await act(async () => f.host.querySelector('[data-home-remove="project"]').click())
    assert.deepEqual(f.settings.get('homeRecents'), { ...snapshot(), projects: [] })
    assert.ok(f.row('device'))
  }
  const f = await fixture(t)
  f.main.phoneWorkflow = async () => ({ projects: [] })
  await f.click('project')
  assert.deepEqual(f.picks, [])
  assert.equal(f.store.panel, 'home')
  const g = await fixture(t)
  await g.click('project')
  assert.deepEqual(g.picks, [project])
  assert.equal(g.store.panel, 'devices')
})

test('local writes project only bounded references, serialize, and do not resurrect cleared records', async t => {
  const f = await fixture(t, { saved: { devices: [], projects: [] } })
  const { rememberDevice, rememberProject, editRecents, readRecents } = f.recents
  for (let i = 0; i < 12; i++) {
    rememberProject({ ...project, name: 'Test ' + i, variables: { token: 'secret' } })
    rememberDevice(device, [device])
  }
  const data = plain(await readRecents())
  assert.equal(data.projects.length, 8)
  assert.deepEqual(data.projects[0], { ...project, name: 'Test 11' })
  assert.deepEqual(data.devices, snapshot().devices)
  assert.equal(JSON.stringify(data).includes('secret'), false)
  rememberProject(project)
  await editRecents(() => ({ devices: [], projects: [] }))
  rememberDevice({ ...device, ambiguousIdentity: true }, [device])
  assert.deepEqual(plain(await readRecents()), { devices: [], projects: [] })
  f.main.getMainStore = async () => { throw Error('unreadable') }
  await assert.rejects(editRecents(() => snapshot()), /unreadable/)
  assert.deepEqual(f.settings.get('homeRecents'), { devices: [], projects: [] })
})

test('local favorite projection accepts existing keys and never merges Android users', () => {
  const { appFavoritesKey, favoriteReferences } = load('src/common/deviceIdentity.ts')
  const key = appFavoritesKey('android', device.key, '10')
  assert.deepEqual(plain(favoriteReferences([favorite.id, '', 1, favorite.id], key)), [favorite])
  for (const invalid of [appFavoritesKey('android', device.key), appFavoritesKey('ios', 'ios:a', '10'),
    'appFavorites/{', 'other', key + ' ']) assert.equal(favoriteReferences([favorite.id], invalid).length, 0)
})
