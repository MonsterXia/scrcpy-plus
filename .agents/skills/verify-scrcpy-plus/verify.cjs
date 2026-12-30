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

const mergedVideo = require('../../../test/fixtures/automation-electron/merged-video.cjs')
const product = require('../../../test/fixtures/product/index.cjs')
const virtualCamera = require('../../../test/fixtures/automation-electron/virtual-camera.cjs')
const isCamera = feature => feature === 'virtual-camera' || feature === 'virtual-camera-mac'
const comparison = require('../../../test/fixtures/automation-electron/comparison.cjs')
const firstMirror = require('../../../test/fixtures/automation-electron/first-mirror.cjs')
const quality = require('../../../test/fixtures/automation-electron/quality.cjs')
const assistant = require('../../../test/fixtures/automation-electron/assistant.cjs')
const inspection = require('../../../test/fixtures/layout-inspection.cjs')
const displayTest = require('../../../test/fixtures/mirror-displays.cjs')
const mirrorScenes = ['restored', 'en-US', 'zh-CN']
const startup = require('../../../test/fixtures/mirror-startup.cjs')
const home = require('../../../test/fixtures/home.cjs')
const notifications = require('../../../test/fixtures/phone-notifications.cjs')
const tools = require('../../../test/fixtures/device-tools.cjs')
const root = path.resolve(__dirname, '../../..')
const pkg = require('../../../package.json')
const readJSON = async file => JSON.parse(await fs.readFile(file, 'utf8'))
const targets = [
  { key: 'android:pixel', name: 'Pixel fixture', model: 'Pixel_9', platform: 'android', state: 'ready' },
  { key: 'ios:0123456789abcdef', name: 'iPhone fixture', platform: 'ios', state: 'ready' },
  { key: 'android:locked', name: 'Locked fixture', brand: 'Samsung', platform: 'android', state: 'unauthorized' },
].map(device => ({ ...device, transport: 'usb' }))

function inventoryFor(feature, scene) {
  if (product.has(feature)) return product.targets(feature)
  if (feature === 'notifications') return notifications.targets
  if (feature === 'quality' && scene === 'restored') return []
  if (feature === 'mcp' && scene === 'explore') return [{ ...targets[0], androidAttachment: 9 }, targets[2]]
  if (feature === 'merged-video') return mergedVideo.targets
  if (isCamera(feature)) return virtualCamera.targets
  if (feature === 'comparison') return comparison.targets
  if (feature === 'workflows' && ['multi-checkpoint', 'run-timeline', 'project-environments', 'environment-data',
    'workflow-links', 'environment-suite'].includes(scene)) return [
    ...targets.slice(0, 2),
    { key: 'harmony-demo', name: 'Harmony fixture', platform: 'harmony', state: 'ready', transport: 'usb', connectionGeneration: 1 },
  ]
  return ['overview', 'mirrors', 'workflows', 'quality'].includes(feature) ? targets : []
}

// Run inside the temporary Electron package. Install the external device
// boundary before the first discovery, as in script/check-ui-grid.mjs.
function boot() {
  const { app, ipcMain } = require('electron')
  const feature = process.env.PLUS_VERIFY_FEATURE
  assert.equal(process.env.SCRCPY_PLUS_PROFILE, path.join(app.getAppPath(), 'profile'))
  assert.ok(feature && Number(process.env.OHOS_HDC_SERVER_PORT) > 0)
  const inventory = inventoryFor(feature, process.env.PLUS_VERIFY_SCENE)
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
  if (feature === 'merged-video') Object.assign(handlers, mergedVideo.simulate(audit))
  if (isCamera(feature)) Object.assign(handlers, virtualCamera.simulate(audit))
  if (feature === 'comparison') Object.assign(handlers, comparison.simulate(audit))
  if (feature === 'assistant') Object.assign(handlers, assistant.simulate(audit, process.env.PLUS_VERIFY_SCENE))
  if (feature === 'notifications') Object.assign(handlers, notifications.simulate(app, audit))
  if (feature === 'overview') {
    globalThis.overviewInventory = inventory
    Object.assign(handlers, inspection.simulate(audit))
  }
  if (['mirrors', 'profiles', 'groups', 'home', 'tools'].includes(feature)) {
    globalThis.mirrorInventory = inventory
    handlers.openIosMirror = (_, key, generation, mode) => {
      audit.commands.push(['openIosMirror', key, generation, mode])
    }
    handlers.diagnoseDevices = (_, platform) => {
      audit.diagnoses ??= []
      audit.diagnoses.push(platform)
      return globalThis.diagnosticFixture[platform]
    }
    const sessions = new Map()
    let layout = 'independent'
    if (feature === 'mirrors') handlers.mirrorDisplays = displayTest.simulate(app, sessions, () => layout, audit)
    if (feature === 'groups') {
      const { restoreGroup } = require(path.join(app.getAppPath(), 'restore-group.cjs'))
      audit.groupRequests = []
      handlers.getMergedArrangement = () => globalThis.mergedArrangement
      handlers.restoreMirrorGroup = (_, request) => {
        audit.groupRequests.push(request)
        return restoreGroup(request, {
          current: key => inventory.find(device => device.key === key),
          sessions: () => [...sessions.values()],
          async start(key) {
            if (globalThis.failedGroupKey === key) throw Error('simulated failure')
            handlers.showScreencast(undefined, key)
          },
          layout(keys) {
            layout = request.layout
            const command = ['group-layout', layout, keys]
            if (request.paneLayout) command.push(request.paneLayout)
            audit.commands.push(command)
          },
        })
      }
    }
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
  if (feature === 'home') Object.assign(handlers, home.simulate(audit))
  if (feature === 'tools') Object.assign(handlers, tools.simulate(audit))
  if (feature === 'first-mirror') Object.assign(handlers, tools.simulate(audit), firstMirror.simulate(audit, inventory))
  let deviceRequest
  let panes
  if (product.has(feature)) {
    const sample = product.simulate(feature, inventory, audit, app.getAppPath())
    deviceRequest = sample.deviceRequest
    panes = sample.panes
    Object.assign(handlers, sample.handlers)
  }
  if (feature === 'workflows' || feature === 'quality') {
    const mock = require(path.join(app.getAppPath(), 'workflow.cjs')).simulate(inventory, audit, app.getAppPath())
    if (feature === 'quality') Object.assign(mock, tools.simulate(audit), quality.guard(audit, mock.deviceRequest))
    deviceRequest = mock.deviceRequest
    Object.assign(handlers, mock)
  }
  const mainStore = {}
  if (feature === 'startup') Object.assign(handlers, startup.simulate(app, inventory, audit, mainStore))
  const register = ipcMain.handle.bind(ipcMain)
  ipcMain.handle = (channel, fn) => {
    if (feature === 'startup' && (channel === 'getMainStore' || channel === 'setMainStore'))
      mainStore[channel] = fn
    if (channel === 'phoneWorkflow' && deviceRequest)
      return register(channel, (e, value) => deviceRequest(fn, e, value))
    if (feature === 'quality' && channel === 'getQualityExports')
      return register(channel, (...args) => globalThis.qualityReports ?? fn(...args))
    if (feature === 'assistant' && channel === 'mcpSetup')
      return register(channel, (...args) => handlers.mcpSetup(fn, ...args))
    const handle = Object.hasOwn(handlers, channel) ? handlers[channel] : fn
    return register(channel, panes ? panes.route(channel, handle) : handle)
  }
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

// Keep the system clipboard untouched. Require a fresh write for each click,
// even when the last copied value would satisfy the same assertion.
async function isolatedCopy(page, act) {
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: async text => { window.verificationCopy = text } },
    })
  })
  return async button => {
    await page.evaluate(() => { delete window.verificationCopy })
    await act(button)
    await page.waitForFunction(() => typeof window.verificationCopy === 'string')
    return page.evaluate(() => window.verificationCopy)
  }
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
  run.exit.electronPid = info.pid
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
    const expected = inventoryFor(run.feature, run.scene).map(t => t.key)
    await waitFor(async () => (await panel.locator('[data-device-row]').count()) === expected.length, 'device rows')
    const keys = await panel.locator('[data-device-row]').evaluateAll(rows => rows.map(row => row.dataset.deviceRow))
    assert.deepEqual(keys, expected)
    assert.equal(await panel.locator('[data-session-row], [role="alert"], [role="status"]').count(), 0)
    assert.ok(await panel.locator('[data-action="start-selected"]').isDisabled())
  } else if (expectedPanel === 'settings') {
    // A restored window can render before the local service starts. The
    // settings card rechecks it every 8 s without any user interaction.
    const card = page.locator('#panel-settings[aria-hidden="false"] [data-mcp]')
    const status = card.locator('[data-ready]')
    info.serviceInitiallyReady = await status.getAttribute('data-ready') === 'true'
    if (!info.serviceInitiallyReady) await run.capture('service-starting')
    await card.locator('[data-ready="true"]').waitFor({ timeout: 15000 })
    info.serviceReady = await status.getAttribute('data-ready') === 'true'
    assert.ok(info.serviceReady)
  }
  const { panel } = await run.disk('main')
  assert.equal(panel, expectedPanel)
  report.instances.push({ ...info, childPid, url, expectedPanel, panel })
  console.log('Doctor OK', info.name, info.version, 'pid', info.pid, expectedPanel)
}

async function confirmExit(child, exit) {
  exit.code = child.exitCode
  exit.signal = child.signalCode
  if (exit.code === null && exit.signal === null) return
  if (process.platform === 'win32' && exit.electronPid !== child.pid) {
    if (!exit.electronPid) return
    // Probe the verified Electron PID without sending it a signal. An exited
    // Playwright shell alone does not prove that the profile is unused.
    try {
      await waitFor(() => {
        try { process.kill(exit.electronPid, 0); return false }
        catch (error) { return error.code === 'ESRCH' }
      }, 'Electron exit')
    } catch { return }
  }
  exit.confirmed = true
}

async function withWindow(run, panel, drive, readyName = 'ready-' + panel) {
  const { _electron } = require('playwright-core')
  const { closeOwnedApplication } = await import('../../../script/lib/live-probe-lifecycle.mjs')
  const { feature, report, scratch, profile, hdc } = run
  const env = { ...process.env, SCRCPY_PLUS_PROFILE: profile, PLUS_VERIFY_FEATURE: feature,
    PLUS_VERIFY_SCENE: run.scene ?? '',
    OHOS_HDC_SERVER_PORT: String(hdc.server.address().port) }
  delete env.ELECTRON_RUN_AS_NODE
  const initialPolls = report.hdcPolls
  const exit = { confirmed: false }
  report.exits.push(exit)
  const app = await _electron.launch({ executablePath: require('electron'), args: [scratch], cwd: root, env, timeout: 20000 })
  const child = app.process()
  exit.pid = child.pid
  const errors = []
  let closeError
  try {
    const page = await app.firstWindow({ timeout: 15000 })
    page.setDefaultTimeout(8000)
    page.on('pageerror', error => errors.push(error.message))
    page.on('crash', () => errors.push('Renderer crash'))
    const audit = () => app.evaluate(() => globalThis.verification)
    const capture = async (name, details = {}, target = page) => {
      assert.ok(!report.steps.some(step => step.capture === name), 'Duplicate evidence name: ' + name)
      const prefix = path.join(run.evidence, name)
      const surface = target.locator(target === page ? '[data-workspace]' : '[data-tool-window]')
      // Playwright can include password values in an accessibility snapshot.
      const mask = run.scene === 'workflow-links' ? [surface.locator('[data-variable]')] : []
      // The link fixture asserts password fields. A screenshot mask over
      // the background input would also obscure the confirmation dialog.
      await target.screenshot({ path: prefix + '.png' })
      let snapshot = await surface.ariaSnapshot()
      for (const fields of mask) {
        for (const value of await fields.evaluateAll(inputs => inputs.map(input => input.value).filter(Boolean)))
          snapshot = snapshot.replaceAll(value, '[redacted]').replaceAll(encodeURIComponent(value), '[redacted]')
      }
      await fs.writeFile(prefix + '.aria.txt', snapshot)
      report.steps.push({ capture: name, ...details, audit: await audit() })
    }
    const act = async (locator, action = 'click', value) => {
      const step = { action, locator: locator.toString(), value }
      report.steps.push(step)
      if (action === 'selectOption') await locator.selectOption(value)
      else if (action === 'check') await locator.check()
      else if (action === 'fill') await locator.fill(value)
      else if (action === 'press') await locator.press(value)
      else await locator.click()
      step.completed = true
    }
    const context = { ...run, app, page, audit, initialPolls, capture, act, exit, waitFor }
    await doctor(context, panel)
    await capture(readyName)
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
    } catch (error) {
      // Keep the original verification failure if shutdown also fails.
      exit.closeError = error.message
      closeError = error
    }
    await confirmExit(child, exit)
  }
  if (closeError) throw closeError
  assert.ok(exit.confirmed, 'Could not confirm Electron exit')
  assert.equal(child.exitCode, 0, 'Abnormal Electron shutdown')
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
    const before = { language: await language.inputValue(), theme: await theme.inputValue() }
    assert.deepEqual(before, entry === 'sidebar'
      ? { language: 'system', theme: 'system' }
      : { language: 'en-US', theme: 'light' })
    await capture(entry + '-before', { controls: before })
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

function checkSessionList(step, cli) {
  // Record diagnostics before asserting. Unexpected output can include session
  // data, so retain byte counts and machine error codes instead of raw text.
  const summarize = text => text ? '[redacted ' + Buffer.byteLength(text) + ' bytes]' : ''
  Object.assign(step, { exitCode: cli.status, signal: cli.signal,
    stdout: summarize(cli.stdout), stderr: summarize(cli.stderr) })
  let result
  try { result = JSON.parse(cli.stdout) } catch { /* Keep malformed output private. */ }
  const code = cli.error?.code || result?.error?.code
  if (typeof code === 'string' && /^[A-Z_]{1,32}$/.test(code)) step.errorCode = code
  assert.ok(!cli.error, 'Could not run sessions list')
  assert.equal(cli.status, 0, 'sessions list failed')
  assert.ok(result?.ok === true && Array.isArray(result.data) && result.data.length === 0,
    'Expected a successful JSON response with no sessions')
  step.stdout = JSON.stringify({ ok: result.ok, data: result.data })
  step.completed = true
}

async function mcp({ page, disk, act, capture, profile, report }) {
  await act(page.locator('aside [data-action="settings"]'))
  const settings=page.locator('#panel-settings[aria-hidden="false"] [data-settings]')
  const panel=settings.locator('[data-mcp]')
  const readCopy = await isolatedCopy(page, act)
  const select = async (locator,key,value,scope='mcp')=>{
    if (await locator.inputValue()!==value) await act(locator,'selectOption',value)
    await waitFor(async()=>{
      const data=await disk('settings')
      return (scope==='mcp'?data.mcp:data)?.[key]===value && await locator.isEnabled()
    },key)
    assert.equal(await locator.inputValue(), value)
  }
  const test = async (name, tools, show) => {
    await act(panel.locator('[data-action="mcp-test"]'))
    const hasText = new RegExp('(?:Verified |验证了 )' + tools + ' (?:tools|个工具)')
    await panel.getByRole('status').filter({ hasText }).waitFor({ timeout: 15000 })
    await panel.locator('[data-ready="true"]').waitFor()
    await panel.evaluate(el => el.scrollIntoView({ block: 'start' }))
    if (show) await panel.getByRole('checkbox', { name: show }).scrollIntoViewIfNeeded()
    assert.ok(await panel.evaluate(el => el.scrollWidth <= el.clientWidth + 1))
    // Untouched defaults may not have a persisted MCP record yet.
    const saved = (await disk('settings')).mcp
    if (!saved) {
      assert.equal(name, 'mcp-light')
      return capture(name, { tools, saved: null })
    }
    const { client, mode, platforms, input, launch, manage, shell } = saved
    await capture(name, { tools, saved: { client, mode, platforms, input, launch, manage, shell } })
  }
  const copy=async ()=>{
    const value = await readCopy(panel.locator('[data-action="mcp-copy"]'))
    await panel.getByRole('status').filter({hasText:/Configuration copied|配置已复制/}).waitFor()
    assert.equal(value,await panel.locator('[data-mcp-config]').textContent())
    assert.ok(value.includes('ELECTRON_RUN_AS_NODE') && value.includes('mcp.cjs'))
    assert.ok(!/Bearer|discovery\.json|127\.0\.0\.1|[a-f0-9]{64}/.test(value))
    return value
  }
  const checkJson = async (client, mode, allow) => {
    const spec = JSON.parse(await copy()).mcpServers['scrcpy-plus']
    assert.equal(spec.command, require('electron'))
    assert.equal(spec.env.ELECTRON_RUN_AS_NODE, '1')
    assert.equal(spec.type, client === 'claude' ? 'stdio' : undefined)
    const args = [path.join(root, 'dist/cli/mcp.cjs'), '--profile', profile, '--client', 'mcp-' + client,
      '--mode', mode, '--allow', allow]
    if (mode !== 'full') args.push('--platforms', 'android,ios')
    assert.deepEqual(spec.args, args)
  }

  const language=settings.getByRole('combobox',{name:/^(Language|语言)$/})
  const theme=settings.getByRole('combobox',{name:/^(Theme|主题)$/})
  await select(language,'language','en-US','settings')
  await select(theme,'theme','light','settings')
  await panel.getByRole('heading',{name:'AI & automation'}).waitFor()
  await panel.locator('[data-ready="true"]').waitFor({ timeout: 15000 })
  const mode=panel.getByRole('combobox',{name:/^(Tool mode|工具模式)$/})
  const client=panel.getByRole('combobox',{name:/^(AI client|AI 客户端)$/})
  assert.equal(await mode.inputValue(),'simple')
  assert.equal(await client.inputValue(),'codex')
  assert.match(await copy(),/^\[mcp_servers\.scrcpy-plus\]/)
  await test('mcp-light', 9)
  // Populate the in-memory activity list through a real, device-free read.
  const args = ['dist/cli/index.cjs', 'sessions', 'list', '--profile', profile, '--client', 'private-client', '--json']
  const step = { action: 'cli', command: ['node', ...args] }
  report.steps.push(step)
  const cli = require('node:child_process').spawnSync(process.execPath, args, { cwd: root, encoding: 'utf8', timeout: 12000 })
  checkSessionList(step, cli)
  await act(panel.getByText('Devices and permissions',{exact:true}))
  const access=async value=>{
    for (const [key,name] of [['input',/Tap, swipe/],['launch','Open apps']]) {
      const checkbox=panel.getByRole('checkbox',{name})
      await act(checkbox)
      await waitFor(async()=>await checkbox.isChecked()===value && (await disk('settings')).mcp[key]===value,key)
    }
  }
  await access(false)
  assert.match(await copy(),/"--allow","view","--platforms"/)
  await test('mcp-view', 3, 'Open apps')
  await access(true)
  await act(panel.getByRole('checkbox',{name:'HarmonyOS'}))
  await waitFor(async()=>!(await disk('settings')).mcp.platforms.includes('harmony'),'MCP platform persisted')
  await select(client,'client','claude')
  await checkJson('claude', 'simple', 'view,input,launch')
  await select(mode,'mode','automation')
  await checkJson('claude', 'automation', 'view,input,launch')
  await test('mcp-automation', 17)
  await access(false)
  await checkJson('claude', 'automation', 'view')
  await test('mcp-automation-view', 10, 'Open apps')
  await access(true)
  await select(mode,'mode','full')
  for(const [name,key] of [[/Install or remove apps/,'manage'],[/Run arbitrary shell/,'shell']]) {
    const checkbox=panel.getByRole('checkbox',{name})
    assert.equal(await checkbox.isChecked(),false)
    await act(checkbox)
    await waitFor(async()=>await checkbox.isChecked() && (await disk('settings')).mcp[key]===true,key)
  }
  await checkJson('claude', 'full', 'view,input,launch,manage,shell')
  await test('mcp-permissions', 44, /Run arbitrary shell/)
  await select(language,'language','zh-CN','settings')
  await select(theme,'theme','dark','settings')
  await panel.getByRole('heading',{name:'AI 与自动化'}).waitFor()
  await select(client,'client','cursor')
  await checkJson('cursor', 'full', 'view,input,launch,manage,shell')
  await test('mcp-dark', 44)
  await act(panel.getByText('设备与权限',{exact:true}))
  await select(mode,'mode','simple')
  await act(panel.getByText('最近的自动化操作',{exact:true}))
  const activity=panel.getByRole('listitem').filter({hasText:'sessions.list'})
  await activity.waitFor()
  await activity.scrollIntoViewIfNeeded()
  assert.match(await activity.innerText(),/成功/)
  assert.doesNotMatch(await activity.innerText(),/private-client|deviceKey|clientId|profile|sessionId/)
  await capture('mcp-activity')
  await act(panel.getByText('最近的自动化操作',{exact:true}))
  await act(panel.getByText('预览配置',{exact:true}))
  await checkJson('cursor', 'simple', 'view,input,launch')
  const preview=panel.locator('[data-mcp-config]')
  await preview.scrollIntoViewIfNeeded()
  assert.ok(await preview.evaluate(el=>el.scrollWidth<=el.clientWidth+1))
  const saved=(await disk('settings')).mcp
  assert.equal(saved.client,'cursor')
  assert.equal(saved.mode,'simple')
  assert.deepEqual(saved.platforms,['android','ios'])
  await capture('mcp-preview', { client: saved.client, mode: saved.mode, platforms: saved.platforms })
  await act(page.locator('[data-navigation="overview"]'))
  const empty = page.locator('#panel-overview[aria-hidden="false"]')
  await empty.getByRole('heading', { name: '当前没有已连接的设备', exact: true }).waitFor()
  await capture('mcp-overview')
  await act(empty.getByRole('button', { name: '设置', exact: true }))
  await panel.locator('[data-ready="true"]').waitFor()
  assert.equal(await client.inputValue(), 'cursor')
  assert.equal(await mode.inputValue(), 'simple')
  await select(client, 'client', 'json')
  await checkJson('json', 'simple', 'view,input,launch')
  await test('mcp-json', 9)
}

async function overview({ app, page, disk, act, capture, audit }) {
  const copy = await isolatedCopy(page, act)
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
  const fieldButton = key => panel.getByRole('button').filter({
    has: page.locator('[data-overview-field="' + key + '"]'),
  })
  const copied = await copy(fieldButton('ohosVersion'))
  assert.equal(copied, 'iOS 26')
  await page.getByText(/^(Copied|已复制)$/).waitFor()
  assert.ok(await fieldButton('udid').isDisabled())
  await capture('ios-copied', { copied })
  const scans = (await audit()).discoveries
  const detect = panel.locator('[data-action="refresh-devices"]')
  await act(detect)
  // The background poll can increase discoveries without a user-initiated scan.
  await page.getByText(/^(Device list updated|设备列表已更新)$/).waitFor()
  await waitFor(async () => (await audit()).discoveries > scans && await detect.isEnabled(), 'new device scan')
  await confirm(targets[1], 'iOS 26', 'ios-detected')
  const before = (await audit()).details.length
  await act(panel.getByRole('button', { name: /^(Refresh|刷新)$/ }))
  await waitFor(async () => (await audit()).details.length > before, 'device detail reread')
  assert.equal((await audit()).details.at(-1), targets[1].key)
  await confirm(targets[1], 'iOS 26', 'ios-refreshed')
  await act(picker, 'selectOption', targets[0].key)
  await confirm(targets[0], 'Android 16', 'android-again')
  await inspection.drive({ page, disk, act, capture, audit, waitFor })
  await require('../../../test/fixtures/workspace-search.cjs')({ app, page, disk, act, capture, audit, waitFor })
}

async function mirrors(context) {
  const { page, act, capture, audit } = context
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
  const overview = page.locator('#panel-overview[aria-hidden="false"]')
  await act(overview.locator('#workspace-device'), 'selectOption', phone)
  await overview.getByRole('heading', { name: 'iPhone fixture', exact: true }).waitFor()
  await capture('overview-selected')
  await act(overview.getByRole('button', { name: /^(Start mirroring|开始投屏)$/ }))
  await act(page.locator('[data-navigation="devices"]'))
  await running(phone)
  assert.equal(await panel.locator('[data-session-row]').count(), 1)
  await capture('overview-started')
  await stop(phone)
  await capture('overview-stopped')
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
    if (layout === 'merged') await displayTest.drive(context, layout)
  }
  await stop(phone)
  await stop(pixel)
  assert.ok(await batch.isDisabled())
  assert.equal(await panel.locator('[data-layout]:disabled').count(), 2)
  assert.equal(await panel.locator('[data-session-row], [role="alert"]').count(), 0)
  await panel.locator('#mirror-sessions-heading').scrollIntoViewIfNeeded()
  const { commands } = await audit()
  assert.deepEqual(commands, [['start', pixel], ['stop', pixel], ['start', phone], ['stop', phone],
    ['start', pixel], ['start', phone],
    ['layout', 'merged'], ['layout', 'independent'], ['stop', phone], ['stop', pixel]])
  await capture('stopped')
}

async function verifyReadOnlyExample({ page, flow, button, field, act, audit, capture, phone, pixel }) {
  // A read-only retry must not send input to either device, or restart the successful one.
  const offset = (await audit()).commands.length
  const loadExample = async (text, wait) => {
    await act(button('example'))
    const dialog = page.getByRole('dialog')
    const load = dialog.locator('[data-action="flow-example-load"]')
    assert.ok(await load.isDisabled(), 'Replacing a script requires confirmation')
    await act(dialog.locator('[data-flow="example-text"]'), 'fill', text)
    const checkbox = dialog.locator('[data-flow="example-wait"]')
    if (await checkbox.isChecked() !== wait) await act(checkbox)
    await act(dialog.locator('[data-flow="example-replace"]'), 'check')
    await act(load)
    await dialog.waitFor({ state: 'detached' })
    assert.deepEqual(await flow.locator('[data-step]').evaluateAll(rows => rows.map(r => r.dataset.step)),
      wait ? ['wait', 'assert_text'] : ['assert_text'])
  }

  await loadExample('Ready', true)
  await act(button('run'))
  const report = field('report')
  await report.locator('[data-result="pass"]').nth(1).waitFor()
  await report.scrollIntoViewIfNeeded()
  await capture('example-passed')

  await loadExample('Android', false)
  await act(field('capture'), 'check')
  await act(button('run'))
  const failure = report.locator('[data-result="fail"]')
  const image = failure.getByRole('img', { name: '断言失败后获取的现场画面' })
  await image.waitFor()
  const original = await report.getByText(/^第 \d+ 次运行$/).innerText()
  assert.equal(await field('capture').isChecked(), false)
  await image.evaluate(img => img.decode())
  assert.deepEqual(await image.evaluate(img => [img.naturalWidth, img.naturalHeight]), [1080, 2400])
  assert.equal(await failure.locator('summary strong').getAttribute('title'), phone)
  assert.equal(await report.locator('[data-result="pass"] summary strong').getAttribute('title'), pixel)
  await image.scrollIntoViewIfNeeded()
  await capture('example-failure')

  await act(button('html'))
  const preview = page.getByRole('dialog').locator('[data-flow="preview"]')
  await preview.waitFor()
  assert.deepEqual(await preview.locator('section h3').evaluateAll(rows => rows.map(r => r.textContent.split(' · ')[0])),
    ['设备 1', '设备 2'])
  assert.doesNotMatch(await preview.innerText(), /Android|Pixel|iPhone|fixture|android:|ios:|0123456789abcdef|demo-binding/i)
  assert.equal(await preview.locator('img').count(), 0)
  await capture('example-preview')
  await page.keyboard.press('Escape')
  await preview.waitFor({ state: 'detached' })
  await waitFor(() => button('html').evaluate(el => el === document.activeElement), 'return to report export')

  const eligible = flow.locator('[data-retry-device]')
  assert.equal(await eligible.getAttribute('data-retry-device'), phone)
  assert.ok(await field('confirm-retry').isDisabled())
  await act(eligible, 'check')
  assert.ok(await button('retry').isDisabled())
  await act(field('confirm-retry'), 'check')
  const beforeRetry = (await audit()).commands.length
  await act(button('retry'))
  await report.getByText('重跑' + original + '的失败设备').waitFor()
  assert.equal(await report.locator('[data-result]').count(), 1)
  assert.equal(await failure.locator('summary strong').getAttribute('title'), phone)
  await failure.getByText('未满足断言条件', { exact: true }).waitFor()
  assert.equal(await failure.locator('img').count(), 0)
  const { commands } = await audit()
  assert.ok(!commands.slice(offset).some(([op]) => op.startsWith('input.') || op === 'apps.start'))
  for (const op of ['sessions.start', 'sessions.release']) {
    assert.deepEqual(commands.slice(beforeRetry).filter(([name]) => name === op).map(([, key]) => key), [phone])
  }
  await report.scrollIntoViewIfNeeded()
  await capture('example-retry')
}

async function workflows({ page, app, act, capture, disk, audit }) {
  const panel = page.locator('#panel-devices[aria-hidden="false"]')
  const flow = panel.locator('[data-automation]')
  const button = name => flow.locator('[data-action="flow-' + name + '"]')
  const field = name => flow.locator('[data-flow="' + name + '"]')
  const device = key => flow.locator('[data-flow-device="' + key + '"]')
  const [pixel, phone, locked] = targets.map(t => t.key)
  const action = async (name, value) => {
    await act(field('action'), 'selectOption', name)
    if (value) await act(field('value'), 'fill', value)
    await act(button('add'))
  }
  const fits = async () => assert.ok(await panel.locator('[data-mirror-workspace]').evaluate(el =>
    el.scrollWidth <= el.clientWidth + 1))
  const copy = await isolatedCopy(page, act)
  const checkReport = async (name, actions, failures = {}) => {
    const copied = await copy(button('report'))
    const report = field('report')
    await report.getByRole('status').filter({ hasText: /Copied report|已复制报告/ }).waitFor()
    assert.equal(await report.getByRole('alert').count(), 0)
    assert.ok(!/demo-binding|typed-demo|checkpoint|png|capturedAt/i.test(copied), 'Report contains input text')
    const { passed, total, succeeded, results } = JSON.parse(copied)
    assert.deepEqual(results.map(row => row.device), [pixel, phone])
    assert.equal(total, 2)
    assert.equal(succeeded, total - Object.keys(failures).length)
    assert.equal(passed, succeeded === total)
    const passedDevices = [], failedSteps = []
    for (const row of results) {
      const code = failures[row.device]
      assert.equal(row.passed, !code)
      assert.equal(row.skipped, 0)
      assert.ok(!row.cleanupFailed, 'Device session cleanup failed')
      // Each intentional failure must occur at the final step on that device.
      assert.deepEqual(row.steps.map(s => [s.index, s.action, s.ok, s.code]), actions.map((action, i) => {
        const error = i === actions.length - 1 ? code : undefined
        return [i + 1, action, !error, error]
      }))
      if (row.passed) passedDevices.push(row.device)
      else {
        const last = row.steps.at(-1)
        failedSteps.push({ device: row.device, index: last.index, action: last.action, code: last.code })
      }
    }
    await report.scrollIntoViewIfNeeded()
    await capture(name, { passedDevices, failedSteps })
  }
  // Drive both palettes explicitly so a Chinese or dark host also starts the recording in English/light.
  async function setAppearance(language, theme) {
    await act(page.locator('aside [data-action="settings"]'))
    const settings = page.locator('#panel-settings[aria-hidden="false"] [data-settings]')
    for (const [key, name, value] of [['language', /^(Language|语言)$/, language], ['theme', /^(Theme|主题)$/, theme]]) {
      const selector = settings.getByRole('combobox', { name })
      if (await selector.inputValue() !== value) await act(selector, 'selectOption', value)
      await waitFor(async () => (await disk('settings'))[key] === value && await selector.isEnabled(), key)
    }
    await page.locator('[data-workspace][data-theme="' + theme + '"]').waitFor()
    await act(page.locator('[data-navigation="devices"]'))
  }
  await setAppearance('en-US', 'light')
  await act(panel.locator('[data-device-row="' + pixel + '"] input'), 'check')
  await act(panel.locator('[data-action="automation"]'))
  await flow.waitFor()
  assert.equal(await device(locked).count(), 0)
  assert.equal(await device(pixel).isChecked(), true)
  assert.equal(await button('run').isDisabled(), true)
  await fits()
  await capture('automation-ready')
  await act(button('history'))
  const limit = field('history-limit')
  await limit.waitFor()
  assert.equal(await limit.inputValue(), '0')
  assert.deepEqual(await disk('phone-workflow-history'), {})
  await act(limit, 'selectOption', '20')
  await waitFor(async () => (await disk('phone-workflow-history')).history?.limit === 20, 'enable local summaries')
  await capture('history-enabled')
  await page.keyboard.press('Escape')
  await limit.waitFor({ state: 'detached' })
  await waitFor(() => button('history').evaluate(el => el === document.activeElement), 'history focus restored')
  const [mirror] = await Promise.all([
    app.waitForEvent('window', { timeout: 8000 }),
    act(button('record')),
  ])
  await button('finish').waitFor()
  await act(mirror.getByRole('button', { name: 'Continue' }))
  await act(mirror.getByRole('textbox'), 'fill', 'typed-demo')
  await flow.getByRole('status').filter({ hasText: /· 2 (steps|步)/ }).waitFor()
  await require('../../../test/fixtures/automation-electron/mirror-window.cjs')({ mirror, page, capture, app }, 'en-US')
  await page.bringToFront()
  await capture('recording')
  await act(button('finish'))
  await flow.locator('[data-step="type"]').waitFor()
  await Promise.all([mirror.waitForEvent('close', { timeout: 8000 }), act(mirror.getByRole('button', { name: 'Close' }))])
  const taps = require('../../../test/fixtures/automation-electron/taps.cjs')({
    page, app, flow, field, button, act, capture, audit, device, phone,
  })
  const tapPlatform = flow.locator('[data-step="tap"] [data-flow="step-platform"]')
  await act(tapPlatform, 'selectOption', 'android')
  await taps.edit()
  assert.equal(await tapPlatform.inputValue(), 'android')
  await capture('platform-tap')
  await act(tapPlatform, 'selectOption', '')
  await action('assert_text', 'Ready')
  await act(button('library'))
  await act(field('name'), 'fill', 'Smoke test')
  await act(button('save'))
  await field('saved').getByText('Smoke test', { exact: true }).waitFor()
  await flow.getByRole('status').filter({ hasText: /Saved on this computer|已保存到本机/ }).waitFor()
  const { scripts } = await disk('phone-workflows')
  assert.equal(scripts.length, 1)
  assert.equal(scripts[0].name, 'Smoke test')
  const script = scripts[0].script
  assert.equal(script.version, 1)
  assert.deepEqual(script.steps.map(s => s.action), ['tap','type','assert_text'])
  assert.deepEqual(script.steps[0], { action: 'tap', label: 'Continue', role: 'Button', delayMs: 25 })
  assert.equal(script.steps[1].variable, 'input1')
  assert.doesNotMatch(JSON.stringify(scripts), /typed-demo|demo-binding|android:|ios:/)
  await field('saved').scrollIntoViewIfNeeded()
  await capture('library-saved', {
    savedNames: scripts.map(item => item.name),
    actions: script.steps.map(step => step.action),
    variable: script.steps[1].variable,
  })
  await act(button('clear'))
  assert.equal(await flow.locator('[data-step]').count(), 0)
  await act(button('load'))
  await act(button('library'))
  await act(button('json'))
  assert.deepEqual(JSON.parse(await copy(button('copy'))), script)
  const copyStatus = flow.getByRole('status').filter({ hasText: /Script copied|已复制脚本/ })
  await copyStatus.waitFor()
  await copyStatus.scrollIntoViewIfNeeded()
  await capture('script-copied')
  await act(field('json'), 'fill', '{"version":2,"steps":[]}')
  await act(button('apply'))
  const invalid = flow.getByRole('alert').filter({ hasText: /Invalid script|脚本格式有误/ })
  await invalid.waitFor()
  assert.ok(await button('run').isDisabled())
  await invalid.scrollIntoViewIfNeeded()
  await capture('invalid-script')
  await act(field('json'), 'fill', JSON.stringify(script))
  await act(button('apply'))
  await act(device(phone), 'check')
  assert.ok(await button('record').isDisabled())
  assert.ok(await button('run').isDisabled())
  await act(field('parallelism'), 'selectOption', '2')
  const binding = flow.locator('[data-variable="input1"]')
  await act(binding, 'fill', 'demo-binding')
  await fits()
  await act(field('checkpoint'), 'selectOption', '3')
  await capture('script')
  await act(button('run'))
  await field('report').waitFor()
  assert.equal(await flow.locator('[data-result="pass"]').count(),2)
  assert.equal(await binding.inputValue(),'')
  const pixelResult = flow.locator('[data-result="pass"]').filter({ hasText: 'Pixel fixture' })
  await act(pixelResult.locator('summary'))
  await pixelResult.getByText(/^3 · (Assert text present|断言包含文字)$/).waitFor()
  await field('report').scrollIntoViewIfNeeded()
  await capture('passed')
  const review = require('../../../test/fixtures/automation-electron/checkpoint-review.cjs')
  const client = { page, app, act, button, audit, capture, copy }
  await review(client)
  assert.equal(await field('checkpoint').inputValue(), '0')
  await act(field('checkpoint'), 'selectOption', '1')
  await act(button('compare'))
  const checkpoint = page.getByRole('dialog')
  await checkpoint.locator('[data-result="captured"] img').nth(1).waitFor()
  assert.deepEqual(await checkpoint.locator('[data-comparison]').evaluateAll(rows => rows.map(r => r.dataset.comparison)), [pixel, phone])
  assert.equal(await checkpoint.getByRole('button', { name: /Retry|重试/ }).count(), 0)
  await capture('checkpoint')
  await page.keyboard.press('Escape')
  await field('checkpoint-result').waitFor({ state: 'detached' })
  assert.equal(await field('checkpoint').inputValue(), '1')
  assert.deepEqual((await audit()).commands.filter(([op]) => op === 'checkpoint').map(([, key]) => key).sort(), [pixel, phone].sort())
  const actions = ['tap', 'type', 'assert_text']
  await checkReport('report-copied', actions)
  await action('assert_text', 'Android')
  await act(field('checkpoint'), 'selectOption', '4')
  await act(binding, 'fill','demo-binding')
  await act(button('run'))
  await flow.locator('[data-result="fail"]').waitFor()
  assert.equal(await flow.locator('[data-result="pass"]').count(),1)
  assert.match(await flow.locator('[data-result="fail"]').innerText(), /iPhone fixture/)
  await flow.locator('[data-result="fail"]').getByText(/^(Assertion failed|未满足断言条件)$/).waitFor()
  await fits()
  await act(button('compare'))
  await checkpoint.locator('[data-result="failed"]').waitFor()
  await checkpoint.locator('[data-result="captured"] img').waitFor()
  await capture('checkpoint-failed')
  await page.keyboard.press('Escape')
  await field('checkpoint-result').waitFor({ state: 'detached' })
  await checkReport('partial-failure', [...actions, 'assert_text'], { [phone]: 'ASSERTION_FAILED' })
  await require('../../../test/fixtures/automation-electron/failure-analysis.cjs')({ page, app, act, capture, audit }, false)
  await act(button('clear'))
  await action('pause','10000')
  const strict = field('require-assertions')
  assert.equal(await strict.isChecked(), false)
  await act(strict, 'check')
  assert.ok(await button('run').isDisabled())
  const missing = field('project-missing')
  for (const device of ['Pixel fixture', 'iPhone fixture'])
    await missing.getByText(new RegExp(device + '.*needs a text or foreground app assertion')).waitFor()
  await missing.scrollIntoViewIfNeeded()
  await fits()
  await capture('strict-no-assertions')
  await act(strict, 'uncheck')
  await act(button('run'))
  await button('cancel').waitFor()
  await waitFor(async () => (await audit()).commands.filter(([op]) => op === 'sessions.wait').length === 6,
    'two active devices')
  await act(button('cancel'))
  await field('report').waitFor()
  assert.equal(await flow.locator('[data-result="fail"]').count(),2)
  assert.equal(await flow.locator('[data-result="fail"]').getByText(/^(Stopped|已停止)$/).count(), 2)
  const { commands } = await audit()
  for (const key of [pixel, phone]) {
    const ops = commands.filter(([, device]) => device === key).map(([op]) => op)
    assert.equal(ops.filter(op => op === 'sessions.release').length,3)
    assert.deepEqual(ops.filter(op => op.startsWith('input.')),['input.tap','input.text','input.tap','input.text'])
  }
  await checkReport('cancelled', ['pause'], { [pixel]: 'CANCELLED', [phone]: 'CANCELLED' })
  await act(button('library'))
  await act(button('delete'))
  await button('delete-confirm').waitFor()
  assert.equal((await disk('phone-workflows')).scripts.length, 1)
  await capture('library-confirm')
  await act(button('delete-confirm'))
  await waitFor(async () => (await disk('phone-workflows')).scripts.length === 0, 'deleted local copy')
  await field('saved').waitFor({ state: 'detached' })
  await field('name').scrollIntoViewIfNeeded()
  await capture('library-deleted', { savedNames: (await disk('phone-workflows')).scripts.map(item => item.name) })
  await setAppearance('zh-CN', 'dark')
  for (const target of [pixel, phone]) assert.equal(await device(target).isChecked(), true)
  await taps.replay(script)
  await act(button('json'))
  const example = await fs.readFile(path.join(root, 'docs/scrcpy-plus/automation/sp-check.json'), 'utf8')
  await act(field('json'), 'fill', example)
  await act(button('apply'))
  await flow.locator('[data-step="assert_not_text"]').waitFor()
  assert.equal(await flow.locator('[data-step]').count(), 3)
  assert.equal(await button('run').isEnabled(), true)
  await fits()
  const workspace = panel.locator('[data-mirror-workspace]')
  await workspace.evaluate(el => el.scrollTo({ top: 0, behavior: 'instant' }))
  const fitsScreen = await workspace.evaluate(el => {
    const run = el.querySelector('[data-action="flow-run"]')
    return run.getBoundingClientRect().bottom <= el.getBoundingClientRect().bottom
  })
  assert.ok(fitsScreen, 'Example must show the run button with the heading visible')
  await capture('automation-zh-dark')
  await verifyReadOnlyExample({ page, flow, button, field, act, audit, capture, phone, pixel })
  await act(button('history'))
  await field('history-summary').waitFor()
  const { history } = await disk('phone-workflow-history')
  const [first, retry] = history.entries.slice(-2)
  assert.equal(retry.retryOf, first.id)
  assert.equal(retry.version, first.version)
  assert.deepEqual([first.verified, first.failed, retry.failed], [1, 1, 1])
  assert.deepEqual(first.failures, [1])
  assert.ok(history.entries.some(row => row.cancelled === 2))
  assert.ok(history.entries.some(row => row.executed))
  assert.doesNotMatch(JSON.stringify(history), /android|pixel|ios:|0123456789abcdef|demo-binding|typed-demo|input1|Ready|png|image|lease/i)
  await act(field('history-version'), 'selectOption', retry.version)
  const historyRows = flow.locator('[data-history-entry]')
  assert.equal(await historyRows.count(), 2)
  assert.match(await field('history-summary').innerText(), /33\.3%/)
  await capture('history-version')
  await act(field('history-attempt'), 'selectOption', 'retry')
  assert.equal(await historyRows.count(), 1)
  assert.ok((await historyRows.innerText()).includes('重跑自 #' + first.id))
  const clear = flow.locator('[data-action="history-clear"]')
  await act(clear)
  const confirm = page.getByRole('alertdialog')
  await confirm.waitFor()
  await page.keyboard.press('Escape')
  await confirm.waitFor({ state: 'detached' })
  assert.deepEqual((await disk('phone-workflow-history')).history, history)
  await act(clear)
  await act(confirm.locator('[data-confirm-accept]'))
  await clear.waitFor({ state: 'detached' })
  assert.deepEqual((await disk('phone-workflow-history')).history, { limit: 20, entries: [] })
  await act(flow.locator('[data-action="history-close"]'))
  await act(field('step-platform'), 'selectOption', 'android')
  await act(button('library'))
  await act(field('name'), 'fill', 'Scoped')
  await act(button('save'))
  await field('saved').getByText('Scoped', { exact: true }).waitFor()
  const savedScope = (await disk('phone-workflows')).scripts.find(item => item.name === 'Scoped')
  assert.equal(savedScope.script.steps[0].platform, 'android')
  await act(button('clear'))
  await act(field('saved').filter({ hasText: 'Scoped' }).locator('[data-action="flow-load"]'))
  await act(button('library'))
  assert.equal(await field('step-platform').inputValue(), 'android')
  await act(strict, 'check')
  assert.ok(await button('run').isDisabled())
  await missing.getByText(/iPhone fixture.*缺少适用于该平台的文字或前台应用断言/).waitFor()
  assert.doesNotMatch(await missing.innerText(), /Pixel fixture/)
  await missing.scrollIntoViewIfNeeded()
  await fits()
  await capture('strict-missing-ios')
  await act(strict, 'uncheck')
  await act(field('checkpoint'), 'selectOption', '1')
  const offset = (await audit()).commands.length
  await act(button('run'))
  const excluded = field('report').locator('[data-result="skipped"]')
  await excluded.getByText('无适用步骤').waitFor()
  assert.match(await excluded.innerText(), /已跳过.*Android/)
  assert.equal(await excluded.locator('[data-action="flow-issue"]').count(), 0)
  assert.equal(await flow.locator('[data-retry-device]').count(), 0)
  const scopedCalls = (await audit()).commands.slice(offset)
  for (const op of ['sessions.start', 'checkpoint'])
    assert.deepEqual(scopedCalls.filter(([name]) => name === op).map(([, key]) => key), [pixel])
  await excluded.scrollIntoViewIfNeeded()
  await capture('platform-skipped')
  await review(client, true)
  await act(button('compare'))
  await checkpoint.locator('[data-result="platform"]').getByText(/不适用于当前平台/).waitFor()
  assert.equal(await checkpoint.locator('[data-result="platform"] img').count(), 0)
  await checkpoint.locator('[data-result="captured"] img').waitFor()
  await capture('platform-checkpoint')
  await page.keyboard.press('Escape')
  await field('checkpoint-result').waitFor({ state: 'detached' })
  await action('assert_text', 'Ready')
  await act(field('step-platform').nth(1), 'selectOption', 'ios')
  await act(strict, 'check')
  assert.equal(await missing.count(), 0)
  assert.ok(await button('run').isEnabled())
  await act(field('checkpoint'), 'selectOption', '1')
  await act(button('run'))
  await field('report').locator('[data-result="pass"]').nth(1).waitFor()
  const scoped = JSON.parse(await copy(button('report')))
  assert.deepEqual(scoped.results.map(row => row.steps.map(step => step.index)), [[1], [2]])
  assert.deepEqual(scoped.results.map(row => row.platformSkips.map(step => step.index)), [[2], [1]])
  await fits()
  await capture('platform-mixed')
  await act(button('baselines'))
  const frame = checkpoint.locator('[data-flow="baseline-frame"]')
  await act(frame, 'selectOption', '0')
  await checkpoint.locator('img[data-baseline="current"]').waitFor()
  await act(frame, 'selectOption', '1')
  await checkpoint.getByRole('status').filter({ hasText: /不适用于当前平台/ }).waitFor()
  assert.equal(await checkpoint.locator('img[data-baseline="current"], [data-action="baseline-save"], [data-action="baseline-replace"]').count(), 0)
  await capture('platform-baseline')
  await page.keyboard.press('Escape')
  await frame.waitFor({ state: 'detached' })
  await act(panel.locator('[data-action="automation"]'))
  await panel.locator('[data-action="start-selected"]').waitFor()
  await capture('back-to-devices')
}

async function verify(feature, only) {
  const workflowScenes = ['repair', 'coordinate-risk', 'multi-checkpoint', 'assertion-suggestions', 'run-timeline',
    'page-map', 'project-environments', 'environment-data', 'workflow-suites', 'workflow-links', 'environment-suite']
  if (only !== undefined) assert.ok(feature === 'workflows' && workflowScenes.includes(only))
  const profiles = require('../../../test/fixtures/device-profiles.cjs')
  const groups = require('../../../test/fixtures/mirror-groups.cjs')
  const recipes = { doctor: async () => {}, appearance, mcp, overview, home: home.drive, tools: tools.drive, quality: quality.drive,
    'product-zh': product.drive, 'product-en': product.drive, 'product-film': product.drive,
    mirrors, 'first-mirror': firstMirror.drive, profiles: profiles.drive, groups: groups.drive, assistant: assistant.drive,
    notifications: notifications.drive, startup: startup.drive, comparison: comparison.drive, 'merged-video': mergedVideo.drive, workflows }
  if (process.platform === 'win32') recipes['virtual-camera'] = virtualCamera.drive
  if (['win32', 'darwin'].includes(process.platform)) recipes['virtual-camera-mac'] = virtualCamera.drive
  assert.ok(Object.hasOwn(recipes, feature), 'Expected ' + Object.keys(recipes).join(' | '))
  const base = path.join(root, '.device-regression', 'evidence')
  await fs.mkdir(base, { recursive: true })
  const evidence = await fs.mkdtemp(path.join(base, feature + '-'))
  console.log('Evidence:', evidence)
  const report = { feature, scope: 'Local Electron build, simulated devices', instances: [], steps: [],
    exits: [], hdcPolls: 0, unexpectedHdcCommands: 0, cleaned: false, passed: false }
  const hdc = emptyHdc(report)
  try {
    const source = await fs.readFile(__filename, 'utf8')
    report.helperSha256 = createHash('sha256').update(source.replaceAll('\r\n', '\n')).digest('hex')
    report.build = await checkBuild()
    const scratch = await fs.mkdtemp(path.join(await fs.realpath(tmpdir()), 'scrcpy-plus-verify-'))
    try {
      console.log('Scratch:', scratch)
      const profile = path.join(scratch, 'profile')
      await fs.mkdir(profile, { mode: 0o700 })
      const { name, productName, version } = pkg
      await fs.writeFile(path.join(scratch, 'package.json'), JSON.stringify({ name, productName, version, main: 'boot.cjs' }))
      await fs.writeFile(path.join(scratch, 'boot.cjs'), 'require(' + JSON.stringify(__filename) + ')')
      if (product.has(feature)) await product.prepare(feature, profile, scratch)
      if (feature === 'notifications') {
        await require('esbuild').build({
          entryPoints: [path.join(root, 'src/main/lib/devices/phoneNotifications.ts')], outfile: path.join(scratch, 'inbox.cjs'),
          bundle: true, platform: 'node', format: 'cjs',
        })
      }
      if (isCamera(feature)) {
        await require('esbuild').build({
          entryPoints: [path.join(root, 'src/main/automation/virtualCamera.ts')], outfile: path.join(scratch, 'virtual-camera.cjs'),
          bundle: true, platform: 'node', format: 'cjs',
        })
      }
      if (feature === 'merged-video') {
        await require('esbuild').build({
          entryPoints: [path.join(root, 'src/main/automation/mergedVideo.ts')], outfile: path.join(scratch, 'merged-video.cjs'),
          bundle: true, platform: 'node', format: 'cjs',
        })
      }
      if (feature === 'comparison') {
        await require('esbuild').build({
          entryPoints: [path.join(root, 'src/main/automation/tapGroup.ts')], outfile: path.join(scratch, 'tap.cjs'),
          bundle: true, platform: 'node', format: 'cjs',
        })
      }
      if (feature === 'mirrors') {
        await require('esbuild').build({
          entryPoints: [path.join(root, 'src/main/window/displayAssignments.ts'), path.join(root, 'src/main/lib/JsonFileStore.ts')],
          outdir: scratch, entryNames: '[name]', outExtension: { '.js': '.cjs' },
          bundle: true, platform: 'node', format: 'cjs',
        })
      }
      if (feature === 'groups') {
        await require('esbuild').build({
          entryPoints: [path.join(root, 'src/main/window/restoreGroup.ts')], outfile: path.join(scratch, 'restore-group.cjs'),
          bundle: true, platform: 'node', format: 'cjs',
        })
      }
      if (feature === 'startup') {
        await require('esbuild').build({
          entryPoints: [path.join(root, 'src/main/window/mirrorStartup.ts'), path.join(root, 'src/main/lib/JsonFileStore.ts')],
          outdir: scratch, entryNames: '[name]', outExtension: { '.js': '.cjs' },
          bundle: true, platform: 'node', format: 'cjs',
        })
      }
      if (feature === 'workflows' || feature === 'quality') {
        const source = path.join(root, 'test/fixtures/automation-electron')
        await require('esbuild').build({
          entryPoints: [path.join(source, 'workflow.ts')], outfile: path.join(scratch, 'workflow.cjs'),
          bundle: true, platform: 'node', format: 'cjs', external: ['electron'],
        })
        await require('esbuild').build({
          entryPoints: [path.join(source, 'mirror.tsx')], outfile: path.join(scratch, 'mirror-view.js'),
          bundle: true, jsx: 'automatic', define: { 'process.env.NODE_ENV': '"production"' },
          plugins: [{ name: 'mirror-styles', setup(builder) {
            builder.onLoad({ filter: /\.scss$/ }, ({ path }) =>
              ({ contents: require('sass').compile(path).css, loader: 'local-css' }))
          } }],
        })
        for (const name of ['mirror.cjs', 'mirror.html'])
          await fs.copyFile(path.join(source, name), path.join(scratch, name))
      }
      hdc.server.listen(0, '127.0.0.1')
      await once(hdc.server, 'listening')
      const disk = name => readJSON(path.join(profile, 'data', name + '.json')).catch(error => {
        if (error.code === 'ENOENT') return {}
        throw error
      })
      const run = { feature, report, evidence, scratch, profile, disk, hdc }
      if (!only) await withWindow(run, 'devices', recipes[feature])
      if (feature === 'first-mirror') {
        const relaunch = { action: 'relaunch', panel: 'devices' }
        report.steps.push(relaunch)
        await withWindow(run, 'devices', firstMirror.restored, 'ready-first-mirror-relaunch')
        relaunch.completed = true
      }
      if (feature === 'mirrors') {
        const guidance = require('../../../test/fixtures/mirror-guidance.cjs')
        for (const scene of mirrorScenes) {
          const relaunch = { action: 'relaunch', panel: 'devices', scene }
          report.steps.push(relaunch)
          const drive = scene === 'restored' ? displayTest.restored : context => guidance(context, targets[1], scene)
          await withWindow({ ...run, scene }, 'devices', drive, 'ready-mirrors-' + scene)
          relaunch.completed = true
        }
      }
      if (feature === 'mcp') {
        const relaunch = { action: 'relaunch', panel: 'settings' }
        report.steps.push(relaunch)
        const drive = require('../../../test/fixtures/automation-electron/drafts.cjs')
        await withWindow(run, 'settings', drive, 'ready-drafts')
        relaunch.completed = true
        const explore = require('../../../test/fixtures/automation-electron/explore.cjs')
        await withWindow({ ...run, scene: 'explore' }, 'devices', explore, 'ready-explore')
      }
      if (feature === 'workflows') {
        for (const scene of only ? [only] : workflowScenes) {
          const relaunch = { action: 'relaunch', panel: 'devices', scene }
          report.steps.push(relaunch)
          const drive = require('../../../test/fixtures/automation-electron/' + scene + '.cjs')
          await withWindow({ ...run, scene }, 'devices', context =>
            drive({ ...context, isolatedCopy, targets: inventoryFor(feature, scene) }), 'ready-' + scene)
          relaunch.completed = true
        }
      }
      if (feature === 'startup') {
        for (const [scene, drive] of Object.entries(startup.relaunches)) {
          const relaunch = { action: 'relaunch', panel: 'devices', scene }
          report.steps.push(relaunch)
          await withWindow({ ...run, scene }, 'devices', drive, 'ready-startup-' + scene)
          relaunch.completed = true
        }
      }
      if (['profiles', 'groups', 'home', 'quality', 'assistant'].includes(feature)) {
        const panel = feature === 'profiles' || feature === 'groups' ? 'devices' : feature
        const relaunch = { action: 'relaunch', panel }
        report.steps.push(relaunch)
        const restore = { profiles, groups, home, quality, assistant }[feature].restored
        const next = ['quality', 'assistant'].includes(feature) ? { ...run, scene: 'restored' } : run
        await withWindow(next, panel, restore, 'ready-' + panel + '-relaunch')
        relaunch.completed = true
      }
      if (feature === 'appearance') {
        const relaunch = { action: 'relaunch', panel: 'settings' }
        report.steps.push(relaunch)
        await withWindow(run, 'settings', restored)
        relaunch.completed = true
      }
    } finally {
      try {
        await hdc.close()
      } finally {
        if (report.exits.some(exit => !exit.confirmed)) {
          report.retainedScratch = scratch
        } else {
          await fs.rm(scratch, { recursive: true, force: true, maxRetries: 5 })
          await assert.rejects(fs.stat(scratch), { code: 'ENOENT' })
        }
      }
      report.cleaned = !report.retainedScratch && !hdc.server.listening && report.exits.length > 0 &&
        report.exits.every(exit => exit.code === 0 && !exit.signal)
    }
    assert.ok(report.cleaned)
    const relaunches = only ? 0 : feature === 'workflows' ? workflowScenes.length : feature === 'startup' ? Object.keys(startup.relaunches).length :
      feature === 'mirrors' ? mirrorScenes.length :
      feature === 'mcp' ? 2 : Number(['appearance', 'profiles', 'groups', 'home', 'quality', 'assistant', 'first-mirror'].includes(feature))
    assert.equal(report.instances.length, 1 + relaunches)
    assert.deepEqual(report.exits.map(exit => exit.pid), report.instances.map(instance => instance.childPid))
    assert.ok(report.steps.every(step => !step.action || step.completed), 'Unfinished verification action')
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
  assert.ok(process.argv.length <= 4, 'Specify a scenario and optional workflow scene, or omit both to run all')
  if (process.argv[2]) return verify(process.argv[2], process.argv[3])
  for (const feature of ['doctor', 'appearance', 'mcp', 'assistant', 'notifications', 'overview', 'home', 'tools', 'mirrors', 'first-mirror', 'profiles', 'groups', 'startup', 'comparison', 'merged-video', 'workflows', 'quality']) await verify(feature)
}

if (process.versions.electron) boot()
else main().catch(error => { console.error(error); process.exitCode = 1 })
