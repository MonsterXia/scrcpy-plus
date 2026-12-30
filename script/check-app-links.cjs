// SPDX-License-Identifier: MIT
// After desktop builds and Doctor: node script/check-app-links.cjs
const assert = require('node:assert/strict')
const path = require('node:path')

const target = {
  platform: 'android', key: 'android:links-test', name: 'Links fixture', state: 'ready',
  connectionGeneration: 11, androidAttachment: 5, transport: 'usb',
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
  const fixture = globalThis.links = { target, opens: [], unexpected: [] }
  const handlers = {
    getDevices: () => ({ targets: [fixture.target], errors: [] }),
    getDeviceOverview: () => ({ name: target.name, osVersion: 'Android 16' }),
    'android:selectTools': (_, key) => key === target.key ? fixture.target.connectionGeneration : undefined,
    'android:getBundles': () => ({
      names: apps,
      scope: { platform: 'android', connectionGeneration: fixture.target.connectionGeneration, androidUserId: '10' },
    }),
    'android:getBundleInfos': (_, key, names) => names.map(bundleName => ({
      bundleName, label: 'Same title', icon: '', system: false, versionName: '1',
    })),
    openAppLink(_, id, request) {
      const { key, app, platform, connectionGeneration, androidUserId } = request
      fixture.opens.push({
        key, app, platform, connectionGeneration, androidUserId,
        valid: !!id && request.url === link && request.marker === marker,
      })
      return { receipt: 'accepted', state: 'matched', foreground: app }
    },
  }
  const register = ipcMain.handle.bind(ipcMain)
  ipcMain.handle = (name, fn) => {
    if (Object.hasOwn(handlers, name)) return register(name, handlers[name])
    if (name.startsWith('android:') || ['showScreencast', 'diagnoseDevices', 'phoneWorkflow'].includes(name)) {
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
    feature: 'app-links', scope: 'Electron UI, simulated Android discovery, catalog and link IPC',
    fixture: __filename, target: target.key,
    // ariaSnapshot can include even password field values. Keep synthetic
    // query data out of the evidence, including the confirmation backdrop.
    redactSnapshot(snapshot) {
      const safe = snapshot.replaceAll(link, base)
      assert.ok(!/fixture-only|private-fragment/.test(safe))
      return safe
    },
    cases: [
      { language: 'en-US', theme: 'light', width: 960 },
      { language: 'zh-CN', theme: 'dark', width: 960 },
    ],
    async drive({ app, page, run, capture }) {
      const labels = require('../src/common/langs/' + run.language + '.json')
      const entry = page.locator('#panel-application[aria-hidden="false"] [data-app-links]')
      const dialog = page.getByRole('dialog', { name: labels.appLinks, exact: true })
      const form = dialog.locator('[data-link-form]')
      const field = name => form.locator('[name="' + name + '"]')
      const action = name => dialog.locator('[data-link-' + name + ']')
      const confirm = page.getByRole('alertdialog')
      const accept = confirm.locator('[data-confirm-accept]')
      const stored = () => page.evaluate(() => localStorage.getItem('appLinks.android'))
      const opens = () => app.evaluate(() => globalThis.links.opens)
      await page.locator('[data-navigation="overview"]').click()
      await page.locator('#workspace-device').selectOption(target.key)
      await page.locator('[data-navigation="application"]').click()
      await entry.filter({ hasText: labels.appLinks }).click()
      assert.ok(await action('open').isDisabled())
      await field('user').selectOption('10')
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

      await action('open').click()
      await confirm.locator('[data-confirm-cancel]:focus').waitFor()
      for (const part of [target.name, apps[1], '10', base]) assert.ok((await confirm.innerText()).includes(part))
      assert.doesNotMatch(await confirm.innerText(), /fixture-only|private-fragment/)
      await capture('confirmation')
      await page.keyboard.press('Tab')
      assert.ok(await accept.evaluate(el => document.activeElement === el))
      await page.keyboard.press('Escape')
      await action('open').and(page.locator(':focus')).waitFor()
      assert.deepEqual(await opens(), [])
      await action('open').click()
      await accept.click()
      await dialog.locator('[data-link-result][data-state="matched"]').waitFor()
      for (const part of [labels.appLinkAccepted, apps[1], labels.appLinkMatched])
        assert.ok((await action('result').innerText()).includes(part))
      await capture('matched')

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
      assert.equal(await field('user').inputValue(), '')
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
      await field('user').selectOption('10')
      await field('app').selectOption(apps[1])
      await field('url').fill(base)
      await field('marker').fill(marker)
      await action('open').click()
      await confirm.waitFor()
      await app.evaluate(({ BrowserWindow }) => {
        const fixture = globalThis.links
        fixture.target = { ...fixture.target, connectionGeneration: 12, androidAttachment: 6 }
        BrowserWindow.getAllWindows()[0].webContents.send('changeTarget')
      })
      await confirm.waitFor({ state: 'detached' })
      await dialog.waitFor({ state: 'detached' })
      await entry.click()
      await form.waitFor()
      assert.equal(await field('url').inputValue(), '')
      await capture('reattached')
      run.opens = await opens()
      assert.deepEqual(run.opens, [{
        key: target.key, platform: 'android', connectionGeneration: 11, androidUserId: '10', app: apps[1], valid: true,
      }])
      assert.deepEqual(await app.evaluate(() => globalThis.links.unexpected), [])
    },
  })
}

module.exports = { boot }
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1 })
