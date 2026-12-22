#!/usr/bin/env node
// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const { once } = require('node:events')
const fs = require('node:fs/promises')
const { createServer } = require('node:net')
const { tmpdir } = require('node:os')
const path = require('node:path')
const { setTimeout: delay } = require('node:timers/promises')
const { pathToFileURL } = require('node:url')

const root = path.resolve(__dirname, '../../..')
const pkg = require('../../../package.json')
const readJSON = async file => JSON.parse(await fs.readFile(file, 'utf8'))
const targets = [
  { key: 'android:pixel', name: 'Pixel fixture', model: 'Pixel_9', platform: 'android', state: 'ready' },
  { key: 'ios:0123456789abcdef', name: 'iPhone fixture', platform: 'ios', state: 'ready' },
  { key: 'android:locked', name: 'Locked fixture', brand: 'Samsung', platform: 'android', state: 'unauthorized' },
].map(device => ({ ...device, transport: 'usb' }))

// Run inside the temporary Electron package. Install the external device
// boundary before the first discovery, as in script/check-luna-grid.mjs.
function boot() {
  const { app, ipcMain } = require('electron')
  const feature = process.env.PLUS_VERIFY_FEATURE
  assert.equal(process.env.SCRCPY_PLUS_PROFILE, path.join(app.getAppPath(), 'profile'))
  assert.ok(feature && Number(process.env.OHOS_HDC_SERVER_PORT) > 0)
  const inventory = ['overview', 'mirrors'].includes(feature) ? targets : []
  const audit = { discoveries: 0, details: [], commands: [] }
  globalThis.verification = audit
  const handlers = {
    getDevices() {
      audit.discoveries++
      return { targets: inventory, errors: [] }
    },
    getDeviceOverview(_, key) {
      const target = inventory.find(item => item.key === key && item.state === 'ready')
      assert.ok(target, 'Unavailable device requested')
      audit.details.push(key)
      return { name: target.name, osVersion: target.platform === 'ios' ? 'iOS 26' : 'Android 16' }
    },
  }
  if (feature === 'mirrors') {
    const sessions = new Map()
    let layout = 'independent'
    Object.assign(handlers, {
      getMirrorSessions: () => [...sessions.values()],
      getMirrorLayout: () => layout,
      showScreencast(_, key) {
        const target = inventory.find(item => item.key === key && item.state === 'ready')
        assert.ok(target && !sessions.has(key), 'Unexpected mirror request')
        audit.commands.push(['start', key])
        sessions.set(key, { ...target, deviceKey: key, id: key, state: 'running' })
      },
      applyMirrorLayout(_, request) {
        audit.commands.push(['layout', request.layout])
        layout = request.layout
      },
      stopMirrorSession(_, id) {
        assert.ok(sessions.delete(id), 'Unknown session')
        audit.commands.push(['stop', id])
      },
    })
  }
  const register = ipcMain.handle.bind(ipcMain)
  ipcMain.handle = (channel, fn) => register(channel, Object.hasOwn(handlers, channel) ? handlers[channel] : fn)
  // The production 60 s renewal timer calls discovery outside renderer IPC.
  setTimeout(() => app.exit(124), 45000).unref()
  require(path.join(root, pkg.main))
}

// HDC initializes separately on startup. Keep its tracker on our own empty
// loopback service until the child exits. A refused connection can start HDC.
function emptyHdc(report) {
  const sockets = new Set()
  const server = createServer(socket => {
    sockets.add(socket)
    socket.once('close', () => sockets.delete(socket))
    socket.on('error', () => socket.destroy())
    function send(body) {
      const size = Buffer.alloc(4)
      size.writeUInt32BE(body.length)
      socket.write(Buffer.concat([size, body]))
    }
    const hello = Buffer.alloc(16)
    hello.write('OHOS HDC')
    send(hello)
    let pending = Buffer.alloc(0)
    let handshake = true
    socket.on('data', bytes => {
      pending = Buffer.concat([pending, bytes])
      while (pending.length >= 4) {
        const end = 4 + pending.readUInt32BE(0)
        if (end > 4096) return socket.destroy()
        if (pending.length < end) break
        const command = pending.subarray(4, end).toString()
        if (handshake) handshake = false
        else if (command === 'list targets') {
          report.hdcPolls++
          send(Buffer.from('[Empty]'))
        } else if (command !== 'alive') report.unexpectedHdcCommands++
        pending = pending.subarray(end)
      }
    })
  })
  async function close() {
    const closed = server.listening && new Promise((resolve, reject) =>
      server.close(err => err ? reject(err) : resolve()))
    for (const socket of sockets) socket.destroy()
    await closed
  }
  return { server, close }
}

async function checkBuild() {
  const hashes = {}
  for (const target of ['main', 'preload', 'renderer']) {
    const manifest = await readJSON(path.join(root, 'dist/desktop-audit', target + '.json'))
    const entry = target === 'renderer' ? 'index.html' : 'index.js'
    assert.ok(manifest.outputs.some(file => file.name === entry), 'Missing ' + target + ' entry')
    for (const { name, sha256 } of manifest.outputs) {
      const bytes = await fs.readFile(path.join(root, 'dist', target, name))
      assert.equal(createHash('sha256').update(bytes).digest('hex'), sha256, 'Rebuild ' + target + '/' + name)
      if (name === entry) hashes[target] = sha256
    }
  }
  return hashes
}

async function waitFor(read, description) {
  const end = Date.now() + 8000
  do {
    if (await read()) return
    await delay(75)
  } while (Date.now() < end)
  throw Error('Timed out waiting for ' + description)
}

async function doctor(run, expectedPanel) {
  const { waitForWindowVisible } = await import('../../../script/lib/smoke-window.mjs')
  const { app, page, profile, scratch, hdc, report } = run
  const info = await app.evaluate(({ app }) => ({
    pid: process.pid, parent: process.ppid, name: app.name, version: app.getVersion(), electron: process.versions.electron,
    profile: app.getPath('userData'), package: app.getAppPath(), port: process.env.OHOS_HDC_SERVER_PORT,
  }))
  const childPid = app.process().pid
  assert.ok(info.pid === childPid || (process.platform === 'win32' && info.parent === childPid))
  assert.equal(app.process().exitCode, null)
  assert.equal(info.name, pkg.productName)
  assert.equal(info.version, pkg.version)
  assert.equal(info.electron, pkg.devDependencies.electron)
  assert.equal(await fs.realpath(info.profile), profile)
  assert.equal(await fs.realpath(info.package), scratch)
  assert.equal(info.port, String(hdc.server.address().port))
  const url = pathToFileURL(path.join(root, 'dist/renderer/index.html')).href
  await page.waitForURL(url)
  await waitForWindowVisible(await app.browserWindow(page), { timeoutMs: 8000 })
  await page.locator('[data-workspace] [data-action="settings"]:enabled').waitFor()
  await page.locator('#panel-' + expectedPanel + '[aria-hidden="false"] h1').waitFor()
  await waitFor(async () => (await run.disk('main')).panel === expectedPanel &&
    (await run.audit()).discoveries > 0 && report.hdcPolls > run.initialPolls, 'initial discovery and saved panel')
  await page.locator('[aria-current="page"][aria-controls="panel-' + expectedPanel + '"]').waitFor()
  if (expectedPanel === 'devices') {
    const panel = page.locator('#panel-devices [data-mirror-workspace]')
    const expected = ['overview', 'mirrors'].includes(run.feature) ? targets.map(t => t.key) : []
    await waitFor(async () => (await panel.locator('[data-device-row]').count()) === expected.length, 'device rows')
    const keys = await panel.locator('[data-device-row]').evaluateAll(rows => rows.map(row => row.dataset.deviceRow))
    assert.deepEqual(keys, expected)
    assert.equal(await panel.locator('[data-session-row], [role="alert"], [role="status"]').count(), 0)
    assert.ok(await panel.locator('[data-action="start-selected"]').isDisabled())
  }
  report.instances.push({ ...info, childPid, url, expectedPanel })
  console.log('Doctor OK', info.name, info.version, 'pid', info.pid, expectedPanel)
}

async function withWindow(run, panel, drive) {
  const { _electron } = require('playwright-core')
  const { closeOwnedApplication } = await import('../../../script/lib/live-probe-lifecycle.mjs')
  const { feature, report, scratch, profile, hdc } = run
  const env = { ...process.env, SCRCPY_PLUS_PROFILE: profile, PLUS_VERIFY_FEATURE: feature,
    OHOS_HDC_SERVER_PORT: String(hdc.server.address().port) }
  delete env.ELECTRON_RUN_AS_NODE
  const initialPolls = report.hdcPolls
  const app = await _electron.launch({ executablePath: require('electron'), args: [scratch], cwd: root, env, timeout: 20000 })
  const child = app.process()
  const errors = []
  try {
    const page = await app.firstWindow({ timeout: 15000 })
    page.setDefaultTimeout(8000)
    page.on('pageerror', error => errors.push(error.message))
    page.on('crash', () => errors.push('Renderer crash'))
    const audit = () => app.evaluate(() => globalThis.verification)
    const capture = async (name, details = {}) => {
      const prefix = path.join(run.evidence, name)
      await page.screenshot({ path: prefix + '.png' })
      await fs.writeFile(prefix + '.aria.txt', await page.locator('[data-workspace]').ariaSnapshot())
      report.steps.push({ capture: name, ...details, audit: await audit() })
    }
    const act = async (locator, action = 'click', value) => {
      const step = { action, locator: locator.toString(), value }
      report.steps.push(step)
      if (action === 'selectOption') await locator.selectOption(value)
      else if (action === 'check') await locator.check()
      else await locator.click()
      step.completed = true
    }
    const context = { ...run, app, page, audit, initialPolls, capture, act }
    await doctor(context, panel)
    await capture('ready-' + panel)
    try {
      await drive(context)
    } catch (error) {
      await capture('failed-' + panel).catch(() => {})
      throw error
    }
    assert.deepEqual(errors, [])
  } finally {
    try {
      await closeOwnedApplication(app)
    } finally {
      report.exits.push({ pid: child.pid, code: child.exitCode, signal: child.signalCode })
    }
    assert.equal(child.exitCode, 0, 'Abnormal Electron shutdown')
  }
}

async function appearance({ page, disk, act, capture }) {
  const settings = page.locator('#panel-settings[aria-hidden="false"] [data-settings]')
  const language = settings.getByRole('combobox', { name: /^(Language|语言)$/ })
  const theme = settings.getByRole('combobox', { name: /^(Theme|主题)$/ })
  for (const [entry, locale, color] of [['sidebar', 'en-US', 'light'], ['overview', 'zh-CN', 'dark']]) {
    if (entry === 'sidebar') {
      await act(page.locator('aside [data-action="settings"]'))
    } else {
      await act(page.locator('[data-navigation="overview"]'))
      const empty = page.locator('#panel-overview[aria-hidden="false"]')
      await empty.getByRole('heading', { name: 'No connected device' }).waitFor()
      await capture('overview-empty')
      await act(empty.getByRole('button', { name: 'Settings', exact: true }))
    }
    await settings.waitFor()
    await capture(entry + '-before')
    for (const [select, key, value] of [[language, 'language', locale], [theme, 'theme', color]]) {
      assert.notEqual(await select.inputValue(), value)
      await act(select, 'selectOption', value)
      const savedText = locale === 'en-US' ? 'Settings saved.' : '设置已保存。'
      await settings.getByRole('status').filter({ hasText: savedText }).waitFor()
      await waitFor(async () => (await disk('settings'))[key] === value && await select.isEnabled(), key)
      assert.equal(await select.inputValue(), value)
      await page.locator('html[lang="' + locale + '"]').waitFor({ state: 'attached' })
      await settings.getByRole('heading', { name: locale === 'en-US' ? 'Settings' : '设置', exact: true }).waitFor()
      if (key === 'theme') await page.locator('[data-workspace][data-theme="' + color + '"]').waitFor()
      const saved = await disk('settings')
      await capture(entry + '-' + value, { language: saved.language, theme: saved.theme })
    }
  }
  assert.equal((await disk('main')).panel, 'settings')
}

async function restored({ page, disk, capture }) {
  const settings = page.locator('[data-workspace][data-theme="dark"] [data-settings]')
  await page.locator('html[lang="zh-CN"]').waitFor({ state: 'attached' })
  await settings.getByRole('heading', { name: '设置', exact: true }).waitFor()
  const { language, theme } = await disk('settings')
  assert.equal(language, 'zh-CN')
  assert.equal(theme, 'dark')
  assert.equal(await settings.getByRole('combobox', { name: '语言' }).inputValue(), language)
  assert.equal(await settings.getByRole('combobox', { name: '主题' }).inputValue(), theme)
  await capture('restored', { language, theme })
}

async function overview({ page, disk, act, capture, audit }) {
  await act(page.locator('[data-navigation="overview"]'))
  const panel = page.locator('#panel-overview[aria-hidden="false"]')
  const picker = panel.locator('#workspace-device')
  const field = id => panel.locator('[data-overview-field="' + id + '"]')
  async function confirm(target, version, label) {
    await panel.locator('section[aria-busy="false"]').waitFor()
    await field('ohosVersion').filter({ hasText: version }).waitFor()
    assert.equal(await field('ohosVersion').innerText(), version)
    assert.equal(await field('name').innerText(), target.name)
    const brand = target.platform === 'ios' ? 'Apple' : 'Google'
    await panel.getByRole('img', { name: brand, exact: true }).locator('svg').waitFor()
    assert.equal(await field('brand').innerText(), brand)
    assert.equal(await picker.inputValue(), target.key)
    await field('ohosVersion').scrollIntoViewIfNeeded()
    await waitFor(async () => (await disk('main')).overviewTarget?.key === target.key, 'saved device')
    const { panel: savedPanel, overviewTarget } = await disk('main')
    assert.equal(savedPanel, 'overview')
    await capture(label, { panel: savedPanel, device: overviewTarget.key, version })
  }
  await confirm(targets[0], 'Android 16', 'android')
  await act(picker, 'selectOption', targets[1].key)
  await confirm(targets[1], 'iOS 26', 'ios')
  const before = (await audit()).details.length
  await act(panel.getByRole('button', { name: /^(Refresh|刷新)$/ }))
  await waitFor(async () => (await audit()).details.length > before, 'device detail reread')
  assert.equal((await audit()).details.at(-1), targets[1].key)
  await confirm(targets[1], 'iOS 26', 'ios-refreshed')
  await act(picker, 'selectOption', targets[0].key)
  await confirm(targets[0], 'Android 16', 'android-again')
}

async function mirrors({ page, act, capture, audit }) {
  const panel = page.locator('#panel-devices[aria-hidden="false"]')
  const row = key => panel.locator('[data-device-row="' + key + '"]')
  const session = key => panel.locator('[data-session-row="' + key + '"]')
  const batch = panel.locator('[data-action="start-selected"]')
  const [pixel, phone, locked] = targets.map(item => item.key)
  async function running(key) {
    await session(key).getByText(/^(Connected|已连接)$/).waitFor()
    await session(key).locator('[data-brand] svg').waitFor()
    await session(key).scrollIntoViewIfNeeded()
    assert.equal(await row(key).count(), 0)
  }
  async function stop(key) {
    await act(session(key).locator('[data-action="stop"]'))
    await row(key).locator('input:enabled').waitFor()
    assert.equal(await session(key).count(), 0)
  }
  await row(locked).getByText(/^(Authorization needed|待授权)$/).waitFor()
  await row(pixel).locator('[data-brand="google"] svg').waitFor()
  await row(phone).locator('[data-brand="apple"] svg').waitFor()
  await row(locked).locator('.icon-phone').waitFor()
  assert.equal(await row(locked).locator('[data-brand]').count(), 0)
  assert.ok(await row(locked).getByRole('checkbox').isDisabled())
  assert.ok(await row(locked).locator('[data-action="start-device"]').isDisabled())
  assert.ok(await batch.isDisabled())
  await act(row(pixel).locator('[data-action="start-device"]'))
  await running(pixel)
  await capture('single')
  await stop(pixel)
  await capture('single-stopped')
  await act(page.locator('[data-navigation="overview"]'))
  await page.locator('#panel-overview #workspace-device').waitFor()
  await act(page.locator('[data-navigation="devices"]'))
  for (const key of [pixel, phone]) await act(row(key).getByRole('checkbox'), 'check')
  assert.match(await batch.innerText(), /^(Start selected \(2\)|启动所选 2 台)$/)
  await capture('selected')
  await act(batch)
  await running(pixel)
  await running(phone)
  assert.equal(await panel.locator('[data-session-row]').count(), 2)
  await capture('batch')
  for (const layout of ['merged', 'independent']) {
    await act(panel.locator('[data-layout="' + layout + '"]'))
    await panel.locator('[data-layout="' + layout + '"][aria-pressed="true"]:enabled').waitFor()
    await capture(layout)
  }
  await stop(phone)
  await stop(pixel)
  assert.ok(await batch.isDisabled())
  assert.equal(await panel.locator('[data-layout]:disabled').count(), 2)
  assert.equal(await panel.locator('[data-session-row], [role="alert"]').count(), 0)
  await panel.locator('#mirror-sessions-heading').scrollIntoViewIfNeeded()
  const { commands } = await audit()
  assert.deepEqual(commands, [['start', pixel], ['stop', pixel], ['start', pixel], ['start', phone],
    ['layout', 'merged'], ['layout', 'independent'], ['stop', phone], ['stop', pixel]])
  await capture('stopped')
}

async function verify(feature) {
  const recipes = { doctor: async () => {}, appearance, overview, mirrors }
  assert.ok(Object.hasOwn(recipes, feature), 'Expected ' + Object.keys(recipes).join(' | '))
  const base = path.join(root, '.device-regression', 'evidence')
  await fs.mkdir(base, { recursive: true })
  const evidence = await fs.mkdtemp(path.join(base, feature + '-'))
  console.log('Evidence:', evidence)
  const report = { feature, scope: 'Local Electron build, simulated devices', instances: [], steps: [],
    exits: [], hdcPolls: 0, unexpectedHdcCommands: 0, cleaned: false, passed: false }
  const hdc = emptyHdc(report)
  try {
    report.build = await checkBuild()
    const scratch = await fs.mkdtemp(path.join(await fs.realpath(tmpdir()), 'scrcpy-plus-verify-'))
    try {
      console.log('Scratch:', scratch)
      const profile = path.join(scratch, 'profile')
      await fs.mkdir(profile, { mode: 0o700 })
      const { name, productName, version } = pkg
      await fs.writeFile(path.join(scratch, 'package.json'), JSON.stringify({ name, productName, version, main: 'boot.cjs' }))
      await fs.writeFile(path.join(scratch, 'boot.cjs'), 'require(' + JSON.stringify(__filename) + ')')
      hdc.server.listen(0, '127.0.0.1')
      await once(hdc.server, 'listening')
      const disk = name => readJSON(path.join(profile, 'data', name + '.json')).catch(error => {
        if (error.code === 'ENOENT') return {}
        throw error
      })
      const run = { feature, report, evidence, scratch, profile, disk, hdc }
      await withWindow(run, 'devices', recipes[feature])
      if (feature === 'appearance') {
        report.steps.push({ action: 'relaunch', panel: 'settings' })
        await withWindow(run, 'settings', restored)
      }
    } finally {
      try {
        await hdc.close()
      } finally {
        await fs.rm(scratch, { recursive: true, force: true, maxRetries: 5 })
      }
      await assert.rejects(fs.stat(scratch), { code: 'ENOENT' })
      report.cleaned = !hdc.server.listening && report.exits.every(exit => exit.code === 0 && !exit.signal)
    }
    assert.ok(report.cleaned)
    assert.equal(report.unexpectedHdcCommands, 0)
    for (const step of report.steps.filter(step => step.capture)) {
      for (const extension of ['.png', '.aria.txt']) {
        assert.ok((await fs.stat(path.join(evidence, step.capture + extension))).size > 0)
      }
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

async function main() {
  assert.ok(process.argv.length <= 3, 'Specify a single scenario or omit it to run all')
  if (process.argv[2]) return verify(process.argv[2])
  for (const feature of ['doctor', 'appearance', 'overview', 'mirrors']) await verify(feature)
}

if (process.versions.electron) boot()
else main().catch(error => { console.error(error); process.exitCode = 1 })
