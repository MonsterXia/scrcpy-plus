// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')

module.exports = async function waits({ page, act, flow, field, button, device, phone, capture, audit, copy }) {
  const controls = { buttons: { ios: { role: 'Button' } }, next: { ios: { label: 'Continue', role: 'Button' } } }
  const project = { apps: {}, controls }
  const offset = (await audit()).commands.length
  const report = async () => {
    const { results } = JSON.parse(await copy(button('report')))
    assert.deepEqual(results.map(row => row.device), [phone])
    assert.ok(!results[0].cleanupFailed)
    const commands = (await audit()).commands.slice(offset)
    assert.deepEqual(commands.filter(([op]) => op.startsWith('input.') || op === 'apps.start'), [])
    return results[0]
  }
  // The role alone matches two buttons. Timeout must prevent the following tap.
  await act(field('json'), 'fill', JSON.stringify({ version: 1, project, steps: [
    { action: 'wait_clickable', control: 'buttons', timeoutMs: 500 }, { action: 'tap', control: 'next' },
  ] }))
  await act(button('apply'))
  await act(device, 'check')
  await act(button('run'))
  const failure = flow.locator('[data-result="fail"]')
  await failure.getByText('Timed out. Multiple controls matched.').waitFor()
  const failed = await report()
  assert.equal(failed.skipped, 1)
  assert.deepEqual(failed.steps.map(s => [s.action, s.code, s.waitReason]), [['wait_clickable', 'TIMEOUT', 'ambiguous']])
  await failure.scrollIntoViewIfNeeded()
  await capture('wait-clickable-timeout-en', { inputs: 0, skipped: failed.skipped })

  for (const action of ['tap', 'wait_clickable'])
    await act(flow.locator('[data-step="' + action + '"]').getByRole('button', { name: 'Remove step' }))
  await act(field('action'), 'selectOption', 'wait_clickable')
  await act(button('add'))
  const dialog = flow.getByRole('dialog')
  await dialog.getByText('Wait until tappable', { exact: true }).waitFor()
  assert.equal(await field('wait-timeout').inputValue(), '15000')
  await act(field('wait-control'), 'selectOption', 'next')
  await act(field('wait-timeout'), 'fill', '2500')
  await capture('wait-clickable-add-en')
  await act(button('save-wait'))
  await act(field('step-platform'), 'selectOption', 'ios')

  await act(page.locator('aside [data-action="settings"]'))
  const settings = page.locator('#panel-settings[aria-hidden="false"] [data-settings]')
  await act(settings.getByRole('combobox', { name: 'Language' }), 'selectOption', 'zh-CN')
  await act(settings.getByRole('combobox', { name: '主题' }), 'selectOption', 'dark')
  await page.locator('[data-workspace][data-theme="dark"]').waitFor()
  await act(page.locator('[data-navigation="devices"]'))
  await act(button('edit-wait'))
  await dialog.getByText('等待控件可点击', { exact: true }).waitFor()
  await act(field('wait-timeout'), 'fill', '60001')
  await act(button('save-wait'))
  await dialog.getByRole('alert').filter({ hasText: '60000' }).waitFor()
  await capture('wait-clickable-invalid-zh')
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'detached' })
  assert.ok(await button('edit-wait').evaluate(el => el === document.activeElement))
  await act(button('edit-wait'))
  assert.equal(await field('wait-timeout').inputValue(), '2500')
  assert.equal(await field('wait-control').inputValue(), 'next')
  await act(field('wait-timeout'), 'fill', '3000')
  await act(button('save-wait'))
  await act(button('json'))
  assert.deepEqual(JSON.parse(await field('json').inputValue()), {
    version: 1, project, steps: [{ action: 'wait_clickable', control: 'next', timeoutMs: 3000, platform: 'ios' }],
  })
  await act(button('close-json'))
  await act(button('run'))
  const result = flow.locator('[data-result="executed"]')
  await act(result.locator('summary'))
  await result.getByText('已执行', { exact: true }).waitFor()
  const completed = await report()
  assert.equal(completed.passed, true)
  assert.deepEqual(completed.steps.map(s => [s.action, s.ok]), [['wait_clickable', true]])
  await result.scrollIntoViewIfNeeded()
  await capture('wait-clickable-executed-zh', { inputs: 0, steps: completed.steps })

  // Keep the next workflow scene's starting language and theme intact.
  await act(page.locator('aside [data-action="settings"]'))
  await act(settings.getByRole('combobox', { name: '语言' }), 'selectOption', 'en-US')
  await act(settings.getByRole('combobox', { name: 'Theme' }), 'selectOption', 'light')
  await page.locator('[data-workspace][data-theme="light"]').waitFor()
  await act(page.locator('[data-navigation="devices"]'))
  await flow.waitFor()
}
