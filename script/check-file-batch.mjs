// SPDX-License-Identifier: MIT
// Run the production preload and renderer against a synthetic device. The
// backend tests separately exercise the actual file publication paths.
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import path from 'node:path'
import { _electron } from 'playwright-core'

const require = createRequire(import.meta.url)
const parent = path.resolve('.device-regression/evidence/file-queue')
await mkdir(parent, { recursive: true })
const directory = await mkdtemp(path.join(parent, 'run-'))
const entry = path.join(directory, 'main.cjs')
const files = ['Example.apk', 'demo.hap'].map(name => path.join(directory, name))
await writeFile(entry, "require('electron').app.whenReady()")
for (const file of files) await writeFile(file, 'fixture')
const env = { ...process.env, TEMP: directory, TMP: directory }
delete env.ELECTRON_RUN_AS_NODE

for (const [platform, language, theme] of [['android', 'zh-CN', 'light'], ['harmony', 'en-US', 'dark']]) {
  const device = { key: platform + ':example', platform, state: 'ready', name: 'Example', connectionGeneration: 7 }
  // Keep the ADB listing distinct from discovery and tool selection to catch stale transfers.
  // HDC uses the discovery generation throughout.
  const listedGeneration = platform === 'android' ? 11 : device.connectionGeneration
  const app = await _electron.launch({ executablePath: require('electron'), env,
    args: [entry, '--user-data-dir=' + path.join(directory, platform)] })
  try {
    await app.evaluate(({ ipcMain, BrowserWindow }, options) => {
      const { preload, html, device, listedGeneration, language, theme } = options
      const store = { panel: 'files', overviewTarget: device, toolDevice: device }
      const fixture = globalThis.fixture = { installs: 0, requests: [], confirms: 0 }
      const win = new BrowserWindow({ width: 1050, height: 720, show: false,
        webPreferences: { preload, sandbox: false, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } })
      const entries = ['one.txt', 'two.txt', 'third.txt'].map(name => ({ name, kind: 'file', isDirectory: false }))
      let ticket
      const handlers = {
        isCustomTitlebar: () => false, getLanguage: () => language, getTheme: () => theme,
        getSettingsStore: () => undefined, getMainStore: key => store[key],
        setMainStore: (key, value) => { store[key] = value }, setMemStore() {},
        getDevices: () => ({ targets: [device], errors: [] }), listDeviceFileRecoveries: () => [],
        'android:selectTools': key => key ? 9 : undefined, 'android:getInstallUser'() { fixture.installs++ },
        installBundle() { fixture.installs++ }, 'android:installBundle'() { fixture.installs++ },
        runDeviceFiles(key, request, id, generation, drop) {
          if (request.op === 'list') return { status: 'listed', entries, connectionGeneration: listedGeneration }
          const upload = request.op === 'batchUpload'
          fixture.requests.push({ key, request, generation, drop })
          const names = upload ? ['Example.apk', 'demo.hap'] : request.names
          const batch = { deviceKey: key, deviceLabel: device.name, path: request.path, direction: upload ? 'upload' : 'download',
            items: names.map(name => ({ name, local: '/fixture/' + name, status: 'queued' })) }
          const pending = Promise.withResolvers()
          ticket = { id, batch, done: pending.resolve }
          win.webContents.send('deviceFileBatch', id, { stage: 'confirm', batch })
          return pending.promise
        },
        confirmDeviceFileBatch(id) {
          if (ticket.id !== id) throw Error('Unexpected confirmation')
          fixture.confirms++
          const item = { ...ticket.batch.items[0], status: 'committing' }
          win.webContents.send('deviceFileBatch', id, { stage: 'progress', index: 0, item })
        },
        cancelDeviceFiles(id) {
          if (ticket.id !== id) throw Error('Unexpected cancellation')
          const batch = ticket.batch
          batch.items[0].status = 'done'
          Object.assign(batch.items[1], { status: 'skipped', error: 'cancelled' })
          ticket.done({ status: 'batch', batch })
        },
      }
      for (const [name, fn] of Object.entries(handlers)) ipcMain.handle(name, (_event, ...args) => fn(...args))
      void win.loadFile(html)
    }, { device, listedGeneration, language, theme, preload: path.resolve('dist/preload/index.js'), html: path.resolve('dist/renderer/index.html') })
    const page = await app.firstWindow()
    page.setDefaultTimeout(12000)
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    const dictionary = require('../src/common/langs/' + language + '.json')
    const selected = page.locator('#panel-files')
    const click = key => page.getByRole('button', { name: dictionary[key], exact: true }).click()
    const capture = async name => {
      // The hidden window can acknowledge a DOM update a frame before the
      // compositor paints it. Capture only after the next completed frame.
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
      const data = await app.evaluate(async ({ BrowserWindow }) =>
        (await BrowserWindow.getAllWindows()[0].webContents.capturePage()).toPNG().toString('base64'))
      await writeFile(path.join(directory, platform + '-' + name + '.png'), Buffer.from(data, 'base64'))
    }
    await selected.getByRole('checkbox', { name: 'one.txt' }).check()
    await selected.getByRole('checkbox', { name: 'two.txt' }).check()
    await click('deviceFilesDownload')
    const exercise = async (mode, expected) => {
      const dialog = page.getByRole('dialog')
      await dialog.waitFor()
      const text = await dialog.textContent()
      assert.ok(text.includes(platform + ':example') && text.includes('/fixture/'))
      assert.equal(await app.evaluate(() => fixture.confirms), expected)
      await capture(mode + '-preview')
      await dialog.locator('button[data-tone=primary]').click()
      await click('fileQueueStopAfter')
      await selected.locator('[data-file-status=done]').waitFor()
      await selected.locator('[data-file-status=skipped]').waitFor()
      await capture(mode + '-result')
      await click('fileQueueDismiss')
    }
    await exercise('download', 0)
    await page.evaluate(() => {
      const input = document.createElement('input')
      input.type = 'file'
      input.multiple = input.hidden = true
      document.body.append(input)
    })
    await page.locator('input[type=file][hidden]').last().setInputFiles(files)
    await page.evaluate(() => {
      const dataTransfer = new DataTransfer()
      for (const file of Array.from(document.querySelectorAll('input[type=file][hidden]')).at(-1).files) dataTransfer.items.add(file)
      document.querySelector('#panel-files').dispatchEvent(new DragEvent('drop', { dataTransfer, bubbles: true, cancelable: true }))
    })
    await exercise('drop', 1)
    const result = await app.evaluate(() => fixture)
    assert.equal(result.installs, 0)
    assert.equal(result.requests.length, 2)
    assert.equal(result.confirms, 2)
    assert.equal(result.requests[0].request.op, 'batchDownload')
    assert.deepEqual(result.requests[0].request.names, ['one.txt', 'two.txt'])
    assert.equal(result.requests[1].request.op, 'batchUpload')
    assert.deepEqual(result.requests[1].drop, files)
    for (const { key, request, generation } of result.requests) {
      assert.equal(key, device.key)
      assert.equal(generation, listedGeneration, `${platform} ${request.op} must use the listed connection`)
    }
    assert.deepEqual(errors, [])
    console.log(platform, language, theme, 'download selection, native file drop, confirmation, stop after commit and results OK')
  } finally { await app.close() }
}
console.log('Evidence', directory)
