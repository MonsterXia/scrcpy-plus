// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { controls } = require('./device-profiles.cjs')
const phones = ['one', 'two', 'other', 'four'].map(id => ({
  key: 'android:' + id, connectionId: id, platform: 'android', name: 'Twins', transport: 'usb', state: 'ready',
}))
phones.push({ key: 'ios:0123456789abcdef', connectionId: '0123456789abcdef', platform: 'ios',
  name: 'iPhone fixture', transport: 'usb', state: 'ready' })
function groups(context) {
  const { page, act } = context
  const dialog = page.getByRole('dialog')
  const click = action => act(page.locator('[data-action="' + action + '"]:visible'))
  const states = () => dialog.locator('[data-member-state]').evaluateAll(rows => rows.map(row => row.dataset.memberState))
  const ready = () => dialog.locator('[data-action="group-refresh"]:enabled').waitFor()
  return { ...controls(context, phones), click, dialog, states, ready }
}

exports.drive = async context => {
  const { refresh, row, language, dialog, click, ready } = groups(context)
  const { act, app, capture, disk } = context
  await language('en-US', 'light')
  await refresh(phones)
  for (const i of [0, 1, 2, 3, 4]) await act(row(i).getByRole('checkbox'), 'check')
  // One selected device leaves before the refresh triggered by opening the editor.
  await app.evaluate(() => globalThis.mirrorInventory.splice(2, 1))
  await click('groups')
  await act(dialog.getByRole('textbox'), 'fill', 'Lab')
  await act(dialog.getByRole('combobox'), 'selectOption', 'merged')
  assert.equal(await dialog.locator('input:checked').count(), 4)
  await capture('group-create')
  await click('group-save')
  await ready()
  await click('group-rename')
  await act(dialog.getByRole('textbox'), 'fill', 'Lab 2')
  await click('group-save')
  await ready()
  assert.deepEqual((await disk('main')).mirrorGroups, [{ name: 'Lab 2', layout: 'merged',
    ids: [0, 1, 3, 4].map(i => phones[i].platform + '/' + phones[i].key) }])
  assert.match(await dialog.innerText(), /Device info available/)
  assert.match(await dialog.innerText(), /WDA/)
  await capture('group-saved')
  await context.page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  assert.ok(await context.page.locator('[data-action="groups"]').evaluate(el => el === document.activeElement))
}

exports.restored = async context => {
  const { refresh, row, language, dialog, click, ready, states } = groups(context)
  const { act, app, capture, disk, audit, page } = context
  await language('zh-CN', 'dark')
  await refresh([phones[0], phones[2], { ...phones[3], state: 'unauthorized' }, { ...phones[4], ambiguousIdentity: true }])
  for (const i of [0, 2]) await act(row(i).locator('[data-action="start-device"]'))
  await click('groups')
  await ready()
  assert.deepEqual(await states(), ['running', 'missing', 'unauthorized', 'ambiguous'])
  await capture('group-incomplete')
  await click('group-restore')
  await ready()
  assert.deepEqual((await audit()).commands, [
    ['start', phones[0].key], ['start', phones[2].key], ['group-layout', 'merged', [phones[0].key]],
  ])
  await app.evaluate((_, devices) => {
    globalThis.mirrorInventory.splice(0, Infinity, ...devices)
    globalThis.failedGroupKey = devices[3].key
  }, phones)
  await click('group-refresh')
  await ready()
  assert.deepEqual(await states(), ['running', 'ready', 'ready', 'ready'])
  assert.match(await dialog.innerText(), /WDA/)
  await click('group-restore')
  await ready()
  assert.deepEqual(await states(), ['running', 'running', 'ready', 'running'])
  assert.deepEqual((await audit()).commands.slice(3), [
    ['start', phones[1].key], ['start', phones[4].key],
    ['group-layout', 'merged', [phones[0].key, phones[1].key, phones[4].key]],
  ])
  await capture('group-partial')
  await click('group-create')
  await act(dialog.getByRole('textbox'), 'fill', '第二组')
  await act(dialog.getByRole('checkbox').first(), 'check')
  await click('group-save')
  await ready()
  await capture('group-independent')
  await click('group-restore')
  await ready()
  assert.deepEqual((await audit()).commands.at(-1), ['group-layout', 'independent', [phones[0].key]])
  await click('group-delete')
  await page.getByRole('alertdialog').waitFor()
  assert.ok(await page.locator('[data-confirm-cancel]').evaluate(el => el === document.activeElement))
  await capture('group-delete')
  await act(page.locator('[data-confirm-cancel]'))
  assert.equal((await disk('main')).mirrorGroups.length, 2)
  await click('group-delete')
  await act(page.locator('[data-confirm-accept]'))
  await ready()
  assert.equal((await disk('main')).mirrorGroups.length, 1)
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  assert.equal(await page.locator('[data-session-row]').count(), 4)
  await capture('group-preserved')
}
