// SPDX-License-Identifier: MIT
// Run in Electron so measurements, scroll events and canvas use the native renderer.
const fs = require('node:fs')
const path = require('node:path')
const { build } = require('esbuild')
const { app, BrowserWindow, ipcMain } = require('electron')
const root = path.resolve(__dirname, '..')
const area = path.join(root, '.superpowers')
fs.mkdirSync(area, { recursive: true })
const profile = fs.mkdtempSync(path.join(area, 'stream-check-'))
app.setPath('userData', profile)
const group = process.argv[2]
if (!['list', 'log', 'monitor'].includes(group))
  throw Error('Specify list, log or monitor')
const output = path.join(profile, 'check.js')
const entry = path.join(root, 'test/fixtures/ui-stream', group + '.js')
async function bundle() {
  const result = await build({
    entryPoints: [entry],
    outfile: output,
    bundle: true,
    format: 'iife',
    globalName: 'Checks',
    define: { 'process.env.NODE_ENV': '"production"', module: 'undefined' },
    metafile: true,
    write: true,
    plugins: [
      {
        name: 'workspace-boundaries',
        setup(builder) {
          const fixtures = path.dirname(entry)
          builder.onResolve({ filter: /^(\.\.\/){1,2}store$/ }, (args) => {
            if (/[/\\](DeviceLogs|Graph|useLogStream)\.tsx?$/.test(args.importer))
              return { path: path.join(fixtures, 'store.js') }
          })
          builder.onResolve(
            { filter: /^(@scrcpy-plus\/utilities\/copy|share\/renderer\/lib\/contextMenu)$/ },
            (args) => {
              if (args.path === '@scrcpy-plus/utilities/copy')
                return { path: 'copy', namespace: 'log-actions' }
              return { path: 'menu', namespace: 'log-actions' }
            },
          )
          builder.onLoad(
            { filter: /.*/, namespace: 'log-actions' },
            (args) => ({
              contents:
                args.path === 'copy'
                  ? 'export default text => window.copied = text'
                  : 'export default (event, items) => window.lastMenu = items',
            }),
          )
          builder.onLoad({ filter: /\.scss$/ }, (args) => ({
            contents: require('sass').compile(args.path, {
              logger: require('sass').Logger.silent,
            }).css,
            loader: args.path.endsWith('.module.scss') ? 'local-css' : 'css',
          }))
        },
      },
    ],
  })
  fs.writeFileSync(
    path.join(profile, 'inputs.json'),
    JSON.stringify(Object.keys(result.metafile.inputs), null, 2),
  )
}
fs.writeFileSync(
  path.join(profile, 'check.html'),
  '<meta charset="utf-8"><link rel="stylesheet" href="check.css"><div id="host"></div><script src="check.js"></script>',
)
fs.writeFileSync(
  path.join(profile, 'preload.cjs'),
  `
  const {contextBridge,ipcRenderer}=require('electron')
  contextBridge.exposeInMainWorld('measureProcess',()=>ipcRenderer.invoke('stream-check-metrics'))
  contextBridge.exposeInMainWorld('zoomProcess',factor=>ipcRenderer.invoke('stream-check-zoom',factor))
  contextBridge.exposeInMainWorld('readLogDownload',()=>ipcRenderer.invoke('stream-log-download'))
`,
)
ipcMain.handle('stream-check-zoom', (event, factor) => {
  if ([1, 1.25, 1.5].includes(factor)) event.sender.setZoomFactor(factor)
})
async function installMetrics() {
  const sampler = path.join(profile, 'metrics.cjs')
  await build({
    stdin: {
      contents: "export {getCpuAndMem} from './src/share/main/window/process'",
      resolveDir: root,
    },
    outfile: sampler,
    bundle: true,
    platform: 'node',
    format: 'cjs',
    external: ['electron'],
    define: { 'import.meta.env.MODE': '"production"' },
    plugins: [
      {
        name: 'unused-window-entry',
        setup(builder) {
          builder.onResolve({ filter: /^\.\.\/lib\/window$/ }, () => ({
            path: 'window',
            namespace: 'unused',
          }))
          builder.onLoad({ filter: /.*/, namespace: 'unused' }, () => ({
            contents:
              'export function create(){throw Error("unexpected window creation")} export function loadPage(){throw Error("unexpected navigation")}',
          }))
        },
      },
    ],
  })
  ipcMain.handle('stream-check-metrics', require(sampler).getCpuAndMem)
}
async function check(locale, theme) {
  const win = new BrowserWindow({
    show: false,
    width: 890,
    height: 620,
    webPreferences: {
      partition: 'stream-' + locale + '-' + theme,
      preload: path.join(profile, 'preload.cjs'),
      backgroundThrottling: false,
    },
  })
  try {
    if (group === 'log') {
      let next
      ipcMain.handle('stream-log-download', () => new Promise((resolve, reject) => {
        next = { resolve, reject }
        setTimeout(() => reject(Error('No completed log download')), 10000).unref()
      }))
      win.webContents.session.on('will-download', (_, item) => {
        const file = path.join(profile, locale + '-' + theme + '-' + item.getFilename())
        item.setSavePath(file)
        const request = next
        next = undefined
        item.once('done', (_, state) => {
          if (state !== 'completed') request.reject(Error(state))
          else request.resolve(fs.readFileSync(file, 'utf8'))
        })
      })
    }
    await win.loadFile(path.join(profile, 'check.html'))
    const result = await win.webContents.executeJavaScript(`(async () => {
      const locale = ${JSON.stringify(locale)}, theme = ${JSON.stringify(theme)}
      document.documentElement.lang = locale
      const host = document.querySelector('#host')
      const assert = (condition, message) => { if (!condition) throw Error(message) }
      const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
      const until = async (fn, label) => {
        const end = performance.now() + 20000
        while (!fn()) { assert(performance.now() < end, label); await sleep(25) }
      }
      return Object.values(Checks)[0]({host, theme, locale, assert, until, sleep})
    })()`)
    console.log(
      JSON.stringify({
        group,
        locale,
        theme,
        electron: process.versions.electron,
        result,
      }),
    )
  } finally {
    if (group === 'log') ipcMain.removeHandler('stream-log-download')
    win.destroy()
  }
}
app.on('window-all-closed', () => {})
app
  .whenReady()
  .then(async () => {
    await bundle()
    if (group === 'monitor') await installMetrics()
    if (group === 'list') await check('en-US', 'light')
    else
      for (const locale of ['en-US', 'zh-CN'])
        for (const theme of ['light', 'dark']) await check(locale, theme)
    app.quit()
  })
  .catch((error) => {
    console.error(error)
    app.exit(1)
  })
