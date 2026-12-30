// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')

const title = 'Environment suite 665'
const cases = [
  { name: 'Launch 665', steps: [{ action: 'open_app', app: 'check' }] },
  { name: 'Verify 665', steps: [{ action: 'type', variable: 'account' }, { action: 'assert_app', app: 'check' }] },
]
const dev = { name: 'Development 665', bundle: 'com.demo.dev.android', version: '6.6.5-dev', visual: 'passed' }
const test = { name: '测试 665', bundle: 'com.demo.test.android', version: '6.6.5-test', visual: 'different' }

module.exports = async function environmentSuite({ app, page, targets, act, capture, disk, audit, waitFor }) {
  const panel = page.locator('#panel-devices[aria-hidden="false"]')
  const flow = panel.locator('[data-automation]')
  const button = name => flow.locator('[data-action="flow-' + name + '"]')
  const dialog = page.getByRole('dialog')
  const action = name => dialog.locator('[data-action="' + name + '"]')
  const field = name => dialog.locator('[data-flow="' + name + '"]')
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

  async function saveSuite() {
    // Keep the launch script in the editor for each environment's reference capture.
    const project = { apps: { check: { android: 'com.demo.base' } } }
    for (const { name, steps } of [...cases].reverse()) {
      await act(button('json'))
      await act(flow.locator('[data-flow="json"]'), 'fill', JSON.stringify({ version: 1, project, steps }))
      await act(button('apply'))
      await act(button('library'))
      await act(flow.locator('[data-flow="name"]'), 'fill', name)
      await act(button('save'))
      await flow.locator('[data-flow="saved"]').filter({ hasText: name }).waitFor()
      if (name !== cases[0].name) await act(button('library'))
    }
    await act(button('suites'))
    await act(field('suite'), 'selectOption', 'new')
    await act(field('suite-name'), 'fill', title)
    for (const { name } of cases)
      await act(dialog.locator('[data-suite-script]').filter({ hasText: name }).getByRole('checkbox'), 'check')
    await act(action('suite-save'))
    await waitFor(async () => (await latest()).suites?.some(item => item.name === title), 'suite saved')
    await act(action('suite-close'))
    await dialog.waitFor({ state: 'detached' })
    const saved = (await latest()).suites.find(item => item.name === title)
    assert.deepEqual(saved.items.map(item => item.name), cases.map(item => item.name))
    return saved
  }

  async function apply(env, id) {
    const before = await commands()
    await act(button('environments'))
    await act(field('environment'), 'selectOption', id ?? 'new')
    if (!id) {
      await act(field('environment-name'), 'fill', env.name)
      await act(dialog.locator('[data-app="check"] input[name="android"]'), 'fill', env.bundle)
      await act(field('environment-suite'), 'selectOption', suite.id)
    }
    assert.equal(await field('environment-suite').inputValue(), suite.id)
    await act(action('environment-preview'))
    const diff = await field('environment-diff').innerText()
    assert.ok(diff.includes(env.bundle) && diff.includes(title))
    await act(action('environment-apply'))
    await dialog.waitFor({ state: 'detached' })
    await flow.locator('[data-flow="active-environment"]').filter({ hasText: env.name }).waitFor()
    assert.equal(await flow.locator('[data-flow="report"], [data-flow="suite-results"]').count(), 0)
    const data = (await latest()).environments
    const saved = (data.profiles ?? data).find(item => item.name === env.name)
    assert.equal(saved.suiteId, suite.id)
    assert.equal(saved.apps.check.android, env.bundle)
    assert.deepEqual(await commands(), before)
    return saved.id
  }

  async function reference(env) {
    await act(flow.locator('[data-flow-device="' + pixel.key + '"]'), 'check')
    await act(flow.locator('[data-flow="checkpoint"]'), 'selectOption', '1')
    await act(button('run'))
    await flow.locator('[data-flow="checkpoint-result"]').waitFor()
    await act(button('baselines'))
    await act(field('baseline-frame'), 'selectOption', '0')
    await dialog.locator('img[data-baseline="current"]').waitFor()
    await act(field('baseline-note'), 'fill', env.name)
    await act(action('baseline-save'))
    await field('baseline-select').locator('option:checked').filter({ hasText: env.name }).waitFor({ state: 'attached' })
    const id = await field('baseline-select').inputValue()
    assert.ok(id)
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'detached' })
    return id
  }

  async function open(selected = '') {
    await act(button('environment-suite'))
    await field('suite-subset').waitFor()
    assert.ok((await dialog.getByRole('heading').first().innerText()).includes(title))
    const choices = field('suite-baseline')
    assert.deepEqual(await choices.evaluateAll(items => items.map(item => item.value)), [selected, ''])
    assert.deepEqual(await field('suite-checkpoint').evaluateAll(items => items.map(item => item.value)), ['1', '2'])
    for (const { name } of cases)
      assert.ok(await dialog.locator('[data-suite-case]').filter({ hasText: name }).getByRole('checkbox').isChecked())
    assert.equal(await field('suite-results').count(), 0)
    assert.equal(await dialog.locator('[data-variable="account"]').inputValue(), '')
    return choices
  }

  async function run(env, other, locale) {
    const strings = locale === 'en' ? require('../../../src/common/langs/en-US.json')
      : require('../../../src/common/langs/zh-CN.json')
    const id = await apply(env)
    const baseline = await reference(env)
    const before = (await commands()).length
    const choices = await open()
    await act(dialog.getByRole('button', { name: strings.suiteAddStep }))
    assert.deepEqual(await field('suite-checkpoint').evaluateAll(items => items.map(item => item.value)), ['1', '2', '1'])
    await act(dialog.getByRole('button', { name: strings.regressionRemove }).last())
    assert.deepEqual(await field('suite-checkpoint').evaluateAll(items => items.map(item => item.value)), ['1', '2'])
    assert.deepEqual(await choices.first().locator('option').evaluateAll(options =>
      options.map(option => option.value).filter(Boolean)), [baseline])
    await act(choices.first(), 'selectOption', baseline)
    if (await field('suite-stop').isChecked()) await act(field('suite-stop'))
    await choices.first().scrollIntoViewIfNeeded()
    await capture('environment-suite-choice-' + locale)
    await act(dialog.locator('[data-variable="account"]'))
    await page.keyboard.insertText('demo-binding')
    await act(action('suite-preview'))
    const plan = await field('suite-plan').innerText()
    for (const value of [env.name, env.bundle, env.version, pixel.name]) assert.ok(plan.includes(value), value)
    for (const value of [other.version, other.bundle, 'demo-binding']) assert.ok(!plan.includes(value), value)
    const preview = (await commands()).slice(before)
    assert.ok(preview.every(([op, key]) => key === pixel.key && ['apps.list', 'apps.info'].includes(op)))
    assert.deepEqual(preview.filter(([op]) => op === 'apps.info'), [['apps.info', pixel.key, env.bundle]])
    const checks = (await latest())['suite-checks-' + id]
    assert.equal(checks.suiteId, suite.id)
    assert.deepEqual(checks.choices.map(choice => choice.id), [baseline, undefined])
    assert.doesNotMatch(JSON.stringify(checks), /demo-binding|android:pixel|data:image|iVBORw0KGgo/)
    const start = action('suite-run')
    assert.ok(await start.isDisabled())
    assert.equal(await start.innerText(), strings.suiteRun)
    assert.ok(plan.includes(strings.suiteAck))
    assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1))
    assert.ok(await start.evaluate(el => {
      const rect = el.getBoundingClientRect()
      return rect.left >= 0 && rect.right <= innerWidth && rect.top >= 0 && rect.bottom <= innerHeight
    }))
    await page.keyboard.press('Tab')
    assert.ok(await dialog.evaluate(el => el.contains(document.activeElement)))
    await field('suite-ack').scrollIntoViewIfNeeded()
    await capture('environment-suite-plan-' + locale)
    await act(field('suite-ack'), 'check')
    const offset = (await commands()).length
    await act(start)
    const results = dialog.locator('[data-flow="suite-results"][data-finished="true"]')
    await results.waitFor()
    const text = await results.innerText()
    for (const value of [env.name, env.version]) assert.ok(text.includes(value), value)
    for (const value of [other.name, other.version, 'demo-binding']) assert.ok(!text.includes(value), value)
    const rows = await results.locator('[data-suite-result]').evaluateAll(items => items.map(row => ({
      name: row.innerText, id: Number(row.dataset.runId), status: row.dataset.suiteResult,
      visual: row.querySelector('[data-suite-visual]')?.dataset.suiteVisual,
    })))
    assert.deepEqual(rows.map(row => row.visual), [env.visual, 'missing'])
    assert.deepEqual(rows.map(row => row.status), [env.visual === 'passed' ? 'verified' : 'failed', 'incomplete'])
    assert.ok(rows[0].name.includes(checks.choices[0].revision.slice(0, 12)))
    assert.ok(rows[0].name.includes(env.visual === 'passed' ? strings.suiteImagePassed : strings.suiteImageDifferent))
    if (env.visual === 'passed') {
      assert.ok(rows[0].name.includes(strings.suiteChecksPassed))
      assert.ok(!rows[0].name.includes(strings.flowVerified))
    }
    // The 800×100 button moves onto the previous position of the other button.
    const changed = env.visual === 'passed' ? 0 : 3 * 800 * 100
    assert.ok(rows[0].name.includes(changed + ' / ' + 1080 * 2400))
    assert.ok(rows[1].name.includes(strings.suiteNoBaseline))
    for (const [index, row] of rows.entries()) {
      assert.ok(row.name.includes(cases[index].name))
      assert.ok(Number.isSafeInteger(row.id) && row.id > 0 && !runIds.has(row.id))
      runIds.add(row.id)
    }
    const observed = (await commands()).slice(offset)
    assert.ok(observed.every(([, key]) => key === pixel.key))
    assert.deepEqual(observed.filter(([op]) => op === 'apps.start'), [['apps.start', pixel.key, env.bundle]])
    for (const operation of ['sessions.start', 'sessions.release'])
      assert.equal(observed.filter(([op]) => op === operation).length, 2, operation)
    assert.equal(observed.filter(([op]) => op === 'checkpoint').length, 1)
    assert.equal(observed.filter(([op]) => op === 'input.text').length, 1)
    const { history } = await disk('phone-workflow-history')
    const [original, launch, verify] = history.entries.slice(-3)
    assert.equal(launch.version, original.version)
    assert.notEqual(launch.version, suite.items[0].version)
    assert.deepEqual([launch.executed, verify.verified], [1, 1])
    assert.doesNotMatch(JSON.stringify([history, await latest()]), /demo-binding|data:image|iVBORw0KGgo/)
    await capture('environment-suite-results-' + locale, { ids: rows.map(row => row.id), visual: rows.map(row => row.visual) })
    await act(action('suite-close'))
    await dialog.waitFor({ state: 'detached' })
    return { id, baseline }
  }

  await (await app.browserWindow(page)).evaluate(win => win.setSize(760, 640))
  await appearance('en-US', 'light')
  await act(panel.locator('[data-action="automation"]'))
  await act(button('history'))
  // A full workflow pass shares history with the preceding link checks.
  // Enable summaries in isolation without trimming earlier scenarios' results.
  const prior = (await disk('phone-workflow-history')).history?.entries ?? []
  const limit = field('history-limit')
  if (await limit.inputValue() === '0') await act(limit, 'selectOption', '20')
  await waitFor(async () => (await disk('phone-workflow-history')).history?.limit >= 20, 'suite history enabled')
  assert.deepEqual((await disk('phone-workflow-history')).history.entries, prior)
  await act(action('history-close'))
  const suite = await saveSuite()
  const first = await run(dev, test, 'en')
  await appearance('zh-CN', 'dark')
  const second = await run(test, dev, 'zh')
  assert.notEqual(first.id, second.id)
  assert.notEqual(first.baseline, second.baseline)
  const before = await commands()
  await apply(dev, first.id)
  await open(first.baseline)
  await capture('environment-suite-restored-zh')
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'detached' })
  assert.ok(await button('environment-suite').evaluate(el => el === document.activeElement))
  assert.deepEqual(await commands(), before)
  assert.deepEqual((await latest()).suites.find(item => item.id === suite.id), suite)
}
