// SPDX-License-Identifier: MIT
// Build preload and renderer, then run: node script/check-harmony-mirror.mjs
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { createRequire } from 'node:module'
import { _electron } from 'playwright-core'
import { Desktop } from '../test/device-regression/desktop.mjs'

const profile = await mkdtemp(path.join(tmpdir(), 'plus-mirror-page-'))
let app
try {
  app = await _electron.launch({
    executablePath: process.env.MIRROR_TEST_ELECTRON || createRequire(import.meta.url)('electron'),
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
  async function open(key, language) {
    const [page, id] = await Promise.all([
      app.waitForEvent('window'),
      app.evaluate((_, args) => global.mirrorFixture.open(...args), [key, language]),
    ])
    await page.waitForFunction(expected => document.title === expected, key)
    await page.waitForFunction(locale => document.documentElement.lang === locale, language)
    assert.equal(await page.evaluate(() => document.body.classList.contains('-theme-with-dark-background')), language === 'zh-CN')
    await waitForStart(id)
    return { page, id, key }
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
  const initial = await calls()
  const starts = initial.filter(call => call.channel === 'startCaptureScreen')
  assert.deepEqual(starts.map(call => [call.key, call.args[1]]), [['mirror-a', 0.5], ['mirror-b', 0.5]])
  assert.equal(initial.filter(call => call.channel === 'setScreencastAlwaysOnTop' && call.args[0]).length, 2)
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
  assert.deepEqual((await calls()).filter(call => call.channel === 'setScreencastStore').map(c => c.args), [['scale', 1]])

  const close = target => Promise.all([
    target.page.waitForEvent('close'),
    app.evaluate((_, id) => global.mirrorFixture.close(id), target.id),
  ])
  await close(first)
  const reopened = await open('mirror-a', 'en-US')
  const latest = (await calls()).filter(call => call.channel === 'startCaptureScreen').at(-1)
  assert.equal(latest.args[1], 1)
  assert.notEqual(latest.args[0], starts[0].args[0])
  await app.evaluate((_, args) => global.mirrorFixture.frame(...args), [reopened.id, [0, 225, 0, 255], starts[0].args[0]])
  await reopened.page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  assert.equal(await reopened.page.locator('canvas').count(), 0)
  const failure = reopened.page.getByRole('alert')
  await failure.waitFor({ timeout: 22000 })
  const failedGeneration = await app.evaluate((_, id) => global.mirrorFixture.generation(id), reopened.id)
  await failure.getByRole('button').click()
  await waitForStart(reopened.id, failedGeneration)
  await failure.waitFor({ state: 'hidden' })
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
  console.log('Passed two mirror windows, both locales/themes, legacy settings, JPEG pixels, native display coordinates, quality restart and close/reopen.')
} finally {
  try { await app?.close() } finally { await rm(profile, { recursive: true, force: true }) }
}
