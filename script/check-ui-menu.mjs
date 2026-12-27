// SPDX-License-Identifier: MIT
import assert from 'node:assert/strict'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { createRequire } from 'node:module'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { _electron } from 'playwright-core'

const require = createRequire(import.meta.url)
const root = process.cwd()
await mkdir('dist', { recursive: true })
const scratch = await mkdtemp(path.join(root, 'dist', 'menu-probe-'))
let application
try {
  // Exercise the DOM menu in a window that has no Electron presenter installed.
  const menuFile = path.join(scratch, 'menu.html')
  const cssUrl = pathToFileURL(require.resolve('@scrcpy-plus/ui-menu/css')).href
  const esmUrl = pathToFileURL(path.join(root, 'vendor/packages/ui-menu/esm/menu/index.js')).href
  await writeFile(menuFile, '<link rel="stylesheet" href="' + cssUrl + '"><main id="stage"><button id="trigger">Menu</button><button id="under">Outside</button></main>' +
    '<script type="module">import Menu from ' + JSON.stringify(esmUrl) + ';' +
    'window.outsideClicks=0;under.onclick=()=>window.outsideClicks++;' +
    'document.onkeydown=e=>{if(e.key==="f") { if(document.fullscreenElement) document.exitFullscreen(); else stage.requestFullscreen() }};' +
    'window.openTestMenu=(label,theme,x=24)=>{document.title="";trigger.focus();const menu=Menu.build([{label,submenu:[{label,click:()=>document.title=label}]}]);' +
    'menu.setOption("theme",theme);menu.show(x,36)};</script>')
  const boot = path.join(scratch, 'boot.cjs')
  await writeFile(boot, "const {app,BrowserWindow}=require('electron');" +
    "app.setPath('userData',"+JSON.stringify(path.join(scratch, 'profile'))+");" +
    "app.whenReady().then(()=>new BrowserWindow({width:360,height:260}).loadFile("+JSON.stringify(menuFile)+"));")
  application = await _electron.launch({ executablePath: require('electron'), args: [boot] })
  const standalone = await application.firstWindow()
  await standalone.waitForFunction(() => typeof window.openTestMenu === 'function')
  for (const language of ['en-US', 'zh-CN']) {
    const colors = []
    for (const theme of ['light', 'dark']) {
      const label = language === 'zh-CN' ? '名称' : 'Name'
      await standalone.evaluate(([text, theme]) => window.openTestMenu(text, theme), [label, theme])
      const menu = standalone.getByRole('menu')
      colors.push(await menu.evaluate(el => getComputedStyle(el).backgroundColor))
      await standalone.keyboard.press('ArrowDown')
      await standalone.keyboard.press('ArrowRight')
      await standalone.keyboard.press('ArrowDown')
      await standalone.keyboard.press('Enter')
      await menu.waitFor({ state: 'hidden' })
      assert.equal(await standalone.title(), label)
      assert.equal(await standalone.locator('#trigger').evaluate(el => el === document.activeElement), true)
    }
    assert.notEqual(colors[0], colors[1])
  }

  await standalone.evaluate(() => window.openTestMenu('Edge', 'light', window.innerWidth))
  const parent = standalone.getByRole('menuitem', { name: 'Edge' })
  const bounds = await parent.boundingBox()
  await parent.hover()
  const child = standalone.getByRole('menu').last()
  const childBounds = await child.boundingBox()
  assert.ok(childBounds.x + childBounds.width <= bounds.x + 1, 'submenu opens left of the parent item')
  if (process.platform === 'darwin') {
    // Cocoa finishes the window animation after Chromium changes fullscreenElement.
    await application.evaluate(({ BrowserWindow }) => {
      const [window] = BrowserWindow.getAllWindows()
      window.once('enter-full-screen', () => window.webContents.executeJavaScript('window.nativeFullscreenReady = true'))
    })
  }
  await standalone.keyboard.press('f')
  if (process.platform === 'darwin') await standalone.waitForFunction(() => window.nativeFullscreenReady)
  await standalone.waitForSelector('#stage:fullscreen > .ui-menu-glass-pane')
  await standalone.keyboard.press('f')
  await standalone.waitForSelector('body > .ui-menu-glass-pane')
  await standalone.keyboard.press('Escape')
  await standalone.getByRole('menu').waitFor({ state: 'hidden' })
  await standalone.evaluate(() => window.openTestMenu('Outside', 'light', window.innerWidth))
  const outside = await standalone.locator('#under').boundingBox()
  await standalone.mouse.click(outside.x + 3, outside.y + 3)
  assert.equal(await standalone.getByRole('menu').count(), 0)
  assert.equal(await standalone.evaluate(() => window.outsideClicks), 0)
  await standalone.locator('#under').click()
  assert.equal(await standalone.evaluate(() => window.outsideClicks), 1)
  console.log('Standalone submenus, keyboard, focus, themes, both locales, fullscreen and outside dismissal passed')
} finally {
  try { await application?.close() } finally { await rm(scratch, { recursive: true, force: true, maxRetries: 3 }) }
}
