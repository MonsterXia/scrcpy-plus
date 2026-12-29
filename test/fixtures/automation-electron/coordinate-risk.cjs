// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')

module.exports = async function coordinateRisk({ page, app, act, capture, audit, targets }) {
  const pixel = targets.find(item => item.platform === 'android').key
  const panel = page.locator('#panel-devices[aria-hidden="false"]')
  const flow = panel.locator('[data-automation]')
  const field = name => flow.locator('[data-flow="' + name + '"]')
  const button = name => flow.locator('[data-action="flow-' + name + '"]')
  const risk = number => flow.locator('[data-tap-risk="' + number + '"]')
  const load = async script => {
    await act(button('json'))
    await act(field('json'), 'fill', JSON.stringify(script))
    await act(button('apply'))
  }
  const check = async script => {
    await act(button('json'))
    assert.deepEqual(JSON.parse(await field('json').inputValue()), script)
    await act(button('close-json'))
  }
  const project = {
    apps: { demo: { android: 'com.example.app' } },
    controls: { next: { ios: { label: 'Next', role: 'Button' } } },
  }
  const prefix = [
    { action: 'tap', platform: 'ios', control: 'next' },
    { action: 'tap', platform: 'ios', x: 0.4, y: 0.6 },
    { action: 'tap', orientation: 'landscape', x: 0.2, y: 0.3 },
  ]
  const point = { action: 'tap', orientation: 'portrait', x: 0.5, y: 0.75 }
  const target = { action: 'tap', label: 'Continue', role: 'Button' }
  const script = last => ({ version: 1, project, steps: [...prefix, last] })
  await act(panel.locator('[data-device-row="' + pixel + '"] input'), 'check')
  await act(panel.locator('[data-action="automation"]'))
  await load({ version: 1, project, steps: prefix })
  const [mirror] = await Promise.all([app.waitForEvent('window', { timeout: 8000 }), act(button('record'))])
  await button('finish').waitFor()
  await act(mirror.getByRole('button', { name: 'Continue' }))
  await flow.getByRole('status').filter({ hasText: /· 1 step/ }).waitFor()
  await page.bringToFront()
  await act(button('finish'))
  await flow.locator('[data-step="tap"]').nth(3).waitFor()
  await mirror.close()
  await check(script(point))

  async function review(locale) {
    await act(button('run'))
    await risk(3).locator('[data-risk-conflict]').waitFor()
    assert.deepEqual(await flow.locator('[data-tap-risk]').evaluateAll(rows => rows.map(row => row.dataset.tapRisk)), ['3', '4'])
    assert.equal(await risk(3).locator('[data-risk-suggestion]').count(), 0)
    assert.equal(await risk(4).locator('[data-risk-conflict]').count(), 0)
    const suggestion = await risk(4).locator('[data-risk-suggestion]').innerText()
    assert.match(suggestion, /Continue/)
    assert.match(suggestion, /Button/)
    assert.ok(await button('risk-run').isVisible())
    assert.ok(await button('risk-cancel').isVisible())
    if (locale) await capture('coordinate-risk-' + locale)
  }
  await review('en')
  await page.keyboard.press('Tab')
  assert.ok(await flow.getByRole('dialog').evaluate(el => el.contains(document.activeElement)))
  await page.keyboard.press('Escape')
  await risk(3).waitFor({ state: 'hidden' })
  assert.ok(await button('run').evaluate(el => el === document.activeElement))
  await check(script(point))

  await act(page.locator('aside [data-action="settings"]'))
  const settings = page.locator('#panel-settings[aria-hidden="false"] [data-settings]')
  await act(settings.getByRole('combobox', { name: 'Language' }), 'selectOption', 'zh-CN')
  await act(settings.getByRole('combobox', { name: '主题' }), 'selectOption', 'dark')
  await page.locator('[data-workspace][data-theme="dark"]').waitFor()
  await act(page.locator('[data-navigation="devices"]'))
  await review('zh')
  await act(button('risk-cancel'))
  for (const undo of [true, false]) {
    await review()
    await act(risk(4).locator('[data-action="flow-risk-edit"]'))
    assert.equal(await field('orientation').inputValue(), 'portrait')
    assert.equal(await field('y').inputValue(), '0.75')
    await act(button('use-target'))
    await act(button('save-tap'))
    await check(script(target))
    if (undo) {
      await act(button('undo'))
      await check(script(point))
    }
  }
  // Drop the deliberately conflicting step and the unused alias. The
  // remaining iOS-only point must not affect this Android run.
  for (const index of [2, 0])
    await act(flow.locator('[data-step]').nth(index).getByRole('button', { name: '移除步骤' }))
  assert.deepEqual((await audit()).commands, [])
  await act(button('run'))
  await flow.locator('[data-result="executed"]').waitFor()
  assert.deepEqual((await audit()).taps, [[540, 1600]])
  await capture('coordinate-repaired')

  // Exercise explicit confirmation separately with a known safe point.
  const kept = { version: 1, steps: [{ ...point, y: 2 / 3 }] }
  await load(kept)
  await act(button('run'))
  await risk(1).waitFor()
  assert.equal(await risk(1).locator('[data-risk-suggestion]').count(), 0)
  assert.deepEqual((await audit()).taps, [[540, 1600]])
  await act(button('risk-run'))
  await flow.locator('[data-result="executed"]').waitFor()
  assert.deepEqual((await audit()).taps, [[540, 1600], [540, 1600]])
  await check(kept)
  await capture('coordinate-kept')
}
