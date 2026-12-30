// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { controls } = require('./device-profiles.cjs')

const pixel = { platform: 'android', key: 'android:pixel', name: 'Pixel fixture', androidAttachment: 1,
  connectionId: 'pixel', transport: 'usb', state: 'ready' }
const phone = { platform: 'ios', key: 'ios:0123456789abcdef', name: 'iPhone fixture', connectionGeneration: 1,
  connectionId: '0123456789abcdef', transport: 'usb', state: 'ready' }
const bundle = 'org.example.notes'
const favoriteKey = 'appFavorites/' + JSON.stringify(['android', pixel.key, '10'])

// Replace the phone-facing catalog, never the favorites or recents stores.
exports.simulate = audit => {
  const scope = { platform: 'android', connectionGeneration: 1, androidUserId: '10' }
  audit.catalogs = []
  const handlers = {
    'android:selectTools'(_, key) {
      if (key === null) return
      assert.equal(key, pixel.key)
      return scope.connectionGeneration
    },
    'android:getBundles'(_, key) {
      assert.equal(key, pixel.key)
      audit.catalogs.push(key)
      return { names: [bundle, bundle + '.beta'], scope }
    },
    'android:getBundleInfos'(_, key, names, owner) {
      assert.equal(key, pixel.key)
      assert.deepEqual(owner, scope)
      return names.map(bundleName => ({ bundleName, label: 'Notes', launchEntry: '.MainActivity' }))
    },
  }
  for (const channel of ['android:startBundle', 'runWorkspaceShortcut', 'ios:workspace']) {
    handlers[channel] = () => {
      audit.commands.push([channel])
      throw Error('Unexpected phone command during home navigation')
    }
  }
  return handlers
}

function workspace(context) {
  const { app, page, act, capture, disk, waitFor } = context
  const { refresh, row, language } = controls(context, [pixel, phone])
  const home = page.locator('#panel-home[aria-hidden="false"]')
  const recent = home.locator('[data-home="device"]')
  const appLink = home.locator('[data-home="app"]').filter({ hasText: bundle })
  const start = home.locator('select[data-home-start]')
  const layout = id => home.locator('[data-home-layout="' + id + '"]:enabled')
  async function checkLayout(id, startup, persisted = true) {
    const testing = id === 'testing'
    await home.locator('[data-home-layout="' + id + '"][aria-pressed="true"]').waitFor()
    assert.equal(await layout(testing ? 'daily' : 'testing').getAttribute('aria-pressed'), 'false')
    assert.equal(await start.inputValue(), startup)
    const groups = await home.locator('[data-home-group]').evaluateAll(rows => rows.map(row => row.dataset.homeGroup))
    assert.deepEqual(groups, testing ? ['projects', 'devices', 'apps'] : ['devices', 'apps', 'projects'])
    await home.locator('[data-home-shortcut="' + (testing ? 'workflow' : 'mirror') + '"]').waitFor()
    if (persisted) {
      await waitFor(async () => {
        const value = (await disk('main')).homePreferences
        return value?.layout === id && value.start === startup
      }, 'saved home preferences')
      assert.deepEqual((await disk('main')).homePreferences, { layout: id, start: startup })
    }
  }
  const navigate = id => act(page.locator('[data-navigation="' + id + '"]'), 'press', 'Enter')
  async function visit() {
    await navigate('home')
    await home.locator('h1').waitFor()
    await home.locator('[data-home-group]').nth(2).waitFor()
    await waitFor(async () => (await disk('main')).panel === 'home', 'saved home page')
  }
  async function narrow() {
    await (await app.browserWindow(page)).evaluate(win => win.setSize(960, 640))
    await page.waitForFunction(() => window.innerWidth <= 960)
  }
  async function snapshot(name) {
    const width = await home.evaluate(panel => {
      const { left, right } = panel.getBoundingClientRect()
      for (const link of panel.querySelectorAll('[data-home],[data-home-layout],[data-home-shortcut],[data-home-start]')) {
        const box = link.getBoundingClientRect()
        if (box.left < left - 1 || box.right > right + 1) throw Error('Home link exceeds panel')
      }
      return innerWidth
    })
    assert.ok(width > 0 && width <= 960)
    const saved = await disk('main')
    await capture(name, { width, preferences: saved.homePreferences, recents: saved.homeRecents, favorites: saved[favoriteKey] })
  }
  return { refresh, row, language, home, recent, appLink, navigate, visit, narrow, snapshot, start, layout, checkLayout }
}

exports.drive = async context => {
  const { page, act, capture, disk, audit, waitFor } = context
  const { refresh, row, language, home, recent, appLink, navigate, visit, narrow, snapshot,
    start, layout, checkLayout } = workspace(context)
  await narrow()
  await language('en-US', 'light')
  await visit()
  assert.match(await home.locator('h1').innerText(), /Home/)
  await checkLayout('daily', 'last', false)
  assert.deepEqual((await start.locator('option').evaluateAll(items => items.map(item => item.value))).sort(),
    ['devices', 'home', 'last'])
  assert.equal(await home.locator('[data-home]').count(), 0)
  assert.deepEqual((await audit()).catalogs, [])
  await snapshot('home-empty-en')
  await act(home.locator('[data-home-shortcut="mirror"]'), 'press', 'Enter')
  await page.locator('#panel-devices[aria-hidden="false"]').waitFor()
  await refresh([pixel, phone])
  const selection = row(1).getByRole('checkbox')
  await act(selection, 'check')
  await navigate('overview')
  const overview = page.locator('#panel-overview[aria-hidden="false"]')
  const picker = overview.locator('#workspace-device')
  const name = overview.locator('[data-overview-field="name"]')
  for (const device of [phone, pixel]) {
    await act(picker, 'selectOption', device.key)
    await name.filter({ hasText: device.name }).waitFor()
  }
  await navigate('application')
  const apps = page.locator('#panel-application[aria-hidden="false"]')
  const item = apps.locator('[data-application-item="' + bundle + '"]')
  await apps.locator('[data-application-item="' + bundle + '.beta"]').waitFor()
  await act(item)
  await act(apps.locator('[data-action="pin"]:enabled'))
  await apps.locator('[data-favorite-remove="' + bundle + '"]').waitFor()
  assert.deepEqual((await disk('main'))[favoriteKey], [bundle])
  const reads = (await audit()).catalogs
  await visit()
  await appLink.waitFor()
  assert.match(await appLink.innerText(), /Pixel fixture/)
  assert.equal(await recent.count(), 2)
  assert.deepEqual((await audit()).catalogs, reads)
  await snapshot('home-recents-en')
  await act(layout('testing'), 'press', 'Enter')
  await checkLayout('testing', 'last')
  await snapshot('home-testing-en')
  await act(recent.filter({ hasText: phone.name }), 'press', 'Enter')
  await name.filter({ hasText: phone.name }).waitFor()
  assert.equal(await picker.inputValue(), phone.key)
  await capture('home-overview-en')
  await visit()
  await act(appLink, 'press', 'Enter')
  await item.waitFor()
  assert.equal(await apps.getByRole('searchbox').inputValue(), bundle)
  assert.equal(await apps.locator('[data-application-item]:visible').count(), 1)
  assert.equal((await disk('main')).overviewTarget.key, pixel.key)
  await capture('home-filter-en')
  await language('zh-CN', 'dark')
  assert.ok(await selection.isChecked())
  assert.deepEqual((await audit()).commands, [])
  const session = page.locator('#panel-devices[aria-hidden="false"] [data-session-row="' + pixel.key + '"]')
  await act(row(0).locator('[data-action="start-device"]'))
  await session.getByText('已连接', { exact: true }).waitFor()
  await visit()
  await appLink.waitFor()
  assert.match(await home.locator('h1').innerText(), /首页/)
  await checkLayout('testing', 'last')
  await act(layout('daily'), 'press', 'Space')
  await checkLayout('daily', 'last')
  await snapshot('home-recents-zh')
  await act(layout('testing'), 'press', 'Enter')
  await checkLayout('testing', 'last')
  await act(start, 'selectOption', 'home')
  await waitFor(async () => (await start.inputValue()) === 'home', 'home as startup page')
  await checkLayout('testing', 'home')
  await snapshot('home-testing-zh')
  await navigate('devices')
  await session.getByText('已连接', { exact: true }).waitFor()
  assert.ok(await selection.isChecked())
  assert.deepEqual((await audit()).commands, [['start', pixel.key]])
  await capture('home-selection-zh')
  await act(session.locator('[data-action="stop"]'))
  await row(0).locator('input:enabled').waitFor()
  assert.deepEqual((await audit()).commands, [['start', pixel.key], ['stop', pixel.key]])
  assert.equal((await disk('main')).panel, 'devices')
}

exports.restored = async context => {
  const { page, act, disk, audit, waitFor } = context
  const { home, recent, appLink, narrow, snapshot, checkLayout } = workspace(context)
  await narrow()
  await page.locator('html[lang="zh-CN"] [data-theme="dark"]').first().waitFor()
  // Check the startup page before performing any navigation on the second launch.
  await appLink.waitFor()
  await checkLayout('testing', 'home')
  assert.ok(await appLink.isDisabled())
  assert.match(await appLink.innerText(), /已离线.*重新连接/)
  assert.equal(await recent.count(), 2)
  for (const device of [pixel, phone]) {
    const link = recent.filter({ hasText: device.name })
    await link.waitFor()
    assert.ok(await link.isDisabled())
    assert.match(await link.innerText(), /已离线.*重新连接/)
  }
  const saved = (await disk('main')).homeRecents
  assert.deepEqual(saved.devices.map(item => item.id).sort(), ['android/' + pixel.key, 'ios/' + phone.key])
  assert.deepEqual(saved.projects, [])
  await snapshot('home-offline-zh')
  await act(home.locator('[data-action="home-clear"]'), 'press', 'Enter')
  await waitFor(async () => (await disk('main')).homeRecents.devices.length === 0, 'cleared recents')
  await recent.first().waitFor({ state: 'detached' })
  assert.equal(await recent.count(), 0)
  await appLink.waitFor()
  assert.deepEqual((await disk('main'))[favoriteKey], [bundle])
  await checkLayout('testing', 'home')
  await snapshot('home-cleared-zh')
  await act(home.locator('[data-action="home-reset"]'), 'press', 'Enter')
  await checkLayout('daily', 'last')
  assert.deepEqual((await disk('main'))[favoriteKey], [bundle])
  const { commands, details, catalogs } = await audit()
  assert.deepEqual({ commands, details, catalogs }, { commands: [], details: [], catalogs: [] })
  await snapshot('home-reset-zh')
}
