// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const path = require('node:path')
const { Client } = require('@modelcontextprotocol/client')
const { StdioClientTransport } = require('@modelcontextprotocol/client/stdio')

// Use only the closed sample. Never enumerate devices or open an input session.
module.exports = async function drive({ app, page, disk, act, capture, profile, report }) {
  await act(page.locator('aside [data-action="settings"]'))
  const settings = page.locator('#panel-settings[aria-hidden="false"] [data-settings]')
  const panel = settings.locator('[data-mcp]')
  await panel.locator('[data-ready="true"]').waitFor({ timeout: 15000 })
  const select = async (name, value) => {
    const field = settings.getByRole('combobox', { name })
    if (await field.inputValue() !== value) await act(field, 'selectOption', value)
  }
  await select(/^(AI client|AI 客户端)$/, 'json')
  await select(/^(Tool mode|工具模式)$/, 'automation')
  const sample = panel.locator('[data-explore]')
  const summary = sample.locator('summary')
  await summary.waitFor()
  assert.equal((await disk('settings')).mcp.mode, 'automation')
  const confirm = page.getByRole('alertdialog')
  async function review(trigger) {
    await (await app.browserWindow(page)).evaluate(window => window.focus())
    await act(trigger)
    await confirm.locator('[data-confirm-cancel]:focus').waitFor()
    assert.ok(await confirm.evaluate(el => el.scrollWidth <= el.clientWidth + 1 &&
      [...el.querySelectorAll('footer button')].every(b => b.getBoundingClientRect().bottom <= innerHeight)))
    await page.keyboard.press('Tab')
    await confirm.locator('[data-confirm-accept]:focus').waitFor()
    await page.keyboard.press('Escape')
    await confirm.waitFor({ state: 'hidden' })
    assert.ok(await trigger.evaluate(el => document.activeElement === el))
    await act(trigger)
    await act(confirm.locator('[data-confirm-accept]'))
    await confirm.waitFor({ state: 'hidden' })
  }

  const client = new Client({ name: 'explore-fixture', version: '1' })
  const args = [path.resolve('dist/cli/mcp.cjs'), '--profile', profile, '--client', 'mcp-json',
    '--mode', 'automation', '--allow', 'view,input', '--platforms', 'android']
  const call = async (command, params = {}) => {
    const step = { action: 'phone_explore', command }
    report.steps.push(step)
    const result = await client.callTool({ name: 'phone_explore', arguments: { command, ...params } })
    assert.equal(result.structuredContent?.ok, true, command + ' failed')
    step.completed = true
    return result.structuredContent.data
  }
  try {
    await client.connect(new StdioClientTransport({ command: process.execPath, args }))
    for (const [locale, theme, reason] of [['en-US', 'light', 'steps'], ['zh-CN', 'dark', 'manual']]) {
      await select(/^(Language|语言)$/, locale)
      await page.locator('html[lang="' + locale + '"]').waitFor({ state: 'attached' })
      await select(/^(Theme|主题)$/, theme)
      await page.locator('[data-workspace][data-theme="' + theme + '"]').waitFor()
      if (!await sample.evaluate(el => el.open)) await act(summary)
      // Review-only path. No Android grant is submitted, even for a fixture.
      const selector = sample.locator('[data-shop-device]')
      assert.equal(await selector.locator('option').count(), 2)
      await act(selector, 'selectOption', '9')
      const appName = sample.getByRole('textbox', { name: /Test app package name|测试应用包名/ })
      await act(appName, 'fill', 'io.scrcpyplus.verify.android')
      await act(sample.locator('[data-code]'), 'fill', '000000000000')
      await act(sample.locator('[data-permit="catalog"]'), 'check')
      await act(sample.locator('[data-grant]'))
      await confirm.getByText(/io\.scrcpyplus\.verify\.android.*android:pixel/).waitFor()
      await capture('explore-device-' + locale, { locale, theme })
      await act(confirm.locator('[data-confirm-cancel]'))
      await act(selector, 'selectOption', 'demo-1')
      const { code } = await call('pair')
      assert.ok(typeof code === 'string' && code.length > 0)
      // act() records fill values. Keep the short-lived pairing code out of the report.
      const fill = { action: 'fill', locator: '[data-code]' }
      report.steps.push(fill)
      await sample.locator('[data-code]').fill(code)
      fill.completed = true
      await act(sample.locator('[data-permit="catalog"]'), 'check')
      await act(sample.locator('[data-steps]'), 'fill', '1')
      await review(sample.locator('[data-grant]'))
      const takeover = sample.locator('[data-takeover]')
      await takeover.waitFor()
      const home = sample.locator('[data-explore-page="home"]')
      await home.waitFor()
      const { ticket, page: start } = await call('status')
      assert.equal(start, 'home')
      assert.ok(typeof ticket === 'string' && ticket.length > 0)
      const proposed = await call('step', { ticket, action: 'catalog' })
      assert.equal(proposed.pending, 'catalog')
      const approve = sample.locator('[data-approve]')
      await approve.waitFor()
      assert.ok(await home.isVisible())
      const waiting = await call('status')
      assert.equal(waiting.pending, 'catalog')
      assert.deepEqual(waiting.path, [])
      await approve.scrollIntoViewIfNeeded()
      assert.ok(await sample.evaluate(el => el.scrollWidth <= el.clientWidth + 1))
      await capture('explore-pending-' + locale, { locale, theme })
      if (reason === 'steps') await review(approve)
      else await act(takeover)
      const stopped = sample.locator('[data-reason="' + reason + '"]')
      await stopped.waitFor()
      await stopped.scrollIntoViewIfNeeded()
      const end = await call('status')
      assert.equal(end.reason, reason)
      assert.equal(end.page, reason === 'steps' ? 'catalog' : 'home')
      const route = end.path.map(({ from, to }) => ({ from, to }))
      assert.deepEqual(route, reason === 'steps' ? [{ from: 'home', to: 'catalog' }] : [])
      assert.equal(await approve.isVisible(), false)
      await capture('explore-' + reason, { locale, theme, reason, route })
    }
  } finally {
    await client.close()
  }
}
