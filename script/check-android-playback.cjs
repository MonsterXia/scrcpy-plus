// SPDX-License-Identifier: MIT
// node script/check-android-playback.cjs after build:renderer. Real preference
// IPC, store and React views. No discovery, device services or audio hardware.
if (process.type === 'renderer') {
  const { contextBridge, ipcRenderer } = require('electron')
  contextBridge.exposeInMainWorld('preferences', (...args) => ipcRenderer.invoke('androidPlaybackPreferences', ...args))
} else if (process.type === 'browser') {
  const { app } = require('electron')
  app.whenReady().then(boot).catch(error => { console.error(error); app.exit(1) })
} else {
  verify().catch(error => { console.error(error); process.exitCode = 1 })
}

function boot() {
  const { app, BrowserWindow } = require('electron')
  const path = require('node:path')
  const load = require('../test/helpers/load-automation.cjs')
  const profile = process.env.SCRCPY_PLUS_PROFILE
  require('node:assert/strict').equal(path.resolve(app.getPath('userData')), path.resolve(profile))
  const devices = new Map()
  const { initAndroidPlaybackPreferences } = load('src/main/window/androidPlaybackPreferences.ts', {
    electron: require('electron'),
    'share/main/lib/util': { getUserDataPath: suffix => path.join(profile, suffix) },
    './nativeMirror': { nativeMirrors: { reportSource: ({ sender }) => ({
      target: devices.get(BrowserWindow.fromWebContents(sender)), connected: () => true,
    }) } },
  })
  initAndroidPlaybackPreferences(key => [...devices.values()].find(device => device.key === key))
  globalThis.openMirror = serial => {
    const win = new BrowserWindow({ width: 380, height: 700, show: false,
      webPreferences: { preload: __filename, backgroundThrottling: false } })
    devices.set(win, { name: 'Pixel fixture', key: 'android:' + serial, platform: 'android', state: 'ready',
      transport: 'usb', connectionId: serial, androidAttachment: devices.size + 1 })
    void win.loadURL('about:blank')
  }
  setTimeout(() => app.exit(124), 45000).unref()
  globalThis.openMirror('first')
}

function fixture({ locale, serial }) {
  const listeners = new Map()
  const session = { id: serial, state: 'running', target: {
    key: 'android:' + serial, name: 'Pixel fixture', platform: 'android', transport: 'usb',
  } }
  const audit = window.audit = { audio: [], forbidden: [], played: 0, closed: 0 }
  Object.defineProperty(navigator, 'clipboard', { value: undefined })
  window.AudioContext = class {
    state = 'running'
    currentTime = 1
    createGain() { return { gain: audit.gain = { value: 1 }, connect() {}, disconnect() {} } }
    createBuffer() { return { duration: 1 / 48000, getChannelData: () => new Float32Array(1) } }
    createBufferSource() { return { connect() {}, disconnect() {}, stop() {}, start() { audit.played++ } } }
    async resume() {}
    async close() { audit.closed++ }
  }
  window.preload = { setTitle() {} }
  window.main = {
    getLanguage: async () => locale,
    on: (key, fn) => { listeners.set(key, fn); return () => listeners.delete(key) },
    nativeMirrorInfo: async () => session,
    nativeMirrorOpen: async () => {},
    nativeMirrorFit: async () => {},
    mirrorPin: async () => ({ windowId: 1, pinned: false }),
    mirrorFrame: async () => listeners.get('mirrorFrameChanged')({ windowId: 1, borderless: false }),
    mirrorOpacity: async change => listeners.get('mirrorOpacityChanged')({ windowId: 1, percent: change?.percent ?? 100 }),
    automationFrameState: async () => {},
    automationFrameResult: async () => {},
    nativeMirrorInput: async () => audit.forbidden.push('device input'),
    androidRecording: async () => audit.forbidden.push('recording'),
    setReportRecording: async () => audit.forbidden.push('report recording'),
    androidAudioAck: async () => {},
    androidAudio: async enabled => {
      audit.audio.push(enabled)
      listeners.get('androidAudioState')(enabled ? 'playing' : 'off')
    },
    androidPlaybackPreferences: async (...args) => audit.saved = await window.preferences(...args),
  }
  window.disconnect = () => listeners.get('nativeMirrorState')({ ...session, state: 'disconnected' })
  window.sample = () => listeners.get('androidAudioData')(Uint8Array.of(0, 64, 0, 128), 1)
}

async function verify() {
  const assert = require('node:assert/strict')
  const fs = require('node:fs/promises')
  const path = require('node:path')
  const { pathToFileURL } = require('node:url')
  const { _electron } = require('playwright-core')
  const { desktopProbeOptions } = require('./lib/desktop-probe-profile.cjs')
  const { closeOwnedApplication } = await import('./lib/live-probe-lifecycle.mjs')
  const profile = await fs.mkdtemp(path.join(await fs.realpath(require('node:os').tmpdir()), 'android-audio-'))
  const env = { ...process.env }
  delete env.ELECTRON_RUN_AS_NODE
  let cleanup = true
  try {
    for (const [phase, locale] of ['en-US', 'zh-CN', 'en-US'].entries()) {
      const labels = require('../src/common/langs/' + locale + '.json')
      const app = await _electron.launch(desktopProbeOptions(profile, {
        executablePath: require('electron'), args: [__filename], env, timeout: 15000,
      }))
      cleanup = false
      const child = app.process()
      async function start(page, serial) {
        page.setDefaultTimeout(5000)
        await page.addInitScript(fixture, { locale, serial })
        await page.goto(pathToFileURL(path.resolve('dist/renderer/index.html')).href + '?page=native-mirror')
        await page.locator('[aria-controls="android-mirror-tools"]').click()
        const button = key => page.getByRole('button', { name: labels[key], exact: true })
        const slider = page.getByRole('slider', { name: labels.androidSoundVolume, exact: true })
        await button('androidSoundEnable').waitFor()
        assert.deepEqual(await page.evaluate(() => audit.audio), [])
        await button('androidSoundEnable').click()
        await slider.waitFor()
        return {
          volume: value => slider.fill(String(value)),
          stepDown: () => slider.press('ArrowLeft'),
          click: key => button(key).click(),
          async check(volume, muted) {
            await button(muted ? 'androidSoundUnmute' : 'androidSoundMute').waitFor()
            await page.waitForFunction(([v, m]) => audit.saved?.volume === v && audit.saved.muted === m, [volume, muted])
            assert.equal(await slider.inputValue(), String(volume))
            assert.equal(await page.locator('[data-mirror-opacity]').inputValue(), '100')
            const sample = await page.evaluate(() => {
              const before = audit.played
              window.sample()
              return [audit.gain.value, audit.played - before]
            })
            assert.deepEqual(sample, [volume / 100, muted ? 0 : 1])
          },
          async disconnect() {
            await page.evaluate(() => window.disconnect())
            await page.waitForFunction(() => audit.closed === 1)
            const audit = await page.evaluate(() => window.audit)
            assert.deepEqual(audit.audio, [true, false])
            assert.deepEqual(audit.forbidden, [])
            assert.deepEqual(await page.pageErrors(), [])
          },
        }
      }
      try {
        const a = await start(await app.firstWindow(), 'first')
        const [second] = await Promise.all([
          app.waitForEvent('window', { timeout: 8000 }), app.evaluate(() => globalThis.openMirror('second')),
        ])
        const b = await start(second, 'second')
        await a.check(phase === 1 ? 25 : 100, phase === 1)
        await b.check(phase === 0 ? 100 : 80, false)
        if (phase === 0) {
          await a.volume(26)
          await a.check(26, false)
          await a.stepDown()
          await a.check(25, false)
          await a.click('androidSoundMute')
          await b.volume(80)
          await a.check(25, true)
        } else if (phase === 1) {
          await a.click('androidSoundUnmute')
          await a.check(25, false)
          await a.click('androidSoundMute')
          await a.check(25, true)
          await a.click('androidSoundReset')
          await a.check(100, false)
        }
        await a.disconnect()
        await b.check(80, false)
        await b.disconnect()
      } finally {
        await closeOwnedApplication(app)
        cleanup = true
        assert.equal(child.exitCode, 0)
      }
      const saved = JSON.parse(await fs.readFile(path.join(profile, 'data/android-playback.json'), 'utf8'))
      assert.deepEqual(saved['android/android:first'], phase === 0 ? { volume: 25, muted: true } : null)
      assert.deepEqual(saved['android/android:second'], { volume: 80, muted: false })
      console.log('PASS', locale, ['set', 'restore and reset one', 'verify reset'][phase])
    }
  } finally {
    if (cleanup) await fs.rm(profile, { recursive: true, force: true, maxRetries: 8 })
    else console.error('Unconfirmed exit, retained profile', profile)
  }
}
