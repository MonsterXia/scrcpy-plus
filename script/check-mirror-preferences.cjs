// SPDX-License-Identifier: MIT
// node script/check-mirror-preferences.cjs after build:renderer. Real renderer,
// preference store and WebContentsViews. Simulated USB sessions and capture IPC.
if (process.type === 'renderer') {
  const { contextBridge, ipcRenderer } = require('electron')
  contextBridge.exposeInMainWorld('preference', (...args) => ipcRenderer.invoke('fixturePreference', ...args))
  ipcRenderer.on('mergedMirrorLabel', (_, heading) => {
    const root = document.documentElement
    root.toggleAttribute('data-mirror-label', !!heading)
    root.style.setProperty('--mirror-header-height', '44px')
    root.style.setProperty('--mirror-tool-inset', '0px')
  })
} else if (process.type === 'browser') {
  const { app } = require('electron')
  app.whenReady().then(boot).catch(error => { console.error(error); app.exit(1) })
} else {
  verify().catch(error => { console.error(error); process.exitCode = 1 })
}

function boot() {
  const { app, BaseWindow, WebContentsView, ipcMain } = require('electron')
  const path = require('node:path')
  const assert = require('node:assert/strict')
  const profile = process.env.SCRCPY_PLUS_PROFILE
  assert.equal(path.resolve(app.getPath('userData')), path.resolve(profile))
  const load = require('../test/helpers/load-automation.cjs')
  const prefs = load('src/main/window/mirrorPreferences.ts', {
    'share/main/lib/util': { getUserDataPath: suffix => path.join(profile, suffix) },
  })
  const devices = new Map()
  prefs.initMirrorPreferences(key => [...devices.values()].find(device => device.key === key))
  ipcMain.handle('fixturePreference', ({ sender }, value, generation) => {
    const target = devices.get(sender)
    if (target.platform === 'harmony') assert.equal(generation, target.documentGeneration)
    if (value !== undefined) assert.equal(prefs.writeMirrorPreference(target, value), 'saved')
    const current = prefs.readMirrorPreference(target) ?? { android: 'default', ios: 'video', harmony: 1 }[target.platform]
    if (target.platform === 'harmony') return { scale: current, status: 'saved' }
    const mode = target.platform === 'android' ? { quality: { requested: current, working: current } } : { videoMode: current }
    return { id: target.key, state: 'running', target, preferenceStatus: 'saved', ...mode }
  })

  const views = [], hosts = []
  globalThis.openView = () => {
    const host = new BaseWindow({ width: 380, height: 660, show: false, useContentSize: true })
    const view = new WebContentsView({ webPreferences: { preload: __filename, backgroundThrottling: false } })
    hosts.push(host)
    views.push(view)
    host.contentView.addChildView(view)
    view.setBounds({ x: 0, y: 0, width: 380, height: 660 })
    void view.webContents.loadURL('about:blank')
  }
  globalThis.connect = ({ platform, generation }) => views.map(({ webContents }, index) => {
    const connectionId = 'abcdef0' + index
    const key = platform === 'harmony' ? connectionId : platform + ':' + connectionId
    const target = { key, platform, connectionId, transport: 'usb', state: 'ready', name: 'Phone fixture',
      mirrorTitle: 'Phone fixture', documentGeneration: generation,
      ...(platform === 'android' ? { androidAttachment: generation } : { connectionGeneration: generation }) }
    devices.set(webContents, target)
    return target
  })
  globalThis.layout = merged => {
    const [first, second] = hosts
    const [from, to] = merged ? [second, first] : [first, second]
    from.contentView.removeChildView(views[1])
    first.setContentSize(merged ? 760 : 380, 660)
    to.contentView.addChildView(views[1])
    views[1].setBounds({ x: merged ? 380 : 0, y: 0, width: 380, height: 660 })
    assert.equal(first.contentView.children.length, merged ? 2 : 1)
    for (const view of views) view.webContents.send('mergedMirrorLabel', merged ? 'Phone fixture' : null)
  }
  app.on('before-quit', () => views.forEach(view => view.webContents.close()))
  setTimeout(() => app.exit(124), 45000).unref()
  globalThis.openView()
}

function fixture(locale) {
  const listeners = new Map()
  const target = JSON.parse(new URLSearchParams(location.search).get('target'))
  const writes = window.writes = []
  const update = async value => {
    const session = await window.preference(value)
    listeners.get('nativeMirrorState')(session)
    writes.push(value)
  }
  Object.defineProperty(navigator, 'clipboard', { value: undefined })
  window.preload = { setTitle() {} }
  window.main = {
    on: (key, fn) => { listeners.set(key, fn); return () => listeners.delete(key) },
    getLanguage: async () => locale,
    mirrorPin: async () => ({ windowId: 1, pinned: false }),
    mirrorFrame: async () => listeners.get('mirrorFrameChanged')({ windowId: 1, borderless: false }),
    mirrorOpacity: async () => listeners.get('mirrorOpacityChanged')({ windowId: 1, percent: 100 }),
    automationFrameState: async () => {},
    nativeMirrorInfo: () => window.preference(),
    nativeMirrorOpen: async () => {},
    nativeMirrorFit: async () => {},
    androidQuality: update,
    nativeMirrorVideo: enabled => update(enabled ? 'video' : 'screenshot'),
    resetMirrorPreference: () => update(null),
    getScreencastTarget: async () => target,
    harmonyQuality: async (generation, scale) => {
      const result = await window.preference(scale, generation)
      if (scale !== undefined) writes.push(scale)
      return result
    },
    reportScreencastState: async () => {},
    createCaptureSession: async () => target.key,
    startCaptureScreen: async (id, scale, generation) => {
      const frame = document.createElement('canvas')
      frame.width = 64 * scale
      frame.height = 128 * scale
      const bytes = atob(frame.toDataURL('image/jpeg').split(',')[1])
      listeners.get('captureScreen')(id, generation, Uint8Array.from(bytes, char => char.charCodeAt(0)))
    },
    getDisplaySize: async () => ({ width: 64, height: 128 }),
    stopCaptureScreen: async () => {},
    fitScreencast: async () => {},
  }
}

async function exercise(app, phase, locale) {
  const assert = require('node:assert/strict')
  const { pathToFileURL } = require('node:url')
  const labels = require('../src/common/langs/' + locale + '.json')
  const first = await app.firstWindow({ timeout: 8000 })
  const [second] = await Promise.all([app.waitForEvent('window', { timeout: 8000 }), app.evaluate(() => globalThis.openView())])
  const pages = [first, second]
  for (const page of pages) {
    page.setDefaultTimeout(5000)
    await page.addInitScript(fixture, locale)
  }
  for (const [platform, label, initial, left, right] of [
    ['android', 'androidQuality', 'default', 'smooth', 'detail'],
    ['ios', 'plusIosMirrorMode', 'video', 'screenshot', 'screenshot'],
    ['harmony', 'scale', 1, 0.5, 0.5],
  ]) {
    const targets = await app.evaluate((_, args) => globalThis.connect(args), { platform, generation: phase + 1 })
    const tiles = await Promise.all(pages.map(async (page, index) => {
      const url = pathToFileURL(require('node:path').resolve('dist/renderer/index.html'))
      url.searchParams.set('page', platform === 'harmony' ? 'screencast' : 'native-mirror')
      url.searchParams.set('target', JSON.stringify(targets[index]))
      await page.goto(url.href)
      const button = key => page.getByRole('button', { name: labels[key], exact: true })
      const select = page.getByRole('combobox', { name: labels[label], exact: true })
      const reset = page.locator('[data-reset-mirror-preference]').and(button(platform === 'ios' ? 'mirrorModeReset' : 'mirrorPreferenceReset'))
      const tools = page.locator('button[aria-controls$="-tools"]')
      async function open() {
        if (await tools.getAttribute('aria-expanded') === 'false') await tools.press('Enter')
        await select.waitFor()
        await select.focus()
      }
      return {
        async check(value, writes = []) {
          await open()
          await page.waitForFunction(([value, count, harmony]) =>
            window.writes.length >= count && document.querySelector('select:enabled')?.value === String(value) &&
            (!harmony || document.querySelector('canvas')?.width === 64 * value), [value, writes.length, platform === 'harmony'])
          assert.equal(await select.inputValue(), String(value))
          await reset.waitFor()
          assert.ok(await reset.evaluate(button => {
            const { top, bottom, left, right } = button.getBoundingClientRect()
            return top >= 0 && bottom <= innerHeight && left >= 0 && right <= innerWidth &&
              button.scrollWidth <= button.clientWidth && button.scrollHeight <= button.clientHeight
          }), platform + ' ' + locale + ' reset must fit in its tile')
          assert.deepEqual(await page.evaluate(() => window.writes), writes)
          assert.deepEqual(await page.pageErrors(), [])
        },
        async choose(value) {
          await open()
          if (value === null) await reset.click()
          else {
            await select.selectOption(String(value))
            if (platform === 'android') await button('androidQualityApply').click()
          }
        },
      }
    }))
    const [a, b] = tiles
    await a.check(phase === 1 ? left : initial)
    await b.check(phase === 0 ? initial : right)
    if (phase === 0) {
      await a.choose(left)
      await a.check(left, [left])
      await b.check(initial)
    }
    await app.evaluate(() => globalThis.layout(true))
    await Promise.all(pages.map(page => page.locator('html[data-mirror-label] button[aria-controls$="-tools"]').waitFor()))
    if (phase === 0) await b.choose(right)
    if (phase === 1) await a.choose(null)
    await a.check(phase === 0 ? left : initial, phase === 0 ? [left] : phase === 1 ? [null] : [])
    await b.check(right, phase === 0 ? [right] : [])
    await app.evaluate(() => globalThis.layout(false))
    console.log('PASS', locale, platform, 'independent + merged', ['set', 'restore and reset one', 'verify reset'][phase])
  }
}

async function verify() {
  const assert = require('node:assert/strict')
  const fs = require('node:fs/promises')
  const path = require('node:path')
  const { _electron } = require('playwright-core')
  const { desktopProbeOptions } = require('./lib/desktop-probe-profile.cjs')
  const { closeOwnedApplication } = await import('./lib/live-probe-lifecycle.mjs')
  const profile = await fs.mkdtemp(path.join(await fs.realpath(require('node:os').tmpdir()), 'mirror-preferences-'))
  const env = { ...process.env }
  delete env.ELECTRON_RUN_AS_NODE
  let cleanup = true
  try {
    for (const [phase, locale] of ['en-US', 'zh-CN', 'en-US'].entries()) {
      cleanup = false
      const app = await _electron.launch(desktopProbeOptions(profile, {
        executablePath: require('electron'), args: [__filename], env, timeout: 15000,
      }))
      const child = app.process()
      try { await exercise(app, phase, locale) }
      finally {
        await closeOwnedApplication(app)
        cleanup = true
        assert.equal(child.exitCode, 0)
      }
      const saved = JSON.parse(await fs.readFile(path.join(profile, 'data/mirror-preferences.json'), 'utf8'))
      assert.deepEqual(saved, {
        'android/android:abcdef00': phase === 0 ? 'smooth' : null, 'android/android:abcdef01': 'detail',
        'ios/ios:abcdef00': phase === 0 ? 'screenshot' : null, 'ios/ios:abcdef01': 'screenshot',
        'harmony/abcdef00': phase === 0 ? 0.5 : null, 'harmony/abcdef01': 0.5,
      })
    }
  } finally {
    if (cleanup) await fs.rm(profile, { recursive: true, force: true, maxRetries: 8 })
    else console.error('Unconfirmed exit, retained profile', profile)
  }
}
