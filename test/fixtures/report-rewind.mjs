// SPDX-License-Identifier: MIT
import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

async function play(video) {
  return video.evaluate(async element => {
    const canvas = document.createElement('canvas')
    canvas.width = element.videoWidth
    canvas.height = element.videoHeight
    const stream = element.captureStream()
    try {
      const presented = new Promise((resolve, reject) => {
        const timeout = setTimeout(() => reject(Error('No decoded preview frame')), 5000)
        element.requestVideoFrameCallback(() => {
          clearTimeout(timeout)
          const ctx = canvas.getContext('2d')
          ctx.drawImage(element, 0, 0)
          resolve([...ctx.getImageData(180, 320, 1, 1).data])
        })
      })
      await element.play()
      const color = await presented
      return { color, tracks: stream.getTracks().map(track => track.kind), duration: element.duration }
    } finally {
      element.pause()
      stream.getTracks().forEach(track => track.stop())
    }
  })
}

// The simulated mirrors already display distinct solid colors. Their native
// save dialogs point into a new, disposable Electron profile.
export async function verifyRewind(app, profile, target, labels, channel) {
  const { page, key, id, language } = target
  const file = path.join(profile, key + '.html')
  const toggle = page.locator('[aria-controls="screencast-tools"]')
  const command = name => page.getByRole('button', { name, exact: true })
  const status = page.getByText(labels.rewindRecording, { exact: true })
  await toggle.press('Enter')
  await command(labels.rewindStart).press('Space')
  await status.waitFor()
  await command(labels.rewindStop).press('Space')
  await status.waitFor({ state: 'detached' })
  await command(labels.reportTitle).press('Enter')
  const dialog = page.getByRole('dialog')
  await dialog.waitFor()
  const video = dialog.locator('video')
  assert.equal(await video.count(), 0)
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'detached' })

  await toggle.press('Enter')
  const actions = page.getByText(labels.reportRecording, { exact: true })
  async function startActions() {
    await command(labels.reportStart).press('Space')
    await actions.waitFor()
  }
  if (channel === 0) await startActions()
  await command(labels.rewindStart).press('Space')
  await status.waitFor()
  if (channel === 1) await startActions()
  await page.keyboard.press('Escape')
  assert.ok(await status.isVisible())
  const viewport = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }))
  await page.setViewportSize({ width: 99, height: 500 })
  await app.evaluate(({ webContents }, id) => webContents.fromId(id).send('mergedVideoActive', true), id)
  const stop = page.locator('#merged-video-stop')
  await stop.waitFor()
  for (const fullscreen of [true, false]) {
    await page.evaluate(enabled => {
      if (enabled) Object.defineProperty(document, 'fullscreenElement',
        { configurable: true, value: document.querySelector('canvas').parentElement })
      else delete document.fullscreenElement
      document.dispatchEvent(new Event('fullscreenchange'))
    }, fullscreen)
    const host = fullscreen ? page.locator('canvas').locator('..') : page.locator('body')
    await host.getByText(labels.rewindRecording, { exact: true }).waitFor()
    await host.getByText(labels.reportRecording, { exact: true }).waitFor()
    const [a, b, c] = await Promise.all([actions, status, stop].map(item => item.boundingBox()))
    assert.ok([a, b, c].every(rect => rect && rect.width && rect.height && rect.x >= 0 &&
      rect.x + rect.width <= 99 && rect.y >= 0 && rect.y + rect.height <= 500))
    assert.ok(a.y + a.height <= b.y && b.y + b.height <= c.y, JSON.stringify({ a, b, c }))
    if (!fullscreen && process.env.MIRROR_TEST_EVIDENCE) {
      await page.screenshot({ path: path.join(process.env.MIRROR_TEST_EVIDENCE, 'badges-' + language + '.png') })
    }
  }
  // The borderless tools must also leave the stacked badges reachable.
  const frame = borderless => app.evaluate(({ webContents, BrowserWindow }, [id, borderless]) => {
    const sender = webContents.fromId(id)
    sender.send('mirrorFrameChanged', { windowId: BrowserWindow.fromWebContents(sender).id, borderless })
  }, [id, borderless])
  await frame(true)
  const strip = page.locator('[data-exit-borderless]')
  await strip.waitFor()
  await toggle.press('Enter')
  const panel = page.locator('#screencast-tools')
  await panel.waitFor()
  assert.ok(await panel.evaluate(el => el.getBoundingClientRect().bottom <=
    document.querySelector('[data-report-recording]').getBoundingClientRect().top))
  await page.keyboard.press('Escape')
  await frame(false)
  await strip.waitFor({ state: 'detached' })
  await page.setViewportSize(viewport)
  await app.evaluate(({ webContents }, id) => webContents.fromId(id).send('mergedVideoActive', false), id)
  await stop.waitFor({ state: 'hidden' })
  await delay(1100)
  await toggle.press('Enter')
  await command(labels.reportStop).press('Space')
  await actions.waitFor({ state: 'detached' })
  assert.ok(await status.isVisible())
  await command(labels.reportTitle).press('Enter')
  await status.waitFor({ state: 'detached' })
  await video.waitFor()
  const section = dialog.locator('section').filter({ has: page.locator('video') })
  const attach = section.getByRole('checkbox')
  const first = dialog.getByRole('combobox', { name: labels.rewindFirst })
  const last = dialog.getByRole('combobox', { name: labels.rewindLast })
  assert.ok(!await attach.isChecked())
  const full = await video.getAttribute('src')
  const count = await first.locator('option').count()
  assert.ok(count >= 5 && count <= 300)
  await command(labels.reportSave).click()
  await dialog.getByText(labels.reportSaved).waitFor()
  assert.doesNotMatch(await readFile(file, 'utf8'), /<video|data:video/)
  await attach.check()
  await first.selectOption('1')
  assert.ok(!await attach.isChecked())
  await attach.check()
  await last.selectOption(String(count - 2))
  assert.ok(!await attach.isChecked())
  await attach.check()
  const selected = await video.getAttribute('src')
  assert.notEqual(selected, full)
  const decoded = await play(video)
  assert.deepEqual(decoded.tracks, ['video'])
  assert.ok(decoded.color[channel] > 200 && decoded.color[1 - channel] < 30, JSON.stringify(decoded))
  const seconds = decoded.duration.toFixed(3)
  assert.ok(await dialog.getByText(labels.rewindIncluded.replace('{{duration}}', seconds), { exact: false }).count())
  await video.focus()
  await page.keyboard.press('Tab')
  assert.ok(await first.evaluate(el => el === document.activeElement))
  assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth &&
    el.querySelector('footer').getBoundingClientRect().bottom <= innerHeight))
  if (process.env.MIRROR_TEST_EVIDENCE) {
    await section.evaluate(el => el.scrollIntoView({ block: 'center' }))
    const name = path.join(process.env.MIRROR_TEST_EVIDENCE, 'rewind-' + language)
    await page.screenshot({ path: name + '.png', scale: 'css' })
    await writeFile(name + '.aria.txt', await dialog.ariaSnapshot())
  }
  await command(labels.reportSave).click()
  await dialog.getByText(labels.reportSaved).waitFor()
  const html = await readFile(file, 'utf8')
  assert.ok(!html.includes(full))
  assert.deepEqual(html.match(/data:video\/webm;base64,[A-Za-z0-9+/=]+/g), [selected])
  console.log(language, 'rewind', count, 'frames trimmed to', count - 2, seconds, 's', decoded.color, decoded.tracks)
  await dialog.locator('details[data-issue-templates] summary').press('Enter')
  const template = dialog.locator('[data-issue-preview]')
  await template.filter({ hasText: labels.issueRewind }).waitFor()
  assert.doesNotMatch(await template.textContent(), /data:video|base64/)
  const player = await video.elementHandle()
  if (channel === 0) await command(labels.rewindDiscard).click()
  else await app.evaluate((_, id) => global.mirrorFixture.retireReport(id), id)
  await video.waitFor({ state: 'detached' })
  await template.filter({ hasText: labels.issueNoAttachments }).waitFor()
  assert.ok(await player.evaluate(el => el.paused && !el.hasAttribute('src')))
  if (channel === 1) await dialog.getByText(labels.rewindUnavailable).waitFor()
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'detached' })
  assert.ok(await toggle.evaluate(el => el === document.activeElement))
  await toggle.press('Enter')
  assert.equal(await command(labels.rewindStart).getAttribute('aria-pressed'), 'false')
  await page.keyboard.press('Escape')
}
