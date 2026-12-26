// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const phones = ['one', 'two', 'other'].map(id => ({
  key: 'android:' + id, connectionId: id, platform: 'android', name: 'Twins', transport: 'usb', state: 'ready',
}))
function controls({ page, app, act, capture }, inventory = phones) {
  const panel = page.locator('#panel-devices[aria-hidden="false"]')
  const row = index => panel.locator('[data-device-row="' + inventory[index].key + '"]')
  const refresh = async devices => {
    await app.evaluate((_, next) => globalThis.mirrorInventory.splice(0, Infinity, ...next), devices)
    await act(panel.locator('[data-action="refresh-devices"]'))
    await panel.locator('[data-action="refresh-devices"]:enabled').waitFor()
    assert.equal(await panel.locator('[data-device-row]').count(), devices.length)
  }
  let checkedEditor = false
  const edit = async (index, alias, favorite, active = false) => {
    const source = active ? panel.locator('[data-session-row="' + inventory[index].key + '"]') : row(index)
    const button = source.locator('[data-action="edit-profile"]')
    await act(button)
    const dialog = page.getByRole('dialog')
    if (!checkedEditor) {
      checkedEditor = true
      await dialog.waitFor()
      await capture(await page.locator('html').getAttribute('lang') + '-profile-editor')
      await page.keyboard.press('Escape')
      await dialog.waitFor({ state: 'hidden' })
      assert.ok(await button.evaluate(element => document.activeElement === element))
      await act(button)
    }
    const input = dialog.getByRole('textbox')
    await act(input, 'fill', alias)
    assert.equal(await input.inputValue(), alias.slice(0, 40))
    const checkbox = dialog.getByRole('checkbox')
    if (await checkbox.isChecked() !== favorite) await act(checkbox)
    await act(dialog.locator('[data-action="save-profile"]'))
    await dialog.waitFor({ state: 'hidden' })
  }
  const language = async (locale, color) => {
    await act(page.locator('aside [data-action="settings"]'))
    const settings = page.locator('#panel-settings[aria-hidden="false"]')
    await act(settings.getByRole('combobox', { name: /^(Language|语言)$/ }), 'selectOption', locale)
    await page.locator('html[lang="' + locale + '"]').waitFor({ state: 'attached' })
    await act(settings.getByRole('combobox', { name: /^(Theme|主题)$/ }), 'selectOption', color)
    await page.locator('[data-workspace][data-theme="' + color + '"]').waitFor()
    await act(page.locator('[data-navigation="devices"]'))
  }
  return { panel, row, refresh, edit, language }
}
exports.controls = controls

exports.drive = async context => {
  const { panel, row, refresh, edit, language } = controls(context)
  const { act, capture, page, disk } = context
  await language('en-US', 'light')
  await refresh(phones.slice(0, 2))
  await act(row(0).getByRole('checkbox'), 'check')
  await edit(1, 'X'.repeat(70), true)
  assert.ok(await row(0).getByRole('checkbox').isChecked())
  assert.equal(await panel.locator('[data-device-row]').first().getAttribute('data-device-row'), phones[1].key)
  await capture('long-alias')
  await edit(1, 'Lab', true)
  await edit(0, 'Lab', false)
  await capture('duplicate-alias')
  await act(panel.locator('[data-action="automation"]'))
  await page.getByText(/Lab · 1.*Twins.*Android/).first().waitFor()
  await capture('automation-alias')
  await act(panel.locator('[data-action="automation"]'))
  await act(page.locator('[data-navigation="overview"]'))
  const options = page.locator('#workspace-device option')
  await options.first().waitFor({ state: 'attached' })
  assert.deepEqual(await options.allTextContents(), ['Lab · 1 — Twins', 'Lab · 2 — Twins'])
  await capture('overview-alias')
  await act(page.locator('[data-navigation="devices"]'))
  await refresh([phones[2]])
  assert.doesNotMatch(await row(2).innerText(), /Lab/)
  await capture('replacement')
  await refresh([])
  assert.equal((await disk('main')).deviceProfiles.length, 2)
}

exports.restored = async context => {
  const { panel, row, refresh, edit, language } = controls(context)
  const { capture, disk, act, audit } = context
  await language('zh-CN', 'dark')
  await refresh(phones.slice(0, 2))
  await row(1).locator('[data-favorite="true"]').waitFor()
  assert.match(await row(1).innerText(), /Lab · 2/)
  await capture('restored-favorite')
  for (const index of [0, 1]) await act(row(index).locator('[data-action="start-device"]'))
  const sessions = panel.locator('[data-session-row]')
  await sessions.nth(1).waitFor()
  assert.equal(await sessions.first().getAttribute('data-session-row'), phones[1].key)
  await edit(1, '实验室', false, true)
  assert.equal(await sessions.first().getAttribute('data-session-row'), phones[0].key)
  assert.deepEqual((await audit()).commands, [['start', phones[0].key], ['start', phones[1].key]])
  await capture('renamed')
  for (let i = 0; i < 2; i++) await act(sessions.first().locator('[data-action="stop"]'))
  await edit(1, '', false)
  await edit(0, '', false)
  assert.deepEqual((await disk('main')).deviceProfiles, [])
  assert.match(await row(1).innerText(), /Twins · 2/)
  await capture('cleared')
}
