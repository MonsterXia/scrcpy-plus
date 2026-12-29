// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { setTimeout: delay } = require('node:timers/promises')

module.exports = async function assertions({ page, app, act, capture, audit, targets, isolatedCopy }) {
  const pixel = targets.find(item => item.platform === 'android').key
  const panel = page.locator('#panel-devices[aria-hidden="false"]')
  const flow = panel.locator('[data-automation]')
  const button = name => flow.locator('[data-action="flow-' + name + '"]')
  const json = flow.locator('[data-flow="json"]')
  const optIn = flow.locator('[data-flow="suggest-assertions"]')
  const row = flow.locator('[data-assertion-after="2"]')
  const text = row.locator('[data-flow="suggestion-text"]')
  const accept = row.locator('[data-action="flow-accept-assertion"]')
  const reject = row.locator('[data-action="flow-reject-assertion"]')
  const copy = await isolatedCopy(page, act)
  // The preceding multi-checkpoint scene finishes in English with the light theme.
  await act(page.locator('aside [data-action="settings"]'))
  const settings = page.locator('#panel-settings[aria-hidden="false"] [data-settings]')
  await act(settings.getByRole('combobox', { name: 'Language' }), 'selectOption', 'zh-CN')
  await act(settings.getByRole('combobox', { name: '主题' }), 'selectOption', 'dark')
  await page.locator('[data-workspace][data-theme="dark"]').waitFor()
  await act(page.locator('[data-navigation="devices"]'))
  const prefix = {
    version: 1,
    project: {
      apps: { demo: { android: 'com.example.app' } },
      controls: { next: { android: { label: 'Continue', role: 'Button' } } },
    },
    steps: [{ action: 'pause', ms: 25 }],
  }
  const point = { action: 'tap', orientation: 'portrait', x: 0.5, y: 0.75 }
  const target = { action: 'tap', label: 'Continue', role: 'Button' }
  let delayMs
  const check = async (tap, expected) => {
    const steps = [...prefix.steps, tap]
    if (expected) steps.push({ action: 'assert_text', text: expected, delayMs })
    await act(button('json'))
    assert.deepEqual(JSON.parse(await json.inputValue()), { ...prefix, steps })
    await act(button('close-json'))
  }
  await act(panel.locator('[data-device-row="' + pixel + '"] input'), 'check')
  await act(panel.locator('[data-action="automation"]'))
  await act(button('json'))
  await act(json, 'fill', JSON.stringify(prefix))
  await act(button('apply'))
  assert.equal(await optIn.isChecked(), false)
  await act(optIn, 'check')
  const [mirror] = await Promise.all([app.waitForEvent('window', { timeout: 8000 }), act(button('record'))])
  await button('finish').waitFor()
  await require('./mirror-window.cjs')({ mirror, page, capture, app }, 'zh-CN')
  await mirror.getByRole('button', { name: '继续' }).press('Enter')
  await flow.getByRole('status').filter({ hasText: /· 1 步/ }).waitFor()
  await page.bringToFront()
  // Leave the recorder running across the next status poll after navigation.
  await delay(1000)
  await act(button('finish'))
  await row.waitFor()
  // Dialog closes its window on keydown, so the page cannot receive keyup.
  await Promise.all([mirror.waitForEvent('close', { timeout: 8000 }), mirror.keyboard.down('Escape')])
  assert.equal(await optIn.isChecked(), false)
  assert.equal(await flow.locator('[data-assertion-after]').count(), 1)
  assert.equal(await text.inputValue(), 'Ready Android')
  delayMs = Number((await row.locator('[data-flow="assertion-delay"]').innerText()).match(/\d+/)[0])
  assert.ok(delayMs >= 150 && delayMs <= 3500)
  await row.scrollIntoViewIfNeeded()
  await capture('assertion-suggestion-zh')
  await check(point)
  await act(reject)
  await row.waitFor({ state: 'hidden' })
  await check(point)
  await act(button('undo'))
  assert.equal(await text.inputValue(), 'Ready Android')

  await act(page.locator('aside [data-action="settings"]'))
  await act(settings.getByRole('combobox', { name: '语言' }), 'selectOption', 'en-US')
  await act(settings.getByRole('combobox', { name: 'Theme' }), 'selectOption', 'light')
  await page.locator('[data-workspace][data-theme="light"]').waitFor()
  await act(page.locator('[data-navigation="devices"]'))
  await act(text, 'fill', 'Ready')
  await row.scrollIntoViewIfNeeded()
  await capture('assertion-edited-en')
  await act(accept)
  await check(point, 'Ready')
  await act(button('undo'))
  await check(point)
  await act(text, 'fill', 'Ready Android')
  await act(accept)
  await check(point, 'Ready Android')
  await act(button('edit-tap'))
  await act(button('use-target'))
  await act(button('save-tap'))
  await check(target, 'Ready Android')
  assert.deepEqual((await audit()).commands, [])

  await act(button('run'))
  await flow.locator('[data-result="fail"]').getByText(/Ready Android/).waitFor()
  const { results } = JSON.parse(await copy(button('report')))
  assert.equal(results.length, 1)
  assert.equal(results[0].device, pixel)
  assert.ok(results[0].steps[2].elapsedMs >= delayMs - 15)
  assert.deepEqual(results[0].steps.map(step => [step.index, step.action, step.ok, step.code]), [
    [1, 'pause', true, undefined], [2, 'tap', true, undefined], [3, 'assert_text', false, 'ASSERTION_FAILED'],
  ])
  const { commands, taps } = await audit()
  assert.deepEqual(commands.filter(([op]) => op.startsWith('input.')), [['input.tap', pixel]])
  assert.deepEqual(taps, [[540, 1600]])
  await flow.locator('[data-result="fail"]').scrollIntoViewIfNeeded()
  await capture('assertion-cancelled-en')
}
