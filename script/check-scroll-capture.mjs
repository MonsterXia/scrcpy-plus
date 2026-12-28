// SPDX-License-Identifier: MIT
// Run after build:main, build:preload and build:renderer. No device required.
import assert from 'node:assert/strict'
import * as fs from 'node:fs/promises'
import { createRequire } from 'node:module'
import path from 'node:path'
import { PNG } from 'pngjs'
import { runScreenshotProbe, waitUntil } from './lib/screenshot-probe.mjs'

const require = createRequire(import.meta.url)
const fixture = require.resolve('../test/fixtures/check-scroll-capture.cjs')
const { top, bottom, reference } = require(fixture)

async function drive({ app, page, run, destination, capture, evidence }) {
  const labels = require('../src/common/langs/' + run.language + '.json')
  const audit = () => app.evaluate(() => globalThis.scrollFixture.audit)
  const open = page.locator('[data-action="scroll-capture"]')
  const dialog = page.getByRole('dialog', { name: labels.scrollCapture })
  const action = key => dialog.locator('[data-action="scroll-' + key + '"]')
  const input = key => dialog.locator('input[name="' + key + '"]')
  const save = action('save')
  const overlap = input('overlap')
  const preview = height => dialog.locator('canvas[data-scroll-preview][height="' + height + '"]').waitFor()
  await page.locator('[data-navigation="screenshot"]').click()
  await open.click()
  await action('retake').first().waitFor()
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  await waitUntil(() => open.evaluate(el => document.activeElement === el), 'focus restored')
  assert.deepEqual((await audit()).dialogs, [])
  assert.deepEqual(await fs.readdir(path.dirname(destination)), [])
  await open.click()
  await action('retake').first().waitFor()
  await input('top').fill(String(top))
  await input('bottom').fill(String(bottom))
  await page.keyboard.press('Tab')
  assert.ok(await dialog.evaluate(el => el.contains(document.activeElement)))
  await action('add').click()
  await dialog.getByText(labels.scrollRotated).waitFor()
  assert.equal(await action('retake').count(), 1)
  await capture('rotation')
  await action('add').click()
  await dialog.getByText(labels.scrollUncertain).first().waitFor()
  assert.ok(await save.isDisabled() && await action('add').isDisabled())
  await capture('ambiguous')
  await overlap.fill('105')
  await overlap.press('Tab')
  await preview(515)
  await action('retake').last().click()
  await preview(516)
  assert.equal(await overlap.inputValue(), '104')
  await action('add').click()
  await preview(700)
  await action('remove').last().click()
  await preview(516)
  await action('add').click()
  await preview(700)
  assert.deepEqual(await overlap.evaluateAll(items => items.map(el => el.value)), ['104', '96'])
  await overlap.last().fill('97')
  await overlap.last().press('Tab')
  await preview(699)
  await dialog.getByRole('button', { name: labels.scrollAuto, exact: true }).last().click()
  await preview(700)
  assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth &&
    [...el.querySelectorAll('footer button')].every(button => {
      const rect = button.getBoundingClientRect()
      return rect.top >= 0 && rect.bottom <= innerHeight && button.scrollWidth <= button.clientWidth
    })), 'footer and localized labels fit')
  await capture('preview')
  await save.click()
  await waitUntil(async () => (await audit()).writes.length === 1, 'cancelled save')
  assert.deepEqual(await fs.readdir(path.dirname(destination)), [])
  await preview(700)
  await save.click()
  await waitUntil(async () => (await audit()).writes.length === 2, 'confirmed save')
  const expected = reference()
  const bytes = await fs.readFile(destination)
  const png = PNG.sync.read(bytes)
  assert.deepEqual([png.width, png.height], [expected.width, expected.height])
  assert.ok(png.data.equals(expected.data), 'all PNG pixels including both seams and fixed bars')
  await fs.writeFile(path.join(evidence, run.language + '-result.png'), bytes)
  run.verifiedPixels = png.width * png.height
  await dialog.waitFor({ state: 'hidden' })
  await open.click()
  await action('retake').first().waitFor()
  await app.evaluate(({ BrowserWindow }) => {
    globalThis.scrollFixture.target.androidAttachment++
    BrowserWindow.getAllWindows()[0].webContents.send('changeTarget')
  })
  await page.getByText(labels.scrollChanged).first().waitFor()
  await capture('reconnected')
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  run.audit = await audit()
  assert.deepEqual(run.audit, { captures: 8, dialogs: ['screenshot-scroll.png', 'screenshot-scroll.png'], writes: [false, true] })
}

await runScreenshotProbe({
  feature: 'scroll-capture', scope: 'Electron desktop, simulated Android USB frames and native picker',
  fixture, target: 'android:scroll', drive,
  cases: [
    { language: 'en-US', theme: 'dark', width: 960 },
    { language: 'zh-CN', theme: 'light', width: 1180 },
  ],
})
