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
  const cssUrl = pathToFileURL(require.resolve('luna-menu/css')).href
  const esmUrl = pathToFileURL(path.join(root, 'vendor/packages/luna-menu/esm/menu/index.js')).href
  await writeFile(menuFile, '<link rel="stylesheet" href="' + cssUrl + '"><button id="trigger">Menu</button>' +
    '<script type="module">import Menu from ' + JSON.stringify(esmUrl) + ';' +
    'window.openTestMenu=(label,theme)=>{document.title="";trigger.focus();const menu=Menu.build([{label,submenu:[{label,click:()=>document.title=label}]}]);' +
    'menu.setOption("theme",theme);menu.show(24,36)};</script>')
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

  console.log('Standalone submenu, keyboard, focus, foreground/background themes and both locales passed')
} finally {
  try { await application?.close() } finally { await rm(scratch, { recursive: true, force: true, maxRetries: 3 }) }
}
