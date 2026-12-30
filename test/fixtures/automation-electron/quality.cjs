// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { controls } = require('../device-profiles.cjs')
const en = require('../../../src/common/langs/en-US.json')
const zh = require('../../../src/common/langs/zh-CN.json')

// A summary must not open files or export evidence, even if a UI regression
// starts a request and catches the rejection. Record only the operation.
exports.guard = (audit, request) => {
  const block = operation => {
    audit.commands.push([operation])
    throw Error('Unexpected quality action: ' + operation)
  }
  const channels = ['openExternal', 'openPath', 'showItemInFolder', 'openWindow', 'showOpenDialog', 'showSaveDialog']
  return {
    ...Object.fromEntries(channels.map(channel => [channel, () => block(channel)])),
    deviceRequest(original, event, value) {
      if (['import-file', 'export-file', 'save-report', 'save-issue', 'save-visual-report', 'project-preview-import',
        'project-save-import', 'project-save-export'].includes(value.command)) block(value.command)
      return request(original, event, value)
    },
  }
}

function workspace({ page, app, act, disk, capture, waitFor }) {
  const panel = page.locator('#panel-quality[aria-hidden="false"]')
  const navigate = id => act(page.locator('[data-navigation="' + id + '"]'), 'press', 'Enter')
  const link = id => panel.locator('[data-quality-open="' + id + '"]')
  const dialog = page.getByRole('dialog')
  async function narrow() {
    await (await app.browserWindow(page)).evaluate(win => win.setSize(960, 640))
    await page.waitForFunction(() => window.innerWidth <= 960)
  }
  async function inspect(locale, run, history) {
    const labels = locale === 'en' ? en : zh
    const title = locale === 'en' ? 'Quality analysis' : '质量分析'
    await page.locator('[data-navigation="quality"][aria-current="page"]').waitFor()
    await panel.getByRole('heading', { name: title, level: 1, exact: true }).waitFor()
    await waitFor(async () => (await disk('main')).panel === 'quality', 'saved quality panel')
    await panel.locator('[data-quality-run="' + run + '"]').waitFor()
    await panel.locator('[data-quality-history="' + history + '"]').waitFor()
    for (const source of ['history', 'visual', 'performance', 'logs', 'exports'])
      await panel.locator('[data-quality="' + source + '"]').waitFor()
    assert.equal(await panel.getByRole('alert').count(), 0)
    for (const text of [labels.qualityNoVisual, labels.qualityNoPerformance, labels.qualityNoExports,
      run === 'failed' ? labels.qualityReleased : labels.qualityNoRun])
      await panel.getByText(text, { exact: true }).waitFor()
    if (history === 'off') await panel.getByText(labels.qualityOff, { exact: true }).waitFor()
    const width = await panel.evaluate(el => {
      const { left, right } = el.getBoundingClientRect()
      for (const node of el.querySelectorAll('[data-quality], [data-quality-open]')) {
        const box = node.getBoundingClientRect()
        if (!box.width || !box.height || box.left < left - 1 || box.right > right + 1 ||
            node.scrollWidth > node.clientWidth + 1) throw Error('Clipped quality control: ' + node.innerText)
      }
      return innerWidth
    })
    assert.ok(width > 0 && width <= 960)
    const steps = panel.locator('[data-quality-steps]')
    if (history === 'saved') {
      assert.equal(await panel.locator('[data-quality-failures]').innerText(),
        labels.qualityHistory.replace('{{count}}', '1').replace('{{failed}}', '1'))
      assert.equal(await steps.count(), run === 'failed' ? 2 : 1)
      for (const text of await steps.allInnerTexts()) assert.match(text, /\b2\b/)
    } else assert.equal(await steps.count(), 0)
    await panel.locator('h1').scrollIntoViewIfNeeded()
    await capture('quality-' + run + '-' + history + '-' + locale, { width, run, history })
  }
  async function dismiss(id, name) {
    await page.keyboard.press('Tab')
    assert.ok(await dialog.evaluate(el => el.contains(document.activeElement)))
    await capture(name)
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'detached' })
    await waitFor(() => link(id).evaluate(el => el === document.activeElement), id + ' focus restored')
  }
  async function inspectSources() {
    await act(link('visual'), 'press', 'Enter')
    await dialog.locator('[data-flow="visual-history"]').getByText(en.visualEmpty, { exact: true }).waitFor()
    assert.ok(await dialog.locator('[data-action="visual-preview"]').isDisabled())
    await dismiss('visual', 'quality-visual-en')
    await act(link('performance'), 'press', 'Space')
    await dialog.getByText(en.perfEmpty, { exact: true }).waitFor()
    assert.ok(await dialog.locator('[data-action="summary-new"]').isDisabled())
    await dismiss('performance', 'quality-performance-en')
  }
  async function reviewHistory(enable) {
    await act(link('history'), 'press', 'Enter')
    const limit = dialog.locator('[data-flow="history-limit"]')
    assert.equal(await limit.inputValue(), enable ? '0' : '20')
    if (enable) {
      assert.deepEqual(await disk('phone-workflow-history'), {})
      await act(limit, 'selectOption', '20')
      await waitFor(async () => (await disk('phone-workflow-history')).history?.limit === 20, 'enabled history')
      assert.equal((await disk('phone-workflow-history')).history.entries.length, 0)
    } else {
      await dialog.locator('[data-history-entry]').getByText('失败步骤 2', { exact: true }).waitFor()
      assert.equal(await dialog.locator('[data-outcome="failed"] dd').innerText(), '1')
    }
    await dialog.locator('[data-action="history-close"]:enabled').waitFor()
    await dismiss('history', enable ? 'quality-history-enabled-en' : 'quality-history-restored-zh')
  }
  return { narrow, navigate, inspect, link, inspectSources, reviewHistory }
}

async function summary(disk) {
  const { history } = await disk('phone-workflow-history')
  assert.equal(history.limit, 20)
  assert.equal(history.entries.length, 1)
  const [entry] = history.entries
  assert.equal(entry.failed, 1)
  assert.deepEqual(entry.failures, [2])
  assert.doesNotMatch(JSON.stringify(history), /pixel|android:|Ready Android|Missing fixture text|png|image|lease/i)
  return entry
}

exports.drive = async context => {
  const { page, act, audit, disk, capture, waitFor } = context
  const { narrow, navigate, inspect, link, inspectSources, reviewHistory } = workspace(context)
  const { language } = controls(context)
  await narrow()
  await language('en-US', 'light')
  await navigate('quality')
  await inspect('en', 'empty', 'off')
  await inspectSources()
  await reviewHistory(true)
  await inspect('en', 'empty', 'empty')
  await navigate('projects')
  const projects = page.locator('#panel-projects[aria-hidden="false"]')
  const flow = projects.locator('[data-automation]')
  const button = id => flow.locator('[data-action="flow-' + id + '"]')
  await flow.waitFor()
  assert.equal(await page.locator('[data-automation]').count(), 1)
  await act(flow.locator('[data-flow-device="android:pixel"]'), 'check')
  await act(button('json'))
  await act(flow.locator('[data-flow="json"]'), 'fill', JSON.stringify({ version: 1, steps: [
    { action: 'assert_text', text: 'Ready Android' }, { action: 'assert_text', text: 'Missing fixture text' },
  ] }))
  await act(button('apply'))
  assert.deepEqual((await audit()).commands, [])
  await act(button('run'))
  const failure = flow.locator('[data-flow="report"] [data-result="fail"]')
  await failure.getByText('Assertion failed', { exact: true }).waitFor()
  await failure.scrollIntoViewIfNeeded()
  const entry = await summary(disk)
  await capture('quality-project-failure-en', { entry })
  const { commands } = await audit()
  assert.deepEqual(commands.filter(([op]) => op === 'sessions.start'), [['sessions.start', 'android:pixel']])
  assert.deepEqual(commands.filter(([op]) => op === 'sessions.release'), [['sessions.release', 'android:pixel']])
  assert.ok(commands.every(([op]) => ['sessions.start', 'sessions.wait', 'sessions.get', 'sessions.release',
    'layout.dump', 'screen.capture'].includes(op)))
  await navigate('quality')
  await inspect('en', 'failed', 'saved')
  await act(link('projects'), 'press', 'Space')
  await failure.waitFor()
  await waitFor(() => projects.locator('[data-project-results]').evaluate(el => el === document.activeElement),
    'project results focus')
  await capture('quality-return-en')
  await language('zh-CN', 'dark')
  await navigate('quality')
  await inspect('zh', 'failed', 'saved')
  // Supply session metadata only. No report is created or opened.
  await context.app.evaluate(() => {
    globalThis.qualityReports = [{ source: 'mirror', at: 1, available: false }]
  })
  const panel = page.locator('#panel-quality')
  await act(panel.getByRole('button', { name: zh.refresh, exact: true }))
  await panel.getByText(zh.qualityMoved, { exact: false }).waitFor()
  await act(panel.locator('[data-quality-report="mirror"]'), 'press', 'Enter')
  await page.locator('#panel-devices[aria-hidden="false"] #available-devices-heading').waitFor()
  await capture('quality-mirror-source-zh')
  await navigate('projects')
  await failure.waitFor()
  await navigate('quality')
  await waitFor(async () => (await disk('main')).panel === 'quality', 'saved quality panel after source return')
  assert.deepEqual(await summary(disk), entry)
  assert.deepEqual((await audit()).commands, commands)
}

exports.restored = async context => {
  const { audit, disk, report } = context
  const { narrow, inspect, link, reviewHistory } = workspace(context)
  await narrow()
  await inspect('zh', 'empty', 'saved')
  assert.ok(await link('logs').isDisabled())
  await context.page.locator('[data-quality="logs"]').getByText(zh.qualityDevice, { exact: true }).waitFor()
  await link('logs').scrollIntoViewIfNeeded()
  await context.capture('quality-offline-zh')
  await reviewHistory(false)
  assert.deepEqual(await summary(disk), report.steps.find(step => step.capture === 'quality-project-failure-en').entry)
  assert.deepEqual((await audit()).commands, [])
}
