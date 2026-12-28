// SPDX-License-Identifier: MIT
// Windows, after building main, preload and renderer:
// node script/check-screenshot-ocr.mjs --program-files <absolute parent of Tesseract-OCR>
import assert from 'node:assert/strict'
import * as fs from 'node:fs/promises'
import { createRequire } from 'node:module'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { runScreenshotProbe, waitUntil } from './lib/screenshot-probe.mjs'

const require = createRequire(import.meta.url)
const { values } = parseArgs({ options: { 'program-files': { type: 'string' } } })
const root = values['program-files']
assert.ok(process.platform === 'win32' && root && /^[a-z]:[\\/]/i.test(root),
  'On Windows pass --program-files with the absolute parent directory of Tesseract-OCR')
for (const file of ['tesseract.exe', 'tessdata/chi_sim.traineddata', 'tessdata/eng.traineddata'])
  assert.ok((await fs.stat(path.join(root, 'Tesseract-OCR', file))).isFile())

async function configure(env, run, scratch) {
  // Windows may restore ProgramFiles on startup. Pass the fixture directory
  // separately and bind it inside the disposable Electron process.
  for (const key of Object.keys(env)) if (key.toUpperCase() === 'SCRCPY_TEST_OCR_PROGRAM_FILES') delete env[key]
  env.SCRCPY_TEST_OCR_PROGRAM_FILES = root
  if (run.variant === 'missing') {
    env.SCRCPY_TEST_OCR_PROGRAM_FILES = path.join(scratch, 'empty')
    await fs.mkdir(env.SCRCPY_TEST_OCR_PROGRAM_FILES)
  }
}

async function isolatedCopy(page) {
  // Record every attempted write, including writes before or after the click.
  await page.evaluate(() => {
    window.verificationCopies = []
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: async text => { window.verificationCopies.push(text) } },
    })
    const command = document.execCommand.bind(document)
    document.execCommand = (name, ...args) => {
      if (/^(copy|cut)$/i.test(name)) {
        window.verificationCopies.push('unexpected clipboard fallback')
        return false
      }
      return command(name, ...args)
    }
  })
  return () => page.evaluate(() => window.verificationCopies)
}

async function makePage(page) {
  return page.evaluate(() => {
    const source = document.createElement('canvas')
    source.width = 720
    source.height = 460
    const context = source.getContext('2d')
    context.fillStyle = 'white'
    context.fillRect(0, 0, source.width, source.height)
    context.fillStyle = 'black'
    context.font = '48px "Microsoft YaHei", sans-serif'
    context.fillText('中文测试 Hello', 70, 90)
    context.fillText('World 2026', 70, 165)
    context.fillText('EXCLUDED', 70, 420)
    return source.toDataURL().split(',')[1]
  })
}

async function drive({ app, page, run, capture }) {
  const labels = require('../src/common/langs/' + run.language + '.json')
  const programFiles = await app.evaluate(() => process.env.ProgramFiles)
  assert.equal(programFiles, run.variant === 'missing'
    ? path.join(await app.evaluate(({ app }) => app.getAppPath()), 'empty')
    : root)
  run.programFilesIsolated = true
  const writes = await isolatedCopy(page)
  const png = await makePage(page)
  await app.evaluate((_, image) => { globalThis.ocrFixture.png = image }, png)
  const audit = () => app.evaluate(() => globalThis.ocrFixture.audit)
  await page.locator('[data-navigation="screenshot"]').click()
  const source = page.locator('#panel-screenshot .ui-image-viewer-image')
  const original = 'data:image/png;base64,' + png
  const checkOriginal = async () => assert.ok(await source.getAttribute('src') === original, 'original static screenshot retained')
  const open = page.locator('[data-action="ocr"]')
  await open.click()
  await checkOriginal()
  const dialog = page.getByRole('dialog', { name: labels.ocrTitle })
  const canvas = dialog.locator('canvas[data-ocr-source]')
  const action = name => dialog.locator('[data-ocr-' + name + ']')
  const status = name => dialog.locator('[data-ocr-status="' + name + '"]').waitFor({ timeout: 12000, state: 'attached' })
  const field = name => dialog.locator('[data-ocr-field="' + name + '"]')
  const text = dialog.locator('textarea[data-ocr-text]')
  const selection = async () => Promise.all(['x', 'y', 'width', 'height'].map(async key => Number(await field(key).inputValue())))
  async function drag(x, y, width, height) {
    await canvas.scrollIntoViewIfNeeded()
    const bounds = await canvas.boundingBox()
    const move = (px, py) => page.mouse.move(bounds.x + px * bounds.width / 720, bounds.y + py * bounds.height / 460)
    // Reverse direction also exercises normalization of the two corners.
    await move(x + width, y + height)
    await page.mouse.down()
    await move(x, y)
    await page.mouse.up()
    const rectangle = await selection()
    for (const [i, expected] of [x, y, width, height].entries())
      assert.ok(Math.abs(rectangle[i] - expected) <= 12, 'selection in source pixels: ' + rectangle.join(','))
    return rectangle
  }

  await dialog.locator('canvas[data-ocr-source][width="720"][height="460"]').waitFor()
  await dialog.locator('[data-ocr-start]:enabled').waitFor()
  assert.deepEqual(await selection(), [0, 0, 720, 460])
  const before = await canvas.boundingBox()
  await action('zoom-out').click()
  await waitUntil(async () => (await canvas.boundingBox()).width < before.width, 'zoom out')
  run.selection = await drag(24, 20, 550, 202)
  await action('start').click()
  if (run.variant === 'missing') {
    await status('unavailable')
    await dialog.getByText(labels.ocrUnavailableWindows).waitFor()
    assert.ok(!await text.isVisible() && !await action('copy').isVisible())
    assert.deepEqual(await writes(), [])
    await capture('unavailable')
  } else {
    await status('ok')
    await text.waitFor()
    run.recognized = await text.inputValue()
    assert.equal(run.recognized.replace(/\s/g, ''), '中文测试HelloWorld2026')
    assert.deepEqual(await writes(), [])
    assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth &&
      [...el.querySelectorAll('footer button')].every(button => {
        const rect = button.getBoundingClientRect()
        return rect.top >= 0 && rect.bottom <= innerHeight && button.scrollWidth <= button.clientWidth
      })), 'localized footer fits')
    await capture('recognized')
    const edited = '中文测试 Hello\nCorrected 2026'
    await text.fill(edited)
    assert.deepEqual(await writes(), [])
    await action('copy').click()
    await waitUntil(async () => (await writes()).length === 1, 'explicit copy')
    assert.deepEqual(await writes(), [edited])
    await action('reset').click()
    assert.deepEqual(await selection(), [0, 0, 720, 460])
    await drag(32, 245, 576, 90)
    await field('height').fill('75')
    await field('height').press('Tab')
    run.blank = await selection()
    assert.equal(run.blank[3], 75)
    await action('start').click()
    await status('empty')
    await dialog.getByText(labels.ocrEmpty).waitFor()
    assert.ok(!await text.isVisible() && !await action('copy').isVisible())
    await checkOriginal()
    assert.deepEqual(await writes(), [edited])
    await capture('empty')
    await app.evaluate(() => { globalThis.ocrFixture.holdNext = true })
    await action('reset').click()
    await action('start').click()
    await status('running')
    await waitUntil(async () => (await audit()).crops.at(-1)?.simulated, 'held recognition')
    await action('cancel').click()
    await status('cancelled')
    await dialog.getByText(labels.ocrCancelled).waitFor()
    await waitUntil(async () => (await audit()).cancellations === 1, 'matching cancellation')
    assert.ok(!await text.isVisible() && !await action('copy').isVisible())
    assert.deepEqual(await writes(), [edited])
    await capture('cancelled')
  }
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  await waitUntil(() => open.evaluate(el => document.activeElement === el), 'focus restored')
  await checkOriginal()
  run.audit = await audit()
  assert.equal(run.audit.captures, 1)
  assert.equal(run.audit.networkRequests, 0)
  const [, , width, height] = run.selection
  assert.deepEqual(run.audit.crops, run.variant === 'missing'
    ? [{ width, height, status: 'unavailable' }]
    : [{ width, height, status: 'ok' }, { width: run.blank[2], height: 75, status: 'empty' },
      { width: 720, height: 460, simulated: true }])
}

await runScreenshotProbe({
  feature: 'screenshot-ocr',
  scope: 'Electron with local Tesseract, synthetic Android USB screenshot, isolated clipboard and simulated delayed request for cancellation',
  fixture: require.resolve('../test/fixtures/check-screenshot-ocr.cjs'),
  target: 'android:ocr', configure, drive,
  cases: [
    { language: 'en-US', theme: 'dark', width: 960 },
    { language: 'zh-CN', theme: 'light', width: 1180 },
    { language: 'zh-CN', theme: 'dark', width: 960, variant: 'missing' },
  ],
})
