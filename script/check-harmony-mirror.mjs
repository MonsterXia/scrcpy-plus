// SPDX-License-Identifier: MIT
// Build preload and renderer, then run: node script/check-harmony-mirror.mjs
// Optionally set MIRROR_TEST_EVIDENCE to save failure cards, issue and rewind previews.
import assert from 'node:assert/strict'
import { mkdtemp, rm, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { createRequire } from 'node:module'
import { _electron } from 'playwright-core'
import { Desktop } from '../test/device-regression/desktop.mjs'
import { verifyRewind } from '../test/fixtures/report-rewind.mjs'

const require = createRequire(import.meta.url)

async function checkIssueTemplates({ page, language, id }, dialog, labels, withAttachments) {
  const viewport = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }))
  const report = dialog.locator('pre:not([data-issue-preview])')
  const draft = await report.textContent()
  const image = await dialog.locator('img').evaluateAll(nodes => nodes.map(node => node.src))
  // Accept a fresh renderer write only. Keep the OS clipboard and issue trackers untouched.
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: async text => { window.verificationCopy = text } },
    })
    document.addEventListener('copy', event => event.preventDefault())
  })
  const requests = []
  await page.route(/^https?:\/\//, route => {
    requests.push(route.request().method())
    return route.abort()
  })
  await page.setViewportSize({ width: 280, height: 500 })
  const panel = dialog.locator('details[data-issue-templates]')
  const summary = panel.locator('summary')
  assert.equal(await summary.textContent(), labels.reportIssueTemplates)
  await summary.press('Enter')
  const preview = panel.locator('pre[data-issue-preview]')
  await preview.filter({ hasText: labels.issueMissing }).waitFor()
  await page.keyboard.press('Tab')
  assert.ok(await panel.evaluate(el => el.contains(document.activeElement) && !document.activeElement.matches('summary')))
  const fields = {
    title: 'Fixture <A> & B ' + 'long-title-'.repeat(8),
    expected: 'One result\nC:\\Users\\Fixture\\demo.txt\nTEST_TOKEN=fixture-parameter',
    actual: '- Item <1>\n- Item & 2',
  }
  const field = name => panel.locator(`[data-issue-field="${name}"]`)
  for (const [name, value] of Object.entries(fields)) await field(name).fill(value)
  const copy = panel.locator('button[data-copy-issue]')
  for (const [format, heading] of [
    ['github', '## ' + labels.issueSummary],
    ['jira', 'h2. ' + labels.issueSummary],
    ['zentao', '[' + labels.issueSummary + ']'],
  ]) {
    await panel.locator('select').selectOption(format)
    await preview.filter({ hasText: heading }).waitFor()
    const text = await preview.textContent()
    for (const value of [heading, fields.title, 'Step <1> & reproduce', 'One result', labels.issueRedacted,
      fields.actual, 'HarmonyOS fixture', withAttachments ? 'Alpha' : 'Beta']) {
      assert.ok(text.includes(value), `${language} ${format} missing ${value}`)
    }
    for (const value of [labels.issueLogs, labels.issueImage, 'Tap 25%, 50%']) {
      assert.equal(text.includes(value), withAttachments, `${format} selection: ${value}`)
    }
    assert.equal(text.includes(labels.issueNoAttachments), !withAttachments)
    assert.doesNotMatch(text, /private\.app|mirror-[ab]|fixture-private-passcode| s · (Power|Home|Back)/)
    assert.doesNotMatch(text, /frame-[12]|private fixture path|fixture-late-log|before range|data:image|iVBORw0KGgo/)
    assert.doesNotMatch(text, /demo\.txt|Users\\Fixture|fixture-parameter/)
    assert.equal(await report.textContent(), draft)
    assert.deepEqual(await dialog.locator('img').evaluateAll(nodes => nodes.map(node => node.src)), image)
    for (const [name, value] of Object.entries(fields)) assert.equal(await field(name).inputValue(), value)
    assert.ok(await panel.evaluate(async el => {
      await document.fonts.ready
      const box = el.getBoundingClientRect()
      const footer = el.closest('dialog').querySelector('footer').getBoundingClientRect()
      return box.width > 0 && box.left >= 0 && box.right <= innerWidth && footer.bottom <= innerHeight &&
        [el, el.querySelector('pre'), el.querySelector('button')].every(node => node.scrollWidth <= node.clientWidth)
    }), 'Issue text and actions fit a narrow mirror')
    await page.evaluate(() => { delete window.verificationCopy })
    await copy.press('Enter')
    await page.waitForFunction(() => typeof window.verificationCopy === 'string')
    await panel.getByRole('status').waitFor()
    assert.equal(await page.evaluate(() => window.verificationCopy), text)
    if (process.env.MIRROR_TEST_EVIDENCE) {
      // Playwright can stall on repeated captures of the hidden mirror window.
      const png = await Promise.race([
        app.evaluate(async ({ webContents }, id) =>
          (await webContents.fromId(id).capturePage()).toPNG().toString('base64'), id),
        delay(30000, undefined, { ref: false }).then(() => { throw Error('Issue capture timed out') }),
      ])
      assert.ok(png.length, 'The hidden preview must produce a screenshot')
      await writeFile(path.join(process.env.MIRROR_TEST_EVIDENCE, `issue-${language}-${format}.png`), Buffer.from(png, 'base64'))
    }
  }
  await summary.press('Enter')
  await preview.waitFor({ state: 'detached' })
  assert.equal(await report.textContent(), draft)
  assert.deepEqual(requests, [])
  await page.setViewportSize(viewport)
}

const profile = await mkdtemp(path.join(tmpdir(), 'plus-mirror-page-'))
let app
try {
  app = await _electron.launch({
    executablePath: process.env.MIRROR_TEST_ELECTRON || require('electron'),
    args: [path.resolve('test/fixtures/harmony-mirror-window.cjs')],
    env: { ...process.env, MIRROR_TEST_PROFILE: profile,
      MIRROR_TEST_HTML: process.env.MIRROR_TEST_HTML || 'dist/renderer/index.html' },
    timeout: 30000,
  })
  const calls = () => app.evaluate(() => global.mirrorFixture.calls)
  async function waitForStart(id, after = 0) {
    const deadline = Date.now() + 10000
    while (Date.now() < deadline) {
      const generation = await app.evaluate((_, id) => global.mirrorFixture.generation(id), id)
      if (generation > after) return generation
      await delay(25)
    }
    throw Error('Timed out waiting for capture start')
  }
  async function openWindow(key, language) {
    const [page, id] = await Promise.all([
      app.waitForEvent('window'),
      app.evaluate((_, args) => global.mirrorFixture.open(...args), [key, language]),
    ])
    await page.waitForFunction(locale => document.documentElement.lang === locale, language)
    const dark = language === 'zh-CN'
    await page.waitForFunction(dark => document.body.classList.contains('-theme-with-dark-background') === dark, dark)
    return { page, id, key, language, dark }
  }
  async function open(key, language) {
    const target = await openWindow(key, language)
    await target.page.waitForFunction(expected => document.title === expected, key)
    await waitForStart(target.id)
    return target
  }
  async function checkFailure({ page, id, language, dark }) {
    const card = page.getByRole('alert')
    await card.waitFor({ timeout: 22000 })
    await page.setViewportSize({ width: 280, height: 500 })
    const retry = card.getByRole('button')
    const icon = card.locator('[data-busy="false"] svg')
    assert.ok(await icon.isVisible())
    assert.ok(await retry.locator('svg').isVisible())
    assert.equal(await retry.evaluate(el => getComputedStyle(el).backgroundColor),
      await icon.evaluate(el => getComputedStyle(el).color), 'Retry must use the status icon accent')
    for (const locale of [language, language === 'en-US' ? 'zh-CN' : 'en-US']) {
      if (locale !== language) {
        await app.evaluate(({ webContents }, [id, locale]) => webContents.fromId(id).send('updateLanguage', locale), [id, locale])
      }
      const dictionary = require(`../src/common/langs/${locale}.json`)
      await page.getByRole('alert', { name: dictionary.plusConnectionFailed, exact: true }).waitFor({ timeout: 3000 })
      assert.ok(await card.getByText(dictionary.screencastStartFailed, { exact: true }).isVisible())
      assert.ok(await card.getByRole('button', { name: dictionary.retry, exact: true }).isVisible())
      const clip = await card.evaluate(async el => {
        await document.fonts.ready
        const box = el.getBoundingClientRect()
        if (!box.width || !box.height || box.left < 0 || box.right > innerWidth || box.top < 0 ||
            box.bottom > innerHeight || el.scrollWidth > el.clientWidth || el.scrollHeight > el.clientHeight) return
        const x = Math.floor(box.left), y = Math.floor(box.top)
        return { x, y, width: Math.ceil(box.right) - x, height: Math.ceil(box.bottom) - y }
      })
      assert.ok(clip, 'The entire failure card must fit a narrow mirror window')
      if (locale === language && process.env.MIRROR_TEST_EVIDENCE) {
        const name = `${language}-${dark ? 'dark' : 'light'}.png`
        // The fixture keeps its windows hidden. Locator screenshots can stall
        // waiting to scroll a card already inside the validated viewport.
        await page.screenshot({ path: path.join(process.env.MIRROR_TEST_EVIDENCE, name), clip, scale: 'css' })
      }
    }
    return { card, retry, background: await card.evaluate(el => getComputedStyle(el).backgroundColor) }
  }
  async function paint(target, green, lease) {
    // Electron's bitmap input is BGRA. JPEG tolerance accounts for color conversion.
    await app.evaluate((_, args) => global.mirrorFixture.frame(...args),
      [target.id, green ? [0, 225, 0, 255] : [0, 0, 225, 255], lease])
    await target.page.waitForFunction(channel => {
      const canvas = document.querySelector('canvas')
      return canvas?.parentElement?.dataset.loading === 'false' && canvas.width === 120 && canvas.height === 200 &&
        canvas.getContext('2d').getImageData(1, 1, 1, 1).data[channel] > 210
    }, green ? 1 : 0)
  }

  const first = await open('mirror-a', 'en-US')
  await paint(first, false)
  const desktop = new Desktop({ app, page: first.page, client: {} })
  await desktop.checkJpeg()
  assert.equal(await first.page.locator('[aria-controls="screencast-tools"]').getAttribute('aria-expanded'), 'false')
  const second = await open('mirror-b', 'zh-CN')
  await paint(second, true)
  for (const target of [first, second]) {
    const { page, id, language, key } = target
    const labels = require(`../src/common/langs/${language}.json`)
    const toggle = page.locator('[aria-controls="screencast-tools"]')
    await toggle.click()
    await page.getByRole('button', { name: labels.mirrorPreferenceReset, exact: true }).waitFor()
    if (target === first) {
      await page.getByRole('button', { name: labels.reportStart }).click()
      await page.getByText(labels.reportRecording, { exact: true }).waitFor()
      // Simulate the HTML fullscreen top layer without raising a native window.
      await page.evaluate(() => {
        const host = document.querySelector('canvas').parentElement
        Object.defineProperty(document, 'fullscreenElement', { configurable: true, value: host })
        document.dispatchEvent(new Event('fullscreenchange'))
      })
      const status = page.locator('canvas').locator('..').getByText(labels.reportRecording, { exact: true })
      await status.waitFor({ timeout: 5000 })
      await page.evaluate(() => {
        delete document.fullscreenElement
        document.dispatchEvent(new Event('fullscreenchange'))
      })
      await status.waitFor({ state: 'detached', timeout: 5000 })
      await page.getByText(labels.reportRecording, { exact: true }).waitFor({ timeout: 5000 })
      await app.evaluate((_, ids) => global.mirrorFixture.actions(...ids), [first.id, second.id])
    }
    await page.getByRole('button', { name: labels.reportTitle, exact: true }).click()
    const dialog = page.getByRole('dialog')
    const button = name => dialog.getByRole('button', { name, exact: true })
    const preview = dialog.locator('pre')
    await preview.filter({ hasText: target === first ? 'Alpha' : 'Beta' }).waitFor()
    assert.equal(await dialog.locator('img').count(), 0)
    await dialog.locator('textarea').fill('Step <1> & reproduce')
    if (target === first) {
      assert.match(await preview.textContent(), /Tap 25%, 50%/)
      await dialog.getByText(labels.reportStepsCount.replace('{{count}}', '4'), { exact: true }).click()
      await dialog.getByLabel(labels.reportFirst).selectOption('2')
      await dialog.getByLabel(/s · Back/).uncheck()
      assert.doesNotMatch(await preview.textContent(), / s · (Home|Back)/)
      const panel = dialog.locator('[data-mirror-draft]')
      await panel.locator('summary').press('Enter')
      const confirm = panel.locator('[data-confirm-draft]')
      assert.ok(await confirm.isDisabled())
      await panel.locator('[data-orientation]').selectOption('portrait')
      await confirm.check()
      assert.equal(await panel.locator('[data-copy-draft]').count(), 0)
      await panel.locator('[data-preview-draft]').click()
      const json = panel.locator('[data-draft-json]')
      const script = JSON.parse(await json.textContent())
      assert.equal(script.reproduction.platform, 'harmony')
      assert.deepEqual(script.reproduction.indices, [2, 4])
      assert.deepEqual(script.steps, [
        { action: 'tap', x: .25, y: .5, orientation: 'portrait' },
        { action: 'type', variable: 'input1' },
      ])
      assert.doesNotMatch(JSON.stringify(script), /fixture|private|mirror-[ab]|Alpha|reproduce/)
      await panel.locator('summary').press('Enter')
      await json.waitFor({ state: 'detached' })
    } else {
      assert.ok((await preview.textContent()).includes(labels.reportNotRecording))
      assert.equal(await dialog.locator('[data-mirror-draft]').count(), 0)
    }
    await dialog.getByText(labels.reportFields, { exact: true }).click()
    await dialog.getByLabel(labels.reportApp, { exact: true }).uncheck()
    await dialog.getByLabel(labels.reportAttachLogs).check()
    if (target === first) {
      const logs = dialog.getByLabel(labels.reportEditLogs)
      await logs.waitFor()
      const start = dialog.locator('input[type=datetime-local]').first()
      await start.fill('1970-01-01T00:00:02.501')
      const end = dialog.locator('input[type=datetime-local]').last()
      await end.fill('1970-01-01T00:00:02.601')
      await dialog.getByText(labels.reportLogsEmpty, { exact: true }).waitFor()
      assert.equal(await logs.count(), 0)
      await end.fill('1970-01-01T00:00:03')
      await start.fill('1970-01-01T00:00:02')
      assert.equal(await logs.inputValue(), 'error\n  at frame-1\n  at frame-2\nprivate fixture path')
      await logs.fill('error\n  at frame-1\n  at frame-2')
    } else {
      await dialog.getByText(labels.reportLogsUnavailable, { exact: true }).waitFor()
    }
    await button(labels.reportAddImage).click()
    const image = dialog.locator('img')
    await image.waitFor()
    assert.equal(await image.evaluate(async (node, channel) => {
      await node.decode()
      const canvas = document.createElement('canvas')
      const context = canvas.getContext('2d')
      context.drawImage(node, 0, 0)
      return context.getImageData(0, 0, 1, 1).data[channel] > 210
    }, target === first ? 0 : 1), true)
    const raw = await image.getAttribute('src')
    if (target === first) {
      await button(labels.markTitle).click()
      const editor = page.getByRole('dialog', { name: labels.markTitle })
      const canvas = editor.locator('canvas')
      await canvas.waitFor()
      await canvas.focus()
      for (const key of ['Enter', 'ArrowRight', 'ArrowDown', 'Enter']) await page.keyboard.press(key)
      await editor.getByRole('button', { name: labels.markApply }).click()
      await editor.waitFor({ state: 'hidden' })
      await preview.filter({ hasText: labels.markApplied }).waitFor()
      assert.notEqual(await image.getAttribute('src'), raw)
      assert.deepEqual(await image.evaluate(async node => {
        await node.decode()
        const surface = document.createElement('canvas')
        const ctx = surface.getContext('2d')
        ctx.drawImage(node, 0, 0)
        return [...ctx.getImageData(61, 101, 1, 1).data]
      }), [0, 0, 0, 255])
    }
    const file = path.join(profile, key + '.html')
    await button(labels.reportSave).click()
    await page.waitForFunction(() => !document.querySelector('dialog footer button').disabled)
    await assert.rejects(readFile(file), { code: 'ENOENT' })
    await app.evaluate((_, id) => global.mirrorFixture.enableSaving(id), id)
    // The second mirror still has its original, unedited screenshot selected.
    await checkIssueTemplates(target, dialog, labels, target === first)
    if (target === second) await button(labels.reportRemoveImage).click()
    await button(labels.reportSave).click()
    await dialog.getByText(labels.reportSaved).waitFor()
    const html = await readFile(file, 'utf8')
    assert.ok(!html.includes(raw), 'do not include originals after editing or removing')
    assert.doesNotMatch(html, /private\.app|mirror-[ab]|<script>/)
    assert.equal(html.includes('data:image/png;base64,'), target === first)
    assert.equal(html.includes('error\n  at frame-1\n  at frame-2'), target === first)
    assert.doesNotMatch(html, /before range|private fixture path|fixture-late-log|fixture-private-passcode/)
    if (target === first) {
      assert.match(html, /Alpha/)
      assert.match(html, /\+\d+\.\d\d s · Tap 25%, 50%/)
      assert.ok(html.includes(labels.reportInput))
      assert.doesNotMatch(html, / s · (Power|Home|Back)/)
    } else {
      assert.ok(html.includes(labels.reportLogsUnavailable))
      assert.ok(html.includes(labels.reportNotRecording))
    }
    if (target === first) assert.ok(html.includes(await image.getAttribute('src')))
    const text = await preview.textContent()
    assert.equal(await page.evaluate(html => new DOMParser().parseFromString(html, 'text/html').querySelector('pre').textContent, html), text)
    assert.equal(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth &&
      el.querySelector('footer').getBoundingClientRect().bottom <= innerHeight), true)
    if (target === first) {
      await app.evaluate(() => global.mirrorFixture.retireLogs())
      await button(labels.reportSave).click()
      await dialog.getByText(labels.reportExpired).waitFor()
      assert.equal(await readFile(file, 'utf8'), html)
      await dialog.getByLabel(labels.reportAttachLogs).uncheck()
      await dialog.getByLabel(labels.reportAttachSteps).uncheck()
      const templates = dialog.locator('details[data-issue-templates]')
      await templates.locator('summary').click()
      const issue = templates.locator('[data-issue-preview]')
      await issue.filter({ hasText: labels.issueImage }).waitFor()
      assert.ok(!(await issue.textContent()).includes(labels.issueLogs))
      assert.doesNotMatch(await issue.textContent(), /Tap 25%|Input hidden/)
      await templates.locator('summary').click()
      await issue.waitFor({ state: 'detached' })
      await button(labels.reportSave).click()
      await dialog.getByText(labels.reportSaved).waitFor()
      assert.doesNotMatch(await readFile(file, 'utf8'), /at frame-1|Tap 25%|Input hidden/)
    }
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'hidden' })
    assert.ok(await toggle.evaluate(el => document.activeElement === el))
    if (target === first) {
      await toggle.click()
      await page.getByRole('button', { name: labels.reportStop }).click()
      await page.getByText(labels.reportRecording, { exact: true }).waitFor({ state: 'hidden' })
      await toggle.click()
    }
  }
  console.log('Offline reports match both previews with device info, PNG, selected logs and confirmed actions, cancellation and removal')
  console.log('GitHub, Jira and ZenTao previews match isolated keyboard copies in both languages without changing the report')
  for (const [channel, target] of [first, second].entries()) {
    const labels = require(`../src/common/langs/${target.language}.json`)
    await verifyRewind(app, profile, target, labels, channel)
  }
  const initial = await calls()
  const starts = initial.filter(call => call.channel === 'startCaptureScreen')
  assert.deepEqual(starts.map(call => [call.key, call.args[1]]), [['mirror-a', 0.5], ['mirror-b', 0.5]])
  for (const { page } of [first, second]) {
    assert.equal(await page.locator('button:has(.icon-pin)').getAttribute('aria-pressed'), 'true')
  }
  assert.ok(!initial.some(call => call.channel === 'setScreencastStore'))

  async function touchCenter(target) {
    const canvas = target.page.locator('canvas')
    await target.page.waitForFunction(() => parseFloat(document.querySelector('canvas')?.style.width) > 120)
    const center = await canvas.evaluate(node => {
      const rect = node.getBoundingClientRect()
      return { clientX: rect.x + rect.width / 2, clientY: rect.y + rect.height / 2 }
    })
    const downs = async () => (await calls()).filter(call => call.channel === 'touchDown')
    const before = (await downs()).length
    await canvas.dispatchEvent('pointerdown', { ...center, button: 0, pointerId: 2, isPrimary: false })
    assert.equal((await downs()).length, before)
    await canvas.dispatchEvent('pointerdown', { ...center, button: 0, pointerId: 1, isPrimary: true })
    const touches = await downs()
    assert.equal(touches.length, before + 1)
    const [key, x, y] = touches.at(-1).args
    assert.equal(key, target.key)
    assert.ok(Math.abs(x - 480) <= 2 && Math.abs(y - 800) <= 2, JSON.stringify([x, y]))
    await canvas.dispatchEvent('pointercancel', { pointerId: 1, isPrimary: true })
  }
  await touchCenter(first)
  await touchCenter(second)
  const toolbar = second.page.locator('[aria-controls="screencast-tools"]')
  await toolbar.click()
  await second.page.locator('#screencast-tools select').selectOption('1')
  await second.page.waitForFunction(() => document.querySelector('[data-loading]')?.dataset.loading === 'true')
  await waitForStart(second.id, starts[1].args[2])
  await paint(second, true)
  const changes = async () => (await calls()).filter(call => call.channel === 'harmonyQuality' && call.args.length > 1)
  assert.deepEqual((await changes()).map(c => [c.key, ...c.args]), [['mirror-b', second.id, 1]])
  assert.equal(await first.page.locator('#screencast-tools select').inputValue(), '0.5')

  const close = target => Promise.all([
    target.page.waitForEvent('close'),
    app.evaluate((_, id) => global.mirrorFixture.close(id), target.id),
  ])
  await close(first)
  const reopened = await open('mirror-a', 'en-US')
  const latest = (await calls()).filter(call => call.channel === 'startCaptureScreen').at(-1)
  assert.equal(latest.args[1], 0.5, 'The other mirror must retain its legacy default')
  assert.notEqual(latest.args[0], starts[0].args[0])
  await app.evaluate((_, args) => global.mirrorFixture.frame(...args), [reopened.id, [0, 225, 0, 255], starts[0].args[0]])
  await reopened.page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  assert.equal(await reopened.page.locator('canvas').count(), 0)
  const failure = await checkFailure(reopened)
  const labels = require('../src/common/langs/zh-CN.json')
  await reopened.page.locator('[aria-controls="screencast-tools"]').click()
  await reopened.page.getByText(labels.mirrorPreferenceRetry, { exact: true }).waitFor()
  await reopened.page.getByRole('button', { name: labels.reportTitle, exact: true }).click()
  const noFrame = reopened.page.getByRole('dialog')
  await noFrame.getByRole('button', { name: labels.reportAddImage }).click()
  await noFrame.locator('pre').filter({ hasText: labels.reportNoFrame }).waitFor()
  assert.equal(await noFrame.locator('img').count(), 0)
  await reopened.page.keyboard.press('Escape')
  await noFrame.waitFor({ state: 'hidden' })
  const failedGeneration = await app.evaluate((_, id) => global.mirrorFixture.generation(id), reopened.id)
  await failure.retry.click()
  await waitForStart(reopened.id, failedGeneration)
  await failure.card.waitFor({ state: 'hidden' })
  await paint(reopened, false)
  await touchCenter(reopened)
  await close(reopened)
  await touchCenter(second)
  // Exercise pagehide while the bridge can still report its release.
  await second.page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide')))
  await second.page.locator('canvas').waitFor({ state: 'detached' })
  const stops = (await calls()).filter(call => call.channel === 'stopCaptureScreen' && call.args[0] === starts[1].args[0])
  assert.equal(stops.length, 1)
  await close(second)

  const restored = await open('mirror-b', 'zh-CN')
  await paint(restored, true)
  assert.equal(await restored.page.locator('#screencast-tools select').inputValue(), '1')
  const previous = await app.evaluate((_, id) => global.mirrorFixture.generation(id), restored.id)
  await restored.page.locator('[aria-controls="screencast-tools"]').click()
  await restored.page.getByRole('button', { name: labels.mirrorPreferenceReset, exact: true }).click()
  await waitForStart(restored.id, previous)
  await paint(restored, false)
  assert.equal(await restored.page.locator('#screencast-tools select').inputValue(), '0.5')
  assert.deepEqual((await changes()).map(c => [c.key, ...c.args]), [['mirror-b', second.id, 1], ['mirror-b', restored.id, null]])
  assert.ok(!(await calls()).some(call => call.channel === 'setScreencastStore'))
  await close(restored)

  // Fail before a capture client exists. The retry falls through to the fixture's normal handler.
  await app.evaluate(({ app }) => {
    app.once('web-contents-created', (_, contents) => {
      contents.ipc.handleOnce('getScreencastTarget', () => { throw Error('Simulated target lookup failure') })
    })
  })
  const unavailable = await openWindow('mirror-c', 'zh-CN')
  const initialFailure = await checkFailure(unavailable)
  assert.notEqual(initialFailure.background, failure.background, 'The card must follow the window theme')
  assert.equal(await app.evaluate((_, id) => global.mirrorFixture.generation(id), unavailable.id), 0)
  await unavailable.page.keyboard.press('Tab')
  assert.ok(await initialFailure.retry.evaluate(el => el.matches(':focus-visible')), 'Tab should focus Retry')
  await unavailable.page.keyboard.press('Enter')
  await waitForStart(unavailable.id)
  await initialFailure.card.waitFor({ state: 'hidden' })
  await paint(unavailable, true)
  await close(unavailable)
  console.log('Passed two mirror windows, both locales/themes, legacy settings, JPEG pixels, native display coordinates, quality restart, close/reopen and narrow failure cards with mouse and keyboard retry.')
} finally {
  try { await app?.close() } finally { await rm(profile, { recursive: true, force: true }) }
}
