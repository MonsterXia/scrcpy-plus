// Two local documents use the production preload, window registry, IPC and merge/split code.
import { app, Menu } from 'electron'
import type { BrowserWindow } from 'electron'
import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { create, type MirrorWindow } from 'share/main/lib/window'
import { init } from 'share/main/lib/ipc'
import { init as initTheme } from 'share/main/lib/theme'
import { showMergedMirrors, closeMergedMirrors } from '../../src/main/window/mergedMirrors'

async function popup(owner: MirrorWindow, expectedHost: BrowserWindow, layout: string) {
  const view = owner.mirrorView!
  const origin = view.getBounds()
  const original = Menu.prototype.popup
  let observed: { hostId: number; x: number; y: number; shown: boolean }
  const closed = new Promise<void>(resolve => {
    Menu.prototype.popup = function (options) {
      assert.ok(options?.window && typeof options.x === 'number' && typeof options.y === 'number')
      const host = options.window
      observed = { hostId: host.id, x: options.x, y: options.y, shown: false }
      this.once('menu-will-show', () => { observed.shown = true })
      this.once('menu-will-close', () => resolve())
      setTimeout(() => this.closePopup(host), 200)
      return original.call(this, options)
    }
  })
  try {
    await Promise.all([closed, view.webContents.executeJavaScript(
      "main.showContextMenu(10.6, 20.2, [{ label: 'Mirror command', click: 'mirror-command' }])",
    )])
    assert.deepEqual(observed!, { hostId: expectedHost.id, x: Math.round(origin.x + 10.6),
      y: Math.round(origin.y + 20.2), shown: true })
    return { layout, origin: [origin.x, origin.y], popup: [observed!.x, observed!.y],
      host: expectedHost === owner ? 'independent' : 'merged', shownAndClosed: true }
  } finally {
    Menu.prototype.popup = original
  }
}

app.whenReady().then(async () => {
  initTheme()
  init()
  const sources = (['android', 'harmony'] as const).map(platform => ({
    platform, deviceKey: platform, heading: { name: platform, detail: 'fixture' },
    window: create({ name: platform, detachable: true, customTitlebar: false, width: 400, height: 480,
      minWidth: 200, minHeight: 200 }),
  }))
  for (const { window } of sources) {
    await window.mirrorView!.webContents.loadURL('data:text/html,<title>Menu fixture</title>')
    window.show()
  }
  const owner = sources[1].window
  const document = owner.mirrorView!.webContents
  const cases = [await popup(owner, owner, 'independent')]
  showMergedMirrors(() => sources)
  assert.ok(owner.mirrorView!.getBounds().x > 0, 'expected the second tile to have a horizontal offset')
  cases.push(await popup(owner, owner.mirrorHost!, 'right tile'))
  closeMergedMirrors()
  assert.equal(owner.mirrorView!.webContents, document)
  assert.equal(owner.mirrorHost, undefined)
  cases.push(await popup(owner, owner, 'split'))
  const result = { platform: process.platform, electron: process.versions.electron, sameDocumentAfterSplit: true, cases }
  writeFileSync(join(__dirname, '../result.json'), JSON.stringify(result, null, 2) + '\n')
  app.exit(0)
}).catch(error => { console.error(error); app.exit(1) })
