// SPDX-License-Identifier: MIT
// Run after building main, preload and renderer. Device reads use a synthetic Harmony target.
import assert from 'node:assert/strict'
import { mkdtemp, writeFile, mkdir, rm } from 'node:fs/promises'
import path from 'node:path'
import { createRequire } from 'node:module'
import { createServer } from 'node:net'
import { _electron } from 'playwright-core'

const require = createRequire(import.meta.url)
const root = process.cwd()
const scratch = await mkdtemp(path.join(root, 'dist', 'grid-probe-'))
const dictionaries = Object.fromEntries(['en-US', 'zh-CN'].map(locale => [locale, {
  ...require('../src/share/common/langs/' + locale + '.json'), ...require('../src/common/langs/' + locale + '.json'),
}]))
const sockets = new Set()
const server = createServer(socket => {
  sockets.add(socket)
  socket.on('error', () => {})
  socket.on('close', () => sockets.delete(socket))
  function send(payload) {
    const buf = Buffer.from(payload), size = Buffer.alloc(4)
    size.writeUInt32BE(buf.length)
    socket.write(Buffer.concat([size, buf]))
  }
  const hello = Buffer.alloc(16)
  hello.write('OHOS HDC')
  send(hello)
  let pending = Buffer.alloc(0)
  socket.on('data', bytes => {
    pending = Buffer.concat([pending, bytes])
    while (pending.length >= 4 && pending.length >= pending.readUInt32BE(0) + 4) {
      const end = 4 + pending.readUInt32BE(0)
      if (pending.subarray(4, end).toString() === 'list targets') send('[Empty]')
      pending = pending.subarray(end)
    }
  })
})
let application
try {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const profile = path.join(scratch, 'profile')
  await mkdir(path.join(profile, 'data'), { recursive: true })
  await writeFile(path.join(profile, 'data/settings.json'), JSON.stringify({ theme: 'light', language: 'en-US' }))
  const boot = path.join(scratch, 'boot.cjs')
  await writeFile(boot, `
    const {ipcMain, Menu} = require('electron')
    const scope = { platform:'harmony', connectionGeneration:1 }
    const target = { key:'synthetic-grid', name:'Grid fixture', ...scope, state:'ready' }
    const apps = Array.from({length:160}, (_,i) => ({
      bundleName:'org.example.grid'+i, label:'Sample '+i, versionName:'1', system:false, launchEntry:'Main'
    }))
    const reads = {
      getDevices: () => ({ targets:[target], errors:[] }),
      getDeviceOverview: () => ({name:target.name}),
      getBundles: () => ({ names: apps.map(app=>app.bundleName), scope }),
      getBundleInfos: (_,key,names) => apps.filter(app=>names.includes(app.bundleName)),
      getProcesses: () => ({ rows: [{name:apps[0].bundleName, pid:'71', res:'1M', '%cpu':'1', user:'fixture'}], scope }),
      getHarmonyWebviewBundle: () => ({name:apps[0].bundleName, pid:71, generation:1}),
      getWebviews: () => [{id:'fixture-page', title:'Sample WebView', url:'https://example.invalid', type:'page'}],
      listForwards: () => [{local:'tcp:4444', remote:'tcp:5555'}],
    }
    const handle = ipcMain.handle.bind(ipcMain)
    ipcMain.handle = (channel, fn) => handle(channel, reads[channel] ?? fn)
    const popup = Menu.prototype.popup
    Menu.prototype.popup = function (options) {
      this.once('menu-will-show', () => { global.gridPopup = this })
      return popup.call(this, options)
    }
    require(${JSON.stringify(path.join(root, 'dist/main/index.js'))})
  `)
  application = await _electron.launch({ args: [boot], executablePath: require('electron'),
    env: { ...process.env, SCRCPY_PLUS_PROFILE: profile, OHOS_HDC_SERVER_PORT: String(server.address().port) } })
  const page = await application.firstWindow()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  page.setDefaultTimeout(12000)
  const navigate = id => page.locator('[data-navigation="' + id + '"]').click()
  await navigate('overview')
  await page.locator('#workspace-device').selectOption('synthetic-grid')
  await navigate('application')
  await page.locator('[data-action="list-view"]').click()
  async function matrix(surface, selector, column, title, height) {
    const grid = surface.locator(selector)
    const row = grid.locator('.luna-data-grid-node').first()
    await row.waitFor()
    await row.evaluate(el => { window.gridRow = el })
    for (const language of ['en-US', 'zh-CN']) {
      const colors = []
      for (const theme of ['light', 'dark']) {
        await page.evaluate(async ([lang, color]) => {
          if (await main.getSettingsStore('language') !== lang) await main.setSettingsStore('language', lang)
          if (await main.getSettingsStore('theme') !== color) await main.setSettingsStore('theme', color)
        }, [language, theme])
        const expected = dictionaries[language][title]
        await surface.waitForFunction(({ selector, theme, column, expected }) =>
          document.body.classList.contains('-theme-with-dark-background') === (theme === 'dark') &&
          document.querySelector(selector)?.querySelector('th[data-id="' + column + '"]')?.textContent.trim() === expected,
        { selector, theme, column, expected })
        const geometry = await row.evaluate(el => [el === window.gridRow, el.getBoundingClientRect().height])
        assert.deepEqual(geometry, [true, height], selector + ' ' + language + ' ' + theme)
        colors.push(await row.evaluate(el => getComputedStyle(el).color))
      }
      assert.notEqual(colors[0], colors[1], selector + ' light/dark foreground')
    }
    console.log(selector, 'en-US/zh-CN x light/dark, retained row and measured height', height)
    return grid
  }

  const apps = await matrix(page, '[data-application] .luna-data-grid', 'label', 'name', 32)
  const viewport = apps.locator('.luna-data-grid-data-container')
  await apps.locator('.luna-data-grid-node').first().focus()
  await viewport.evaluate(el => { el.scrollTop = 2560 })
  await page.waitForFunction(() => document.activeElement?.getAttribute('data-application-item')?.startsWith('org.example.grid') &&
    !window.gridRow.isConnected && document.activeElement.getBoundingClientRect().top >=
      document.querySelector('[data-application] .luna-data-grid-data-container').getBoundingClientRect().top - 1)
  const scrolled = await viewport.evaluate(el => [el.scrollTop, el.querySelectorAll('tr').length])
  assert.equal(scrolled[0], 2560)
  assert.ok(scrolled[1] < 60)
  const focused = page.locator('[data-application-item]:focus')
  await focused.click({ button: 'right' })
  let menuLabels
  for (let i = 0; i < 50 && !menuLabels; i++) {
    menuLabels = await application.evaluate(() => globalThis.gridPopup?.items.map(item => item.label))
    if (!menuLabels) await new Promise(resolve => setTimeout(resolve, 100))
  }
  assert.equal(menuLabels?.[0], dictionaries['zh-CN'].bundleInfo)
  await application.evaluate(() => {
    const menu = globalThis.gridPopup
    menu.closePopup()
    menu.items[0].click()
  })
  await page.getByRole('dialog').waitFor()
  await page.keyboard.press('Escape')
  await page.getByRole('dialog').waitFor({ state: 'hidden' })
  console.log('Application virtual focus and Electron native Menu callback round trip passed')

  await navigate('process')
  const processes = await matrix(page, '#panel-process .luna-data-grid', 'name', 'processName', 28)
  await processes.locator('[data-process-pid="71"]').press('Enter')
  await processes.locator('.luna-data-grid-selected').waitFor()
  const stop = page.locator('#panel-process button[data-tone="danger"]')
  assert.ok(await stop.isEnabled())
  await navigate('overview')
  await navigate('process')
  const sameProcess = processes.locator('[data-process-pid="71"]')
  await sameProcess.waitFor()
  assert.equal(await processes.locator('.luna-data-grid-selected').count(), 0)
  assert.ok(await stop.isDisabled())
  await sameProcess.click()
  await processes.locator('.luna-data-grid-selected').waitFor()
  assert.ok(await stop.isEnabled())
  await processes.locator('.luna-data-grid-data-container').click({ position: { x: 10, y: 50 } })
  assert.equal(await processes.locator('.luna-data-grid-selected').count(), 0)
  await navigate('webview')
  const webview = await matrix(page, '[data-webview] .luna-data-grid', 'title', 'title', 28)
  const width = (await webview.locator('th[data-id="url"]').boundingBox()).width
  const share = width / (await webview.locator('.luna-data-grid-header').boundingBox()).width
  assert.ok(share > 0.50 && share < 0.56, 'URL column retains its relative weight')
  await webview.locator('[data-webview-id]').first().press('Enter')
  await webview.locator('.luna-data-grid-selected').waitFor()
  await navigate('overview')
  await page.getByRole('button', { name: new RegExp(dictionaries['zh-CN'].portMapping) }).click()
  const ports = await matrix(page, '[role="dialog"] .luna-data-grid', 'local', 'local', 28)
  await ports.locator('.luna-data-grid-node').first().press('Enter')
  await ports.locator('.luna-data-grid-selected').waitFor()
  await page.keyboard.press('Escape')
  await ports.waitFor({ state: 'hidden' })

  async function openProcess() {
    const next = application.waitForEvent('window')
    await page.evaluate(() => main.showProcess())
    return next
  }
  const tool = await openProcess()
  tool.on('pageerror', error => errors.push(error.message))
  const toolGrid = await matrix(tool, '.luna-data-grid', 'name', 'processName', 28)
  const sort = toolGrid.locator('th[data-id="pid"]')
  await sort.getByRole('button').press('Enter')
  assert.equal(await sort.getAttribute('aria-sort'), 'ascending')
  await sort.getByRole('button').press('Enter')
  assert.equal(await sort.getAttribute('aria-sort'), 'descending')
  const head = toolGrid.locator('th[data-id="cpu"]')
  const grip = head.locator('.luna-data-grid-resizer')
  const start = await head.boundingBox()
  const point = await grip.boundingBox()
  await tool.mouse.move(point.x + point.width / 2, point.y + point.height / 2)
  await tool.mouse.down()
  await tool.mouse.move(point.x + 30, point.y + point.height / 2, { steps: 4 })
  await tool.mouse.up()
  const end = await head.boundingBox()
  assert.ok(end.width > start.width + 10, 'CPU column grew from ' + start.width + ' to ' + end.width)
  await tool.close()
  const reopened = await openProcess()
  await reopened.locator('[data-process-pid]').first().waitFor()
  await reopened.close()
  assert.deepEqual(errors, [])
  console.log('Process, WebView, port selection, native process window sort, resize and reopen passed')
} finally {
  try { await application?.close() } finally {
    sockets.forEach(socket => socket.destroy())
    if (server.listening) await new Promise(resolve => server.close(resolve))
    await rm(scratch, { recursive: true, force: true, maxRetries: 3 })
  }
}
