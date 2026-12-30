// SPDX-License-Identifier: MIT
// After desktop builds and Doctor: node script/check-app-links.cjs
const assert = require('node:assert/strict')
const path = require('node:path')

const devices = {
  android: {
    platform: 'android', key: 'android:links-test', name: 'Links fixture', state: 'ready',
    connectionGeneration: 11, androidAttachment: 5, transport: 'usb',
  },
  harmony: {
    platform: 'harmony', key: 'links-hdc', name: 'HDC fixture', state: 'ready',
    connectionGeneration: 7, transport: 'usb',
  },
  ios: {
    platform: 'ios', key: 'ios:0123456789abcdef', connectionId: '0123456789abcdef',
    name: 'iPhone fixture', state: 'ready', connectionGeneration: 17, transport: 'usb',
  },
}
const apps = ['org.example.first', 'org.example.second']
const base = 'https://example.invalid/reader'
const link = base + '?token=fixture-only&item=1#private-fragment'
const marker = 'Fixture heading'

function boot() {
  const { app, ipcMain } = require('electron')
  assert.equal(process.env.SCRCPY_PLUS_PROFILE, path.join(app.getAppPath(), 'profile'))
  assert.ok(Number(process.env.OHOS_HDC_SERVER_PORT) > 0)
  setTimeout(() => app.exit(124), 45000).unref() // Before background discovery.
  const fixture = globalThis.links = { devices, opens: [], probes: [], unexpected: [] }
  const targets = () => Object.values(devices)
  const catalog = (platform, key) => {
    const target = devices[platform]
    assert.equal(key, target.key)
    const scope = { platform, connectionGeneration: target.connectionGeneration }
    if (platform === 'android') scope.androidUserId = '10'
    return { names: apps, scope }
  }
  const details = (_, key, names) => names.map(bundleName => ({
    bundleName, label: 'Same title', icon: '', system: false, versionName: '1',
  }))
  const matched = { receipt: 'accepted', state: 'matched', foreground: apps[1] }
  const rejected = { receipt: 'rejected', state: 'rejected' }
  const disconnected = { receipt: 'unknown', state: 'disconnected' }
  const replies = {
    android: [matched],
    harmony: [matched, rejected, { receipt: 'unmatched', state: 'unmatched' }, disconnected],
    ios: [matched, { receipt: 'accepted', state: 'browser', foreground: 'com.apple.mobilesafari' }, rejected, disconnected],
  }
  const handlers = {
    getDevices: () => ({ targets: targets(), errors: [] }),
    getDeviceOverview(_, key) {
      const { name, platform } = targets().find(device => device.key === key)
      return { name, osVersion: { android: 'Android 16', harmony: 'HarmonyOS', ios: 'iOS 26' }[platform] }
    },
    'android:selectTools': (_, key) => key === devices.android.key ? devices.android.connectionGeneration : undefined,
    'android:getBundles': (_, key) => catalog('android', key),
    'android:getBundleInfos': details,
    getBundles: (_, key) => catalog('harmony', key),
    getBundleInfos: details,
    'ios:workspace'(_, key, request, id) {
      if (key !== devices.ios.key || !id || request.op !== 'apps') {
        fixture.unexpected.push('ios:workspace')
        throw Error('Unexpected iPhone operation')
      }
      return apps.map(bundleId => ({ bundleId, name: 'Same title', version: '1', user: true }))
    },
    'ios:cancelWorkspace'() {},
    checkAppLink(_, request) {
      const { platform, key, connectionGeneration } = request.platform === 'ios' ? devices.ios : devices.harmony
      if (request.platform !== platform || request.key !== key || request.connectionGeneration !== connectionGeneration ||
          Object.keys(request).length !== 3) {
        fixture.unexpected.push('invalid capability probe')
        throw Error('Unexpected capability request')
      }
      fixture.probes.push(connectionGeneration)
      if (platform === 'ios') return fixture.iosUnavailable ? 'unavailable' : 'iosWda'
      return 'viewData'
    },
    openAppLink(_, id, request) {
      const { key, app, platform, connectionGeneration, androidUserId } = request
      fixture.opens.push({
        key, app, platform, connectionGeneration,
        ...(Object.hasOwn(request, 'androidUserId') ? { androidUserId } : {}),
        valid: !!id && request.url === link && request.marker === marker,
      })
      return replies[platform].shift()
    },
  }
  const register = ipcMain.handle.bind(ipcMain)
  ipcMain.handle = (name, fn) => {
    if (Object.hasOwn(handlers, name)) return register(name, handlers[name])
    if (name.startsWith('android:') || name.startsWith('ios:') ||
        ['startBundle', 'showScreencast', 'diagnoseDevices', 'phoneWorkflow', 'openIosMirror', 'iosSetup'].includes(name)) {
      return register(name, () => {
        fixture.unexpected.push(name)
        throw Error('Unexpected device operation')
      })
    }
    register(name, fn)
  }
  require(path.resolve(__dirname, '..', require('../package.json').main))
}

async function main() {
  const { runScreenshotProbe } = await import('./lib/screenshot-probe.mjs')
  await runScreenshotProbe({
    feature: 'app-links', scope: 'Electron UI, simulated Android, HarmonyOS and USB iPhone discovery, catalogs and link IPC',
    fixture: __filename, target: devices.android.key,
    // ariaSnapshot can include even password field values. Keep synthetic
    // query data out of the evidence, including the confirmation backdrop.
    redactSnapshot(snapshot) {
      const safe = snapshot.replaceAll(link, base)
      assert.ok(!/fixture-only|private-fragment/.test(safe))
      return safe
    },
    cases: Object.keys(devices).flatMap(variant => [
      { variant, language: 'en-US', theme: 'light', width: 960 },
      { variant, language: 'zh-CN', theme: 'dark', width: 960 },
    ]),
    async drive({ app, page, run, capture }) {
      const target = devices[run.variant]
      const android = target.platform === 'android'
      const ios = target.platform === 'ios'
      const labels = require('../src/common/langs/' + run.language + '.json')
      const entry = page.locator('#panel-application[aria-hidden="false"] [data-app-links]')
      const dialog = page.getByRole('dialog', { name: labels.appLinks, exact: true })
      const form = dialog.locator('[data-link-form]')
      const field = name => form.locator('[name="' + name + '"]')
      const action = name => dialog.locator('[data-link-' + name + ']')
      const confirm = page.getByRole('alertdialog')
      const accept = confirm.locator('[data-confirm-accept]')
      const stored = () => page.evaluate(platform => localStorage.getItem('appLinks.' + platform), target.platform)
      const opens = () => app.evaluate(() => globalThis.links.opens)
      const probes = () => app.evaluate(() => globalThis.links.probes)
      const hints = { android: labels.appLinkAndroidHint, harmony: labels.appLinkHarmonyHint, ios: labels.appLinkIosHint }
      const hint = form.getByText(hints[target.platform], { exact: true })
      async function ready() {
        await hint.waitFor()
        await form.locator('select[name="app"]:enabled').waitFor()
      }
      async function review() {
        const before = (await probes()).length
        await action('open').click()
        await confirm.waitFor()
        if (!android) assert.equal((await probes()).length, before + 1)
      }
      await page.locator('[data-navigation="overview"]').click()
      await page.locator('#workspace-device').selectOption(target.key)
      await page.locator('[data-navigation="application"]').click()
      await entry.filter({ hasText: labels.appLinks }).click()
      assert.ok(await action('open').isDisabled())
      await ready()
      if (android) await field('user').selectOption('10')
      else {
        assert.equal(await field('user').count(), 0)
        assert.equal((await probes()).at(-1), target.connectionGeneration)
      }
      for (const id of apps) {
        const option = await field('app').locator('option[value="' + id + '"]').textContent()
        assert.ok(option.includes('Same title') && option.includes(id))
      }
      await field('app').selectOption(apps[1])
      await field('url').fill(link)
      assert.equal(await field('url').getAttribute('type'), 'password')
      assert.ok(await action('open').isDisabled())
      await field('marker').fill(marker)
      const preview = await action('preview').innerText()
      for (const part of ['https', 'example.invalid', 'reader', 'token', 'item']) assert.ok(preview.includes(part))
      assert.ok(preview.includes(labels.appLinkSensitive))
      assert.doesNotMatch(preview, /fixture-only|private-fragment/)
      assert.ok(await form.evaluate(el => el.scrollWidth <= el.clientWidth + 1))
      assert.ok(await dialog.evaluate(el => [...el.querySelectorAll('footer button')].every(button => {
        const rect = button.getBoundingClientRect()
        return rect.top >= 0 && rect.bottom <= innerHeight && button.scrollWidth <= button.clientWidth
      })), 'localized footer fits')
      await capture('preview')

      await review()
      await confirm.locator('[data-confirm-cancel]:focus').waitFor()
      for (const part of [target.name, apps[1], base]) assert.ok((await confirm.innerText()).includes(part))
      if (android) assert.ok((await confirm.innerText()).includes('10'))
      assert.doesNotMatch(await confirm.innerText(), /fixture-only|private-fragment/)
      await capture('confirmation')
      await page.keyboard.press('Tab')
      assert.ok(await accept.evaluate(el => document.activeElement === el))
      await page.keyboard.press('Escape')
      await action('open').and(page.locator(':focus')).waitFor()
      assert.deepEqual(await opens(), [])
      const checks = [['matched', labels.appLinkAccepted, apps[1], labels.appLinkMatched]]
      if (ios) checks.push(['browser', labels.appLinkAccepted, 'com.apple.mobilesafari', labels.appLinkBrowser])
      if (!android) checks.push(['rejected', labels.appLinkRejected, labels.unknown, labels.appLinkNotChecked])
      if (target.platform === 'harmony') checks.push(['unmatched', labels.appLinkNoMatch, labels.unknown, labels.appLinkNotChecked])
      if (!android) checks.push(['disconnected', labels.appLinkUnknown, labels.unknown, labels.appLinkDisconnected])
      for (const [index, [state, receipt, foreground, outcome]] of checks.entries()) {
        await review()
        await accept.click()
        await dialog.locator('[data-link-result][data-state="' + state + '"]').waitFor()
        assert.deepEqual(await action('result').locator(':scope > *').allTextContents(), [
          receipt, labels.appLinkForeground.replace('{{app}}', foreground), outcome,
        ])
        assert.equal((await opens()).length, index + 1)
        await capture(state)
      }

      await field('title').fill('Reader fixture')
      await action('save').click()
      await action('edit').waitFor()
      assert.ok((await stored()).includes('Reader fixture'))
      assert.doesNotMatch(await stored(), /fixture-only|private-fragment|Fixture heading|token|item=1/)
      await page.keyboard.press('Escape')
      await entry.and(page.locator(':focus')).waitFor()
      await entry.click()
      await action('edit').click()
      assert.equal(await field('url').inputValue(), base)
      assert.equal(await field('app').inputValue(), apps[1])
      if (android) assert.equal(await field('user').inputValue(), '')
      assert.equal(await field('marker').inputValue(), '')
      assert.ok(await action('open').isDisabled())
      await field('title').fill('Edited fixture')
      await action('save').click()
      assert.ok((await stored()).includes('Edited fixture'))
      assert.ok(!(await stored()).includes('Reader fixture'))
      assert.equal(await action('edit').count(), 1)
      await capture('edited')
      await action('delete').click()
      await accept.click()
      await action('edit').waitFor({ state: 'detached' })
      assert.deepEqual(JSON.parse(await stored()), [])

      // Hold a confirmation across a reconnect with the same device key.
      if (android) await field('user').selectOption('10')
      await field('app').selectOption(apps[1])
      await field('url').fill(base)
      await field('marker').fill(marker)
      await review()
      await app.evaluate(({ BrowserWindow }, platform) => {
        const device = globalThis.links.devices[platform]
        device.connectionGeneration++
        if (platform === 'android') device.androidAttachment++
        BrowserWindow.getAllWindows()[0].webContents.send('changeTarget')
      }, target.platform)
      await confirm.waitFor({ state: 'detached' })
      await dialog.waitFor({ state: 'detached' })
      await entry.click()
      await ready()
      assert.equal(await field('url').inputValue(), '')
      await capture('reattached')
      if (ios) {
        // Lose the service after entering a valid link, before confirmation.
        await field('app').selectOption(apps[1])
        await field('url').fill(base)
        await field('marker').fill(marker)
        assert.ok(await action('open').isEnabled())
        await app.evaluate(() => { globalThis.links.iosUnavailable = true })
        const before = (await probes()).length
        await action('open').click()
        await form.getByText(labels.appLinkIosUnavailable, { exact: true }).waitFor()
        assert.equal((await probes()).length, before + 1)
        assert.ok(await action('open').isDisabled())
        assert.equal(await confirm.count(), 0)
        await capture('unavailable')
      }
      run.probes = await probes()
      if (android) assert.deepEqual(run.probes, [])
      else assert.equal(run.probes.at(-1), target.connectionGeneration + 1)
      run.opens = await opens()
      assert.deepEqual(run.opens, checks.map(() => ({
        key: target.key, platform: target.platform, connectionGeneration: target.connectionGeneration,
        ...(android ? { androidUserId: '10' } : {}), app: apps[1], valid: true,
      })))
      assert.deepEqual(await app.evaluate(() => globalThis.links.unexpected), [])
    },
  })
}

module.exports = { boot }
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1 })
