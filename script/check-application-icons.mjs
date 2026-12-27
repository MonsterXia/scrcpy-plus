// SPDX-License-Identifier: MIT
// Production preload and renderer in Electron. Device replies come from fixture IPC handlers.
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import path from 'node:path'
import { _electron } from 'playwright-core'

const require = createRequire(import.meta.url)
const parent = path.resolve('.superpowers/application-icons')
await mkdir(parent, { recursive: true })
const dir = await mkdtemp(path.join(parent, 'run-'))
const main = path.join(dir, 'main.cjs')
await writeFile(main, "require('electron').app.whenReady()")
process.env.TEMP = process.env.TMP = dir
const env = { ...process.env }
delete env.ELECTRON_RUN_AS_NODE
const app = await _electron.launch({ executablePath: require('electron'), env,
  args: [main, '--user-data-dir=' + path.join(dir, 'profile')] })
try {
  const label = '<Notes> A&B 应用程序 Long label'
  await app.evaluate(({ ipcMain, BrowserWindow }, { label, preload, html }) => {
    globalThis.fixture = { language:'en-US', theme:'light', opens:[], menu:[] }
    const target = { key:'icons-test', name:'Icons fixture', platform:'harmony', state:'ready', connectionGeneration:7 }
    const ids = Array.from({length:120}, (_,i) => 'io.example.app.' + i)
    const settings = { panel:'application' }
    const handlers = {
      isCustomTitlebar: () => false, getLanguage: () => fixture.language, getTheme: () => fixture.theme,
      getSettingsStore: () => undefined, getMainStore: key => settings[key],
      setMainStore: (key,value) => { settings[key] = value },
      getDevices: () => ({targets:[target], errors:[]}), setMemStore: () => {},
      getBundles: () => ({ names:ids, scope:{platform:'harmony',connectionGeneration:7} }), getBundleInfos: (_key,names) => names.map(bundleName => ({
        bundleName, label: bundleName === ids[0] ? label : 'App ' + bundleName.split('.').pop(),
        icon:'', versionName:'1', system:false, launchEntry:'EntryAbility', releaseType:'Release',
      })),
      startBundle: (...args) => fixture.opens.push(args),
      showContextMenu: (_x,_y,menu) => { fixture.menu = menu },
    }
    for (const [name, fn] of Object.entries(handlers)) ipcMain.handle(name, (_event,...args) => fn(...args))
    const win = new BrowserWindow({ width:1050,height:650,show:false,
      webPreferences:{preload, sandbox:false, contextIsolation:true, nodeIntegration:false} })
    void win.loadFile(html)
  }, { label, preload:path.resolve('dist/preload/index.js'), html:path.resolve('dist/renderer/index.html') })
  const page = await app.firstWindow({timeout:12000})
  page.setDefaultTimeout(8000)
  const errors = []
  page.on('pageerror', err => { errors.push(err.message); console.error(err.message) })
  const panel = page.locator('[data-application]')
  const list = panel.locator('.luna-icon-list')
  const icon = panel.locator('[data-application-item="io.example.app.0"]')
  const name = icon.locator('.luna-icon-list-name-wrapper')
  await page.waitForFunction(() => document.querySelectorAll('[data-application-item]').length === 120)
  await name.waitFor()
  for (const language of ['en-US','zh-CN']) {
    const dict = require('../src/common/langs/' + language + '.json')
    const colors = []
    for (const theme of ['light','dark']) {
      await app.evaluate(({ BrowserWindow }, [language,theme]) => {
        Object.assign(fixture, {language,theme,menu:[],opens:[]})
        const contents = BrowserWindow.getAllWindows()[0].webContents
        contents.send('updateTheme',theme)
        contents.send('updateLanguage',language)
      }, [language,theme])
      await panel.getByRole('heading',{name:dict.application, exact:true}).waitFor()
      await page.waitForFunction(theme => document.querySelector('.luna-icon-list-theme-' + theme) &&
        document.body.classList.contains('-theme-with-dark-background') === (theme === 'dark'), theme)
      assert.equal(await list.locator('[data-application-item]').count(),120)
      assert.equal(await name.textContent(),label)
      assert.equal(await name.locator('..').getAttribute('title'),label)
      assert.equal(await name.locator('notes').count(),0)
      const labelStyle = await name.evaluate(el => {
        const style = getComputedStyle(el)
        return { color:style.color, line:parseFloat(style.lineHeight), height:el.getBoundingClientRect().height }
      })
      assert.ok(labelStyle.height > labelStyle.line && labelStyle.height <= labelStyle.line * 2 + 1)
      colors.push(labelStyle.color)
      assert.ok(await icon.locator('img').evaluate(img => img.complete && img.naturalWidth > 0))
      await icon.focus()
      await page.keyboard.press('ArrowDown')
      assert.equal(await page.evaluate(() => document.activeElement.dataset.applicationItem),'io.example.app.1')
      await page.keyboard.press('ArrowUp')
      await page.keyboard.press('Enter')
      const drawer = page.getByRole('dialog')
      await drawer.getByText(label,{exact:true}).first().waitFor()
      await drawer.getByRole('button',{name:dict.appFavoriteAdd}).click()
      await drawer.getByRole('button',{name:dict.appFavoriteRemove}).waitFor()
      await page.keyboard.press('Escape')
      await page.waitForFunction(() => document.activeElement.dataset.applicationItem === 'io.example.app.0')
      const favorite = panel.locator('[data-favorite-launch="io.example.app.0"]')
      await favorite.click()
      await page.waitForFunction(() => !document.querySelector('[data-favorite-launch]').disabled)
      const launch = ['icons-test','io.example.app.0','EntryAbility',{connectionGeneration:7}]
      assert.deepEqual(await app.evaluate(() => fixture.opens), [launch])
      const image = await app.evaluate(async ({ BrowserWindow }) => {
        const frame = await BrowserWindow.getAllWindows()[0].webContents.capturePage()
        return frame.toPNG().toString('base64')
      })
      await writeFile(path.join(dir, language + '-' + theme + '-favorites.png'), Buffer.from(image, 'base64'))
      await panel.locator('[data-favorite-remove="io.example.app.0"]').click()
      await favorite.waitFor({state:'detached'})
      await name.click({position:{x:10,y:Math.floor(labelStyle.height - 3)}})
      // The first click selects the icon. Opening details is an explicit action.
      const pin = panel.locator('[data-action=pin]')
      await pin.click()
      await favorite.waitFor()
      assert.equal(await pin.getAttribute('aria-pressed'), 'true')
      await pin.click()
      await favorite.waitFor({state:'detached'})
      await panel.locator('[data-action=info]').click()
      await drawer.waitFor()
      await page.keyboard.press('Escape')
      await name.click({button:'right'})
      const menu = await app.evaluate(async () => {
        for (let i=0; i<50 && !fixture.menu.length; i++) await new Promise(r => setTimeout(r,20))
        return fixture.menu
      })
      assert.equal(menu[0].label,dict.bundleInfo)
      await app.evaluate(({BrowserWindow}, id) => BrowserWindow.getAllWindows()[0].webContents.send('clickContextMenu',id),menu[0].click)
      await drawer.waitFor()
      await page.keyboard.press('Escape')
      await name.dblclick()
      await page.waitForTimeout(300)
      assert.deepEqual(await app.evaluate(() => fixture.opens),[launch,launch])
      assert.equal(await drawer.count(),0)
      await panel.locator('[data-application-item="io.example.app.119"]').scrollIntoViewIfNeeded()
      assert.ok(await list.evaluate(el => el.scrollTop > 0))
      const search = panel.getByRole('searchbox')
      await search.fill('A&B')
      await page.waitForFunction(() => document.querySelectorAll('.luna-icon-list-item').length === 1)
      await search.fill('')
      await page.waitForFunction(() => document.querySelectorAll('.luna-icon-list-item').length === 120)
      await panel.locator('[data-action=list-view]').click()
      await list.waitFor({state:'detached'})
      await panel.locator('[data-action=grid-view]').click()
      await name.waitFor()
      console.log(language,theme,'120 icons, fallback image, label/title, keyboard/drawer focus, add/launch/remove favorite, menu callback, double click, scroll, filter, remount')
    }
    assert.notEqual(colors[0],colors[1])
  }
  assert.deepEqual(errors,[])
} finally {
  await app.close()
}
