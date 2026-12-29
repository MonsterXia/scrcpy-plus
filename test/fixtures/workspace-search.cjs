// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')

module.exports = async function workspaceSearch({ app, page, disk, act, capture, audit, waitFor }) {
  const initial = await app.evaluate(() => globalThis.overviewInventory)
  const devices = next => app.evaluate((_, values) => {
    globalThis.overviewInventory.splice(0, Infinity, ...values)
  }, next)
  const before = await audit()
  const overview = page.locator('#panel-overview[aria-hidden="false"]')
  const picker = overview.locator('#workspace-device')
  const refresh = overview.locator('[data-action="refresh-devices"]')
  const trigger = page.locator('[data-action="workspace-search"]')
  const dialog = page.getByRole('dialog')
  const input = dialog.getByRole('combobox')
  const options = dialog.getByRole('option')
  const jump = dialog.locator('[data-guide-jump]')
  const settings = page.locator('#panel-settings[aria-hidden="false"]')
  const target = key => settings.locator('select[data-search-target="' + key + '"]')
  const focused = locator => waitFor(() => locator.evaluate(el => el === document.activeElement),
    'search focus on ' + locator)
  async function dismiss() {
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'detached' })
    await focused(trigger)
  }
  async function openGuide(query, key) {
    await focused(input)
    await act(input, 'fill', query)
    const option = dialog.locator('[role="option"][data-guide="' + key + '"]')
    await option.waitFor()
    const id = await option.getAttribute('id')
    const index = (await options.evaluateAll(items => items.map(el => el.id))).indexOf(id)
    assert.ok(index >= 0)
    for (let i = 0; i <= index; i++) await page.keyboard.press('ArrowDown')
    assert.equal(await input.getAttribute('aria-activedescendant'), id)
    await page.keyboard.press('Enter')
    const guide = dialog.locator('[data-guide-open="' + key + '"]')
    await guide.waitFor()
    assert.ok((await guide.innerText()).trim().length > 0)
    assert.ok(await overview.isVisible())
    return async () => {
      await page.keyboard.press('Escape')
      await focused(input)
      assert.equal(await input.inputValue(), query)
      assert.equal(await option.getAttribute('aria-selected'), 'true')
      assert.equal(await input.getAttribute('aria-activedescendant'), await option.getAttribute('id'))
    }
  }
  async function unavailable(query, key, content, screenshot) {
    const back = await openGuide(query, key)
    await dialog.locator('[data-guide-requires]').waitFor()
    assert.match(await dialog.innerText(), content)
    assert.equal(await jump.count(), 0)
    if (screenshot) await capture(screenshot, { query, key })
    await back()
  }
  async function setting(query, key) {
    await page.keyboard.press('Control+k')
    await openGuide(query, key)
    await act(jump)
    await dialog.waitFor({ state: 'detached' })
    await focused(target(key))
  }

  try {
    await act(page.locator('[data-navigation="overview"]'))
    const pixel = initial.find(d => d.key === 'android:pixel')
    const twin = { ...pixel, key: 'android:pixel-twin', androidAttachment: 1 }
    await devices([...initial, twin])
    await act(refresh)
    await picker.locator('option[value="' + twin.key + '"]').waitFor({ state: 'attached' })
    await act(trigger)
    await act(input, 'fill', pixel.name)
    assert.deepEqual(await options.locator('strong').allTextContents(), ['Pixel fixture · 1', 'Pixel fixture · 2'])
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('ArrowDown')
    assert.equal(await options.nth(1).getAttribute('aria-selected'), 'true')
    // The display name and key survive, but this is a different attachment.
    // Enter must not select it or fall back to the first matching name.
    await devices([...initial, { ...twin, androidAttachment: 2 }])
    await page.keyboard.press('Enter')
    await dialog.getByRole('alert').filter({ hasText: '该结果已失效' }).waitFor()
    assert.equal(await picker.inputValue(), pixel.key)
    assert.equal((await disk('main')).overviewTarget.key, pixel.key)
    await capture('search-stale-zh')
    await dismiss()

    await devices([])
    await act(refresh)
    await overview.locator('#workspace-device:disabled').waitFor()
    await act(trigger)
    await unavailable('device not detected', 'connection', /数据线与授权/, 'search-guide-zh')
    await unavailable('offline help', 'contrast', /逐像素移动/)
    assert.equal(await dialog.locator('[role="option"][data-guide]').count(), 17)
    await capture('search-results-zh')
    await dismiss()
    await setting('dark mode', 'theme')
    assert.equal(await target('theme').inputValue(), 'dark')
    await act(target('language'), 'selectOption', 'en-US')
    await act(target('theme'), 'selectOption', 'light')
    await page.locator('[data-workspace][data-theme="light"]').waitFor()
    await act(page.locator('[data-navigation="overview"]'))
    await overview.locator('#workspace-device:disabled').waitFor()
    await act(trigger)
    await unavailable('找不到设备', 'connection', /data cable/)
    await unavailable('port mapping', 'ports', /device ports/, 'search-guide-en')
    await dismiss()
    await setting('显示语言', 'language')
    assert.equal(await target('language').inputValue(), 'en-US')
    await capture('search-focus-en')
    const after = await audit()
    assert.deepEqual(after.commands, before.commands)
    assert.ok(!after.details.includes(twin.key))
    assert.equal(after.externalRequests, 0)
    assert.doesNotMatch(JSON.stringify([await disk('main'), await disk('settings')]),
      /pixel-twin|device not detected|offline help|dark mode|找不到设备|port mapping|显示语言/i)
  } finally {
    await devices(initial)
  }
}
