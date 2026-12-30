// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')

module.exports = async function guidance({ app, page, act, capture, disk }, phone, locale) {
  const panel = page.locator('#panel-devices[aria-hidden="false"]')
  const row = panel.locator('[data-device-row]')
  const start = row.locator('[data-action="start-device"]')
  const count = panel.locator('#available-devices-heading span')
  async function refresh(devices) {
    await app.evaluate((_, next) => globalThis.mirrorInventory.splice(0, Infinity, ...next), devices)
    await act(panel.locator('[data-action="refresh-devices"]'))
    await panel.locator('[data-action="refresh-devices"]:enabled').waitFor()
  }
  {
    const zh = locale === 'zh-CN'
    const theme = zh ? 'dark' : 'light'
    await act(page.locator('aside [data-action="settings"]'))
    const settings = page.locator('#panel-settings[aria-hidden="false"]')
    await act(settings.getByRole('combobox', { name: /^(Language|语言)$/ }), 'selectOption', locale)
    await page.locator('html[lang="' + locale + '"]').waitFor({ state: 'attached' })
    await act(settings.getByRole('combobox', { name: /^(Theme|主题)$/ }), 'selectOption', theme)
    await page.locator('[data-workspace][data-theme="' + theme + '"]').waitFor()
    await act(page.locator('[data-navigation="devices"]'))
    await refresh([])
    await panel.getByText(/Android.*(鸿蒙|HarmonyOS)/).waitFor()
    await panel.getByText(/USB.*iPhone/).waitFor()
    await capture(locale + '-empty')
    await app.evaluate(() => {
      globalThis.diagnosticFixture = {
        android: [{ stage: 'usb', result: 'listed', count: 0 }, { stage: 'adb', result: 'timeout' },
          { stage: 'identity', result: 'noPhone' }],
      }
    })
    const diagnose = panel.locator('[data-action="diagnose"]')
    await act(diagnose)
    const dialog = page.getByRole('dialog')
    await dialog.getByText(zh ? /检查超时/ : /Timed out/).waitFor()
    await capture(locale + '-diagnosis-empty')
    await app.evaluate(() => {
      globalThis.diagnosticFixture.android = [{ stage: 'usb', result: 'denied' },
        { stage: 'adb', result: 'listed', count: 1 }, { stage: 'adb', key: 'android:demo', result: 'authorized' }]
    })
    await act(dialog.locator('[data-action="retest"]'))
    await dialog.getByText(zh ? /已授权调试/ : /Debugging authorized/).waitFor()
    await capture(locale + '-diagnosis-android')
    await app.evaluate(() => {
      globalThis.diagnosticFixture.harmony = [
        { stage: 'hdc', result: 'confirmed' },
        { stage: 'control', key: 'first', result: 'controlFailed' },
        { stage: 'capture', key: 'second', result: 'jpegFallback' },
        { stage: 'paint', key: 'second', result: 'confirmed' },
      ]
    })
    await act(dialog.locator('select'), 'selectOption', 'harmony')
    await dialog.getByText(zh ? /UITest 连接失败/ : /UITest connection failed/).waitFor()
    await dialog.getByText(/JPEG/).waitFor()
    await capture(locale + '-diagnosis-harmony')
    const control = page.locator('[data-result="controlFailed"] [data-action="troubleshoot"]')
    await act(control)
    const help = page.locator('[data-help="troubleshooting"][data-topic="control"]')
    await help.waitFor()
    assert.match(await help.innerText(), /UITest/)
    assert.match(await help.locator('[data-privacy]').innerText(), /UDID/)
    await capture(locale + '-diagnosis-troubleshooting')
    await page.keyboard.press('Escape')
    await help.waitFor({ state: 'detached' })
    assert.ok(await control.evaluate(button => document.activeElement === button))
    await act(control)
    await app.evaluate(() => { globalThis.diagnosticFixture.harmony[1] = { stage: 'capture', key: 'first', result: 'reconnecting' } })
    await act(page.locator('[data-action="help-retest"]'))
    assert.equal(await dialog.locator('select').inputValue(), 'harmony')
    await dialog.getByText(zh ? /正在重连/ : /Reconnecting/).waitFor()
    await dialog.getByText(/JPEG/).waitFor()
    await capture(locale + '-diagnosis-reconnect')
    await app.evaluate(() => {
      const key = 'ios:0123456789abcdef'
      globalThis.diagnosticFixture.ios = [
        { stage: 'trust', key, result: 'trustRequired' },
        { stage: 'install', key, result: 'versionOk' },
        { stage: 'launch', key, result: 'manual' },
      ]
    })
    await act(dialog.locator('select'), 'selectOption', 'ios')
    await dialog.getByText(zh ? /解锁 iPhone/ : /Unlock iPhone/).waitFor()
    assert.doesNotMatch(await dialog.innerText(), /0123456789abcdef|@/)
    await capture(locale + '-diagnosis-ios')
    await app.evaluate(() => {
      globalThis.diagnosticFixture.ios = [
        { stage: 'wda', key: 'ios:0123456789abcdef', result: 'confirmed', action: 'screenshots', generation: 3 },
        { stage: 'replay', key: 'ios:0123456789abcdef', result: 'unchecked' },
      ]
    })
    await act(dialog.locator('[data-action="retest"]'))
    await dialog.locator('[data-open-ios="screenshots"]').waitFor()
    assert.doesNotMatch(await dialog.innerText(), /0123456789abcdef|@/)
    await capture(locale + '-diagnosis-screenshots')
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'hidden' })
    assert.ok(await diagnose.evaluate(button => document.activeElement === button))
    const serial = phone.key.slice(4)
    await refresh([{ ...phone, name: serial, connectionId: serial, state: 'unauthorized' }])
    await row.getByText(zh ? /解锁 iPhone 并信任此电脑/ : /Unlock iPhone and trust this computer/).waitFor()
    assert.equal(await count.innerText(), '0')
    assert.match(await panel.locator('[data-device-counts]').innerText(), /1.*0/)
    assert.ok(await row.getByRole('checkbox').isDisabled())
    assert.ok(await start.isDisabled())
    assert.ok(!(await row.ariaSnapshot()).includes(serial))
    await capture(locale + '-trust')
    await refresh([phone])
    await row.getByText(zh ? /已签名并运行的 WDA/ : /signed, running WDA/).waitFor()
    assert.equal(await count.innerText(), '1')
    assert.ok(await start.isEnabled())
    await capture(locale + '-ready')
    await act(start)
    await panel.getByText(zh ? /均在投屏/ : /All discovered devices are mirroring/).waitFor()
    assert.equal(await count.innerText(), '0')
    assert.match(await panel.locator('[data-device-counts]').innerText(), /1.*1/)
    await capture(locale + '-running')
    await require('./mirror-displays.cjs').drive({ page, app, act, capture, disk }, locale)
    await act(panel.locator('[data-action="stop"]'))
    await start.waitFor()
  }
}
