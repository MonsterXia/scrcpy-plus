// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')

const resourceId = 'com.demo.base:id/go'
const script = {
  version: 1,
  project: {
    apps: { check: { android: 'com.demo.base', harmony: 'com.demo.harmony', ios: 'com.demo.ios' } },
    controls: { go: { android: { resourceId } } },
  },
  steps: [
    { action: 'open_app', app: 'check' },
    { action: 'assert_app', app: 'check' },
    { action: 'tap', resourceId, platform: 'android' },
    { action: 'tap', control: 'go', platform: 'android' },
  ],
}
const dev = { android: 'com.demo.dev.android', harmony: 'com.demo.dev.harmony', ios: 'com.demo.dev.ios' }
const test = { android: 'com.demo.test.android', harmony: 'com.demo.test.harmony' }

module.exports = async function projectEnvironments({ app, page, targets, act, capture, disk, audit, isolatedCopy, waitFor }) {
  const panel = page.locator('#panel-devices[aria-hidden="false"]')
  const flow = panel.locator('[data-automation]')
  const button = name => flow.locator('[data-action="flow-' + name + '"]')
  const open = button('environments')
  const active = flow.locator('[data-flow="active-environment"]')
  const dialog = page.getByRole('dialog')
  const select = dialog.locator('[data-flow="environment"]')
  const diff = dialog.locator('[data-flow="environment-diff"]')
  const preview = dialog.locator('[data-action="environment-preview"]')
  const apply = dialog.locator('[data-action="environment-apply"]')
  const report = flow.locator('[data-flow="report"]')
  const copy = await isolatedCopy(page, act)
  const inventory = () => disk('phone-workflows').then(file => file.environments?.profiles ?? file.environments ?? [])
  const commands = () => audit().then(state => state.commands)
  const selected = target => flow.locator('[data-flow-device="' + target.key + '"]')
  const iphone = targets.find(t => t.platform === 'ios')

  async function appearance(language, theme) {
    await act(page.locator('aside [data-action="settings"]'))
    const settings = page.locator('#panel-settings[aria-hidden="false"] [data-settings]')
    await act(settings.getByRole('combobox', { name: /^(Language|语言)$/ }), 'selectOption', language)
    await page.locator('html[lang="' + language + '"]').waitFor({ state: 'attached' })
    await act(settings.getByRole('combobox', { name: /^(Theme|主题)$/ }), 'selectOption', theme)
    await page.locator('[data-workspace][data-theme="' + theme + '"]').waitFor()
    await act(page.locator('[data-navigation="devices"]'))
  }

  async function visitProjects(locale, draft) {
    const projects = page.locator('#panel-projects[aria-hidden="false"]')
    const entry = page.locator('[data-navigation="projects"]')
    const title = locale === 'en' ? 'Test projects' : '测试项目'
    const input = flow.locator('[data-flow="json"]')
    const checked = () => page.locator('[data-flow-device]:checked').evaluateAll(rows => rows.map(row => row.dataset.flowDevice))
    const before = await commands()
    const devices = await checked()
    await act(input, 'fill', draft)
    // Keep the original DOM reference. Recreating the editor could discard an unapplied draft.
    const original = await input.elementHandle()
    async function verifyEditor(container, name) {
      for (const id of ['devices', 'projects']) {
        const button = page.locator('[data-navigation="' + id + '"]')
        assert.equal(await button.getAttribute('aria-controls'), 'panel-' + name)
      }
      const current = container.locator('[data-flow="json"]')
      await current.waitFor()
      assert.equal(await page.locator('[data-automation]').count(), 1)
      assert.ok(await current.evaluate((node, previous) => node === previous, original))
      assert.equal(await current.inputValue(), draft)
      assert.deepEqual(await checked(), devices)
      await waitFor(async () => (await disk('main')).panel === name, 'saved ' + name + ' panel')
    }
    assert.equal(await entry.getAttribute('aria-label'), title)
    await act(entry, 'press', 'Enter')
    const heading = projects.getByRole('heading', { name: title, exact: true, level: 1 })
    await heading.waitFor()
    await heading.scrollIntoViewIfNeeded()
    assert.equal(await entry.getAttribute('aria-current'), 'page')
    await verifyEditor(projects, 'projects')
    const nav = projects.locator('[data-project-nav]')
    await nav.scrollIntoViewIfNeeded()
    assert.ok(await nav.evaluate(el => el.scrollWidth <= el.clientWidth + 1))
    assert.deepEqual(await nav.locator('[data-project-link]').evaluateAll(links =>
      links.map(link => link.dataset.projectLink).sort()), ['data', 'deploy', 'history', 'library', 'project'])
    assert.equal(await nav.locator('[data-project-link]:enabled').count(), 1)
    assert.ok(await nav.locator('[data-project-link="history"]').isEnabled())
    await capture('projects-' + locale)
    await act(page.locator('[data-navigation="devices"]'), 'press', 'Space')
    await panel.locator('[data-action="automation"][aria-pressed="true"]').waitFor()
    await verifyEditor(panel, 'devices')
    await original.dispose()
    assert.equal(await panel.locator('[data-project-nav]').count(), 0)
    assert.deepEqual(await commands(), before)
    await input.scrollIntoViewIfNeeded()
    await capture('projects-draft-' + locale)
  }

  async function frame() {
    assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1))
    assert.ok(await apply.evaluate(el => {
      const rect = el.getBoundingClientRect()
      return rect.left >= 0 && rect.right <= innerWidth && rect.top >= 0 && rect.bottom <= innerHeight
    }))
    await page.keyboard.press('Tab')
    assert.ok(await dialog.evaluate(el => el.contains(document.activeElement)))
  }

  async function create(name, mapping, before, locale) {
    const previous = await inventory()
    const strings = locale === 'en' ? require('../../../src/common/langs/en-US.json')
      : require('../../../src/common/langs/zh-CN.json')
    await act(open)
    await act(select, 'selectOption', 'new')
    assert.equal(await dialog.getByRole('heading').innerText(), strings.environmentTitle)
    assert.equal(await preview.innerText(), strings.environmentPreview)
    await act(dialog.locator('[data-flow="environment-name"]'), 'fill', name)
    for (const platform of ['android', 'harmony', 'ios']) {
      await act(dialog.locator('[data-app="check"] input[name="' + platform + '"]'), 'fill', mapping[platform] ?? '')
    }
    await capture('environment-edit-' + locale)
    await act(preview)
    await frame()
    assert.equal(await apply.innerText(), strings.environmentApply)
    const summary = await diff.innerText()
    for (const id of [...Object.values(before), ...Object.values(mapping), mapping.android + ':id/go'])
      assert.ok(summary.includes(id), 'Missing preview for ' + id)
    assert.deepEqual(await inventory(), previous)
    await capture('environment-preview-' + locale)
    await act(apply)
    await dialog.waitFor({ state: 'detached' })
    await active.filter({ hasText: name }).waitFor()
    assert.equal(await report.count(), 0)
    const entries = await inventory()
    assert.equal(entries.length, previous.length + 1)
    const saved = entries.find(row => row.name === name)
    assert.deepEqual(saved.apps, { check: mapping })
    return saved.id
  }

  async function run(mapping, locale) {
    const before = await commands()
    const expected = targets.filter(t => Object.hasOwn(mapping, t.platform))
    for (const target of expected) await act(selected(target), 'check')
    await act(button('run'))
    await report.waitFor()
    const result = JSON.parse(await copy(button('report')))
    assert.equal(result.passed, true, JSON.stringify(result))
    assert.equal(result.succeeded, expected.length)
    assert.equal(await report.locator('[data-result="pass"]').count(), expected.length)
    const observed = (await commands()).slice(before.length)
    const starts = observed.filter(([op]) => op === 'apps.start')
    assert.deepEqual(starts.sort(), expected.map(t => ['apps.start', t.key, mapping[t.platform]]).sort())
    for (const target of expected) {
      const operations = observed.filter(([, key]) => key === target.key).map(([op]) => op)
      assert.ok(operations.includes('apps.top'))
      assert.equal(operations.filter(op => op === 'input.tap').length, target.platform === 'android' ? 2 : 0)
      assert.equal(operations.filter(op => op === 'sessions.release').length, 1)
    }
    await capture('environment-run-' + locale, { starts })
  }

  await (await app.browserWindow(page)).evaluate(win => win.setSize(760, 640))
  await appearance('en-US', 'light')
  await act(panel.locator('[data-action="automation"]'))
  await act(selected(targets.find(t => t.platform === 'android')), 'check')
  await act(button('json'))
  await visitProjects('en', JSON.stringify(script))
  await act(button('apply'))
  const first = await create('Development', dev, script.project.apps.check, 'en')
  assert.ok(await button('json').isDisabled())
  assert.deepEqual(await commands(), [])
  await run(dev, 'en')
  const afterDev = await commands()

  await appearance('zh-CN', 'dark')
  await active.filter({ hasText: 'Development' }).waitFor()
  const second = await create('测试', test, dev, 'zh')
  assert.notEqual(first, second)
  await act(selected(iphone), 'check')
  const missing = flow.locator('[data-flow="project-missing"]')
  await missing.filter({ hasText: 'iPhone fixture' }).waitFor()
  assert.ok(await button('run').isDisabled())
  await missing.scrollIntoViewIfNeeded()
  await capture('environment-missing-zh')
  assert.deepEqual(await commands(), afterDev)
  await act(selected(iphone))
  await run(test, 'zh')

  const saved = await inventory()
  const afterTest = await commands()
  await act(open)
  await act(select, 'selectOption', first)
  await act(preview)
  assert.ok((await diff.innerText()).includes(dev.android + ':id/go'))
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'detached' })
  assert.ok(await open.evaluate(el => el === document.activeElement))
  assert.ok((await active.innerText()).includes('测试'))
  assert.ok(await report.isVisible())
  await act(open)
  await act(select, 'selectOption', first)
  await act(preview)
  await act(apply)
  await dialog.waitFor({ state: 'detached' })
  await active.filter({ hasText: 'Development' }).waitFor()
  assert.equal(await report.count(), 0)
  assert.deepEqual(await inventory(), saved)
  assert.deepEqual(await commands(), afterTest)
  await act(open)
  await act(select, 'selectOption', 'base')
  await act(preview)
  assert.ok((await diff.innerText()).includes(resourceId))
  await act(apply)
  await dialog.waitFor({ state: 'detached' })
  await act(button('json'))
  const original = await flow.locator('[data-flow="json"]').inputValue()
  assert.deepEqual(JSON.parse(original), script)
  assert.deepEqual(await commands(), afterTest)
  await capture('environment-base-zh')
  await visitProjects('zh', JSON.stringify({ ...script, steps: script.steps.slice(0, 2) }))
  await act(flow.locator('[data-flow="json"]'), 'fill', original)
  assert.deepEqual(await inventory(), saved)
  assert.deepEqual(await commands(), afterTest)
}
