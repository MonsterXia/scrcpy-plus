// SPDX-License-Identifier: MIT
// Invoke with Electron after building the renderer and preload.
const { app, BrowserWindow } = require('electron')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { buildSync } = require('esbuild')
const root = process.cwd()
const area = path.join(root, '.superpowers')
fs.mkdirSync(area, { recursive: true })
const profile = fs.mkdtempSync(path.join(area, 'process-window-'))
process.env.SCRCPY_PLUS_PROFILE = profile
app.setPath('userData', profile)
const bundle = path.join(profile, 'process-window.cjs')
const mainOutput = path.join(root, 'dist/main')
let showWin, getSettingsStore
try {
  buildSync({
    stdin: {
      resolveDir: root,
      contents: `
        import 'share/main'
        export {showWin} from './src/share/main/window/process'
        export {getSettingsStore} from './src/main/lib/store'
      `,
    },
    outfile: bundle,
    platform: 'node',
    format: 'cjs',
    bundle: true,
    external: ['electron'],
    loader: { '.svg': 'text' },
    define: {
      __dirname: JSON.stringify(mainOutput),
      'import.meta.env.MODE': '"production"',
      'import.meta.url': JSON.stringify(
        require('node:url').pathToFileURL(path.join(mainOutput, 'index.js')).href,
      ),
    },
  })
  const entry = require(bundle)
  showWin = entry.showWin
  getSettingsStore = entry.getSettingsStore
} catch (error) {
  console.error(error)
  app.exit(1)
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const titles = Object.fromEntries(
  ['en-US', 'zh-CN'].map((locale) => [
    locale,
    require(path.join(root, 'src/share/common/langs', locale + '.json')),
  ]),
)
async function until(read, label) {
  for (let attempt = 0; attempt < 150; attempt++) {
    const value = await read()
    if (value) return value
    await sleep(100)
  }
  throw Error(label)
}
app.on('window-all-closed', () => {})
app
  .whenReady()
  .then(async () => {
    const mainWindow = new BrowserWindow({ show: false })
    for (const locale of ['en-US', 'zh-CN'])
      for (const theme of ['light', 'dark']) {
        const settings = getSettingsStore()
        settings.set('language', locale)
        settings.set('theme', theme)
        showWin()
        const win = BrowserWindow.getAllWindows().find(
          (window) => window !== mainWindow,
        )
        const read = (js) => win.webContents.executeJavaScript(js)
        const ready = await until(async () => {
          if (!win.webContents.getURL().includes('page=process')) return false
          return read(`(() => {
        const root = document.querySelector('[data-tool-window]')
        if(!root || !document.querySelector('.ui-performance-monitor-value')?.textContent.endsWith('%')) return false
        return {title:root.querySelector('h1').textContent, theme:root.dataset.theme, lang:document.documentElement.lang,
          labels:[...document.querySelectorAll('.ui-performance-monitor-title')].map(e=>e.textContent),
          values:[...document.querySelectorAll('.ui-performance-monitor-value')].map(e=>e.textContent)}
      })()`)
        }, 'production process manager did not show both charts')
        assert.equal(ready.title, titles[locale].processManager)
        assert.equal(ready.theme, theme)
        assert.equal(ready.lang, locale)
        assert.deepEqual(ready.labels, ['CPU', titles[locale].memory])
        assert.match(ready.values[1], /^[\d.]+GB$/)
        // The first Windows process snapshot can precede a usable CPU counter.
        // Give it a full production polling interval before reading the bridge.
        await sleep(2000)
        let metrics
        await until(async () => {
          metrics = await read('main.getCpuAndMem()')
          return (
            metrics.memory > 0 &&
            Number.isFinite(metrics.cpu) &&
            metrics.cpu >= 0
          )
        }, 'native CPU / working set sample')
        const baseRatio =
          (await read('devicePixelRatio')) / win.webContents.getZoomFactor()
        for (const zoom of [1, 1.25, 1.5, 1]) {
          win.webContents.setZoomFactor(zoom)
          await until(
            () =>
              read(
                `Math.abs(devicePixelRatio - ${baseRatio * zoom}) < 0.02 && [...document.querySelectorAll('.ui-performance-monitor-chart')].every(c => c.height === Math.round(46 * devicePixelRatio))`,
              ),
            'native canvas zoom',
          )
        }
        const closed = new Promise((resolve) => win.once('closed', resolve))
        win.close()
        await closed
        assert.deepEqual(BrowserWindow.getAllWindows(), [mainWindow])
        await new Promise((resolve) => setImmediate(resolve))
        console.log(JSON.stringify({ locale, theme, ...ready, closed: true }))
      }
    mainWindow.destroy()
    app.quit()
  })
  .catch((error) => {
    console.error(error)
    app.exit(1)
  })
