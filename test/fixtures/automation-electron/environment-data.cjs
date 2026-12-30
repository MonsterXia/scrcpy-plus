// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')

const script = {
  version: 1,
  project: { apps: { login: { android: 'com.example.login', ios: 'com.example.login' } } },
  steps: [
    { action: 'type', variable: 'account' },
    { action: 'type', variable: 'secret' },
    { action: 'assert_text', text: 'Ready' },
  ],
}
const accounts = ['account-one', 'account-two']
const labels = ['Personal', 'Business']
const groupName = 'Login phones'
const datasetName = 'Local accounts'

module.exports = async function environmentData({ app, page, targets, act, capture, disk, audit, isolatedCopy }) {
  const panel = page.locator('#panel-devices[aria-hidden="false"]')
  const flow = panel.locator('[data-automation]')
  const button = name => flow.locator('[data-action="flow-' + name + '"]')
  const dialog = page.getByRole('dialog')
  const field = key => dialog.locator('[data-flow="' + key + '"]')
  const bindings = flow.locator('[data-bindings="run"]')
  const rows = bindings.locator('[data-variable-row]')
  const secret = bindings.locator('[data-variable="secret"]')
  const members = targets.slice(0, 2)
  const copy = await isolatedCopy(page, act)
  const library = () => disk('phone-workflows')
  const history = () => disk('phone-workflow-history')
  const selected = () => flow.locator('[data-flow-device]:checked')
    .evaluateAll(boxes => boxes.map(box => box.dataset.flowDevice))
  async function appearance(language, theme) {
    await act(page.locator('aside [data-action="settings"]'))
    const settings = page.locator('#panel-settings[aria-hidden="false"] [data-settings]')
    await act(settings.getByRole('combobox', { name: /^(Language|语言)$/ }), 'selectOption', language)
    await page.locator('html[lang="' + language + '"]').waitFor({ state: 'attached' })
    await act(settings.getByRole('combobox', { name: /^(Theme|主题)$/ }), 'selectOption', theme)
    await page.locator('[data-workspace][data-theme="' + theme + '"]').waitFor()
    await act(page.locator('[data-navigation="devices"]'))
  }
  async function checkAssignment() {
    await rows.nth(1).waitFor()
    assert.deepEqual(await selected(), members.map(item => item.key))
    assert.equal(await secret.inputValue(), '')
    for (const [i, device] of members.entries()) {
      const row = rows.nth(i)
      assert.equal(await row.locator('[data-row-device]').inputValue(), device.key)
      assert.equal(await row.locator('[data-row-name]').inputValue(), labels[i])
      assert.equal(await row.locator('[data-row-variable="account"]').inputValue(), accounts[i])
      assert.equal(await row.locator('[data-row-variable="secret"]').inputValue(), '')
    }
    assert.ok(await button('run').isDisabled())
  }
  // Log the focus action only. Never copy temporary inputs into the driver report.
  async function enterTemporary(value) {
    await act(secret)
    await page.keyboard.insertText(value)
    assert.ok(await secret.inputValue() === value)
  }
  async function openNew(name) {
    await act(button('environments'))
    await act(field('environment'), 'selectOption', 'new')
    await act(field('environment-name'), 'fill', name)
    await act(field('environment-group'), 'selectOption', '0')
  }
  async function preview() {
    await act(dialog.locator('[data-action="environment-preview"]'))
    const diff = field('environment-diff')
    const text = await diff.innerText()
    for (const expected of [...members.map(item => item.name), ...labels, 'account', 'secret'])
      assert.ok(text.includes(expected), 'Missing preview for ' + expected)
    assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1))
  }
  async function apply() {
    await act(dialog.locator('[data-action="environment-apply"]'))
    await dialog.waitFor({ state: 'detached' })
    await checkAssignment()
  }

  await (await app.browserWindow(page)).evaluate(win => win.setSize(760, 640))
  await appearance('en-US', 'light')
  await act(panel.locator('[data-action="groups"]'))
  await act(dialog.getByRole('textbox'), 'fill', groupName)
  for (const member of members) await act(dialog.locator('label').filter({ hasText: member.name }).getByRole('checkbox'), 'check')
  await act(dialog.locator('[data-action="group-save"]'))
  await dialog.locator('[data-action="group-refresh"]:enabled').waitFor()
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'detached' })
  await act(panel.locator('[data-action="automation"]'))
  await act(button('history'))
  await act(field('history-limit'), 'selectOption', '20')
  await act(dialog.locator('[data-action="history-close"]'))
  await act(button('json'))
  await act(flow.locator('[data-flow="json"]'), 'fill', JSON.stringify(script))
  await act(button('apply'))
  await act(button('library'))
  await act(flow.locator('[data-flow="name"]'), 'fill', 'Login workflow')
  await act(button('save'))
  await flow.locator('[data-flow="saved"]').filter({ hasText: 'Login workflow' }).waitFor()
  await act(button('library'))
  assert.deepEqual(await selected(), [])

  await openNew('Login dev')
  await act(field('environment-dataset'), 'selectOption', 'new')
  await act(field('dataset-name'), 'fill', datasetName)
  for (const name of ['account', 'secret']) assert.ok(await dialog.locator('[data-dataset-sensitive="' + name + '"]').isChecked())
  await act(dialog.locator('[data-dataset-sensitive="account"]'))
  await act(dialog.locator('[data-action="dataset-add-row"]'))
  assert.equal(await dialog.locator('[data-dataset-value="secret"]').count(), 0)
  for (const [i, account] of accounts.entries()) {
    const row = dialog.locator('[data-dataset-row="' + i + '"]')
    await act(row.locator('[data-dataset-row-name]'), 'fill', labels[i])
    await act(row.locator('[data-dataset-value="account"]'), 'fill', account)
  }
  await capture('dataset-new-en')
  await preview()
  await capture('dataset-preview-en')
  await apply()
  const { profiles, datasets } = (await library()).environments
  const local = datasets.find(item => item.name === datasetName)
  assert.deepEqual(local.sensitive, ['secret'])
  assert.deepEqual(local.rows, accounts.map((account, i) => ({ name: labels[i], values: { account } })))
  const dev = profiles.find(profile => profile.name === 'Login dev')
  assert.equal(dev.groupId, (await disk('main')).mirrorGroups[0].id)
  assert.equal(dev.datasetId, local.id)
  await rows.first().scrollIntoViewIfNeeded()
  await capture('dataset-rows-en')

  await enterTemporary('discard-on-switch')
  await act(button('preview-values'))
  assert.equal(await secret.getAttribute('type'), 'password')
  assert.equal(await rows.first().locator('[data-row-variable="account"]').getAttribute('type'), 'text')
  await openNew('登录测试')
  await act(field('environment-dataset'), 'selectOption', local.id)
  await preview()
  await apply()
  assert.deepEqual((await audit()).commands, [])
  await appearance('zh-CN', 'dark')
  await act(button('environments'))
  await field('dataset-summary').waitFor()
  await field('dataset-summary').scrollIntoViewIfNeeded()
  await capture('dataset-existing-zh')
  await preview()
  await capture('dataset-preview-zh')
  await apply()
  await act(rows.first().locator('[data-row-variable="account"]'), 'fill', 'edited-for-run')
  await enterTemporary('temporary-input-663')
  await act(button('run'))
  await flow.locator('[data-flow="report"]').waitFor()
  const report = await copy(button('report'))
  const state = await library()
  const summary = await history()
  assert.ok(!/temporary-input-663|discard-on-switch|edited-for-run/.test(JSON.stringify([report, summary, state])))
  assert.equal(JSON.parse(report).succeeded, 2)
  assert.equal(summary.history.entries.at(-1).verified, 2)
  assert.deepEqual(state.environments.datasets, datasets)
  assert.deepEqual(state.scripts.find(item => item.name === 'Login workflow').script, script)
  const { commands } = await audit()
  for (const { key } of members)
    assert.equal(commands.filter(([op, device]) => op === 'input.text' && device === key).length, 2)
  assert.equal(await secret.inputValue(), '')
  await capture('dataset-run-zh')

  // Change only the test inventory. Trigger production discovery with Refresh.
  await enterTemporary('discard-on-reconnect')
  await app.evaluate(() => {
    globalThis.datasetInventory[0].androidAttachment++
    globalThis.datasetInventory.splice(1, 1)
  })
  await act(panel.locator('[data-action="refresh-devices"]'))
  await flow.locator('[data-flow="project-group-member"][data-member-state="missing"]').waitFor()
  assert.equal(await flow.locator('[data-flow="project-group-member"][data-member-state="confirm"]').count(), 1)
  assert.deepEqual(await selected(), [])
  assert.ok(await button('run').isDisabled())
  assert.equal(await secret.inputValue(), '')
  assert.deepEqual((await audit()).commands, commands)
  await capture('dataset-replaced-zh')
}
