// Run with node after build:renderer. Only the renderer is loaded. Each view
// gets a simulated USB session, an input log and a private in-memory partition.
if (process.type === 'renderer') {
  require('electron').contextBridge.executeInMainWorld({ func: installFixture })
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
  const profile = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'native-ime-'))
  const env = { ...process.env, SCRCPY_PLUS_PROFILE: profile }
  delete env.ELECTRON_RUN_AS_NODE
  try {
    execFileSync(require('electron'), [__filename, '--user-data-dir=' + profile],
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
  const clipboard = { reads: 0, text: '投屏 A1\nLine 👋' }
  Object.defineProperty(navigator, 'clipboard', { value: {
    async readText() { clipboard.reads++; return clipboard.text },
  } })
  window.preload = { setTitle() {} }
  window.main = {
    on: (key, fn) => { listeners.set(key, fn); return () => listeners.delete(key) },
    getLanguage: async () => 'en-US',
    mirrorPin: async () => listeners.get('mirrorPinChanged')({ windowId: 1, pinned: false }),
    mirrorFrame: async () => listeners.get('mirrorFrameChanged')({ windowId: 1, borderless: false }),
    mirrorOpacity: async change => listeners.get('mirrorOpacityChanged')({ windowId: 1, percent: change?.percent ?? 100 }),
    showContextMenu: async (_x, _y, items) => { clipboard.menu = items[0] },
    nativeMirrorInfo: async () => session,
    nativeMirrorInput: async input => inputs.push(input.text ?? input.keyCode ?? input.type),
    nativeMirrorOpen: async () => {},
    nativeMirrorFit: async () => {},
    automationFrameState: async () => {},
    automationFrameResult: async () => {},
  }

  const canvas = () => document.querySelector('canvas')
  const tools = () => document.querySelector('[aria-controls="' + platform + '-mirror-tools"]')
  const event = { bubbles: true, cancelable: true }
  let area
  const key = (key, options) => area.dispatchEvent(new KeyboardEvent('keydown', { ...event, key, ...options }))
  const composition = (type, data) => area.dispatchEvent(new CompositionEvent(type, { ...event, data }))
  const input = (data, inputType, isComposing = false) => {
    area.value = data
    area.dispatchEvent(new InputEvent('input', { ...event, data, inputType, isComposing }))
  }
  window.probe = {
    errors,
    clipboard,
    paste(modifier) {
      if (modifier) key('v', { [modifier]: true })
      const data = new DataTransfer()
      data.setData('text/plain', clipboard.text)
      data.setData('text/html', '<strong>ignored</strong>')
      const accepted = area.dispatchEvent(new ClipboardEvent('paste', { ...event, clipboardData: data }))
      if (accepted || area.value) throw Error('Paste must not modify the local editor')
    },
    context() {
      delete clipboard.menu
      canvas().dispatchEvent(new MouseEvent('contextmenu', event))
    },
    choosePaste() { listeners.get('clickContextMenu')(clipboard.menu.click) },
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
      // Let the simulated iPhone input queue drain even in an occluded tile.
      await new Promise(resolve => setTimeout(resolve, 0))
      return inputs.splice(0)
    },
  }
}

async function check() {
  const { app, BrowserWindow, WebContentsView } = require('electron')
  const assert = require('node:assert/strict')
  const path = require('node:path')
  const { setTimeout: delay } = require('node:timers/promises')
  assert.equal(path.resolve(app.getPath('userData')), path.resolve(process.env.SCRCPY_PLUS_PROFILE))
  console.log('Electron', process.versions.electron, 'temporary profile verified')
  const makeHost = width => new BrowserWindow({ width, height: 580, show: false })
  const tiles = []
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
    await doc.loadFile(path.resolve('dist/renderer/index.html'), { query: { page: 'native-mirror', platform } })
    await wait('document.querySelector("canvas")?.tabIndex === 0')
    console.log('Ready', platform)
    tiles.push({ platform, host, view, doc, run, wait })
  }

  const text = '投屏测试 A1'
  const merged = makeHost(780)
  for (const layout of ['independent', 'merged']) {
    if (layout === 'merged') tiles.forEach((tile, i) => {
      tile.host.contentView.removeChildView(tile.view)
      tile.host.hide()
      merged.contentView.addChildView(tile.view)
      tile.view.setBounds({ x: 380 * i, y: 0, width: 370, height: 500 })
    })
    const activate = async tile => {
      const host = layout === 'merged' ? merged : tile.host
      host.show()
      host.focus()
      tile.doc.focus()
      await tile.wait('document.hasFocus()')
      await tile.run('probe.focus()')
    }
    for (const locale of ['en-US', 'zh-CN']) for (const tile of tiles) {
      const { platform, run, wait } = tile
      const other = tiles.find(item => item !== tile)
      const expect = async (...values) => {
        assert.deepEqual(await run('probe.errors'), [])
        assert.deepEqual(await run('probe.take()'), values)
      }
      await activate(tile)
      console.log('Focused', layout, platform, locale)
      await run(`probe.language('${locale}')`)
      const label = require('../src/common/langs/' + locale + '.json').showScreencastTools
      await wait(`document.querySelector('[aria-controls="${platform}-mirror-tools"]')?.title === ${JSON.stringify(label)}`)
      // Exercise Chromium's own IME events as well as the explicit orderings below.
      const driver = tile.doc.debugger
      driver.attach('1.3')
      try {
        const compose = text => driver.sendCommand('Input.imeSetComposition', {
          text, selectionStart: text.length, selectionEnd: text.length,
        })
        await compose('toup')
        await compose('tou')
        await expect()
        await driver.sendCommand('Input.insertText', { text })
        await expect(text)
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
      } finally { driver.detach() }
      // Windows-like final input before compositionend, and the inverse order
      // seen with macOS input methods. These are synthetic DOM sequences.
      for (const order of ['input-first', 'end-first']) {
        await run('probe.begin()')
        await expect()
        await run(`probe.finish('${text}', '${order}')`)
        await expect(text)
      }
      await run("probe.begin(); probe.finish('')")
      await expect()
      const { reads, text: pasted } = await run('probe.clipboard')
      for (const modifier of ['ctrlKey', 'metaKey', null]) {
        await run(`probe.paste(${JSON.stringify(modifier)})`)
        await expect(pasted)
      }
      const catalog = require('../src/common/langs/' + locale + '.json')
      if (platform === 'android') await wait(`document.body.innerText.includes(${JSON.stringify(catalog.nativePasteAndroid)})`)
      await run('probe.context()')
      await wait('!!probe.clipboard.menu')
      assert.equal(await run('probe.clipboard.reads'), reads)
      assert.equal(await run('probe.clipboard.menu.label'), platform === 'android' ? catalog.nativePasteAndroidMenu : catalog.screencastPasteHost)
      await run('probe.choosePaste()')
      await expect(pasted)
      assert.equal(await run('probe.clipboard.reads'), reads + 1)
      assert.deepEqual(await other.run('probe.take()'), [])
      assert.equal(await run('probe.keys()'), true, 'Shift+Tab must focus tools')
      await expect('a', ...(platform === 'android' ? [21] : []), 61)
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
      console.log('PASS', layout, platform, locale)
    }
  }
}
