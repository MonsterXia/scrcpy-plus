// SPDX-License-Identifier: MIT
// Run after build:main, build:preload and build:renderer. No device required.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import * as fs from 'node:fs/promises'
import { createRequire } from 'node:module'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'
import { _electron } from 'playwright-core'
import { PNG } from 'pngjs'
import { desktopProbeOptions } from './lib/desktop-probe-profile.cjs'
import { closeOwnedApplication } from './lib/live-probe-lifecycle.mjs'
import { waitForWindowVisible } from './lib/smoke-window.mjs'

const require = createRequire(import.meta.url)
const fixture = require.resolve('../test/fixtures/check-scroll-capture.cjs')
const { top, bottom, reference } = require(fixture)
const { name, productName, version, devDependencies } = require('../package.json')
const base = path.resolve('.device-regression/evidence')
await fs.mkdir(base, { recursive: true })
const evidence = await fs.mkdtemp(path.join(base, 'scroll-capture-'))
console.log('Evidence:', evidence)

// The HDC tracker starts independently of the mocked inventory.
function emptyTracker(run) {
  const sockets = new Set()
  const server = createServer(socket => {
    sockets.add(socket)
    socket.once('close', () => sockets.delete(socket))
    socket.on('error', () => socket.destroy())
    function send(bytes) {
      const size = Buffer.alloc(4)
      size.writeUInt32BE(bytes.length)
      socket.write(Buffer.concat([size, bytes]))
    }
    const hello = Buffer.alloc(16)
    hello.write('OHOS HDC')
    send(hello)
    let data = Buffer.alloc(0), handshake = true
    socket.on('data', chunk => {
      data = Buffer.concat([data, chunk])
      while (data.length >= 4) {
        const end = data.readUInt32BE() + 4
        if (end > 4096) return socket.destroy()
        if (data.length < end) break
        const command = data.subarray(4, end).toString()
        data = data.subarray(end)
        if (handshake) handshake = false
        else if (command === 'list targets') {
          run.hdcPolls++
          send(Buffer.from('[Empty]'))
        } else if (command !== 'alive') run.unexpectedHdcCommands++
      }
    })
  })
  return { server, async close() {
    for (const socket of sockets) socket.destroy()
    if (server.listening) await new Promise(resolve => server.close(resolve))
  } }
}

async function waitUntil(check, reason) {
  const end = Date.now() + 8000
  while (!await check()) {
    if (Date.now() > end) throw Error('Timeout waiting for ' + reason)
    await delay(60)
  }
}

async function drive(app, page, run, destination) {
  const labels = require('../src/common/langs/' + run.language + '.json')
  const audit = () => app.evaluate(() => globalThis.scrollFixture.audit)
  const open = page.locator('[data-action="scroll-capture"]')
  const dialog = page.getByRole('dialog', { name: labels.scrollCapture })
  const action = key => dialog.locator('[data-action="scroll-' + key + '"]')
  const input = key => dialog.locator('input[name="' + key + '"]')
  const save = action('save')
  const overlap = input('overlap')
  const preview = height => dialog.locator('canvas[data-scroll-preview][height="' + height + '"]').waitFor()
  const capture = async stage => {
    const stem = path.join(evidence, run.language + '-' + stage)
    await page.screenshot({ path: stem + '.png' })
    await fs.writeFile(stem + '.aria.txt', await page.locator('body').ariaSnapshot())
    run.steps.push(stage)
  }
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

async function verify(run) {
  const scratch = await fs.mkdtemp(path.join(await fs.realpath(tmpdir()), 'scroll-probe-'))
  const profile = path.join(scratch, 'profile')
  const destination = path.join(scratch, 'output', 'result.png')
  const hdc = emptyTracker(run)
  let app, launchStarted = false
  try {
    await fs.mkdir(path.dirname(destination))
    await fs.mkdir(path.join(profile, 'data'), { recursive: true })
    await fs.writeFile(path.join(profile, 'data/settings.json'), JSON.stringify({
      language: run.language, theme: run.theme, killHdcWhenExit: false,
    }))
    await fs.writeFile(path.join(scratch, 'package.json'), JSON.stringify({ name, productName, version, main: 'boot.cjs' }))
    await fs.writeFile(path.join(scratch, 'boot.cjs'),
      'require(' + JSON.stringify(fixture) + ').boot(' + JSON.stringify(destination) + ')')
    hdc.server.listen(0, '127.0.0.1')
    await once(hdc.server, 'listening')
    const port = String(hdc.server.address().port)
    const env = { ...process.env, OHOS_HDC_SERVER_PORT: port }
    delete env.ELECTRON_RUN_AS_NODE
    launchStarted = true
    app = await _electron.launch(desktopProbeOptions(profile, {
      executablePath: require('electron'), args: [scratch], env, timeout: 20000,
    }))
    const info = await app.evaluate(({ app }) => ({
      pid: process.pid, parent: process.ppid, name: app.name, version: app.getVersion(), electron: process.versions.electron,
      profile: app.getPath('userData'), root: app.getAppPath(), port: process.env.OHOS_HDC_SERVER_PORT,
    }))
    run.childPid = app.process().pid
    run.pid = info.pid
    assert.ok(run.pid === run.childPid || (process.platform === 'win32' && info.parent === run.childPid))
    assert.deepEqual([info.name, info.version, info.electron, info.port], [productName, version, devDependencies.electron, port])
    assert.equal(await fs.realpath(info.profile), profile)
    assert.equal(await fs.realpath(info.root), scratch)
    const page = await app.firstWindow({ timeout: 15000 })
    page.setDefaultTimeout(8000)
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    await page.waitForURL(pathToFileURL(path.resolve('dist/renderer/index.html')).href)
    const window = await app.browserWindow(page)
    await waitForWindowVisible(window)
    await window.evaluate((win, width) => win.setSize(width, 780), run.width)
    await page.locator('html[lang="' + run.language + '"] [data-workspace][data-theme="' + run.theme + '"] [data-device-row="android:scroll"]').waitFor()
    await waitUntil(() => run.hdcPolls > 0, 'isolated HDC tracker')
    try {
      await drive(app, page, run, destination)
    } catch (error) {
      await page.screenshot({ path: path.join(evidence, run.language + '-failure.png'), timeout: 2000 }).catch(() => {})
      throw error
    }
    assert.deepEqual(errors, [])
  } finally {
    try {
      if (app) {
        const child = app.process()
        await closeOwnedApplication(app)
        run.exitCode = child.exitCode
        assert.equal(run.exitCode, 0)
        if (process.platform === 'win32' && run.pid !== run.childPid) {
          await waitUntil(() => {
            try { process.kill(run.pid, 0); return false }
            catch (error) { return error.code === 'ESRCH' }
          }, 'Electron exit')
        }
        run.confirmed = true
      }
    } finally {
      await hdc.close()
      if (launchStarted && !run.confirmed) run.retainedScratch = scratch
      else {
        await fs.rm(scratch, { recursive: true, force: true, maxRetries: 5 })
        await assert.rejects(fs.stat(scratch), { code: 'ENOENT' })
        run.cleaned = true
      }
    }
  }
  assert.equal(run.unexpectedHdcCommands, 0)
  for (const step of run.steps) for (const suffix of ['.png', '.aria.txt'])
    assert.ok((await fs.stat(path.join(evidence, run.language + '-' + step + suffix))).size)
}

const report = { scope: 'Electron desktop, simulated Android USB frames and native picker', runs: [], passed: false }
try {
  for (const [language, theme, width] of [['en-US', 'dark', 960], ['zh-CN', 'light', 1180]]) {
    const run = { language, theme, width, hdcPolls: 0, unexpectedHdcCommands: 0, steps: [] }
    report.runs.push(run)
    await verify(run)
  }
  report.passed = true
  console.log('PASS scroll-capture after cleanup')
} catch (error) {
  report.error = error.stack
  throw error
} finally {
  await fs.writeFile(path.join(evidence, 'report.json'), JSON.stringify(report, null, 2) + '\n')
}
