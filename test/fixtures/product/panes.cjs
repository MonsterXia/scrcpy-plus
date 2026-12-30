// SPDX-License-Identifier: MIT
// Use the actual renderer, preload, pane layout and window-only capture. Only
// the phone frames and device-side handlers come from the synthetic fixture.
const assert = require('node:assert/strict')
const path = require('node:path')
const { setTimeout: delay } = require('node:timers/promises')
const load = require('../../helpers/load-automation.cjs')

module.exports = function panes(devices, samples, { language, theme }) {
  const electron = require('electron')
  const { BrowserWindow, nativeImage } = electron
  const handlers = new Map()
  const routed = new Set()
  const report = { locale: language, theme, errors: [], inputs: [] }
  const { owners, tiles, add } = require('../merged-panes/devices.cjs')(report,
    (channel, handler) => handlers.set(channel, handler))
  const api = load('src/main/window/mergedMirrors.ts', {
    electron,
    'share/main/lib/window': {
      create({ width, height, minWidth, minHeight, acceptFirstMouse }) {
        const win = new BrowserWindow({ show: false, width, height, minWidth, minHeight, acceptFirstMouse })
        win.setMenu(null)
        return win
      },
    },
  })
  handlers.set('mergedPane', api.requestMergedPane)
  const { captureMergedWindow } = load('src/main/automation/mergedCapture.ts', { electron })
  async function open() {
    assert.equal(tiles.length, 0)
    // Some device handlers normally register lazily on the first real
    // connection. The fixture never constructs those backends.
    for (const channel of handlers.keys()) {
      if (!routed.has(channel)) electron.ipcMain.handle(channel, () => { throw Error('Unexpected sender') })
    }
    for (const device of devices) {
      const tile = add(device.platform, device.name, [0, 0, 0], device)
      assert.equal(device.key, tile.deviceKey)
      tile.sample = nativeImage.createFromBuffer(samples.get(tile.deviceKey).png)
      assert.deepEqual(tile.sample.getSize(), { width: 1080, height: 2400 })
    }
    await Promise.all(tiles.map(tile => tile.doc.loadFile(path.resolve('dist/renderer/index.html'), {
      query: { page: tile.platform === 'harmony' ? 'screencast' : 'native-mirror' },
    })))
    api.showMergedMirrors(() => tiles)
    const host = api.getMergedMirrorWindow()
    host.setContentSize(1160, 832)
    host.center()
    const deadline = Date.now() + 6000
    for (const tile of tiles) {
      while (!await tile.read('document.querySelector("canvas")?.width === 1080')) {
        assert.deepEqual(report.errors, [])
        assert.ok(Date.now() < deadline, 'No sample frame for ' + tile.platform)
        await delay(25)
      }
    }
    // The compositor needs a separate paint after the three documents are attached.
    await Promise.all(tiles.map(tile => tile.read('new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))')))
    await delay(250)
  }
  globalThis.productCapture = async () => {
    const host = api.getMergedMirrorWindow()
    assert.ok(host && host.isVisible())
    assert.deepEqual(report.errors, [])
    assert.deepEqual(report.inputs, [])
    const result = await captureMergedWindow(() => api.getMergedMirrorWindow(), {
      clientId: 'fixture', deadline: Date.now() + 5000, signal: new AbortController().signal,
    })
    host.hide()
    const snapshots = []
    for (const { doc } of tiles) {
      doc.debugger.attach()
      try {
        const { nodes } = await doc.debugger.sendCommand('Accessibility.getFullAXTree')
        snapshots.push(nodes.filter(n => !n.ignored && n.name?.value)
          .map(n => n.role.value + ': ' + n.name.value).join('\n'))
      } finally { doc.debugger.detach() }
    }
    assert.ok(snapshots.every(Boolean))
    return { png: result.bytes.toString('base64'), snapshot: snapshots.join('\n\n') }
  }
  globalThis.productClose = () => {
    api.getMergedMirrorWindow()?.close()
    for (const tile of tiles) {
      if (!tile.doc.isDestroyed()) tile.doc.close()
      if (!tile.window.isDestroyed()) tile.window.destroy()
    }
    assert.deepEqual(report.inputs, [])
    assert.deepEqual(report.errors, [])
  }
  return {
    open,
    route(channel, normal) {
      routed.add(channel)
      return (event, ...args) => {
        if (!owners.has(event.sender)) return normal(event, ...args)
        const handler = handlers.get(channel)
        if (!handler) {
          report.errors.push('Unexpected pane channel: ' + channel)
          throw Error('Unexpected pane channel')
        }
        return handler(event, ...args)
      }
    },
  }
}
