// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const path = require('node:path')
const { PNG } = require('pngjs')

const top = 36, bottom = 24, width = 180, content = 280
const offsets = [0, 176, 360]

// Repeated list rows with a distinct color marker every third row. Render
// the entire reference page independently of the application's crop plan.
function page(offset, rows) {
  const image = new PNG({ width, height: top + rows + bottom })
  for (let y = 0; y < image.height; y++) {
    const line = offset + y - top
    const index = Math.floor(line / 20)
    for (let x = 0; x < width; x++) {
      const color = y < top ? [21, 48, 84]
        : y >= top + rows ? [27, 102, 84]
        : index % 3 === 0 && x < 48 ? [53 * index % 256, 48, 90]
        : line % 20 < 3 ? [133, 170, 228]
        : line % 20 < 13 && x > 63 && x < 146 ? [40, 69, 89]
        : [245, 249, 252]
      image.data.set([...color, 255], (y * width + x) * 4)
    }
  }
  return image
}

function boot(destination) {
  const { app, dialog, ipcMain } = require('electron')
  // Do not reach the production 60-second discovery timer.
  setTimeout(() => app.exit(124), 45000).unref()
  const target = {
    key: 'android:scroll', connectionId: 'scroll', androidAttachment: 1,
    name: 'Scroll fixture', platform: 'android', state: 'ready', transport: 'usb',
  }
  const [first, second, third] = offsets.map(offset => page(offset, content))
  const rotated = new PNG({ width: first.height, height: first.width, fill: true })
  const blank = new PNG({ width, height: first.height, fill: true })
  blank.data.fill(255)
  // Cancel the first draft, then reject rotation, correct a blank frame,
  // recapture, remove/re-add the last screen and finally simulate a reconnect.
  const frames = [first, first, rotated, blank, second, third, third, first]
  const audit = { captures: 0, dialogs: [], writes: [] }
  globalThis.scrollFixture = { target, audit }
  const handlers = {
    getDevices: () => ({ targets: [target], errors: [] }),
    getDeviceOverview: () => ({ name: target.name }),
    'android:selectTools': (_, key) => key ? 7 : undefined,
    'android:screencap': (_, key, attachment) => {
      assert.equal(key, target.key)
      if (attachment === undefined) return PNG.sync.write(first).toString('base64')
      assert.equal(attachment, 1)
      return PNG.sync.write(frames[audit.captures++]).toString('base64')
    },
  }
  // Only the OS picker is simulated. The production IPC handler validates
  // the owner, encodes the save decision and commits the actual file.
  dialog.showSaveDialog = async (_, options) => {
    audit.dialogs.push(options.defaultPath)
    return { canceled: audit.dialogs.length === 1, filePath: destination }
  }
  const register = ipcMain.handle.bind(ipcMain)
  ipcMain.handle = (channel, handler) => {
    if (channel === 'ios:saveWdaScreenshot') return register(channel, async (...args) => {
      const saved = await handler(...args)
      audit.writes.push(saved)
      return saved
    })
    return register(channel, Object.hasOwn(handlers, channel) ? handlers[channel] : handler)
  }
  require(path.resolve(__dirname, '../../dist/main/index.js'))
}

module.exports = { boot, top, bottom, reference: () => page(0, content + offsets.at(-1)) }
