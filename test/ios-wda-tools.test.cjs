const { test } = require('node:test')
const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')
const { EventEmitter } = require('node:events')
const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const load = require('./helpers/load-ios.cjs')

test('WDA tool IPC accepts ready USB devices from the workspace and cancels reads on navigation or request', async () => {
  const sender = Object.assign(new EventEmitter(), { mainFrame: { url: 'http://localhost:8080/' } })
  const handlers = new Map()
  const { initIosWdaTools } = load('src/main/lib/devices/ios-wda-tools-ipc.ts', {
    electron: { ipcMain: { handle: (key, fn) => handlers.set(key, fn) } },
    'share/common/util': { isDev: () => true },
    'share/main/lib/util': {},
    'share/main/lib/window': { getWin: () => ({ webContents: sender }) },
    './ios-usbmux': {},
    '../../window/nativeMirror': { nativeMirrors: {
      iosWorkspaceSnapshot(_target, _panel, signal) {
        return new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(Error('cancelled'))))
      },
    } },
  })
  const key = 'ios:01234567'
  const reconcile = initIosWdaTools(id => id === key ? { key, platform: 'ios', transport: 'usb', state: 'ready' } : undefined)
  const read = handlers.get('ios:wdaSnapshot'), cancel = handlers.get('ios:cancelWdaSnapshot')
  const event = { sender, senderFrame: sender.mainFrame }
  await assert.rejects(read({ ...event, senderFrame: {} }, key, 'layout', randomUUID()), /window/)
  await assert.rejects(read(event, 'ios:airplay-receiver', 'layout', randomUUID()), /Invalid/)
  await assert.rejects(read(event, key, 'shell', randomUUID()), /Invalid/)
  const id = randomUUID()
  const pending = read(event, key, 'layout', id)
  await assert.rejects(read(event, key, 'layout', id), /Invalid/)
  cancel(event, id)
  await assert.rejects(pending, /cancelled/)
  const unplugged = read(event, key, 'layout', randomUUID())
  reconcile([])
  await assert.rejects(unplugged, /cancelled/)
  const next = read(event, key, 'screenshot', id)
  sender.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false })
  await assert.rejects(next, /cancelled/)
  assert.equal(sender.listenerCount('did-start-navigation'), 0)
  assert.equal(sender.listenerCount('render-process-gone'), 0)
})

test('scrolling screenshots require the original iPhone connection before and after capture', async () => {
  const sender = Object.assign(new EventEmitter(), { mainFrame: { url: 'http://localhost:8080/' } })
  const handlers = new Map()
  let live = 2, captures = 0
  const { initIosWdaTools } = load('src/main/lib/devices/ios-wda-tools-ipc.ts', {
    electron: { ipcMain: { handle: (name, fn) => handlers.set(name, fn) } },
    'share/common/util': { isDev: () => true },
    'share/main/lib/util': {},
    'share/main/lib/window': { getWin: () => ({ webContents: sender }) },
    './ios-usbmux': { isCurrentIos: async (_, generation) => live === generation },
    '../../window/nativeMirror': { nativeMirrors: {
      async iosWorkspaceSnapshot() { if (++captures === 2) live++; return { png: 'fixture' } },
    } },
  })
  const key = 'ios:01234567'
  initIosWdaTools(() => ({ key, platform: 'ios', transport: 'usb', state: 'ready', connectionGeneration: 2 }))
  const read = generation => handlers.get('ios:wdaSnapshot')(
    { sender, senderFrame: sender.mainFrame }, key, 'screenshot', randomUUID(), generation)
  await assert.rejects(read(1), /connection changed/)
  assert.equal((await read(2)).png, 'fixture')
  await assert.rejects(read(2), /connection changed/)
  await assert.rejects(read(2), /connection changed/)
  assert.equal(captures, 2)
})

test('WDA screenshot saving preserves the existing file on partial write and chooser cancellation', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'wda-screenshot-test-'))
  t.after(() => fs.rm(root, { recursive: true, force: true }))
  const filePath = path.join(root, 'screenshot.png')
  await fs.writeFile(filePath, 'original')
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j/dkAAAAASUVORK5CYII=', 'base64')
  const sender = Object.assign(new EventEmitter(), { mainFrame: { url: 'http://localhost:8080/' } })
  const handlers = new Map(), window = { webContents: sender }
  const defaults = []
  let selected = false, fail = false, writes = 0
  const { initIosWdaTools } = load('src/main/lib/devices/ios-wda-tools-ipc.ts', {
    electron: {
      BrowserWindow: { fromWebContents: () => window },
      dialog: { showSaveDialog: async (_, options) => { defaults.push(options.defaultPath); return { canceled: !selected, filePath } } },
      ipcMain: { handle: (key, fn) => handlers.set(key, fn) },
    },
    'node:fs/promises': { ...fs, async writeFile(...args) {
      writes++
      if (!fail) return fs.writeFile(...args)
      await fs.writeFile(args[0], png.subarray(0, 4))
      throw Error('synthetic write error')
    } },
    'share/common/util': { isDev: () => true },
    'share/main/lib/util': {},
    'share/main/lib/window': { getWin: () => window },
    './ios-usbmux': {},
    '../../window/nativeMirror': {},
  })
  initIosWdaTools(() => undefined)
  const event = { sender, senderFrame: sender.mainFrame }, save = handlers.get('ios:saveWdaScreenshot')
  assert.equal(await save(event, png.toString('base64'), randomUUID()), false)
  assert.equal(await save(event, png.toString('base64'), randomUUID(), 'annotated'), false)
  assert.equal(await save(event, png.toString('base64'), randomUUID(), 'scroll'), false)
  assert.deepEqual(defaults, ['screenshot.png', 'screenshot-annotated.png', 'screenshot-scroll.png'])
  await assert.rejects(save(event, png.toString('base64'), randomUUID(), 'other'), /Invalid/)
  assert.equal(writes, 0)
  selected = true; fail = true
  await assert.rejects(save(event, png.toString('base64'), randomUUID()), /synthetic write error/)
  assert.deepEqual(await fs.readdir(root), ['screenshot.png'])
  assert.equal(await fs.readFile(filePath, 'utf8'), 'original')
  fail = false
  const id = randomUUID()
  const abandoned = save(event, png.toString('base64'), id)
  handlers.get('ios:cancelWdaSnapshot')(event, id)
  assert.equal(await abandoned, false)
  assert.equal(await fs.readFile(filePath, 'utf8'), 'original')
  assert.equal(await save(event, png.toString('base64'), randomUUID()), true)
  assert.deepEqual(await fs.readFile(filePath), png)
})
