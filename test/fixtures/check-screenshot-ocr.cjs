// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const path = require('node:path')
const { PNG } = require('pngjs')

function boot() {
  const programFiles = process.env.SCRCPY_TEST_OCR_PROGRAM_FILES
  assert.ok(programFiles && /^[a-z]:[\\/]/i.test(programFiles), 'Missing isolated OCR fixture root')
  process.env.ProgramFiles = programFiles
  assert.equal(process.env.ProgramFiles, programFiles)
  const { app, ipcMain, session } = require('electron')
  // Never reach the production device renewal timer.
  setTimeout(() => app.exit(124), 45000).unref()
  const target = {
    key: 'android:ocr', connectionId: 'ocr', androidAttachment: 1,
    name: 'OCR fixture', platform: 'android', state: 'ready', transport: 'usb',
  }
  const audit = { captures: 0, crops: [], cancellations: 0, networkRequests: 0 }
  const fixture = globalThis.ocrFixture = { audit }
  app.once('ready', () => {
    session.defaultSession.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*'] }, (_, done) => {
      audit.networkRequests++
      done({ cancel: true })
    })
  })
  const handlers = {
    getDevices: () => ({ targets: [target], errors: [] }),
    getDeviceOverview: () => ({ name: target.name }),
    'android:selectTools': (_, key) => key ? 7 : undefined,
    'android:screencap': (_, key) => {
      assert.equal(key, target.key)
      assert.ok(fixture.png)
      audit.captures++
      return fixture.png
    },
  }
  const register = ipcMain.handle.bind(ipcMain)
  let pending
  ipcMain.handle = (channel, handler) => {
    if (channel === 'screenshot:recognize') return register(channel, async (event, png, id) => {
      assert.equal(process.env.ProgramFiles, programFiles, 'Engine lookup must use the isolated directory')
      const { width, height } = PNG.sync.read(Buffer.from(png, 'base64'))
      const crop = { width, height }
      audit.crops.push(crop)
      // Only hold the cancellation case, so a fast engine cannot win a race
      // with the click. All recognition and missing-resource cases use the
      // unmodified main-process handler.
      if (fixture.holdNext) {
        fixture.holdNext = false
        crop.simulated = true
        return new Promise(resolve => { pending = { id, resolve } })
      }
      const result = await handler(event, png, id)
      crop.status = result.status
      return result
    })
    if (channel === 'screenshot:cancelRecognition') return register(channel, (event, id) => {
      if (!pending) return handler(event, id)
      assert.equal(id, pending.id)
      audit.cancellations++
      pending.resolve({ status: 'cancelled' })
      pending = undefined
    })
    return register(channel, Object.hasOwn(handlers, channel) ? handlers[channel] : handler)
  }
  require(path.resolve(__dirname, '../../dist/main/index.js'))
}

module.exports = { boot }
