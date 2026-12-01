// Use the packaged renderer with simulated USB frames and a matching FFmpeg DLL.
if (process.type === 'browser') {
  const { app, BrowserWindow } = require('electron')
  app.whenReady().then(() => new BrowserWindow({ show: false }).loadURL('about:blank'))
} else {
  run(process.argv[2]).catch(error => { console.error(error); process.exitCode = 1 })
}

async function run(root) {
  const assert = require('node:assert/strict')
  const { createHash } = require('node:crypto')
  const fs = require('node:fs/promises')
  const os = require('node:os')
  const path = require('node:path')
  const { pathToFileURL } = require('node:url')
  const { _electron } = require('playwright-core')

  if (process.platform !== 'win32' || !root) throw Error('Usage on Windows: node script/check-windows-ios-renderer.cjs <unpacked-root>')
  const asar = path.resolve(root, 'resources/app.asar')
  const digest = async file => createHash('sha256').update(await fs.readFile(file)).digest('hex')
  const runtime = require('electron')
  const ffmpeg = await digest(path.resolve(root, 'ffmpeg.dll'))
  assert.equal(await digest(path.join(path.dirname(runtime), 'ffmpeg.dll')), ffmpeg, 'Electron FFmpeg DLL mismatch')
  const url = pathToFileURL(path.join(asar, 'renderer/index.html'))
  url.searchParams.set('page', 'native-mirror')

  const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'ios-packed-renderer-'))
  const env = { ...process.env }
  delete env.ELECTRON_RUN_AS_NODE
  let application
  try {
    application = await _electron.launch({ executablePath: runtime, args: [__filename, '--user-data-dir=' + profile], env })
    const page = await application.firstWindow({ timeout: 30000 })
    page.setDefaultTimeout(30000)
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    await page.addInitScript(() => {
      const listeners = new Map()
      const session = { id: 'ios:fixture', state: 'running', target: { name: 'USB fixture', platform: 'ios', transport: 'usb' } }
      window.main = {
        on: (key, fn) => { listeners.set(key, fn); return () => listeners.delete(key) },
        getLanguage: async () => 'en-US',
        nativeMirrorInfo: async () => session,
        nativeMirrorOpen: async () => { window.sessionOpened = true },
        nativeMirrorFit: async () => {}, nativeMirrorAck: async () => {},
        automationFrameState: async state => { window.frameState = state }, automationFrameResult: async () => {}
      }
      window.preload = { setTitle: () => {} }
      window.sendFrame = packet => listeners.get('nativeMirrorFrame')({ sessionId: session.id, ...packet })
      window.sample = () => [...document.querySelector('canvas').getContext('2d').getImageData(16, 16, 1, 1).data]
    })
    await page.goto(url.href)
    await page.locator('canvas').waitFor()
    // nativeMirrorOpen is called after subscribing and selecting the USB session.
    await page.waitForFunction(() => window.sessionOpened)
    await page.evaluate(async () => {
      const c = document.createElement('canvas')
      c.width = 160
      c.height = 96
      const ctx = c.getContext('2d')
      ctx.fillStyle = '#15be54'
      ctx.fillRect(0, 0, c.width, c.height)
      window.png = new Uint8Array(await (await new Promise(resolve => c.toBlob(resolve))).arrayBuffer())
      window.sendFrame({ format: 'png', sequence: 1, timestamp: 1, data: window.png })
    })
    await page.waitForFunction(() => window.sample()[1] === 190)
    const png = await page.evaluate(() => window.sample())
    assert.deepEqual(png, [21, 190, 84, 255])

    await page.evaluate(async () => {
      const c = document.createElement('canvas')
      c.width = 160
      c.height = 96
      const ctx = c.getContext('2d')
      ctx.fillStyle = '#de2525'
      ctx.fillRect(0, 0, c.width, c.height)
      let sequence = 1
      const encoder = new VideoEncoder({
        output(chunk) {
          const data = new Uint8Array(chunk.byteLength)
          chunk.copyTo(data)
          window.sendFrame({ format: 'h264', sequence: ++sequence, timestamp: chunk.timestamp, keyFrame: chunk.type === 'key', data })
        },
        error(error) { throw error }
      })
      encoder.configure({ codec: 'avc1.42001f', width: c.width, height: c.height, bitrate: 500000,
        framerate: 30, latencyMode: 'realtime', avc: { format: 'annexb' } })
      for (let i = 0; i < 6; i++) {
        const frame = new VideoFrame(c, { timestamp: 33333 * i })
        encoder.encode(frame, { keyFrame: i === 0 })
        frame.close()
      }
      await encoder.flush()
      encoder.close()
    })
    await page.waitForFunction(() => window.sample()[0] > 200 && window.sample()[1] < 70)
    const h264 = await page.evaluate(() => window.sample())
    await page.evaluate(() => window.sendFrame({ format: 'png', sequence: 10, timestamp: 300000, rotation: 180, data: window.png }))
    await page.waitForFunction(() => window.sample()[1] === 190 && window.frameState?.metadata?.rotation === 180)
    const fallback = await page.evaluate(() => window.sample())
    assert.deepEqual(fallback, png)
    assert.deepEqual(errors, [])
    console.log(JSON.stringify({ electron: await application.evaluate(() => process.versions.electron),
      asar: await digest(asar), ffmpeg, png, h264, fallback, rotation: 180 }, null, 2))
  } finally {
    await application?.close()
    await fs.rm(profile, { recursive: true, force: true, maxRetries: 3 })
  }
}
