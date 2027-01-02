// Run with Node after build:renderer. Hidden renderer views, real menu commands
// and a simulated USB session and in-memory clipboard per view. Only the
// manual GitHub-hosted job also uses the disposable runner's clipboard.
if (process.type === 'renderer') {
  const { contextBridge, ipcRenderer } = require('electron')
  contextBridge.exposeInMainWorld('menuBridge', {
    show: (...args) => ipcRenderer.invoke('showContextMenu', ...args),
    listen: callback => { ipcRenderer.on('clickContextMenu', (_, key) => callback(key)) },
  })
  contextBridge.executeInMainWorld({ func: installFixture })
} else if (process.type === 'browser') {
  const { app } = require('electron')
  app.on('web-contents-created', (_, contents) => {
    contents.on('preload-error', (_, path, error) => console.error(path, error))
    contents.on('render-process-gone', (_, details) => console.error(details.reason))
  })
  app.whenReady().then(check).then(() => app.exit(0), error => {
    console.error(error)
    app.exit(1)
  })
} else {
  const fs = require('node:fs')
  const path = require('node:path')
  const { execFileSync } = require('node:child_process')
  // Electron expands macOS's /var alias to /private/var in app.getPath().
  const profile = fs.mkdtempSync(path.join(fs.realpathSync(require('node:os').tmpdir()), 'native-ime-'))
  const { desktopProbeOptions } = require('./lib/desktop-probe-profile.cjs')
  const { args, env } = desktopProbeOptions(profile, { args: [__filename] })
  delete env.ELECTRON_RUN_AS_NODE
  try {
    execFileSync(require('electron'), args,
      { env, timeout: 45000, stdio: 'inherit', windowsHide: true })
  } catch (error) {
    console.error(error)
    process.exitCode = 1
  } finally {
    // Chromium helpers may briefly retain profile files after the host exits.
    fs.promises.rm(profile, { recursive: true, force: true, maxRetries: 8 }).catch(error => {
      console.error(error)
      process.exitCode = 1
    })
  }
}

function installFixture() {
  const platform = new URLSearchParams(location.search).get('platform')
  const session = { id: platform, state: 'running', target: { platform, name: platform, transport: 'usb' } }
  const listeners = new Map(), inputs = [], errors = []
  window.addEventListener('error', event => errors.push(event.message))
  window.addEventListener('unhandledrejection', event => errors.push(String(event.reason)))
  const clipboard = { reads: 0, trusted: 0, text: '投屏 A1\nLine 👋' }
  let pendingRead
  const mock = { configurable: true, value: {
    async readText() { clipboard.reads++; return pendingRead?.promise ?? clipboard.text },
  } }
  Object.defineProperty(navigator, 'clipboard', mock)
  window.menuBridge.listen(key => listeners.get('clickContextMenu')(key))
  window.preload = { setTitle() {} }
  window.main = {
    on: (key, fn) => { listeners.set(key, fn); return () => listeners.delete(key) },
    getLanguage: async () => 'en-US',
    mirrorPin: async () => listeners.get('mirrorPinChanged')({ windowId: 1, pinned: false }),
    mirrorFrame: async () => listeners.get('mirrorFrameChanged')({ windowId: 1, borderless: false }),
    mirrorOpacity: async change => listeners.get('mirrorOpacityChanged')({ windowId: 1, percent: change?.percent ?? 100 }),
    showContextMenu: async (...args) => { await window.menuBridge.show(...args); clipboard.open = true },
    nativeMirrorInfo: async () => session,
    nativeMirrorInput: async input => inputs.push(input),
    nativeMirrorAck: async (sequence, painted) => { if (painted) window.probe.painted = sequence },
    nativeMirrorOpen: async () => {},
    nativeMirrorFit: async () => {},
    automationFrameState: async () => {},
    automationFrameResult: async () => {},
  }

  const canvas = () => document.querySelector('canvas')
  const tools = () => document.querySelector('[aria-controls="' + platform + '-mirror-tools"]')
  const event = { bubbles: true, cancelable: true }
  let ended = false
  window.addEventListener('compositionend', () => { ended = true }, true)
  let area
  window.addEventListener('paste', event => {
    if (event.isTrusted && event.target === area) clipboard.trusted++
  }, true)
  const key = (key, options) => area.dispatchEvent(new KeyboardEvent('keydown', { ...event, key, ...options }))
  const composition = (type, data) => area.dispatchEvent(new CompositionEvent(type, { ...event, data }))
  const input = (data, inputType, isComposing = false) => {
    area.value = data
    area.dispatchEvent(new InputEvent('input', { ...event, data, inputType, isComposing }))
  }
  window.probe = {
    errors,
    clipboard,
    hasInput: () => inputs.length > 0,
    systemClipboard(enabled) {
      if (enabled) delete navigator.clipboard
      else Object.defineProperty(navigator, 'clipboard', mock)
    },
    paste(modifier, text = clipboard.text) {
      if (modifier && !key('v', { [modifier]: true })) throw Error('Shortcut blocked before paste')
      const data = new DataTransfer()
      if (text !== null) data.setData('text/plain', text)
      data.setData('text/html', '<strong>ignored</strong>')
      const accepted = area.dispatchEvent(new ClipboardEvent('paste', { ...event, clipboardData: data }))
      if (accepted || area.value) throw Error('Paste must not modify the local editor')
    },
    deferRead() { pendingRead = Promise.withResolvers() },
    finishRead() {
      pendingRead.resolve(clipboard.text)
      pendingRead = undefined
    },
    frame: packet => listeners.get('nativeMirrorFrame')({ ...packet, sessionId: platform }),
    center(target) {
      const rect = (target === 'canvas' ? canvas() : tools()).getBoundingClientRect()
      return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }
    },
    language: locale => listeners.get('updateLanguage')(locale),
    state: state => listeners.get('nativeMirrorState')({ ...session, state }),
    focus() {
      canvas().focus()
      area = document.activeElement
      if (!(area instanceof HTMLTextAreaElement)) throw Error('Canvas did not transfer IME focus')
    },
    begin() {
      key('Process', { keyCode: 229 })
      composition('compositionstart', '')
      composition('compositionupdate', 'toup')
      input('toup', 'insertCompositionText', true)
      key('Backspace', { isComposing: true })
      input('tou', 'insertCompositionText', true)
      key('ArrowDown', { isComposing: true })
      key('Enter', { keyCode: 229 })
    },
    finish(text, order) {
      if (order === 'input-first') input(text, 'insertCompositionText', true)
      composition('compositionend', text)
      if (order === 'end-first') input(text, 'insertFromComposition')
      if (text) input(text, 'insertCompositionText')
    },
    toggle() { tools().focus(); tools().click() },
    keys() {
      if (key('a')) input('a', 'insertText')
      key('ArrowLeft')
      key('Tab')
      key('Tab', { shiftKey: true })
      return document.activeElement === tools()
    },
    take: async () => {
      // Wait for composition commits and the simulated iPhone input queue.
      await new Promise(resolve => setTimeout(resolve, ended ? 20 : 0))
      ended = false
      return inputs.splice(0)
    },
  }
}

// Exercise the production bitmap and WebCodecs paths with local solid colors.
async function drawFrame(format, geometryEpoch) {
  const image = document.createElement('canvas')
  image.width = 160
  image.height = 96
  const context = image.getContext('2d')
  context.fillStyle = geometryEpoch % 2 ? '#c44' : '#4c4'
  context.fillRect(0, 0, image.width, image.height)
  let sequence = geometryEpoch * 10
  if (format === 'png') {
    const blob = await new Promise(resolve => image.toBlob(resolve))
    probe.frame({ sequence, format, geometryEpoch, data: new Uint8Array(await blob.arrayBuffer()) })
    return
  }
  const encoder = new VideoEncoder({
    output(chunk) {
      const data = new Uint8Array(chunk.byteLength)
      chunk.copyTo(data)
      probe.frame({ sequence: sequence++, format, geometryEpoch, keyFrame: chunk.type === 'key', data })
    },
    error(error) { probe.errors.push(error.message) },
  })
  encoder.configure({ codec: 'avc1.42001f', width: image.width, height: image.height, bitrate: 500000,
    framerate: 30, latencyMode: 'realtime', avc: { format: 'annexb' } })
  try {
    for (let i = 0; i < 4; i++) {
      const frame = new VideoFrame(image, { timestamp: i * 33333 })
      encoder.encode(frame, { keyFrame: !i })
      frame.close()
    }
    await encoder.flush()
  } finally { encoder.close() }
}

async function check() {
  const { app, BrowserWindow, WebContentsView, Menu, ipcMain, clipboard } = require('electron')
  const { withHostedPaste } = require('./lib/hosted-paste.cjs')
  const assert = require('node:assert/strict')
  const path = require('node:path')
  const { setTimeout: delay } = require('node:timers/promises')
  assert.equal(path.resolve(app.getPath('userData')), path.resolve(process.env.SCRCPY_PLUS_PROFILE))
  const target = process.platform + '-' + process.arch
  console.log('Electron', process.versions.electron, target, 'temporary profile verified')
  if (process.env.SCRCPY_PLUS_INPUT_TARGET) assert.equal(target, process.env.SCRCPY_PLUS_INPUT_TARGET)
  const makeHost = width => new BrowserWindow({ width, height: 580, show: false })
  const tiles = []
  // Build the native menu and route its commands through the original IPC
  // handlers. Suppress the popup and OS activation, including in merged mode.
  const menus = new Map()
  const { showContextMenu } = require('../test/helpers/load-automation.cjs')('src/share/main/lib/contextMenu.ts', {
    './window': { mirrorOwner: sender => ({
      mirrorView: tiles.find(tile => tile.doc === sender).view,
      focus() {}, isDestroyed: () => sender.isDestroyed(),
    }) },
    electron: { Menu: { buildFromTemplate(items) {
      const menu = Menu.buildFromTemplate(items)
      return { popup: ({ window }) => menus.set(window.mirrorView.webContents, menu) }
    } } },
  })
  ipcMain.handle('showContextMenu', showContextMenu)
  for (const platform of ['android', 'ios']) {
    console.log('Loading', platform)
    const host = makeHost(400)
    const view = new WebContentsView({ webPreferences: {
      preload: __filename, partition: 'ime-' + platform, backgroundThrottling: false,
    } })
    host.contentView.addChildView(view)
    view.setBounds({ x: 0, y: 0, width: 370, height: 500 })
    const doc = view.webContents
    const run = js => doc.executeJavaScript(js)
    const wait = async condition => {
      const deadline = Date.now() + 5000
      while (!await run(condition)) {
        assert.deepEqual(await run('window.probe?.errors'), [])
        assert.ok(Date.now() < deadline, platform + ' timed out waiting for ' + condition)
        await delay(20)
      }
    }
    const loadDocument = async () => {
      await doc.loadFile(path.resolve('dist/renderer/index.html'), { query: { page: 'native-mirror', platform } })
      await wait('document.querySelector("canvas")?.tabIndex === 0')
    }
    await loadDocument()
    console.log('Ready', platform)
    const driver = doc.debugger
    driver.attach('1.3')
    tiles.push({ platform, host, view, doc, driver, run, wait, loadDocument, epoch: 0 })
  }

  const text = '投屏测试 A1'
  const merged = makeHost(780)
  for (const layout of ['independent', 'merged']) {
    if (layout === 'merged') tiles.forEach((tile, i) => {
      tile.host.contentView.removeChildView(tile.view)
      merged.contentView.addChildView(tile.view)
      tile.view.setBounds({ x: 380 * i, y: 0, width: 370, height: 500 })
    })
    const activate = async tile => {
      // Leave the desktop foreground window untouched. Only the selected
      // renderer should have Chromium focus, even in a shared host.
      const other = tiles.find(item => item !== tile)
      await other.driver.sendCommand('Emulation.setFocusEmulationEnabled', { enabled: false })
      tile.doc.focus()
      await tile.driver.sendCommand('Emulation.setFocusEmulationEnabled', { enabled: true })
      await other.wait('!document.hasFocus()')
      await tile.wait('document.hasFocus()')
      await tile.run('probe.focus()')
    }
    for (const locale of ['en-US', 'zh-CN']) for (const tile of tiles) {
      const { platform, run, wait, driver } = tile
      const other = tiles.find(item => item !== tile)
      const catalog = require('../src/common/langs/' + locale + '.json')
      const compose = text => driver.sendCommand('Input.imeSetComposition', {
        text, selectionStart: text.length, selectionEnd: text.length,
      })
      const { reads, text: pasted } = await run('probe.clipboard')
      const commit = text => ({ type: 'text', text, composition: true })
      const paste = { type: 'text', text: pasted, paste: true }
      const present = async () => {
        const format = platform === 'android' ? 'h264' : 'png'
        await run(`(${drawFrame})('${format}', ${++tile.epoch})`)
        await wait(`probe.painted === ${tile.epoch * 10}`)
      }
      const click = async (target, button = 'left') => {
        const position = await run(`probe.center('${target}')`)
        for (const type of ['mousePressed', 'mouseReleased'])
          await driver.sendCommand('Input.dispatchMouseEvent', { type, ...position, button, clickCount: 1 })
      }
      const expect = async (...values) => {
        assert.deepEqual(await run('probe.errors'), [])
        const display = { width: 160, height: 96, rotation: 0, geometryEpoch: tile.epoch }
        assert.deepEqual(await run('probe.take()'), values.map(value => typeof value === 'number'
          ? { type: 'key', keyCode: value, display }
          : { ...value, display }))
      }
      await activate(tile)
      await present()
      console.log('Focused', layout, platform, locale)
      await run(`probe.language('${locale}')`)
      const label = catalog.showScreencastTools
      await wait(`document.querySelector('[aria-controls="${platform}-mirror-tools"]')?.title === ${JSON.stringify(label)}`)
      // Exercise Chromium's own IME events as well as the explicit orderings below.
      {
        await compose('toup')
        await compose('tou')
        await expect()
        await driver.sendCommand('Input.insertText', { text })
        await expect(commit(text))
        await compose('same')
        await driver.sendCommand('Input.insertText', { text: 'same' })
        await expect(commit('same'))
        await compose('test')
        await compose('')
        await expect()
        await compose('retired')
        await activate(other)
        await wait('!document.hasFocus()')
        await expect()
        assert.deepEqual(await other.run('probe.take()'), [])
        await activate(tile)
        await expect()
        await compose('tools')
        await click('tools')
        await wait('document.querySelector("[aria-expanded=true][aria-controls]") !== null')
        await expect()
        await click('tools')
        await run('probe.focus()')
        for (const reconnect of [false, true]) {
          await compose('obsolete')
          if (reconnect) await run("probe.state('disconnected'); probe.state('running')")
          await present()
          await driver.sendCommand('Input.insertText', { text: 'obsolete' })
          await expect()
          await compose('touping')
          await driver.sendCommand('Input.insertText', { text })
          await expect(commit(text))
        }
      }
      // Windows-like final input before compositionend, and the inverse order
      // seen with macOS input methods. These are synthetic DOM sequences.
      for (const order of ['input-first', 'end-first']) {
        await run('probe.begin()')
        await expect()
        await run(`probe.finish('${text}', '${order}')`)
        await expect(commit(text))
      }
      await run("probe.begin(); probe.finish('')")
      await expect()
      for (const modifier of ['ctrlKey', 'metaKey', null]) {
        await run(`probe.paste(${JSON.stringify(modifier)})`)
        await expect(paste)
      }
      if (platform === 'android') await wait(`document.body.innerText.includes(${JSON.stringify(catalog.nativePasteAndroid)})`)
      assert.equal(await run('probe.clipboard.reads'), reads)
      for (const [content, notice] of [['null', catalog.nativePastePlainText], ["'x'.repeat(16385)", catalog.nativePasteTooLong]]) {
        await run(`probe.paste(null, ${content})`)
        await wait(`document.body.innerText.includes(${JSON.stringify(notice)})`)
        await expect()
      }
      const choosePaste = async (system = false) => {
        const before = await run('probe.clipboard.reads')
        await run('probe.clipboard.open = false')
        menus.delete(tile.doc)
        await click('canvas', 'right')
        await wait('probe.clipboard.open')
        assert.equal(await run('probe.clipboard.reads'), before)
        const [command] = menus.get(tile.doc).items
        assert.equal(command.label, platform === 'android' ? catalog.nativePasteAndroidMenu : catalog.screencastPasteHost)
        command.click()
        if (!system) await wait(`probe.clipboard.reads === ${before + 1}`)
      }
      await choosePaste()
      await expect(paste)
      assert.equal(await run('probe.clipboard.reads'), reads + 1)
      for (const interrupt of [
        async () => { await activate(other); await activate(tile) },
        present,
        async () => { await run("probe.state('disconnected'); probe.state('running')"); await present() },
      ]) {
        await run('probe.deferRead()')
        await choosePaste()
        await interrupt()
        await run('probe.finishRead()')
        await expect()
        await run("probe.paste('ctrlKey')")
        await expect(paste)
      }
      assert.deepEqual(await other.run('probe.take()'), [])
      const sample = `投屏🙂\n${layout} ${platform} ${locale}`
      const verified = await withHostedPaste(process.env, target, clipboard, sample, async route => {
        assert.equal(await run('probe.hasInput()'), false)
        assert.equal(await other.run('probe.hasInput()'), false)
        const trusted = await run('probe.clipboard.trusted')
        const peerTrusted = await other.run('probe.clipboard.trusted')
        await run('probe.systemClipboard(true)')
        try {
          if (route === 'shortcut') {
            const mac = process.platform === 'darwin'
            const key = { key: 'v', code: 'KeyV', windowsVirtualKeyCode: 86, modifiers: mac ? 4 : 2 }
            // macOS supplies the editing command along with the key event.
            await driver.sendCommand('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...key, commands: mac ? ['paste'] : [] })
            await driver.sendCommand('Input.dispatchKeyEvent', { type: 'keyUp', ...key })
          } else if (route === 'edit') tile.doc.paste()
          else await choosePaste(true)
          await wait('probe.hasInput()')
          // Let queued renderer work settle before draining this action alone.
          await delay(35)
          assert.equal(await other.run('probe.clipboard.trusted'), peerTrusted)
          assert.ok(await run('document.activeElement instanceof HTMLTextAreaElement && !document.activeElement.value'))
          return {
            inputs: await run('probe.take()'),
            otherCount: (await other.run('probe.take()')).length,
            trusted: await run('probe.clipboard.trusted') - trusted,
          }
        } finally {
          await run('probe.systemClipboard(false)')
        }
      })
      if (verified) console.log('PASS hosted paste', layout, platform, locale)
      assert.equal(await run('probe.keys()'), true, 'Shift+Tab must focus tools')
      await expect({ type: 'text', text: 'a' }, ...(platform === 'android' ? [21] : []), 61)
      await run('probe.focus(); probe.begin(); probe.toggle()')
      await wait('document.querySelector("[aria-expanded=true][aria-controls]") !== null')
      await run("probe.finish('tools'); probe.toggle()")
      await expect()
      await run("probe.focus(); probe.begin(); probe.state('disconnected')")
      await wait('document.querySelector("canvas").dataset.unavailable === "true"')
      await run(`document.querySelector('canvas').focus(); probe.state('running')`)
      await wait('document.activeElement instanceof HTMLTextAreaElement')
      await run("probe.finish('stale')")
      await expect()
      await run('probe.focus(); probe.begin()')
      await activate(other)
      await wait('!document.hasFocus()')
      await run("probe.finish('switched')")
      await expect()
      assert.deepEqual(await other.run('probe.take()'), [])
      if (platform === 'android') {
        // Android USB waiting is terminal for this document. A "running"
        // callback alone must not reactivate its old input or clipboard read.
        await activate(tile)
        await present()
        await run('probe.deferRead()')
        await choosePaste()
        await compose('unplugged')
        await run("probe.state('waiting'); probe.state('running')")
        await wait('!!document.querySelector("[data-action=cancel-usb-wait]")')
        await run('probe.finishRead()')
        await driver.sendCommand('Input.insertText', { text: 'unplugged' })
        await expect()
        await tile.loadDocument()
        await run(`probe.language('${locale}')`)
        await activate(tile)
        await present()
        await compose('touping')
        await driver.sendCommand('Input.insertText', { text })
        await expect(commit(text))
        await run("probe.paste('ctrlKey')")
        await expect(paste)
        assert.deepEqual(await other.run('probe.take()'), [])
      }
      assert.ok(BrowserWindow.getAllWindows().every(host => !host.isVisible() && !host.isFocused()))
      console.log('PASS', layout, platform, locale)
    }
  }
  for (const { driver } of tiles) driver.detach()
}
