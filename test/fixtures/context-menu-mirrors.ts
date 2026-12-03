// Local pages exercise the production preload, window registry, IPC and merge/split code.
import { app, Menu, screen } from 'electron'
import type { BrowserWindow, Display } from 'electron'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { create, type MirrorWindow } from 'share/main/lib/window'
import { init } from 'share/main/lib/ipc'
import { init as initTheme } from 'share/main/lib/theme'
import { showMergedMirrors, closeMergedMirrors } from '../../src/main/window/mergedMirrors'

async function popup(owner: MirrorWindow, host: BrowserWindow, layout: string, nativeInput: string | undefined) {
  const view = owner.mirrorView!
  const origin = view.getBounds()
  if (host === owner) assert.deepEqual([origin.x, origin.y], [0, 0], layout)
  // The top 28 px of a merged macOS tile are above the host content.
  const x = Math.round(origin.x + 10.6), y = Math.round(origin.y + 100.2)
  assert.ok(x >= 0 && y >= 0 && x < host.getContentSize()[0] && y < host.getContentSize()[1])
  const original = Menu.prototype.popup
  const action = layout === 'independent' ? 'escape' : 'choose'
  let shown = false, closed = false
  let input: Promise<unknown> | undefined
  const dismissed = new Promise<void>((resolve, reject) => {
    Menu.prototype.popup = function (options) {
      assert.equal(options?.window, host)
      assert.deepEqual([options.x, options.y], [x, y])
      this.once('menu-will-show', () => {
        shown = true
        if (nativeInput) {
          const bounds = host.getContentBounds()
          input = promisify(execFile)(nativeInput, [String(process.pid), action,
            String(bounds.x + x), String(bounds.y + y), 'Mirror command'])
          input.catch(reject)
        } else {
          setImmediate(() => this.closePopup(host))
        }
      })
      this.once('menu-will-close', () => { closed = true })
      return original.call(this, { ...options, callback: resolve })
    }
  })
  try {
    await Promise.all([dismissed, view.webContents.executeJavaScript(
      "main.showContextMenu(10.6, 100.2, [{ label: 'Mirror command', click: 'mirror-command' }])",
    )])
    await input
    assert.ok(shown && closed, layout)
    return { layout, origin: [origin.x, origin.y], popup: [x, y],
      host: host === owner ? 'independent' : 'merged', shownAndClosed: true,
      dismissal: nativeInput ? action : 'closePopup' }
  } finally {
    Menu.prototype.popup = original
  }
}

app.whenReady().then(async () => {
  const scenario = process.env.MIRROR_MENU_SCENARIO!
  assert.ok(['all', 'independent', 'right tile', 'split'].includes(scenario))
  initTheme()
  init()
  const sources = (['android', 'harmony'] as const).map(platform => ({
    platform, deviceKey: platform, heading: { name: platform, detail: 'fixture' },
    window: create({ name: platform, detachable: true, customTitlebar: false, width: 400, height: 480,
      minWidth: 200, minHeight: 200 }),
  }))
  for (const { window } of sources) {
    const contents = window.mirrorView!.webContents
    await contents.loadURL('data:text/html,<title>Menu fixture</title>')
    await contents.executeJavaScript("window.commands = []; main.on('clickContextMenu', id => commands.push(id)); void 0")
    window.show()
  }
  const owner = sources[1].window
  const document = owner.mirrorView!.webContents
  const cases: (Awaited<ReturnType<typeof popup>> & { callbacks: string[][]; display?: { x: number; y: number; scale: number } })[] = []
  const allDisplays = process.env.MIRROR_MENU_ALL_DISPLAYS === '1'
  const connected = screen.getAllDisplays()
  if (allDisplays) assert.ok(new Set(connected.map(display => display.scaleFactor)).size > 1,
    'Two displays with different scale factors required')
  const displays = allDisplays ? connected : [undefined]
  const nativeInput = process.env.MIRROR_MENU_NATIVE_INPUT
  const expectedCommands: string[] = []
  async function moveToDisplay(host: BrowserWindow, display: Display) {
    const { x, y, width, height } = display.workArea
    const bounds = host.getBounds()
    host.setBounds({ x: x + Math.max(0, Math.floor((width - bounds.width) / 2)),
      y: y + Math.max(0, Math.floor((height - bounds.height) / 2)),
      width: Math.min(bounds.width, width), height: Math.min(bounds.height, height) })
    const deadline = Date.now() + 5000
    while (screen.getDisplayMatching(host.getBounds()).id !== display.id ||
           await document.executeJavaScript('devicePixelRatio') !== display.scaleFactor) {
      assert.ok(Date.now() < deadline, 'Mirror did not adopt the destination display scale')
      await new Promise(resolve => setTimeout(resolve, 25))
    }
  }
  async function check(layout: string, host: BrowserWindow) {
    if (scenario !== 'all' && scenario !== layout) return
    for (const display of displays) {
      if (display) await moveToDisplay(host, display)
      const result = await popup(owner, host, layout, nativeInput)
      if (nativeInput && layout !== 'independent') expectedCommands.push('mirror-command')
      const callbacks = await Promise.all(sources.map(({ window }) =>
        window.mirrorView!.webContents.executeJavaScript('window.commands')))
      assert.deepEqual(callbacks, [[], expectedCommands])
      cases.push({ ...result, callbacks, display: display && {
        x: display.bounds.x, y: display.bounds.y, scale: display.scaleFactor,
      } })
    }
  }
  await check('independent', owner)
  if (scenario !== 'independent') {
    showMergedMirrors(() => sources)
    assert.ok(owner.mirrorHost && owner.mirrorView!.getBounds().x > 0)
    await check('right tile', owner.mirrorHost)
    if (scenario !== 'right tile') {
      closeMergedMirrors()
      assert.equal(owner.mirrorHost, undefined)
      assert.equal(owner.mirrorView!.webContents, document)
      await check('split', owner)
    }
  }
  writeFileSync(join(__dirname, '..', scenario + '.json'), JSON.stringify({
    electron: process.versions.electron, cases,
  }))
  app.exit(0)
}).catch(error => { console.error(error); app.exit(1) })
