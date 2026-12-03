// SPDX-License-Identifier: MIT
// Run with Node after building dist/preload/index.js.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
// Chromium can flush profile files after the Electron main process exits.
if (!process.versions.electron) {
  const { spawnSync } = require('node:child_process')
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'desktop-preload-run-'))
  let result
  try {
    result = spawnSync(require('electron'), [__filename], {
      env: { ...process.env, SCRCPY_PRELOAD_PROBE_DIR: directory },
      stdio: 'inherit', timeout: 45000, killSignal: 'SIGKILL',
    })
  } finally {
    fs.rmSync(directory, { recursive: true, force: true, maxRetries: 3 })
  }
  if (result.error) throw result.error
  process.exit(result.status ?? 1)
}

const { app, BrowserWindow, ipcMain } = require('electron')

const profile = fs.mkdtempSync(path.join(process.env.SCRCPY_PRELOAD_PROBE_DIR || os.tmpdir(), 'desktop-preload-'))
app.setPath('userData', profile)
process.on('exit', () => fs.rmSync(profile, { recursive: true, force: true }))
const bundle = path.resolve(__dirname, '../dist/preload/index.js')
const page = path.join(profile, 'page.html')
fs.writeFileSync(page, `<!DOCTYPE html><script>
  window.atStartup = ['preload', 'main', 'node'].map(key =>
    Object.hasOwn(window, key) ? Object.keys(window[key]).sort() : null)
  window.nodeAccess = [typeof require, typeof process, typeof ipcRenderer]
</script>`)

async function check() {
  await app.whenReady()
  ipcMain.handle('isCustomTitlebar', () => false)
  ipcMain.handle('getTheme', () => 'light')
  const requests = []
  ipcMain.handle('getDevices', (event, ...args) => {
    requests.push([event.sender.id, ...args])
    return [{ key: 'fixture' }]
  })
  ipcMain.handle('ios:workspace', () => { throw new Error('fixture unavailable') })

  function windowFor(enabled) {
    return new BrowserWindow({
      show: false,
      webPreferences: {
        contextIsolation: true, nodeIntegration: false,
        ...(enabled ? { preload: bundle, sandbox: false } : { sandbox: true }),
      },
    })
  }

  const desktop = windowFor(true)
  const external = windowFor(false)
  const evaluate = source => desktop.webContents.executeJavaScript(source)
  let surface
  // A second navigation must initialize a fresh document with the same bridges.
  for (let i = 0; i < 2; i++) {
    await desktop.loadFile(page)
    const keys = await evaluate('atStartup')
    assert.deepEqual(keys[0], ['getPathForFile', 'setTitle'])
    assert.ok(keys[1].includes('on') && keys[1].includes('getDevices'))
    assert.deepEqual(keys[2], ['createServer', 'existsSync', 'isDir', 'isEmptyDir',
      'mkdir', 'readFile', 'rmdir', 'tmpdir', 'writeFile'])
    if (surface) assert.deepEqual(keys, surface)
    surface = keys
    assert.deepEqual(await evaluate('nodeAccess'), Array(3).fill('undefined'))
    assert.deepEqual(await evaluate('main.getDevices()'), [{ key: 'fixture' }])
    assert.equal(await evaluate("preload.setTitle('Fixture'); document.title"), 'Fixture')
    assert.equal(await evaluate('node.existsSync(node.tmpdir())'), true)
    await assert.rejects(evaluate("main.runIosWorkspace({ id: 'fixture' })"), /fixture unavailable/)
  }
  assert.deepEqual(requests, [[desktop.webContents.id], [desktop.webContents.id]])
  await evaluate(`window.received = []; window.listener = (...args) => received.push(args);
    window.stopOne = main.on('probe-event', listener);
    window.stopTwo = main.on('probe-event', listener); stopOne()`)
  // A subsequent event on the same webContents establishes that delivery has finished.
  async function dispatch(value) {
    await evaluate("window.delivered = new Promise(done => window.stopAck = main.on('probe-ack', () => done())); void 0")
    desktop.webContents.send('probe-event', value)
    desktop.webContents.send('probe-ack')
    await evaluate('delivered.then(() => stopAck())')
  }
  await dispatch(1)
  await evaluate('stopTwo()')
  await dispatch(2)
  assert.deepEqual(await evaluate('received'), [[1]])

  ipcMain.removeHandler('getDevices')
  ipcMain.removeHandler('ios:workspace')

  async function checkRequest(name, channel, args) {
    const calls = []
    ipcMain.handle(channel, (event, ...received) => {
      calls.push([event.sender.id, ...received])
      return { channel }
    })
    try {
      const expression = `main.${name}(...${JSON.stringify(args)})`
      assert.deepEqual(await evaluate(expression), { channel })
      assert.deepEqual(calls, [[desktop.webContents.id, ...args]])
    } finally {
      ipcMain.removeHandler(channel)
    }
  }

  for (const { name, channel, args } of require('../test/fixtures/desktop-preload-requests.cjs')) {
    await checkRequest(name, channel, args)
  }

  // Use real argument shapes, covering both device keys and session handles.
  const deviceCalls = {
    getBundles: [false], getBundleInfos: [['fixture.app']], installBundle: ['/tmp/fixture'],
    startBundle: ['fixture.app', 'Ability'], stopBundle: ['fixture.app'],
    cleanBundleData: ['fixture.app'], cleanBundleCache: ['fixture.app'], uninstallBundle: ['fixture.app'],
    getTopBundle: [], getProcesses: [], getWebviews: [123], dumpLayout: [], screencap: [],
    createShell: [], writeShell: ['fixture'], killShell: [],
    openHilog: [], pauseHilog: [], resumeHilog: [], closeHilog: [],
  }
  for (const [name, args] of Object.entries(deviceCalls)) {
    for (const namespace of ['', 'android:']) {
      const channel = namespace + (name === 'dumpLayout' ? 'dumpWindowHierarchy' : name)
      await checkRequest(name, channel, [namespace + 'fixture', ...args])
    }
  }

  await external.loadFile(page)
  assert.deepEqual(await external.webContents.executeJavaScript('atStartup'), [null, null, null])
  assert.deepEqual(await external.webContents.executeJavaScript('nodeAccess'), Array(3).fill('undefined'))
  console.log(JSON.stringify({ electron: process.versions.electron, surface }))
}

const timeout = setTimeout(() => { console.error('Desktop preload check timed out'); app.exit(1) }, 30000)
check().then(() => { clearTimeout(timeout); app.exit(0) }, error => {
  console.error(error)
  app.exit(1)
})
