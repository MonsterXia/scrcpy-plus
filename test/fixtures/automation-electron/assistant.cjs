// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { controls } = require('../device-profiles.cjs')
const en = require('../../../src/common/langs/en-US.json')
const zh = require('../../../src/common/langs/zh-CN.json')

const script = { version: 1, steps: [{ action: 'assert_text', text: 'fixture-draft-body' }] }

// Keep the real preference store, config generator and local service read.
// Simulate the external client and decisions in memory. Never log arguments.
exports.simulate = (audit, scene) => {
  const restored = scene === 'restored'
  const pending = restored ? ['11111111', '22222222', '33333333'] : []
  audit.activity = 0
  audit.tests = 0
  const block = channel => {
    audit.commands.push(channel)
    throw Error('Unexpected assistant action: ' + channel)
  }
  const blocked = ['showScreencast', 'openIosMirror', 'openTemporaryAndroidMirror', 'exploreShop', 'openExternal']
  return {
    ...Object.fromEntries(blocked.map(channel => [channel, () => block(channel)])),
    async mcpSetup(original, event, value, command) {
      if (command !== undefined) block('activity-write')
      if (value !== undefined) audit.commands.push('preferences')
      const setup = await original(event, value, command)
      audit.activity = Math.max(audit.activity, setup.activity.length)
      if (!restored) return setup
      return { ...setup, ready: false, pendingDrafts: pending.length, activity: [
        { id: 1, time: Date.now(), operation: 'input.text', ok: false, receipt: 'denied', required: 'input',
          params: { text: 'fixture-private-argument' } },
      ] }
    },
    testMcp() {
      if (++audit.tests === 1) return { ok: false, tools: 0 }
      // Hold the second probe across navigation so a remount or a second
      // test cannot silently replace the in-flight one.
      return new Promise(resolve => {
        globalThis.finishAssistantTest = () => resolve({ ok: true, tools: 10 })
      })
    },
    phoneWorkflow(_, request) {
      const { command } = request
      audit.commands.push(command)
      if (command === 'drafts') {
        const drafts = pending.map(id => ({ id, script, allow: ['view'], expiresAt: Date.now() + 60000 }))
        // Model expiry between listing the final proposal and rendering it.
        if (drafts.length === 1) {
          drafts[0].expiresAt = Date.now() - 1
          pending.pop()
        }
        return { drafts }
      }
      assert.equal(request.id, pending[0])
      if (command === 'save-draft') {
        assert.equal(request.name, 'Assistant check')
        assert.deepEqual(request.script, script)
      } else assert.equal(command, 'reject-draft')
      pending.shift()
      return { drafts: pending.map(id => ({ id, script, allow: ['view'], expiresAt: Date.now() + 60000 })) }
    },
  }
}

function workspace({ page, app, act, disk, waitFor }) {
  const panel = page.locator('#panel-assistant[aria-hidden="false"]')
  const card = page.locator('[aria-hidden="false"] [data-mcp]')
  const settings = page.locator('aside [data-action="settings"]')
  const link = page.locator('[data-navigation="assistant"]')
  const drafts = panel.locator('[data-action="assistant-drafts"]')
  const activity = card.locator('[data-mcp-activity]')
  const test = card.locator('[data-action="mcp-test"]')
  async function narrow() {
    await (await app.browserWindow(page)).evaluate(win => win.setSize(960, 640))
    await page.waitForFunction(() => innerWidth <= 960)
  }
  async function inspect(labels, count) {
    await panel.getByRole('heading', { level: 1, name: labels.workspaceAssistant, exact: true }).waitFor()
    await waitFor(async () => (await disk('main')).panel === 'assistant', 'saved assistant panel')
    assert.equal(await link.getAttribute('aria-current'), 'page')
    await drafts.filter({ hasText: labels.assistantDrafts.replace('{{count}}', String(count)) }).waitFor()
    assert.equal(await page.locator('[data-mcp]').count(), 1)
    assert.equal(await card.locator('[data-mcp-config], [data-explore]').count(), 0)
    assert.equal(await activity.count(), 1)
    assert.doesNotMatch(await panel.textContent(), /--profile|mcp\.cjs|fixture-private-argument|fixture-draft-body/)
    assert.ok(await card.evaluate(el => el.scrollWidth <= el.clientWidth + 1))
  }
  return { panel, card, drafts, activity, test, inspect, narrow,
    assistant: () => act(link, 'press', 'Enter'),
    settings: async () => {
      await act(settings)
      await page.locator('#panel-settings[aria-hidden="false"] [data-mcp] [data-explore]').waitFor()
      assert.equal(await page.locator('[data-action="assistant-drafts"]').count(), 0)
    },
  }
}

exports.drive = async context => {
  const { app, act, disk, audit, capture, waitFor } = context
  const { panel, card, activity, test, inspect, narrow, settings, assistant } = workspace(context)
  const { language } = controls(context)
  const client = card.getByRole('combobox', { name: en.mcpClient })
  const mode = card.getByRole('combobox', { name: en.mcpMode })
  async function change(control, key, value) {
    if (typeof value === 'boolean') await act(control)
    else await act(control, 'selectOption', value)
    await waitFor(async () => (await disk('settings')).mcp?.[key] === value && await control.isEnabled(), key)
    assert.equal(typeof value === 'boolean' ? await control.isChecked() : await control.inputValue(), value)
  }
  await narrow()
  await language('en-US', 'light')
  await settings()
  assert.equal(await client.inputValue(), 'codex')
  await change(client, 'client', 'claude')
  await assistant()
  await inspect(en, 0)
  assert.equal(await client.inputValue(), 'claude')
  assert.equal((await audit()).tests, 0)
  await capture('assistant-en')
  await change(mode, 'mode', 'automation')
  await act(card.getByText(en.mcpPermissions, { exact: true }))
  const input = card.getByRole('checkbox', { name: en.mcpInput })
  const launch = card.getByRole('checkbox', { name: en.mcpLaunch })
  await change(input, 'input', false)
  await change(launch, 'launch', false)
  await capture('assistant-view')
  const preview = card.locator('[data-assistant-preview] summary')
  await act(preview)
  const config = card.locator('[data-mcp-config]')
  await config.waitFor()
  const value = await config.textContent()
  const { args } = JSON.parse(value).mcpServers['scrcpy-plus']
  assert.equal(args[args.indexOf('--allow') + 1], 'view')
  await act(preview)
  await config.waitFor({ state: 'detached' })
  await act(activity.locator('summary'))
  await activity.getByText(en.mcpNoActivity, { exact: true }).waitFor()
  const writes = Array(4).fill('preferences')
  assert.deepEqual((await audit()).commands, writes)
  assert.equal((await audit()).tests, 0)
  await act(test)
  await card.getByRole('alert').filter({ hasText: en.mcpTestFailed }).waitFor()
  assert.equal((await audit()).tests, 1)
  await capture('assistant-failed')
  await settings()
  assert.equal(await mode.inputValue(), 'automation')
  assert.equal(await config.textContent(), value)
  assert.ok(!await input.isChecked() && !await launch.isChecked())
  assert.equal((await audit()).tests, 1)
  await act(test)
  await waitFor(async () => (await audit()).tests === 2, 'manual settings test')
  await assistant()
  await inspect(en, 0)
  assert.ok(await test.isDisabled())
  await app.evaluate(() => { globalThis.finishAssistantTest() })
  const success = card.getByText(en.mcpTestPassed.replace('{{total}}', '10'), { exact: true })
  await success.waitFor()
  await success.scrollIntoViewIfNeeded()
  await capture('assistant-shared-test')
  await language('zh-CN', 'dark')
  await assistant()
  await inspect(zh, 0)
  const state = await audit()
  assert.deepEqual(state.commands, writes)
  assert.equal(state.tests, 2)
  assert.equal(state.activity, 0)
  assert.deepEqual(state.details, [])
  await panel.locator('h1').scrollIntoViewIfNeeded()
  await capture('assistant-zh')
}

exports.restored = async context => {
  const { page, act, disk, audit, capture, waitFor } = context
  const { panel, card, drafts, activity, inspect, narrow } = workspace(context)
  const dialog = page.getByRole('dialog')
  const save = dialog.locator('[data-action="draft-save"]')
  const reject = dialog.locator('[data-action="draft-reject"]')
  async function review(id) {
    await act(drafts)
    if (id !== '33333333') await act(dialog.getByRole('button').filter({ hasText: id }))
    await dialog.getByRole('heading').filter({ hasText: id }).waitFor()
    assert.deepEqual(JSON.parse(await dialog.locator('textarea').inputValue()), script)
    assert.ok(await save.isDisabled())
  }
  async function returned(count) {
    await dialog.waitFor({ state: 'detached' })
    await inspect(zh, count)
    await waitFor(() => drafts.evaluate(el => el === document.activeElement), 'draft trigger focus')
  }
  await narrow()
  await inspect(zh, 3)
  await card.getByText(zh.mcpOffline, { exact: true }).waitFor()
  assert.equal(await card.getByRole('combobox', { name: zh.mcpClient }).inputValue(), 'claude')
  const saved = (await disk('settings')).mcp
  assert.equal(saved.mode, 'automation')
  assert.ok(!saved.input && !saved.launch)
  assert.deepEqual((await audit()).commands, [])
  await capture('assistant-offline')
  await act(activity.locator('summary'))
  await act(activity.locator('[data-receipt="denied"] [data-action="activity-details"]'))
  await dialog.getByText('input.text', { exact: true }).waitFor()
  assert.doesNotMatch(await dialog.textContent(), /fixture-private-argument/)
  await capture('assistant-activity')
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'detached' })
  assert.deepEqual((await audit()).commands, [])

  await review('11111111')
  await page.keyboard.press('Escape')
  await returned(3)
  assert.deepEqual((await audit()).commands, ['drafts'])
  await review('11111111')
  await act(dialog.locator('[data-draft-name]'), 'fill', 'Assistant check')
  await act(save)
  await returned(2)
  await panel.getByText(zh.assistantSaved, { exact: true }).waitFor()
  await capture('assistant-saved')
  await review('22222222')
  await act(reject)
  const confirm = page.getByRole('alertdialog')
  await confirm.waitFor()
  assert.ok(await confirm.locator('[data-confirm-cancel]').evaluate(el => el === document.activeElement))
  await act(confirm.locator('[data-confirm-accept]'))
  await returned(1)
  await panel.getByText(zh.assistantRejected, { exact: true }).waitFor()
  await capture('assistant-rejected')
  await review('33333333')
  await dialog.getByText(zh.draftExpired, { exact: true }).waitFor()
  await act(dialog.locator('[data-draft-name]'), 'fill', 'Expired')
  assert.ok(await save.isDisabled() && await reject.isDisabled())
  await capture('assistant-expired')
  await page.keyboard.press('Escape')
  await returned(0)
  const state = await audit()
  assert.deepEqual(state.commands, ['drafts', 'drafts', 'save-draft', 'drafts', 'reject-draft', 'drafts'])
  assert.equal(state.tests, 0)
  assert.equal(state.activity, 0)
  assert.deepEqual(state.details, [])
  assert.deepEqual(await disk('phone-workflow-history'), {})
  assert.deepEqual(await disk('phone-workflows'), {})
  await capture('assistant-return')
}
