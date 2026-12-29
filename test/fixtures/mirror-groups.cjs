// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { controls } = require('./device-profiles.cjs')
const en = require('../../src/common/langs/en-US.json')
const zh = require('../../src/common/langs/zh-CN.json')
const phones = ['one', 'two', 'other', 'four'].map(id => ({
  key: 'android:' + id, connectionId: id, platform: 'android', name: 'Twins', transport: 'usb', state: 'ready',
}))
phones.push({ key: 'ios:0123456789abcdef', connectionId: '0123456789abcdef', platform: 'ios',
  name: 'iPhone fixture', transport: 'usb', state: 'ready' })
const original = [0, 1, 3, 4]
const reversed = [4, 3, 1, 0]
const manual = [4, 1, 0, 3]
const keys = order => order.map(i => phones[i].key)
const ids = order => order.map(i => phones[i].platform + '/' + phones[i].key)
const grid = { name: 'Studio', layout: 'grid', ids: ids(reversed) }
const column = { name: 'Column', layout: 'column', ids: ids(manual) }
const profiles = ids([0, 1]).map((id, index) => ({ id, alias: 'Desk', favorite: index === 0 }))

async function storage(disk, ...presets) {
  const data = await disk('main')
  const group = { name: 'Lab 2', layout: 'merged', ids: ids(original) }
  if (presets.length) group.presets = presets
  assert.deepEqual(data.mirrorGroups, [group])
  assert.deepEqual(data.deviceProfiles, profiles)
}

function groups(context) {
  const { page, act, audit, app } = context
  const dialog = page.getByRole('dialog')
  const click = action => act(page.locator('[data-action="' + action + '"]:visible'))
  const members = dialog.locator('[data-member-state]')
  const states = () => members.evaluateAll(rows => rows.map(row => row.dataset.memberState))
  const ready = () => dialog.locator('[data-action="group-refresh"]:enabled').waitFor()
  const picker = dialog.locator('[data-action="preset-select"]')
  const select = name => act(picker, 'selectOption', name)
  async function loadCurrent(indices) {
    await app.evaluate((_, deviceKeys) => { globalThis.mergedArrangement = { deviceKeys, layout: 'grid' } }, keys(indices))
    await click('preset-current')
    await dialog.locator('[data-action="preset-current"]:enabled').waitFor()
  }
  async function order(expected) {
    const names = ['Desk · 1 — Twins', 'Desk · 2 — Twins', '', 'Twins', 'iPhone fixture']
    const rows = await members.allInnerTexts()
    assert.equal(rows.length, expected.length)
    for (const [index, phone] of expected.entries())
      assert.ok(rows[index].startsWith((index + 1) + '. ' + names[phone]), rows[index])
  }
  async function apply(layout, preview, joined, started = []) {
    const before = await audit()
    await click('group-restore')
    await ready()
    const after = await audit()
    assert.equal(after.groupRequests.length, before.groupRequests.length + 1)
    const request = after.groupRequests.at(-1)
    assert.equal(request.layout, 'merged')
    assert.equal(request.paneLayout, layout)
    assert.deepEqual(request.members.map(member => member.id), ids(preview))
    assert.deepEqual(after.commands.slice(before.commands.length), [
      ...keys(started).map(key => ['start', key]), ['group-layout', 'merged', keys(joined), layout],
    ])
  }
  return { ...controls(context, phones), click, dialog, states, ready, picker, select, order, members, apply, loadCurrent }
}

async function createPresets(context) {
  const { act, audit, capture, disk } = context
  const { dialog, click, ready, picker, members, order, apply, states, loadCurrent } = groups(context)
  const textbox = dialog.getByRole('textbox')
  const layout = dialog.locator('[data-action="preset-layout"]')
  async function save(selected, ...expected) {
    await click('group-save')
    await ready()
    assert.equal(await picker.inputValue(), selected)
    await storage(disk, ...expected)
  }
  await click('group-restore')
  await ready()
  assert.deepEqual(await states(), original.map(() => 'running'))
  const before = (await audit()).commands
  await click('preset-create')
  await order(original)
  await act(textbox, 'fill', 'Imported')
  await loadCurrent([4, 1, 0])
  assert.equal(await dialog.getByRole('alert').innerText(), en.panePresetUnavailable)
  await order(original)
  assert.equal(await layout.inputValue(), 'row')
  await capture('preset-mismatch')
  await loadCurrent(reversed)
  await order(reversed)
  assert.equal(await layout.inputValue(), 'grid')
  await members.last().scrollIntoViewIfNeeded()
  await capture('preset-import')
  await save('Imported', { ...grid, name: 'Imported' })
  await click('preset-rename')
  await act(textbox, 'fill', grid.name)
  await save(grid.name, grid)

  await click('preset-create')
  await order(reversed)
  await act(textbox, 'fill', grid.name)
  assert.ok(await dialog.locator('[data-action="group-save"]').isDisabled())
  assert.equal(await dialog.getByRole('alert').innerText(), en.panePresetDuplicate)
  await act(textbox, 'fill', column.name)
  await act(layout, 'selectOption', column.layout)
  for (const [direction, destination] of [['up', 1], ['down', 3]]) {
    const button = '[data-action="preset-' + direction + '"]'
    await members.nth(2).locator(button).press('Enter')
    await members.nth(destination).locator(button + ':focus').waitFor()
  }
  await order(manual)
  await capture('preset-keyboard')
  await save(column.name, grid, column)
  assert.deepEqual((await audit()).commands, before, 'Editing a preset must not touch running sessions')
  await apply(column.layout, manual, manual)
  await capture('preset-saved')
}

exports.drive = async context => {
  const { refresh, row, edit, language, dialog, click, ready } = groups(context)
  const { act, app, capture, disk } = context
  await language('en-US', 'light')
  await refresh(phones)
  for (const [i, profile] of profiles.entries()) await edit(i, profile.alias, profile.favorite)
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
  await createPresets(context)
  await context.page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  assert.ok(await context.page.locator('[data-action="groups"]').evaluate(el => el === document.activeElement))
}

exports.restored = async context => {
  const { refresh, row, language, dialog, click, ready, states, picker, select } = groups(context)
  const { act, app, capture, disk, audit, page } = context
  await language('zh-CN', 'dark')
  await storage(disk, grid, column)
  await refresh([phones[0], phones[2], { ...phones[3], state: 'unauthorized' }, { ...phones[4], ambiguousIdentity: true }])
  for (const i of [0, 2]) await act(row(i).locator('[data-action="start-device"]'))
  await click('groups')
  await ready()
  assert.deepEqual(await states(), ['running', 'missing', 'unauthorized', 'ambiguous'])
  await capture('group-incomplete')
  assert.equal(await picker.inputValue(), '')
  assert.deepEqual(await picker.locator('option').evaluateAll(items => items.map(item => item.value)),
    ['', grid.name, column.name])
  await select(grid.name)
  assert.deepEqual(await states(), ['ambiguous', 'unauthorized', 'missing', 'running'])
  await capture('preset-incomplete')
  await select('')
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
  await restoredPresets(context)
}

async function restoredPresets(context) {
  const { act, app, capture, disk, audit, page } = context
  const { dialog, click, ready, states, select, order, apply, panel, members, loadCurrent } = groups(context)
  const reverseDiscovery = phones.slice().reverse()
  await app.evaluate((_, devices) => globalThis.mirrorInventory.splice(0, Infinity, ...devices), reverseDiscovery)
  await click('groups')
  await ready()
  assert.equal(await panel.locator('[data-device-row], [data-session-row]').count(), phones.length)
  await select(grid.name)
  await order(reversed)
  await apply(grid.layout, reversed, [4, 1, 0])
  assert.deepEqual(await states(), ['running', 'ready', 'running', 'running'])
  const failure = dialog.getByText(zh.groupFailures.replace('{{numbers}}', '2'), { exact: true })
  await failure.waitFor()
  await failure.scrollIntoViewIfNeeded()
  await capture('preset-partial')

  // Even if discovery sees all phones again at apply time, only the previewed
  // member is eligible. The same-model non-member already has its own session.
  await app.evaluate((_, devices) => {
    globalThis.mirrorInventory.splice(0, Infinity, ...devices)
    delete globalThis.failedGroupKey
  }, [{ ...phones[4], ambiguousIdentity: true }, { ...phones[3], state: 'unauthorized' }, phones[2], phones[0]])
  await click('group-refresh')
  await ready()
  assert.deepEqual(await states(), ['ambiguous', 'unauthorized', 'missing', 'running'])
  assert.ok((await members.nth(0).innerText()).includes(zh.groupAmbiguous))
  assert.ok((await members.nth(2).innerText()).includes(zh.groupMissing))
  await app.evaluate((_, devices) => globalThis.mirrorInventory.splice(0, Infinity, ...devices), reverseDiscovery)
  await apply(grid.layout, [0], [0])
  await select(column.name)
  await order(manual)
  await apply(column.layout, manual, manual, [3])
  await capture('preset-switched')

  const before = (await audit()).commands
  await click('preset-create')
  await loadCurrent([4, 1, 0, 2])
  assert.equal(await dialog.getByRole('alert').innerText(), zh.panePresetUnavailable)
  await order(manual)
  assert.equal(await dialog.locator('[data-action="preset-layout"]').inputValue(), column.layout)
  await capture('preset-outsider')
  await page.keyboard.press('Escape')
  await ready()
  await storage(disk, grid, column)
  const confirm = page.getByRole('alertdialog')
  await click('preset-delete')
  await confirm.waitFor()
  assert.ok((await confirm.innerText()).includes(column.name))
  assert.ok(await page.locator('[data-confirm-cancel]').evaluate(el => document.activeElement === el))
  await capture('preset-delete')
  await act(page.locator('[data-confirm-cancel]'))
  await confirm.waitFor({ state: 'hidden' })
  await storage(disk, grid, column)
  for (const [preset, remaining] of [[column, [grid]], [grid, []]]) {
    await select(preset.name)
    await click('preset-delete')
    await act(page.locator('[data-confirm-accept]'))
    await ready()
    await storage(disk, ...remaining)
  }
  assert.deepEqual((await audit()).commands, before)
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  const sessions = await page.locator('[data-session-row]').evaluateAll(rows => rows.map(row => row.dataset.sessionRow))
  assert.deepEqual(sessions.sort(), phones.map(phone => phone.key).sort())
  await capture('preset-preserved', { profiles: (await disk('main')).deviceProfiles })
}
