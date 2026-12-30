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
import { desktopProbeOptions } from './desktop-probe-profile.cjs'
import { closeOwnedApplication } from './live-probe-lifecycle.mjs'
import { waitForWindowVisible } from './smoke-window.mjs'

const require = createRequire(import.meta.url)
const { name, productName, version, devDependencies } = require('../../package.json')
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

export async function waitUntil(check, reason) {
  const end = Date.now() + 8000
  while (!await check()) {
    if (Date.now() > end) throw Error('Timeout waiting for ' + reason)
    await delay(60)
  }
}

async function verify(run, evidence, { feature, fixture, target, drive, configure, redactSnapshot }) {
  const stem = stage => path.join(evidence, [run.language, run.variant, stage].filter(Boolean).join('-'))
  const scratch = await fs.mkdtemp(path.join(await fs.realpath(tmpdir()), feature + '-probe-'))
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
    await configure?.(env, run, scratch)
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
    await page.locator('html[lang="' + run.language + '"] [data-workspace][data-theme="' + run.theme + '"] [data-device-row="' + target + '"]').waitFor()
    await waitUntil(() => run.hdcPolls > 0, 'isolated HDC tracker')
    const capture = async stage => {
      await page.screenshot({ path: stem(stage) + '.png' })
      const snapshot = await page.locator('body').ariaSnapshot()
      await fs.writeFile(stem(stage) + '.aria.txt', redactSnapshot ? redactSnapshot(snapshot) : snapshot)
      run.steps.push(stage)
    }
    try {
      await drive({ app, page, run, destination, capture, evidence })
    } catch (error) {
      await page.screenshot({ path: stem('failure') + '.png', timeout: 2000 }).catch(() => {})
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
    assert.ok((await fs.stat(stem(step) + suffix)).size)
}

export async function runScreenshotProbe(options) {
  const { feature, scope, cases } = options
  const base = path.resolve('.device-regression/evidence')
  await fs.mkdir(base, { recursive: true })
  const evidence = await fs.mkdtemp(path.join(base, feature + '-'))
  console.log('Evidence:', evidence)
  const report = { scope, runs: [], passed: false }
  try {
    for (const item of cases) {
      const run = { ...item, hdcPolls: 0, unexpectedHdcCommands: 0, steps: [] }
      report.runs.push(run)
      await verify(run, evidence, options)
    }
    report.passed = true
  } catch (error) {
    report.error = error.stack
    throw error
  } finally {
    await fs.writeFile(path.join(evidence, 'report.json'), JSON.stringify(report, null, 2) + '\n')
  }
  console.log('PASS', feature, 'after cleanup')
}
