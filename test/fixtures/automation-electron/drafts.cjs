// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const path = require('node:path')
const { Client } = require('@modelcontextprotocol/client')
const { StdioClientTransport } = require('@modelcontextprotocol/client/stdio')

// A local stdio client supplies the proposed script. Only the user-facing
// dialog may change what is stored in the isolated workflow library.
module.exports = async function drafts({ page, app, act, disk, profile, capture }) {
  const card = page.locator('#panel-settings[aria-hidden="false"]')
  const mode = card.getByRole('combobox', { name: '工具模式' })
  await act(mode, 'selectOption', 'automation')
  await card.locator('[data-mcp-config]').filter({ hasText: '"automation"' }).waitFor({ state: 'attached' })
  assert.equal((await disk('settings')).mcp.mode, 'automation')
  const client = new Client({ name: 'review-fixture', version: '1' })
  const command = process.execPath
  const args = [path.resolve('dist/cli/mcp.cjs'), '--profile', profile, '--client', 'draft-fixture',
    '--mode', 'automation', '--allow', 'view']
  const script = { version: 1, steps: [{ action: 'assert_text', text: 'Ready' }] }
  const submit = async () => {
    const result = await client.callTool({ name: 'phone_draft', arguments: { script } })
    assert.equal(result.structuredContent?.data?.pending, true)
    assert.deepEqual(await disk('phone-workflows'), {})
    return result.structuredContent.data.id.slice(0, 8)
  }
  const panel = page.locator('#panel-devices[aria-hidden="false"]')
  const trigger = panel.locator('[data-action="flow-drafts"]')
  const dialog = page.getByRole('dialog')
  const json = dialog.locator('textarea')
  const save = dialog.locator('[data-action="draft-save"]')
  const recording = require('./recorded-draft.cjs')(profile)
  async function reviewRecording() {
    const script = await recording.submit()
    await act(trigger)
    await dialog.locator('[data-draft-source="recording"]').waitFor()
    assert.deepEqual(JSON.parse(await json.inputValue()), script)
    const step = index => dialog.locator('[data-draft-step="' + index + '"]')
    assert.match(await step(1).locator('[data-draft-locator="label"]').innerText(), /Next/)
    assert.match(await step(1).locator('[data-draft-role]').innerText(), /Button/)
    await step(2).locator('[data-draft-risk]').waitFor()
    assert.match(await step(3).locator('[data-draft-variable]').innerText(), /input1/)
    assert.doesNotMatch(await json.inputValue(), /sample-original|android:source|mock-session|mock-lease|frameId|bytes/)
    return script
  }
  async function open(id) {
    await act(page.locator('[data-navigation="devices"]'))
    if (!(await trigger.isVisible())) await act(panel.locator('[data-action="automation"]'))
    await act(trigger)
    await dialog.getByRole('heading').filter({ hasText: id }).waitFor()
    assert.deepEqual(JSON.parse(await json.inputValue()), script)
    assert.equal(await save.isEnabled(), false)
    assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1 &&
      [...el.querySelectorAll('footer button')].every(b => b.getBoundingClientRect().bottom <= innerHeight)))
  }
  try {
    await client.connect(new StdioClientTransport({ command, args }))
    const first = await submit()
    const win = await app.browserWindow(page)
    await win.evaluate(window => window.setSize(760, 640))
    await open(first)
    await act(dialog.locator('[data-draft-name]'), 'fill', 'Check')
    await act(json, 'fill', JSON.stringify({ version: 2, steps: [
      { action: 'type', variable: '1bad' }, { action: 'open_app', name: 'Example' },
    ] }))
    assert.equal(await dialog.getByRole('alert').count(), 4)
    assert.equal(await save.isEnabled(), false)
    await dialog.getByText('运行时会发送输入').waitFor()
    await dialog.getByText('运行时会启动应用').waitFor()
    await capture('draft-invalid')
    const reject = dialog.locator('[data-action="draft-reject"]')
    await act(reject)
    const confirm = page.getByRole('alertdialog')
    await confirm.waitFor()
    assert.ok(await confirm.locator('[data-confirm-cancel]').evaluate(el => el === document.activeElement))
    await page.keyboard.press('Tab')
    await page.keyboard.press('Escape')
    await confirm.waitFor({ state: 'hidden' })
    assert.ok(await reject.evaluate(el => el === document.activeElement))
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'hidden' })
    assert.ok(await trigger.evaluate(el => el === document.activeElement))
    await act(trigger)
    assert.deepEqual(JSON.parse(await json.inputValue()), script)
    await act(reject)
    await act(confirm.locator('[data-confirm-accept]'))
    await dialog.waitFor({ state: 'hidden' })
    assert.deepEqual(await disk('phone-workflows'), {})
    await reviewRecording()
    await capture('recording-draft-zh')
    await act(reject)
    await act(confirm.locator('[data-confirm-accept]'))
    await dialog.waitFor({ state: 'hidden' })
    assert.deepEqual(await disk('phone-workflows'), {})
    await act(page.locator('aside [data-action="settings"]'))
    await act(card.getByRole('combobox', { name: '语言' }), 'selectOption', 'en-US')
    await act(card.getByRole('combobox', { name: 'Theme' }), 'selectOption', 'light')
    await card.locator('[data-ready="true"]').waitFor()
    const second = await submit()
    assert.notEqual(first, second)
    await open(second)
    const edited = { ...script, steps: [{ action: 'assert_text', text: 'Home' }] }
    await act(json, 'fill', JSON.stringify(edited, null, 2))
    await act(dialog.locator('[data-draft-name]'), 'fill', 'Home check')
    assert.ok(await save.isEnabled())
    await capture('draft-review')
    // :focus requires a foreground document, including after a stdio launch.
    await (await app.browserWindow(page)).evaluate(window => window.focus())
    await act(save)
    await panel.locator('[data-flow="saved"]').filter({ hasText: 'Home check' }).waitFor()
    await panel.locator('[data-action="flow-library"]:focus').waitFor()
    assert.deepEqual((await disk('phone-workflows')).scripts, [{ name: 'Home check', script: edited }])
    assert.deepEqual(await disk('phone-workflow-history'), {})
    assert.equal(await panel.locator('[data-step]').count(), 0)
    await capture('draft-saved')
    await act(panel.locator('[data-action="flow-library"]'))
    const recorded = await reviewRecording()
    await capture('recording-draft-en')
    await act(dialog.locator('[data-draft-name]'), 'fill', 'Home check')
    await act(save)
    const conflict = dialog.getByRole('alert').filter({ hasText: 'That name is taken' })
    await conflict.waitFor()
    assert.deepEqual((await disk('phone-workflows')).scripts, [{ name: 'Home check', script: edited }])
    await act(dialog.locator('[data-draft-name]'), 'fill', 'Recorded flow')
    await act(save)
    await panel.locator('[data-flow="saved"]').filter({ hasText: 'Recorded flow' }).waitFor()
    const saved = (await disk('phone-workflows')).scripts
    assert.deepEqual(saved, [{ name: 'Home check', script: edited }, { name: 'Recorded flow', script: recorded }])
    await recording.replay(saved[1].script)
    await capture('recording-draft-saved', { replayedOnNewConnection: true })
  } finally {
    await client.close()
  }
}
