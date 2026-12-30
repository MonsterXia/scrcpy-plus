// SPDX-License-Identifier: MIT
// Only synthetic device frames and input sinks. No discovery, transport or desktop service.
const assert = require('node:assert/strict')
const path = require('node:path')
const electron = require('electron')
const { BrowserWindow, WebContentsView, nativeImage, ipcMain } = electron
const load = require('../../helpers/load-automation.cjs')

module.exports = function devices(report, register = ipcMain.handle.bind(ipcMain)) {
  const { createMirrorTarget } = load('src/main/window/mirrorTitle.ts')
  const fit = load('src/main/window/screencastBounds.ts', { electron })
  const tiles = []
  const owners = new Map()
  report.controlChanges = []
  function add(platform, name, rgb, source) {
    const connectionId = source?.connectionId ?? 'fixture-' + (tiles.length + 1)
    const key = source?.key ?? platform + ':' + connectionId
    const target = createMirrorTarget({
      key, platform, name, model: name, connectionId, state: 'ready', transport: 'usb', documentGeneration: 1,
    }, tiles.map(tile => tile.target.mirrorTitle))
    const window = new BrowserWindow({ show: false, width: 360, height: 640, useContentSize: true })
    const view = window.mirrorView = new WebContentsView({ webPreferences: {
      preload: path.resolve('dist/preload/index.js'), contextIsolation: true, nodeIntegration: false,
      sandbox: false, backgroundThrottling: false,
    } })
    window.contentView.addChildView(view)
    view.setBounds({ x: 0, y: 0, width: 360, height: 640 })
    const doc = view.webContents
    const tile = { window, view, doc, target, platform, deviceKey: key, heading: target.mirrorHeading,
      claimGui: () => report.controlChanges.push([key, 'claimGui']),
      rgb, read: js => doc.executeJavaScript(js), sequence: 0 }
    doc.on('preload-error', (_, file, error) => report.errors.push(error.message))
    doc.on('render-process-gone', (_, details) => report.errors.push(details.reason))
    doc.on('console-message', details => {
      if (details.level === 'error') report.errors.push(details.message)
    })
    tiles.push(tile)
    owners.set(doc, tile)
    return tile
  }
  function present(tile, landscape = false, { size, rotation, marker } = {}) {
    const [width, height] = size ?? (landscape ? [320, 180] : [180, 320])
    const [r, g, b] = tile.rgb
    const pixels = Buffer.alloc(width * height * 4, Buffer.from([b, g, r, 255]))
    if (marker) {
      const [red, green, blue] = marker
      const fill = Buffer.from([blue, green, red, 255])
      for (let y = 72; y < 112; y++) pixels.fill(fill, (y * width + 112) * 4, (y * width + 160) * 4)
    }
    const frame = tile.sample ?? nativeImage.createFromBitmap(pixels, { width, height })
    if (tile.platform === 'harmony')
      tile.doc.send('captureScreen', tile.deviceKey, tile.generation, frame.toJPEG(95))
    else tile.doc.send('nativeMirrorFrame', {
      sessionId: tile.deviceKey, format: 'png', timestamp: 1, rotation: rotation ?? (landscape ? 90 : 0),
      geometryEpoch: ++tile.sequence, sequence: tile.sequence, data: frame.toPNG(),
    })
  }
  function handle(channel, receive) {
    register(channel, (event, ...args) => {
      const tile = owners.get(event.sender)
      assert.ok(tile && event.senderFrame === event.sender.mainFrame, channel)
      return receive(tile, ...args)
    })
  }
  handle('getLanguage', () => report.locale)
  handle('getTheme', () => report.theme)
  handle('isCustomTitlebar', () => false)
  for (const channel of ['chooseTapPrimary', 'stopMergedVideo'])
    handle(channel, tile => report.controlChanges.push([tile.deviceKey, channel]))
  for (const [channel, state] of [['mirrorPin', { pinned: false }], ['mirrorFrame', { borderless: false }],
    ['mirrorOpacity', { percent: 100 }]]) {
    handle(channel, ({ window, doc }) => doc.send(channel + 'Changed', { windowId: (window.mirrorHost ?? window).id, ...state }))
  }
  handle('nativeMirrorInfo', tile => ({ id: tile.deviceKey, target: tile.target, state: 'running' }))
  handle('nativeMirrorOpen', tile => present(tile))
  handle('nativeMirrorFit', (tile, ...args) => fit.fitNativeMirror(tile.window, ...args))
  handle('getScreencastTarget', tile => tile.target)
  handle('harmonyQuality', () => ({ scale: 1, status: 'temporary' }))
  handle('createCaptureSession', (tile, key) => {
    assert.equal(key, tile.deviceKey)
    return key
  })
  handle('startCaptureScreen', (tile, key, scale, generation) => {
    assert.equal(key, tile.deviceKey)
    tile.generation = generation
    present(tile)
  })
  // A second Harmony frame can automatically probe for H.264. The synthetic
  // capture stays on JPEG without opening a native video session.
  handle('retryCaptureVideo', (tile, key, generation) => {
    assert.equal(key, tile.deviceKey)
    assert.equal(generation, tile.generation)
    return false
  })
  handle('finishCaptureVideo', (tile, key, generation, promotion, commit) => {
    assert.equal(key, tile.deviceKey)
    assert.equal(generation, tile.generation)
    assert.equal(commit, false)
  })
  handle('getDisplaySize', tile => tile.sample?.getSize() ?? { width: 180, height: 320 })
  handle('fitScreencast', (tile, ...args) => fit.fitScreencast(tile.window, ...args))
  for (const channel of ['nativeMirrorAck', 'automationFrameState', 'reportScreencastState', 'stopCaptureScreen'])
    handle(channel, () => {})
  handle('nativeMirrorInput', (tile, input) => {
    report.inputs.push(input.type === 'key' ? [tile.deviceKey, input.type, input.keyCode]
      : input.type === 'scroll' ? [tile.deviceKey, input.type, input.dy, input.x, input.y]
      : [tile.deviceKey, input.type, input.action, input.x, input.y])
  })
  for (const channel of ['touchDown', 'touchMove', 'touchUp', 'screencastInput', 'screencastKey', 'inputKey']) {
    handle(channel, (tile, key, x, y) => {
      report.inputs.push([tile.deviceKey, channel, key, x, y])
    })
  }
  return { add, tiles, present, owners }
}
