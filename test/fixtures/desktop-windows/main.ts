// SPDX-License-Identifier: MIT
import { app, BrowserWindow, ipcMain } from 'electron'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'
import { getWin } from 'share/main/lib/window'
import { showWin } from '../../../src/main/window/main'
import { checkScreencast } from './screencast'
import * as screencast from '../../../src/main/window/screencast'

async function until(check: () => boolean) {
  for (let i = 0; i < 120; i++) {
    if (check()) return
    await delay(50)
  }
  assert.ok(check(), String(check))
}

async function check() {
  await app.whenReady()
  ipcMain.handle('isCustomTitlebar', () => false)
  ipcMain.handle('getTheme', () => 'light')
  showWin()
  const workspace = getWin('main')!
  const evaluate = (js: string) => workspace.webContents.executeJavaScript(js)
  await once(workspace.webContents, 'did-finish-load')
  await until(() => workspace.isVisible())
  assert.deepEqual(workspace.getSize(), [980, 650])
  assert.deepEqual(workspace.getMinimumSize(), [960, 640])
  assert.equal(await evaluate("main.getMainStore('windowProbe')"), 'from disk')
  assert.equal(await evaluate("main.getSettingsStore('language')"), 'en-US')
  await evaluate(`window.changes = []; main.on('changeMainStore', (key, value) => changes.push([key,value]));
    main.on('changeSettingsStore', (key, value) => changes.push([key,value])); void 0`)
  for (let i = 0; i < 2; i++) {
    screencast.showWin({ key: 'window-fixture', name: 'Fixture', platform: 'harmony' as const, ohosVersion: '', sdkVersion: '' })
    const [mirror] = screencast.getWindows()
    await until(() => mirror.isVisible())
    mirror.focus()
    await until(() => mirror.isFocused())
    showWin()
    await until(() => workspace.isFocused())
    workspace.close()
    assert.ok(!workspace.isDestroyed() && !workspace.isVisible())
    app.emit(i === 0 ? 'activate' : 'second-instance')
    await until(() => workspace.isVisible() && workspace.isFocused())
    assert.ok(!mirror.isDestroyed())
    workspace.close()
    assert.ok(!workspace.isVisible())
    mirror.close()
    await until(() => workspace.isVisible())
    assert.deepEqual(BrowserWindow.getAllWindows().map(win => win.id), [workspace.id])
  }
  await evaluate("main.setMainStore('windowProbe', 'updated')")
  await evaluate("main.setSettingsStore('theme', 'dark')")
  assert.equal(await evaluate("main.getSettingsStore('theme')"), 'dark')
  assert.deepEqual(await evaluate('changes'), [['windowProbe', 'updated'], ['theme', 'dark']])
  assert.equal(await evaluate('main.getMirrorLayout()'), 'independent')
  await checkScreencast(workspace, until)
  const quitting = once(app, 'before-quit')
  app.once('will-quit', () => {
    assert.equal(BrowserWindow.getAllWindows().length, 0)
    console.log(JSON.stringify({ electron: process.versions.electron, restored: true, mirrorCloseCycles: 2, quit: true }))
  })
  workspace.close()
  await quitting
}
check().catch(error => { console.error(error); app.exit(1) })
