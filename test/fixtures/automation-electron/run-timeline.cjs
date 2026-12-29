// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')

module.exports = async function runTimeline({ page, act, capture, targets, audit, isolatedCopy }) {
  const panel = page.locator('#panel-devices[aria-hidden="false"]')
  const flow = panel.locator('[data-automation]')
  const button = name => flow.locator('[data-action="flow-' + name + '"]')
  const field = name => flow.locator('[data-flow="' + name + '"]')
  const chart = page.getByRole('dialog').locator('[data-run-timeline]')
  const event = index => chart.locator('[data-event="' + index + '"]')
  const selected = index => chart.locator('[data-selected-event="' + index + '"]')
  const copy = await isolatedCopy(page, act)
  const script = { version: 1, steps: [
    { action: 'pause', ms: 160, delayMs: 40 },
    { action: 'assert_app', name: 'com.example.app', platform: 'android', delayMs: 90 },
    { action: 'assert_text', text: 'Ready Android', platform: 'ios', delayMs: 120 },
    { action: 'pause', ms: 240 },
    { action: 'assert_app', name: 'com.example.app', delayMs: 55 },
  ] }
  async function close() {
    await page.keyboard.press('Escape')
    await chart.waitFor({ state: 'detached' })
    assert.ok(await button('timeline').evaluate(el => el === document.activeElement))
  }
  async function inspect(locale) {
    const before = (await audit()).commands
    await act(button('timeline'))
    await chart.waitFor()
    assert.equal(await chart.locator('[data-track]').count(), 3)
    assert.equal(await event(3).getAttribute('data-state'), 'failed')
    assert.equal(await event(4).count(), 0)
    assert.ok((await selected(3).innerText()).includes(locale === 'en' ? 'ms' : '毫秒'))
    assert.doesNotMatch(await chart.innerText(), /Ready Android|com\.example|0123456789abcdef|Time unknown|时间未知/)
    assert.ok(await chart.evaluate(el => el.scrollWidth <= el.clientWidth + 1))
    assert.ok(await chart.locator('[data-track] > button').evaluateAll(buttons =>
      buttons.every(b => b.scrollWidth <= b.clientWidth + 1)))
    assert.equal(await chart.locator('[data-delay]').count(), 7)
    await capture('timeline-failure-' + locale)
    await act(event('finish'))
    assert.match(await selected('finish').innerText(), /Failed assertion|断言失败/)
    await act(chart.locator('[data-track="2"] button').first())
    assert.equal(await event(2).getAttribute('data-state'), 'skipped')
    await act(event(2))
    assert.match(await selected(2).innerText(), /Android/)
    await act(chart.locator('[data-track="0"] button[data-state="wait"]').first())
    await selected(1).waitFor()
    assert.match(await selected(1).innerText(), /Before-step delay|步骤前延时/)
    await capture('timeline-wait-' + locale)
    await act(event('finish'))
    assert.match(await selected('finish').innerText(), /Assertions passed|断言已通过/)
    await act(chart.locator('[data-track="2"] > button'))
    await page.keyboard.press('Tab')
    assert.ok(await event('queue').evaluate(el => el === document.activeElement))
    await page.keyboard.press('Enter')
    await selected('queue').waitFor()
    await close()
    assert.deepEqual((await audit()).commands, before)
  }
  await act(panel.locator('[data-action="automation"]'))
  for (const key of targets.map(t => t.key)) await act(flow.locator('[data-flow-device="' + key + '"]'), 'check')
  await act(field('parallelism'), 'selectOption', '3')
  await act(button('json'))
  await act(field('json'), 'fill', JSON.stringify(script))
  await act(button('apply'))
  await act(button('run'))
  await field('report').locator('[data-result="pass"]').nth(1).waitFor()
  const original = await copy(button('report'))
  const first = JSON.parse(original)
  assert.doesNotMatch(original, /delayStart|actionStart|timing|queued/)
  assert.deepEqual(first.results.map(row => row.passed), [true, false, true])
  await inspect('en')
  assert.equal(await copy(button('report')), original)
  await act(page.locator('aside [data-action="settings"]'))
  const settings = page.locator('#panel-settings[aria-hidden="false"] [data-settings]')
  await act(settings.getByRole('combobox', { name: 'Language' }), 'selectOption', 'zh-CN')
  await act(settings.getByRole('combobox', { name: '主题' }), 'selectOption', 'dark')
  await page.locator('[data-workspace][data-theme="dark"]').waitFor()
  await act(page.locator('[data-navigation="devices"]'))
  await inspect('zh')
  await act(flow.locator('[data-retry-device]'), 'check')
  await act(field('confirm-retry'), 'check')
  const count = (await audit()).commands.length
  await act(button('retry'))
  await field('report').getByText('重跑第 ' + first.runId + ' 次运行的失败设备').waitFor()
  await act(button('timeline'))
  await chart.waitFor()
  assert.notEqual(await chart.getAttribute('data-run-timeline'), String(first.runId))
  assert.equal(await chart.locator('[data-track]').count(), 1)
  assert.match(await chart.innerText(), /iPhone fixture/)
  assert.doesNotMatch(await chart.innerText(), /Harmony fixture|Pixel fixture/)
  await capture('timeline-retry-zh')
  await close()
  const commands = (await audit()).commands
  assert.deepEqual(commands.slice(count).filter(([op]) => op === 'sessions.start'), [['sessions.start', targets[1].key]])
  assert.equal(commands.filter(([op]) => op === 'sessions.release').length, 4)
  assert.equal(commands.some(([op]) => op.startsWith('input.') || op === 'apps.start'), false)

  // Allow only one worker. Cancelling its pause must leave both queued devices untouched.
  await act(button('json'))
  await act(field('json'), 'fill', JSON.stringify({ version: 1, steps: [{ action: 'pause', ms: 30000 }] }))
  await act(button('apply'))
  await act(field('parallelism'), 'selectOption', '1')
  for (const key of targets.map(t => t.key)) await act(flow.locator('[data-flow-device="' + key + '"]'), 'check')
  const start = commands.length
  await act(button('run'))
  await button('cancel').waitFor()
  const timeout = Date.now() + 5000
  while (!(await audit()).commands.slice(start).some(([op]) => op === 'sessions.wait')) {
    assert.ok(Date.now() < timeout)
    await new Promise(resolve => setTimeout(resolve, 25))
  }
  await act(button('cancel'))
  await act(button('timeline'))
  await selected(1).waitFor()
  assert.equal(await chart.locator('[data-kind="start"]').count(), 1)
  assert.equal(await chart.locator('[data-kind="step"][data-state="cancelled"]').count(), 3)
  await act(chart.locator('[data-track="2"] > button'))
  assert.equal(await event('start').count(), 0)
  assert.equal(await event(1).getAttribute('data-state'), 'cancelled')
  assert.match(await selected(1).innerText(), /排队时已取消/)
  await capture('timeline-cancelled-zh')
  await close()
  assert.deepEqual((await audit()).commands.slice(start).filter(([op]) => op === 'sessions.start'),
    [['sessions.start', targets[0].key]])
}
