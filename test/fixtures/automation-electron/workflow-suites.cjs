// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')

const title = 'Checkout 664'
const cases = [
  { name: 'Smoke 664', steps: [{ action: 'pause', ms: 1800 }] },
  { name: 'Login 664', steps: [{ action: 'assert_text', text: 'Signed in' }] },
  { name: 'Orders 664', steps: [{ action: 'type', variable: 'account' }, { action: 'assert_text', text: 'Ready' }] },
]
const names = cases.map(item => item.name)

module.exports = async function workflowSuites({ app, page, targets, act, capture, disk, audit, waitFor }) {
  const panel = page.locator('#panel-devices[aria-hidden="false"]')
  const flow = panel.locator('[data-automation]')
  const button = name => flow.locator('[data-action="flow-' + name + '"]')
  const dialog = page.getByRole('dialog')
  const action = name => dialog.locator('[data-action="suite-' + name + '"]')
  const field = name => dialog.locator('[data-flow="suite' + (name ? '-' + name : '') + '"]')
  const check = (kind, name) => dialog.locator('label[data-suite-' + kind + ']').filter({ hasText: name }).getByRole('checkbox')
  const latest = () => disk('phone-workflows')
  const commands = async () => (await audit()).commands
  const pixel = targets.find(item => item.platform === 'android' && item.state === 'ready')
  const runIds = new Set()

  async function appearance(language, theme) {
    await act(page.locator('aside [data-action="settings"]'))
    const settings = page.locator('#panel-settings[aria-hidden="false"] [data-settings]')
    await act(settings.getByRole('combobox', { name: /^(Language|语言)$/ }), 'selectOption', language)
    await page.locator('html[lang="' + language + '"]').waitFor({ state: 'attached' })
    await act(settings.getByRole('combobox', { name: /^(Theme|主题)$/ }), 'selectOption', theme)
    await page.locator('[data-workspace][data-theme="' + theme + '"]').waitFor()
    await act(page.locator('[data-navigation="devices"]'))
  }

  async function save({ name, steps }, replace = false) {
    await act(button('json'))
    await act(flow.locator('[data-flow="json"]'), 'fill', JSON.stringify({ version: 1, steps }))
    await act(button('apply'))
    await act(button('library'))
    await act(flow.locator('[data-flow="name"]'), 'fill', name)
    await act(button('save'))
    if (replace) await act(page.getByRole('alertdialog').locator('[data-confirm-accept]'))
    await waitFor(async () => {
      const scripts = (await latest()).scripts
      const entry = (Array.isArray(scripts) ? scripts : scripts?.entries)?.find(item => item.name === name)
      return entry?.script.steps[0].action === steps[0].action && entry.script.steps[0].text === steps[0].text
    }, 'saved script ' + name)
  }

  async function preview(chosen, screenshot) {
    const input = dialog.locator('[data-variable="account"]')
    assert.equal(await input.inputValue(), '')
    assert.ok(await action('preview').isDisabled())
    await act(input)
    await page.keyboard.insertText('demo-binding')
    const before = await commands()
    await act(action('preview'))
    const plan = await field('plan').innerText()
    assert.ok(plan.includes(pixel.name) && plan.includes('account'))
    assert.ok(!plan.includes('demo-binding'))
    const order = names.filter(name => plan.includes(name)).sort((a, b) => plan.indexOf(a) - plan.indexOf(b))
    assert.deepEqual(order, chosen)
    assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1))
    assert.ok(await action('run').evaluate(el => {
      const rect = el.getBoundingClientRect()
      return rect.left >= 0 && rect.right <= innerWidth && rect.top >= 0 && rect.bottom <= innerHeight
    }))
    await page.keyboard.press('Tab')
    assert.ok(await dialog.evaluate(el => el.contains(document.activeElement)))
    assert.deepEqual(await commands(), before)
    if (screenshot) await capture(screenshot)
  }

  async function execute(chosen, expected, screenshot) {
    const before = (await commands()).length
    const operations = async () => (await commands()).slice(before)
    await act(action('run'))
    if (expected.includes('cancelled')) {
      await waitFor(async () => (await operations()).some(([op]) => op === 'sessions.start'), 'first suite session')
      await act(action('cancel'))
    }
    await dialog.locator('[data-flow="suite-results"][data-finished="true"]').waitFor()
    const results = await field('results').locator('[data-suite-result]').evaluateAll(rows => rows.map(row => ({
      status: row.dataset.suiteResult, id: row.dataset.runId, text: row.innerText,
    })))
    assert.deepEqual(results.map(item => item.status), expected)
    assert.equal(results.length, chosen.length)
    const ids = []
    for (const [i, item] of results.entries()) {
      assert.ok(item.text.includes(chosen[i]))
      if (item.status === 'skipped') assert.equal(item.id, undefined)
      else {
        const id = Number(item.id)
        assert.ok(Number.isSafeInteger(id) && id > 0 && !runIds.has(id))
        runIds.add(id)
        ids.push(id)
      }
    }
    const observed = await operations()
    assert.ok(observed.every(([, key]) => key === pixel.key))
    for (const operation of ['sessions.start', 'sessions.release'])
      assert.equal(observed.filter(([op]) => op === operation).length, ids.length)
    assert.equal(observed.filter(([op]) => op === 'input.text').length, Number(expected.includes('verified')))
    const history = (await disk('phone-workflow-history')).history.entries.slice(-ids.length)
    assert.equal(history.length, ids.length)
    for (const [i, entry] of history.entries()) {
      assert.equal(entry.version, suite.items.find(item => item.name === chosen[i]).version)
      assert.equal(entry[expected[i]], 1)
    }
    assert.ok(!JSON.stringify([history, results, await latest()]).includes('demo-binding'))
    await capture(screenshot, { ids, verdicts: expected })
  }

  await (await app.browserWindow(page)).evaluate(win => win.setSize(760, 640))
  await appearance('en-US', 'light')
  await act(panel.locator('[data-device-row="' + pixel.key + '"] input'), 'check')
  await act(panel.locator('[data-action="automation"]'))
  await act(button('history'))
  await act(dialog.locator('[data-flow="history-limit"]'), 'selectOption', '20')
  await act(dialog.locator('[data-action="history-close"]'))

  // Save in reverse order so replaying library order cannot pass.
  for (const item of [...cases].reverse()) {
    await save(item)
    if (item !== cases[0]) await act(button('library'))
  }
  await act(button('suites'))
  await act(field(), 'selectOption', 'new')
  await act(field('name'), 'fill', title)
  for (const name of [names[1], names[0], names[2]]) await act(check('script', name), 'check')
  await act(dialog.getByRole('group', { name: names[0], exact: true }).locator('[data-action="suite-up"]'))
  await act(action('save'))
  await waitFor(async () => (await latest()).suites?.some(suite => suite.name === title), 'suite on disk')
  const suite = (await latest()).suites.find(item => item.name === title)
  assert.deepEqual(suite.items.map(item => item.name), names)
  assert.ok(suite.items.every(item => item.folder === '' && /^[a-f0-9]{64}$/.test(item.version)))
  await act(action('prepare'))
  for (const name of names) assert.ok(await check('case', name).isChecked())
  assert.ok(await field('stop').isChecked())
  assert.deepEqual(await commands(), [])
  await preview(names, 'suite-plan-en')
  await execute(names, ['executed', 'failed', 'skipped'], 'suite-stop-en')
  await act(action('back'))
  await act(check('case', names[0]))
  await act(check('case', names[1]))
  await preview([names[2]])
  await execute([names[2]], ['verified'], 'suite-subset-en')
  await act(action('close'))
  await dialog.waitFor({ state: 'detached' })

  await appearance('zh-CN', 'dark')
  await act(button('suites'))
  await act(field(), 'selectOption', suite.id)
  await act(action('prepare'))
  if (await field('stop').isChecked()) await act(field('stop'))
  await preview(names, 'suite-plan-zh')
  await execute(names, ['executed', 'failed', 'verified'], 'suite-continue-zh')
  await act(action('back'))
  await preview(names)
  await execute(names, ['cancelled', 'skipped', 'skipped'], 'suite-cancel-zh')
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'detached' })
  assert.ok(await button('suites').evaluate(el => document.activeElement === el))

  const previous = await commands()
  await act(button('library'))
  await save({ name: names[1], steps: [{ action: 'assert_text', text: 'Ready Android' }] }, true)
  await act(button('suites'))
  await act(field(), 'selectOption', suite.id)
  await dialog.getByRole('alert').waitFor()
  assert.ok(await action('prepare').isDisabled())
  assert.deepEqual((await latest()).suites.find(item => item.id === suite.id), suite)
  assert.deepEqual(await commands(), previous)
  await capture('suite-stale-zh')
  await act(action('close'))
}
