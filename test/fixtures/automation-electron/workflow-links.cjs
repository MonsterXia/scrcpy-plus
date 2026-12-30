// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')

const bundle = 'org.example.reader'
const base = 'notes://reader/open'
const url = base + '?token={token}'
const platforms = ['android', 'harmony', 'ios']
const script = {
  version: 1,
  project: { apps: { reader: { android: bundle, harmony: bundle, ios: bundle } } },
  steps: [
    ...platforms.map(platform => ({ action: 'open_link', platform, app: 'reader', url, marker: 'Ready' })),
    { action: 'pause', ms: 1 },
  ],
}
const sample = 'fixture661&extra=1'
const en = require('../../../src/common/langs/en-US.json')
const zh = require('../../../src/common/langs/zh-CN.json')

module.exports = async function workflowLinks({ app, page, targets, act, capture, disk, audit, isolatedCopy }) {
  const panel = page.locator('#panel-devices[aria-hidden="false"]')
  const flow = panel.locator('[data-automation]')
  const button = name => flow.locator('[data-action="flow-' + name + '"]')
  const field = name => flow.locator('[data-flow="' + name + '"]')
  const dialog = page.getByRole('dialog')
  const token = flow.locator('[data-bindings="run"] [data-variable="token"]')
  const report = field('report')
  const copy = await isolatedCopy(page, act)
  const commands = () => audit().then(state => state.commands)
  const history = () => disk('phone-workflow-history').then(state => state.history.entries)
  const iphone = targets.find(target => target.platform === 'ios')

  async function appearance(language, theme) {
    await act(page.locator('aside [data-action="settings"]'))
    const settings = page.locator('#panel-settings[aria-hidden="false"] [data-settings]')
    await act(settings.getByRole('combobox', { name: /^(Language|语言)$/ }), 'selectOption', language)
    await page.locator('html[lang="' + language + '"]').waitFor({ state: 'attached' })
    await act(settings.getByRole('combobox', { name: /^(Theme|主题)$/ }), 'selectOption', theme)
    await page.locator('[data-workspace][data-theme="' + theme + '"]').waitFor()
    await act(page.locator('[data-navigation="devices"]'))
  }

  async function editor(strings, locale) {
    await act(button('project'))
    await act(button('project-links'))
    for (const platform of platforms) {
      const input = key => field('link-' + platform + '-' + key)
      assert.equal(await input('app').inputValue(), 'reader')
      assert.equal(await input('url').inputValue(), url)
      assert.equal(await input('marker').inputValue(), 'Ready')
    }
    const address = field('link-android-url')
    await act(address, 'fill', base + '#fragment')
    await act(button('links-apply'))
    const error = flow.getByRole('alert').filter({ hasText: strings.flowLinkInvalid })
    await error.scrollIntoViewIfNeeded()
    await capture('links-invalid-' + locale)
    await act(address, 'fill', url)
    await act(button('links-apply'))
    await flow.locator('[data-step="open_link"]').nth(2).waitFor()
    assert.equal(await flow.locator('[data-step="open_link"]').count(), 3)
    assert.equal(await field('link-privacy').innerText(), strings.flowLinkPrivacy)
    assert.equal(await flow.locator('[data-flow="capture"], [data-flow="logs"], [data-flow="checkpoint"]').count(), 0)
  }

  async function run(strings, name, state, preview) {
    const before = await commands()
    const entries = await history()
    assert.ok(await button('run').isDisabled())
    assert.equal(await token.getAttribute('type'), 'password')
    // Record the focus action without copying the bound value to report.json.
    await act(token)
    await page.keyboard.insertText(sample)
    await act(button('run'))
    await dialog.getByRole('heading', { name: strings.flowLinkRiskTitle }).waitFor()
    assert.ok(await button('risk-cancel').evaluate(el => el === document.activeElement))
    for (const { name, platform } of targets) {
      const risk = dialog.locator('[data-link-risk="' + (platforms.indexOf(platform) + 1) + '"]')
      const text = await risk.innerText()
      for (const value of [name, base, 'reader', bundle]) assert.ok(text.includes(value))
      assert.ok(!/fixture661|\?token=/.test(text))
    }
    assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1))
    assert.ok(await button('risk-run').evaluate(el => {
      const rect = el.getBoundingClientRect()
      return rect.left >= 0 && rect.right <= innerWidth && rect.top >= 0 && rect.bottom <= innerHeight
    }))
    await page.keyboard.press('Tab')
    assert.ok(await dialog.evaluate(el => el.contains(document.activeElement)))
    if (preview) {
      await capture(preview)
      await page.keyboard.press('Escape')
      await dialog.waitFor({ state: 'detached' })
      assert.ok(await button('run').evaluate(el => el === document.activeElement))
      assert.deepEqual(await history(), entries)
      await act(button('run'))
    }
    assert.deepEqual(await commands(), before)
    await act(button('risk-run'))
    await dialog.waitFor({ state: 'detached' })
    await report.locator('[data-link-state="' + state + '"]').first().waitFor({ state: 'attached' })
    const copied = await copy(button('report'))
    const saved = await history()
    const observed = (await commands()).slice(before.length)
    assert.ok(!/fixture661|notes:\/\/|token|org\.example\./.test(JSON.stringify([copied, saved, observed])))
    assert.ok(!/fixture661|\?token=/.test(await report.innerText()))
    assert.ok(await token.inputValue() === '')
    const result = JSON.parse(copied)
    const failed = state !== 'matched'
    assert.equal(result.passed, !failed)
    assert.equal(result.succeeded, failed ? 2 : 3)
    assert.equal(result.results.length, 3)
    assert.equal(await report.locator('details[data-result="pass"]').count(), result.succeeded)
    const receipt = state === 'unavailable' ? 'unknown' : 'accepted'
    for (const { key, platform } of targets) {
      const row = result.results.find(item => item.device === key)
      const index = platforms.indexOf(platform) + 1
      const stopped = failed && platform === 'ios'
      assert.equal(row.passed, !stopped)
      assert.deepEqual(row.steps.map(step => step.index), stopped ? [index] : [index, 4])
      assert.deepEqual(row.steps[0].link, stopped ? { receipt, state } : { receipt: 'accepted', state: 'matched' })
      if (stopped) assert.equal(row.steps[0].code, state === 'wrongApp' ? 'ASSERTION_FAILED' : 'OUTCOME_UNKNOWN')
      else assert.equal(row.steps[1].action, 'pause')
      const ops = observed.filter(([, device]) => key === device).map(([op]) => op)
      for (const op of ['apps.link-check', 'sessions.start', 'apps.link', 'sessions.release'])
        assert.equal(ops.filter(actual => actual === op).length, 1)
    }
    assert.ok(observed.slice(0, 3).every(([op]) => op === 'apps.link-check'))
    assert.ok(observed.every(([op]) => op.startsWith('sessions.') || ['apps.link-check', 'apps.link'].includes(op)))
    const last = saved.at(-1)
    assert.equal(last.id, (entries.at(-1)?.id ?? 0) + 1)
    assert.equal(last.verified, result.succeeded)
    assert.equal(last.failed, failed ? 1 : 0)
    assert.deepEqual(last.failures, failed ? [3] : [])
    const details = report.locator('details').filter({ hasText: iphone.name })
    if (!await details.evaluate(el => el.open)) await act(details.locator('summary'))
    const outcome = details.locator('[data-link-receipt="' + receipt + '"][data-link-state="' + state + '"]')
    const text = await outcome.innerText()
    assert.ok(text.includes(receipt === 'unknown' ? strings.appLinkUnknown : strings.appLinkAccepted))
    assert.ok(text.includes({ matched: strings.appLinkMatched, wrongApp: strings.appLinkWrong,
      unavailable: strings.appLinkUnavailable }[state]))
    if (failed) assert.equal(await flow.locator('[data-retry-device]').count(), 0)
    await outcome.scrollIntoViewIfNeeded()
    await capture(name, { verified: last.verified, failed: last.failed, receipt, state })
    await act(button('html'))
    const html = dialog.locator('[data-flow="preview"]')
    const exported = await html.innerText()
    assert.ok(exported.includes(receipt === 'unknown' ? strings.appLinkUnknown : strings.appLinkAccepted))
    assert.ok(exported.includes({ matched: strings.appLinkMatched, wrongApp: strings.appLinkWrong,
      unavailable: strings.appLinkUnavailable }[state]))
    assert.ok(!/fixture661|notes:\/\/|token|org\.example\./.test(exported))
    await capture(name + '-html')
    await act(button('html-cancel'))
    await dialog.waitFor({ state: 'detached' })
  }

  await (await app.browserWindow(page)).evaluate(win => win.setSize(760, 640))
  await appearance('en-US', 'light')
  await act(panel.locator('[data-action="automation"]'))
  await act(button('history'))
  await act(dialog.locator('[data-flow="history-limit"]'), 'selectOption', '200')
  await act(dialog.locator('[data-action="history-close"]'))
  await act(button('json'))
  await act(field('json'), 'fill', JSON.stringify(script))
  await act(button('apply'))
  await editor(en, 'en')
  for (const target of targets) await act(flow.locator('[data-flow-device="' + target.key + '"]'), 'check')
  await act(field('require-assertions'), 'check')
  await act(field('parallelism'), 'selectOption', '3')
  assert.deepEqual(await commands(), [])
  await run(en, 'links-matched-en', 'matched', 'links-confirm-en')
  await appearance('zh-CN', 'dark')
  await editor(zh, 'zh')
  await run(zh, 'links-wrong-app-zh', 'wrongApp', 'links-confirm-zh')
  await run(zh, 'links-unknown-zh', 'unavailable')
}
