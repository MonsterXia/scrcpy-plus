// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')

const forEachPlatform = value => ({ android: value, harmony: value, ios: value })
const project = {
  apps: { shop: forEachPlatform('com.example.app') },
  controls: {
    back: forEachPlatform({ label: 'Cancel', role: 'Button' }),
    next: { ...forEachPlatform({ label: 'Continue', role: 'Button' }),
      android: { resourceId: 'com.example.app:id/confirm' } },
    coupon: forEachPlatform({ label: 'Redeem coupon', role: 'Button' }),
    // Continue also names an Android link. iOS has no mapping for this alias.
    action: { android: { label: 'Continue' } },
  },
}
const platforms = ['android', 'harmony', 'ios']
const entries = {
  checkout: { app: 'shop', anchor: 'back', controls: {
    next: { platforms }, coupon: { platforms, exceptions: ['ios'] }, action: { platforms },
  } },
  offers: { app: 'shop', anchor: 'coupon', controls: { next: { platforms: ['android'] } } },
}
const steps = [{ action: 'tap', control: 'next' }]
const saved = { version: 1, project: { ...project, entries }, steps }

module.exports = async function projectEntries({ page, act, capture, targets, audit, disk, flow, button, field }) {
  const dialog = page.getByRole('dialog')
  const open = button('entries')
  const save = dialog.locator('[data-entry-save]')
  const businessPage = dialog.locator('[data-entry-page]')
  const read = dialog.locator('[data-entry-read]')
  const cell = (key, platform) =>
    dialog.locator('[data-entry-control="' + key + '"] [data-entry-device="' + platform + '"]')
  const decision = platform => cell('coupon', platform).locator('[data-entry-decision]')
  const requestLog = async () => {
    const { commands, workflowDiscoveries } = await audit()
    return { commands, workflowDiscoveries }
  }
  const offline = await requestLog()
  const library = await disk('phone-workflows')
  const history = await disk('phone-workflow-history')
  const name = 'Entry checklist'
  const row = field('saved').filter({ hasText: name })
  const device = target => flow.locator('[data-flow-device="' + target.key + '"]')
  const [android, ios] = targets
  async function close() {
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'detached' })
    assert.ok(await open.evaluate(el => document.activeElement === el))
  }
  async function configure(key) {
    const { app, anchor, controls } = entries[key]
    await act(dialog.locator('[data-entry-key]'), 'fill', key)
    await act(dialog.locator('[data-entry-app]'), 'selectOption', app)
    await act(dialog.locator('[data-entry-anchor]'), 'selectOption', anchor)
    for (const [alias, rule] of Object.entries(controls)) {
      await act(dialog.locator('[data-entry-add]'), 'selectOption', alias)
      const row = dialog.locator('[data-entry-rule="' + alias + '"]')
      for (const platform of platforms) {
        const select = row.locator('[data-entry-platform="' + platform + '"]')
        assert.equal(await select.inputValue(), 'required')
        if (!rule.platforms.includes(platform)) await act(select, 'selectOption', 'skip')
        else if (rule.exceptions?.includes(platform)) await act(select, 'selectOption', 'optional')
      }
    }
    if (key === 'checkout') {
      await capture('entries-edit-zh')
    } else {
      const alias = dialog.locator('[data-entry-key]')
      await act(alias, 'fill', 'checkout')
      await act(save)
      assert.match(await dialog.getByRole('alert').innerText(), /别名须唯一/)
      await act(alias, 'fill', key)
    }
    await act(save)
    assert.equal(await businessPage.inputValue(), key)
  }
  async function check(key, devices, expected) {
    const before = await requestLog()
    await act(businessPage, 'selectOption', key)
    assert.deepEqual(await requestLog(), before)
    await act(read)
    await dialog.locator('[data-entry-control="next"] [data-entry-device="android"][data-status="' +
      expected.next[0] + '"]').waitFor()
    for (const [alias, [pixel, iphone]] of Object.entries(expected)) {
      assert.equal(await cell(alias, 'android').getAttribute('data-status'), pixel)
      assert.equal(await cell(alias, 'ios').getAttribute('data-status'), iphone)
    }
    assert.doesNotMatch(await dialog.innerText(), /android:pixel|0123456789abcdef|Ready Android|Ready iOS/)
    // Each applicable device contributes one hierarchy between two app
    // checks. No mirror, screenshot, input or app launch is needed.
    const after = await requestLog()
    const commands = after.commands.slice(before.commands.length)
    assert.equal(commands.length, devices.length * 3)
    for (const target of devices)
      assert.deepEqual(commands.filter(([, key]) => key === target.key).map(([op]) => op),
        ['apps.top', 'layout.dump', 'apps.top'])
    return after
  }

  // Timeline left all three simulated devices checked. Configure both
  // pages without a selection, then save, clear and reload the script.
  await act(button('select'))
  assert.equal(await flow.locator('[data-flow-device]:checked').count(), 0)
  await act(button('json'))
  await act(field('json'), 'fill', JSON.stringify({ version: 1, project, steps }))
  await act(button('apply'))
  await act(open)
  await page.keyboard.press('Tab')
  assert.ok(await dialog.evaluate(el => el.contains(document.activeElement)))
  await configure('checkout')
  await act(dialog.locator('[data-entry-new]'))
  await configure('offers')
  await act(dialog.locator('[data-entry-edit]'))
  const remove = dialog.locator('[data-entry-delete]')
  await act(remove)
  const prompt = page.getByRole('alertdialog')
  await prompt.waitFor()
  assert.ok(await prompt.locator('[data-confirm-cancel]').evaluate(el => document.activeElement === el))
  await page.keyboard.press('Escape')
  await prompt.waitFor({ state: 'detached' })
  assert.ok(await remove.evaluate(el => document.activeElement === el))
  await page.keyboard.press('Escape')
  assert.equal(await businessPage.inputValue(), 'offers')
  assert.ok(await read.isDisabled())
  assert.match(await dialog.innerText(), /可离线编辑/)
  await close()
  await act(button('library'))
  await act(field('name'), 'fill', name)
  await act(button('save'))
  await row.waitFor()
  const persisted = await disk('phone-workflows')
  assert.deepEqual(persisted.scripts.find(item => item.name === name), { name, script: saved })
  await act(button('clear'))
  assert.equal(await open.count(), 0)
  await act(row.locator('[data-action="flow-load"]'))
  await act(button('library'))
  await act(button('json'))
  assert.deepEqual(JSON.parse(await field('json').inputValue()), saved)
  await act(button('close-json'))
  assert.deepEqual(await requestLog(), offline)

  const checkout = { next: ['found', 'found'], coupon: ['missing', 'exception'], action: ['verify', 'verify'] }
  for (const target of [android, ios]) await act(device(target), 'check')
  await act(open)
  assert.deepEqual(await requestLog(), offline)
  const checked = await check('checkout', [android, ios], checkout)
  assert.match(await dialog.innerText(), /找到 2 · 疑似缺失 1 · 平台例外 1 · 证据不足 2/)
  assert.match(await dialog.locator('[data-entry-control="next"] h3').innerText(), /关联步骤 1/)
  assert.match(await cell('action', 'android').innerText(), /匹配到多个控件/)
  assert.match(await cell('action', 'ios').innerText(), /缺少应用或控件映射/)
  await act(decision('android'), 'selectOption', 'reviewed')
  await act(decision('ios'), 'selectOption', 'ignored')
  assert.equal(await cell('coupon', 'android').getAttribute('data-status'), 'missing')
  assert.equal(await cell('coupon', 'ios').getAttribute('data-status'), 'exception')
  await capture('entries-zh')
  await cell('coupon', 'android').scrollIntoViewIfNeeded()
  await capture('entries-review-zh')
  assert.deepEqual(await requestLog(), checked)
  const offers = await check('offers', [android], { next: ['verify', 'skip'] })
  assert.match(await cell('next', 'android').innerText(), /无法确认当前应用和页面锚点/)
  assert.equal(await dialog.locator('[data-entry-summary]').count(), 2)
  assert.ok(await dialog.locator('[data-entry-summary]').evaluateAll(items => items.every(item => {
    const box = item.getBoundingClientRect()
    const container = item.parentElement.getBoundingClientRect()
    return box.height >= 24 && box.top >= container.top && box.bottom <= container.bottom + 1
  })))
  await capture('entries-unreached-zh')
  await act(dialog.locator('[data-entry-summary="checkout"]'))
  assert.equal(await businessPage.inputValue(), 'checkout')
  assert.equal(await decision('android').inputValue(), 'reviewed')
  assert.equal(await decision('ios').inputValue(), 'ignored')
  await close()
  assert.deepEqual(await requestLog(), offers)

  await act(page.locator('aside [data-action="settings"]'))
  const settings = page.locator('#panel-settings[aria-hidden="false"] [data-settings]')
  await act(settings.getByRole('combobox', { name: '语言' }), 'selectOption', 'en-US')
  await act(settings.getByRole('combobox', { name: 'Theme' }), 'selectOption', 'light')
  await page.locator('[data-workspace][data-theme="light"]').waitFor()
  await act(page.locator('[data-navigation="devices"]'))
  await act(open)
  assert.equal(await dialog.locator('[data-entry-decision]').count(), 0)
  assert.deepEqual(await requestLog(), offers)
  const last = await check('checkout', [android, ios], checkout)
  assert.equal(await decision('android').inputValue(), 'pending')
  assert.equal(await decision('ios').inputValue(), 'pending')
  assert.match(await dialog.innerText(), /Found 2 · Possibly missing 1 · Platform exceptions 1 · Inconclusive 2/)
  await capture('entries-en')
  await close()
  assert.deepEqual(await disk('phone-workflows'), persisted)
  assert.deepEqual(await disk('phone-workflow-history'), history)
  await act(button('library'))
  await act(row.locator('[data-action="flow-delete"]'))
  await act(row.locator('[data-action="flow-delete-confirm"]'))
  await row.waitFor({ state: 'detached' })
  assert.deepEqual(await disk('phone-workflows'), library)
  assert.deepEqual(await requestLog(), last)
}
