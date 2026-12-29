// SPDX-License-Identifier: MIT
// Run after the desktop builds and Doctor. Uses simulated USB inventory and workspace IPC.
const assert = require('node:assert/strict')
const path = require('node:path')

const target = {
  key: 'ios:0123456789abcdef', connectionId: '0123456789abcdef', connectionGeneration: 17,
  name: 'iPhone fixture', platform: 'ios', transport: 'usb', state: 'ready',
}

function boot() {
  const { app, ipcMain } = require('electron')
  assert.equal(process.env.SCRCPY_PLUS_PROFILE, path.join(app.getAppPath(), 'profile'))
  assert.ok(Number(process.env.OHOS_HDC_SERVER_PORT) > 0)
  // Stay below the 60 s background discovery interval, outside the IPC boundary.
  setTimeout(() => app.exit(124), 45000).unref()
  const rows = [
    { pid: 42, name: 'Reader', bundleId: 'org.example.reader', started: '17:1700000000000000' },
    { pid: 43, name: 'Reader', bundleId: 'org.example.other', started: '17:1700000100000000' },
    { pid: 44, name: 'Restricted', bundleId: 'org.example.denied', started: '17:1700000200000000' },
    { pid: 45, name: 'Unknown' },
  ]
  const audit = { reads: [], cancelled: [], pending: null, unexpected: [] }
  const fixture = globalThis.iosPerformance = { audit, targets: [target], rows }
  // Hold a read open at each lifecycle boundary so a UI-only state change cannot pass.
  const samples = new Map([[42, [12.5, 37.5, null, 0]], [43, [7]]])
  let pending
  function unexpected(op) {
    audit.unexpected.push(op)
    throw Error('Unexpected device operation ' + op)
  }
  const handlers = {
    getDevices: () => ({ targets: fixture.targets, errors: [] }),
    getDeviceOverview: () => ({ name: target.name, osVersion: fixture.version ?? 'iOS 26' }),
    'ios:workspace'(_, key, request, id) {
      if (key !== target.key || !fixture.targets.length || !id) return unexpected('workspace target')
      if (request.op === 'processes' && request.sampling === true) {
        if (fixture.listError) throw Error(fixture.listError)
        return fixture.rows
      }
      if (request.op !== 'performance') return unexpected(request.op)
      const row = fixture.rows.find(item => item.pid === request.pid)
      if (pending || !row?.bundleId || request.bundleId !== row.bundleId || request.started !== row.started)
        return unexpected('concurrent or unverified target')
      audit.reads.push(row.pid)
      if (row.pid === 44) throw Error('developer-services')
      const mib = samples.get(row.pid).shift()
      if (mib != null) return [{ rssBytes: mib * 1024 * 1024 }]
      audit.pending = row.pid
      return new Promise(resolve => { pending = { id, resolve } })
    },
    'ios:cancelWorkspace'(_, id) {
      if (pending?.id !== id) return
      audit.cancelled.push(audit.pending)
      audit.pending = null
      // Model a reply that had already left the helper when cancellation arrived.
      pending.resolve([{ rssBytes: 999 * 1024 * 1024 }])
      pending = undefined
    },
  }
  for (const channel of ['showScreencast', 'openIosMirror', 'ios:wdaSnapshot', 'iosSetup', 'diagnoseDevices', 'phoneWorkflow'])
    handlers[channel] = () => unexpected(channel)
  const register = ipcMain.handle.bind(ipcMain)
  ipcMain.handle = (channel, handler) => register(channel, Object.hasOwn(handlers, channel) ? handlers[channel] : handler)
  require(path.resolve(__dirname, '..', require('../package.json').main))
}

async function main() {
  const { runScreenshotProbe, waitUntil } = await import('./lib/screenshot-probe.mjs')
  await runScreenshotProbe({
    feature: 'ios-performance', scope: 'Electron UI with simulated USB discovery, process list and RSS replies',
    fixture: __filename, target: target.key,
    cases: [
      { language: 'en-US', theme: 'light', width: 1120 },
      { language: 'zh-CN', theme: 'dark', width: 960 },
    ],
    async drive({ app, page, run, capture }) {
      const labels = require('../src/common/langs/' + run.language + '.json')
      const nav = name => page.locator('[data-navigation="' + name + '"]')
      const panel = page.locator('#panel-process[aria-hidden="false"] [data-ios-tool="process"]')
      const select = pid => panel.locator('[data-ios-sample="' + pid + '"]')
      const details = panel.locator('[data-ios-performance]')
      const action = name => details.locator('[data-action="' + name + '"]')
      const chart = details.locator('[data-trends]')
      const reading = chart.locator('[data-reading="memory"]')
      const cursor = chart.getByRole('slider', { name: labels.processSampleCursor })
      const audit = () => app.evaluate(() => globalThis.iosPerformance.audit)
      const pending = pid => waitUntil(async () => (await audit()).pending === pid, 'pending read for PID ' + pid)
      const released = count => waitUntil(async () => (await audit()).cancelled.length === count, 'cancellation ' + count)
      const check = value => waitUntil(async () => await reading.innerText() === value.toFixed(1), 'RSS ' + value)
      await nav('overview').click()
      await page.locator('#workspace-device').selectOption(target.key)
      await nav('process').click()
      assert.ok(await select(45).isDisabled())
      assert.deepEqual((await audit()).reads, [])
      await capture('processes')

      await select(42).click()
      await pending(42)
      await check(37.5)
      assert.equal(await chart.locator('[data-metric]').count(), 1)
      assert.match(await chart.locator('[data-metric="memory"] path').first().getAttribute('d'), /L/)
      assert.ok(await chart.evaluate(el => el.scrollWidth <= el.clientWidth + 1))
      await action('pause').click()
      await released(1)
      await action('resume').waitFor()
      await cursor.press('Home')
      await check(12.5)
      await cursor.press('ArrowRight')
      await check(37.5)
      await capture('paused')
      await cursor.press('End')
      await action('resume').click()
      await pending(42)
      await check(0)
      await action('stop').click()
      await released(2)
      await check(0)
      const line = await chart.locator('[data-metric="memory"] path').first().getAttribute('d')
      assert.equal(line.match(/M/g)?.length, 2)
      assert.ok(!(await chart.innerText()).includes(labels.processSampleGap))
      assert.ok((await chart.locator('[data-peak="memory"]').innerText()).includes('37.5'))
      await capture('stopped')

      await select(42).click()
      await pending(42)
      await select(43).click()
      await released(3)
      await pending(43)
      await check(7)
      assert.ok((await chart.locator('[data-peak="memory"]').innerText()).includes('7.0'))
      await capture('switched')
      await select(44).click()
      await released(4)
      assert.equal(await details.getByRole('alert').innerText(), labels.iosSampleDenied)
      await capture('denied')

      await select(42).click()
      await pending(42)
      await nav('overview').click()
      await released(5)
      await nav('process').click()
      await select(43).click()
      await pending(43)
      await app.evaluate(({ BrowserWindow }) => {
        const state = globalThis.iosPerformance
        state.targets = [{ ...state.targets[0], connectionGeneration: 18 }]
        state.rows = [{ pid: 42, name: 'Reattached', bundleId: 'org.example.reader', started: '18:1700000300000000' }]
        BrowserWindow.getAllWindows()[0].webContents.send('changeTarget')
      })
      await released(6)
      await panel.getByText('Reattached', { exact: false }).first().waitFor()
      assert.equal(await details.count(), 0)
      await capture('reattached')
      await select(42).click()
      await pending(42)
      await app.evaluate(({ BrowserWindow }) => {
        globalThis.iosPerformance.targets = []
        BrowserWindow.getAllWindows()[0].webContents.send('changeTarget')
      })
      await released(7)
      await page.locator('#panel-overview[aria-hidden="false"] #workspace-device:disabled').waitFor()
      await capture('disconnected')
      await app.evaluate((_, device) => {
        globalThis.iosPerformance.targets = [device]
        globalThis.iosPerformance.version = 'iOS 17.3'
        globalThis.iosPerformance.rows = [{ pid: 42, name: 'Reader', reason: 'developer-usb-version' }]
      }, { ...target, connectionGeneration: 19 })
      await page.locator('#panel-overview [data-action="refresh-devices"]').click()
      await page.locator('#workspace-device:enabled').waitFor()
      await nav('process').click()
      assert.ok(await select(42).isDisabled())
      await panel.getByText(labels.iosSampleVersion, { exact: false }).first().waitFor()
      await capture('unsupported')
      for (const [reason, message] of [['developer-usb-version', labels.iosSampleVersion], ['developer-services', labels.iosSampleDenied]]) {
        await app.evaluate((_, code) => { globalThis.iosPerformance.listError = code }, reason)
        await panel.getByRole('button', { name: labels.refresh, exact: true }).click()
        await panel.getByRole('alert').filter({ hasText: message }).waitFor()
        assert.equal(await panel.getByText(labels.iosToolsNoMatch).count(), 0)
        assert.equal(await panel.locator('[data-ios-sample]').count(), 0)
        await capture('empty-' + reason)
      }
      run.audit = await audit()
      assert.deepEqual(run.audit, {
        reads: [42, 42, 42, 42, 42, 42, 43, 43, 44, 42, 43, 42],
        cancelled: [42, 42, 42, 43, 42, 43, 42], pending: null, unexpected: [],
      })
    },
  })
}

module.exports = { boot }
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1 })
