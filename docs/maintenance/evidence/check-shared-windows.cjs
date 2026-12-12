// SPDX-License-Identifier: MIT
// Run with Electron from the project root after building preload and renderer.
const assert = require('node:assert/strict')
const { mkdirSync } = require('node:fs')
const path = require('node:path')
const { setTimeout: delay } = require('node:timers/promises')
const { app, BrowserWindow, ipcMain } = require('electron')

const profile = path.resolve('.superpowers/shared-windows')
mkdirSync(profile, { recursive: true })
app.setPath('userData', profile)
app.disableHardwareAcceleration()
app.on('window-all-closed', () => {})

let language = 'en-US'
let theme = 'light'
const logs = ['12:34:56.000 I sample: Alpha\n12:34:56.001 E sample: Beta']
ipcMain.handle('getLanguage', () => language)
ipcMain.handle('getTheme', () => theme)
ipcMain.handle('isCustomTitlebar', () => false)
ipcMain.handle('getLogs', (event, id) => {
  if (id) event.sender.send('terminalLogBoundary', id)
  return logs
})
ipcMain.handle('getProcessData', () => [
  { name: 'Sample', pid: 22, type: 'Renderer', cpu: 2, memory: 21, creationTime: 5, managed: true },
])
ipcMain.handle('getCpuAndMem', () => ({ cpu: 2, memory: 21 }))

function inspectWindow() {
  const view = document.querySelector('[data-tool-window]')
  return {
    title: view?.querySelector('h1')?.innerText,
    language: document.documentElement.lang,
    theme: view?.dataset.theme,
    dark: document.body.classList.contains('-theme-with-dark-background'),
    color: getComputedStyle(document.body).backgroundColor,
    actions: [...document.querySelectorAll('button')].map(button => button.innerText),
    text: view?.innerText,
    fits: view?.scrollWidth <= view?.clientWidth,
  }
}

function selectLogs() {
  document.querySelector('[role="region"]').dispatchEvent(new KeyboardEvent('keydown', {
    key: 'a', ctrlKey: true, bubbles: true, cancelable: true,
  }))
  return window.getSelection().toString()
}

async function verify(page, width, height, titles, actions) {
  language = 'en-US'
  theme = 'light'
  const win = new BrowserWindow({
    width, height, show: false,
    webPreferences: {
      contextIsolation: true, nodeIntegration: false, sandbox: false,
      preload: path.resolve('dist/preload/index.js'),
    },
  })
  const contents = win.webContents
  const errors = []
  contents.on('console-message', event => {
    if (event.level === 'error') errors.push(event.message)
  })
  try {
    await win.loadFile(path.resolve('dist/renderer/index.html'), { query: { page } })
    for (const [i, locale] of ['en-US', 'zh-CN'].entries()) {
      language = locale
      contents.send('updateLanguage', language)
      for (const mode of ['light', 'dark']) {
        theme = mode
        contents.send('updateTheme')
        const expected = page === 'terminal' ? 'Beta' : 'Sample'
        let state
        for (let attempt = 0; attempt < 80; attempt++) {
          await delay(100)
          state = await contents.executeJavaScript('(' + inspectWindow + ')()')
          if (state.title === titles[i] && state.theme === theme &&
              state.dark === (theme === 'dark') && state.text?.includes(expected)) break
        }
        assert.equal(state.language, language)
        assert.equal(state.title, titles[i])
        assert.equal(state.theme, theme)
        assert.equal(state.dark, theme === 'dark')
        assert.ok(state.fits && state.actions.includes(actions[i]) && state.text.includes(expected))
        if (page === 'terminal') {
          assert.deepEqual(await contents.executeJavaScript('main.getLogs()'), logs)
          assert.match(await contents.executeJavaScript('(' + selectLogs + ')()'), /Alpha[\s\S]*Beta/)
        }
        console.log(page, language, theme, state.title, state.color)
      }
    }
    assert.deepEqual(errors, [])
  } finally {
    win.destroy()
  }
}

app.whenReady().then(async () => {
  await verify('terminal', 960, 640, ['Application Logs', '应用日志'], ['Copy results', '复制结果'])
  await verify('process', 640, 480, ['Process Manager', '进程管理器'], ['Stop', '停止'])
  app.exit(0)
}).catch(error => {
  console.error(error)
  app.exit(1)
})
