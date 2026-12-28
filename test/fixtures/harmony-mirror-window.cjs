// SPDX-License-Identifier: MIT
// Renderer acceptance boundary. No application main process or device backends.
const { app, BrowserWindow, ipcMain, nativeImage } = require('electron')
const path = require('node:path')
app.setPath('userData', process.env.MIRROR_TEST_PROFILE)
app.on('window-all-closed', () => {})

const documents = new Map()
const load = require('../helpers/load-automation.cjs')
// Simulate the log workspace on the other side of the snapshot request.
const stream = { key: 'mirror-a', generation: 1 }
const workspace = {
  isDestroyed: () => false,
  mainFrame: {
    send(channel, request, key) {
      if (channel !== 'requestReportLogs') throw Error('Unexpected report message')
      const snapshot = stream.key !== key ? 'unavailable' : {
        stream: 'log-1',
        conditions: 'Info / Test',
        rows: [
          { time: 1000, text: 'before range' },
          { time: 2000, text: 'error\n  at frame-1\n  at frame-2' },
          { time: 3000, text: 'private fixture path' },
        ],
      }
      reply({ sender: workspace, senderFrame: workspace.mainFrame }, request, snapshot)
      if (typeof snapshot !== 'string') queueMicrotask(() => snapshot.rows.push({ time: 3000, text: 'fixture-late-log' }))
    },
  },
}
let reply
const reports = load('src/main/window/reportLogs.ts', {
  electron: { ipcMain: { handle(channel, fn) {
    if (channel === 'replyReportLogs') reply = (event, id, data) => fn(event, id, structuredClone(data))
    else ipcMain.handle(channel, fn)
  } } },
  'share/main/lib/window': { getWin: () => ({ webContents: workspace }) },
  '../lib/devices/android': { AndroidMirror: class {} },
  '../lib/devices/androidStreams': {},
  '../lib/hdc/hilog': { matchesHilog: (id, key, generation) => id === 'log-1' && key === stream.key && generation === stream.generation },
})
const { reportActions } = load('src/main/automation/reportActions.ts')
const { registerProblemReports } = load('src/main/window/problemReport.ts', {
  './reportLogs': reports,
  '../automation/reportActions': { reportActions },
  electron: {
    app, ipcMain,
    dialog: { showSaveDialog: async win => {
      const doc = documents.get(win.webContents.id)
      if (!doc.save) return { canceled: true }
      return { filePath: path.join(process.env.MIRROR_TEST_PROFILE, doc.key + '.html') }
    } },
  },
  'share/main/lib/window': { mirrorOwner: sender => documents.get(sender.id)?.win },
  'common/util': { t: key => key },
  './screencast': {
    isCaptureDocument: sender => documents.has(sender.id),
    reportSource: event => {
      const doc = documents.get(event.sender.id)
      return { connected: () => doc.generation > 0, target: { platform: 'harmony', key: doc.key,
        connectionGeneration: 1, model: doc.language === 'zh-CN' ? 'Beta' : 'Alpha' } }
    },
  },
  './nativeMirror': {}, '../lib/devices/ios': { IosMirror: class {} },
  '../lib/reportEnvironment': { harmonyEnvironment: async target => ({ model: target.model, os: 'HarmonyOS fixture', application: 'private.app' }) },
})
registerProblemReports()
const prefs = { alwaysOnTop: true, scale: 0.6 }
const quality = new Map()
const calls = []
let nextLease = 0
function handle(channel, fn) {
  ipcMain.handle(channel, (event, ...args) => {
    const doc = documents.get(event.sender.id)
    calls.push({ key: doc.key, channel, args })
    return fn?.(doc, ...args)
  })
}
handle('getTheme', doc => doc.language === 'en-US' ? 'light' : 'dark')
handle('getLanguage', doc => doc.language)
handle('isCustomTitlebar', () => false)
handle('getScreencastStore', (_, key) => prefs[key])
handle('mirrorFrame', doc => doc.win.webContents.send('mirrorFrameChanged', { windowId: doc.win.id, borderless: false }))
handle('mirrorOpacity', (doc, change) => {
  doc.win.webContents.send('mirrorOpacityChanged', { windowId: doc.win.id, percent: change?.percent ?? 100 })
})
handle('setScreencastStore', (_, key, value) => { prefs[key] = value })
handle('getScreencastTarget', doc => ({
  key: doc.key, name: doc.key, mirrorTitle: doc.key, documentGeneration: doc.win.webContents.id,
}))
handle('reportScreencastState')
handle('harmonyQuality', (doc, generation, scale) => {
  if (generation !== doc.win.webContents.id) throw Error('Unexpected document generation')
  if (scale === null) quality.delete(doc.key)
  else if (scale !== undefined) quality.set(doc.key, scale)
  return { scale: quality.get(doc.key) ?? prefs.scale, status: 'saved' }
})
handle('mirrorPin', (doc, id) => {
  if (id === doc.win.id) prefs.alwaysOnTop = !prefs.alwaysOnTop
  doc.win.webContents.send('mirrorPinChanged', { windowId: doc.win.id, pinned: prefs.alwaysOnTop })
})
handle('createCaptureSession', (doc, key) => {
  if (doc.key !== key) throw Error('Unexpected capture target')
  return doc.lease = 'lease-' + ++nextLease
})
handle('startCaptureScreen', (doc, lease, scale, generation) => {
  if (lease !== doc.lease) throw Error('Unexpected capture lease')
  doc.generation = generation
  doc.scale = scale
})
handle('getDisplaySize', () => ({ width: 960, height: 1600 }))
for (const channel of ['fitScreencast', 'stopCaptureScreen', 'automationFrameState',
  'touchDown', 'touchUp', 'touchMove', 'inputKey', 'screencastKey', 'screencastInput']) handle(channel)

global.mirrorFixture = {
  calls,
  async open(key, language) {
    const win = new BrowserWindow({ width: 440, height: 620, show: false, webPreferences: {
      preload: path.resolve('dist/preload/index.js'), sandbox: false, backgroundThrottling: false,
    } })
    const doc = { win, language, key }
    const id = win.webContents.id
    documents.set(id, doc)
    win.once('closed', () => documents.delete(id))
    await win.loadFile(path.resolve(process.env.MIRROR_TEST_HTML), { query: { page: 'screencast' } })
    return id
  },
  actions(first, second) {
    const a = documents.get(first).win.webContents
    const b = documents.get(second).win.webContents
    reportActions.harmonyKey(a, 1)?.()
    reportActions.touch(a, 'down', .25, .5)?.()
    reportActions.harmonyKey(b, 18)?.()
    reportActions.touch(a, 'up', .25, .5)?.()
    reportActions.harmonyKey(a, 2)?.()
    reportActions.harmonyInput(a, { type: 'text', text: 'fixture-private-passcode' })?.()
  },
  retireLogs() { stream.generation++ },
  retireReport(id) { reportActions.stop(documents.get(id).win.webContents) },
  enableSaving(id) { documents.get(id).save = true },
  generation(id) { return documents.get(id).generation ?? 0 },
  close(id) { documents.get(id).win.close() },
  frame(id, color, lease) {
    const doc = documents.get(id)
    const width = 120, height = 200
    const bitmap = Buffer.alloc(width * height * 4, Buffer.from(color))
    const jpeg = nativeImage.createFromBitmap(bitmap, { width, height }).toJPEG(95)
    doc.win.webContents.send('captureScreen', lease ?? doc.lease, doc.generation, jpeg)
  },
}
