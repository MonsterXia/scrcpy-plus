// SPDX-License-Identifier: MIT
// Run after build:vendor. --baseline verifies the contracts present in 87e36e54.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { build } from 'esbuild'
import { _electron } from 'playwright-core'

const root = process.cwd()
const parent = path.join(root, '.superpowers', 'icons-probe')
await mkdir(parent, { recursive: true })
const dir = await mkdtemp(path.join(parent, 'run-'))
process.env.TEMP = process.env.TMP = dir
const baseline = process.argv.includes('--baseline')
const require = createRequire(import.meta.url)
await build({
  stdin: { contents: `
    import List from '@scrcpy-plus/ui-icon-list'
    import Drag from '@scrcpy-plus/ui-drag-selector'
    import '@scrcpy-plus/ui-icon-list/css'
    import '@scrcpy-plus/ui-drag-selector/css'
    window.mount = (locale, theme, multiSelections) => {
      document.documentElement.lang = locale
      const label = locale === 'en-US' ? 'A long application name' : '很长的应用程序名称'
      const data = Array.from({length: 96}, (_, i) => ({
        name: label + ' ' + i + ' &amp; B',
        src: 'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg"/%3E',
        style: {borderRadius:'20%'}
      }))
      window.list = new List(document.querySelector('#list'), {multiSelections, theme})
      list.setIcons(data)
      window.events = []
      for (const event of ['click', 'dblclick', 'contextmenu', 'select', 'deselect']) {
        list.on(event, (...args) => events.push([event, args.at(-1)?.data?.name]))
      }
      window.drag = new Drag(document.querySelector('#drag'), {theme})
      window.hits = []
      for (const event of ['select','change']) drag.on(event, () =>
        hits.push([event, drag.isSelected(document.querySelector('#hit'))]))
    }
  `, resolveDir: root },
  bundle: true, outfile: path.join(dir, 'probe.js'), platform: 'browser',
})
await writeFile(path.join(dir, 'index.html'), `<!DOCTYPE html><meta charset="utf-8">
<link rel="stylesheet" href="probe.css"><style>#list{width:360px;height:200px}#drag{height:90px;overflow:auto}#hit{position:absolute;left:50px;top:40px;width:30px;height:30px}</style>
<div id="list"></div><div id="drag"><span id="hit"></span></div><script src="probe.js"></script>`)
await writeFile(path.join(dir, 'main.cjs'), `const {app,BrowserWindow}=require('electron')
app.whenReady().then(()=>{const w=new BrowserWindow({show:false,width:650,height:450});w.loadFile(require('path').join(__dirname,'index.html'))})`)
const env = { ...process.env, TEMP: dir, TMP: dir }
delete env.ELECTRON_RUN_AS_NODE
const app = await _electron.launch({ executablePath: require('electron'), env,
  args: [path.join(dir, 'main.cjs'), '--user-data-dir=' + path.join(dir, 'profile')] })
try {
  const page = await app.firstWindow()
  page.setDefaultTimeout(6000)
  const items = page.locator('.ui-icon-list-item')
  const names = page.locator('.ui-icon-list-name-wrapper')
  const selected = page.locator('.ui-icon-list-selected')
  for (const locale of ['en-US', 'zh-CN']) {
    for (const theme of ['light', 'dark']) {
      await page.evaluate(([locale, theme]) => mount(locale, theme, false), [locale, theme])
      assert.equal(await items.count(), 96)
      assert.equal(await page.locator('#list').evaluate(e => e.classList.contains('ui-icon-list-theme-' + list.getOption('theme'))), true)
      const name = await names.first().innerText()
      assert.ok(name.endsWith('0 & B'))
      await names.first().click()
      await page.waitForFunction(() => events.some(e => e[0] === 'click'))
      assert.equal(await selected.count(), 1)
      await names.nth(1).dblclick()
      await page.waitForTimeout(260)
      const clicks = await page.evaluate(() => events.filter(e => ['click', 'dblclick'].includes(e[0])).map(e => e[0]))
      assert.deepEqual(clicks, ['click', 'dblclick'])
      await names.nth(2).click({button:'right'})
      assert.ok(await page.evaluate(() => events.at(-1)[0] === 'contextmenu'))
      await items.last().scrollIntoViewIfNeeded()
      assert.ok(await page.locator('#list').evaluate(e => e.scrollTop > 0))
      assert.ok((await names.last().innerText()).endsWith('95 & B'))
      const [before, after] = await page.locator('#list').evaluate(host => {
        const before = host.scrollTop
        list.setIcons(Array.from(host.querySelectorAll('.ui-icon-list-item'), item => item.icon.data))
        return [before, host.scrollTop]
      })
      assert.equal(after, before)
      await page.evaluate(() => list.setOption('filter', / 95 /))
      assert.equal(await items.count(), 1)
      await page.evaluate(() => list.clear())
      await page.evaluate(() => list.append({name:'append',src:''}))
      await names.filter({hasText:'append'}).waitFor({state:'hidden'})
      await page.evaluate(() => list.setOption('filter', ''))
      await names.filter({hasText:'append'}).waitFor()

      const bounds = await page.locator('#drag').boundingBox()
      await page.mouse.move(bounds.x+95,bounds.y+80)
      await page.mouse.down()
      await page.mouse.move(bounds.x+47,bounds.y+33)
      await page.mouse.up()
      assert.deepEqual(await page.evaluate(() => hits.at(-1)), ['change',true])
      assert.equal(await page.locator('.ui-drag-selector-select-area').count(), 0)
      await page.evaluate(() => { list.destroy(); drag.destroy() })
      await page.reload()
      console.log(locale, theme, '96 items, scroll, selection, name, double click, menu, filter, append, reverse drag')
    }
  }
  if (!baseline) {
    await page.evaluate(() => mount('en-US','light',true))
    await page.locator('#drag').evaluate(host => {
      const spacer = document.createElement('div')
      spacer.style.height = '500px'
      host.append(spacer)
      document.querySelector('#hit').style.top = '180px'
      host.scrollTop = 120
    })
    const dragBox = await page.locator('#drag').boundingBox()
    await page.mouse.move(dragBox.x + 44, dragBox.y + 30)
    await page.mouse.down()
    await page.mouse.move(dragBox.x + 88, dragBox.y + 82)
    await page.locator('#drag').evaluate(host => { host.scrollTop = 142 })
    await page.waitForFunction(() => document.querySelector('#drag').scrollTop === 142 &&
      Math.abs(parseFloat(document.querySelector('.ui-drag-selector-select-area').style.height) - 74) < 1)
    await page.mouse.up()
    assert.deepEqual(await page.evaluate(() => hits.at(-1)), ['change',true])
    const a = await items.nth(0).boundingBox()
    const b = await items.nth(1).boundingBox()
    await page.mouse.move(a.x-3,a.y+6)
    await page.mouse.down()
    await page.mouse.move(b.x+b.width/2,b.y+20,{steps:3})
    await page.mouse.up()
    assert.equal(await selected.count(),2)
    for (const [cancellation, secondPointer] of [
      ['pointercancel', false], ['blur', false], ['pointercancel', true], ['blur', true],
    ]) {
      const third = await items.nth(2).boundingBox()
      await page.mouse.move(third.x - 3, third.y + 2)
      await page.mouse.down()
      await page.mouse.move(third.x + 18, third.y + 23)
      assert.equal(await selected.count(),1)
      await page.evaluate(([reason, secondPointer]) => {
        if (secondPointer) document.querySelector('#list').dispatchEvent(new PointerEvent('pointerdown', {
          bubbles:true, pointerId:7, pointerType:'touch', button:0, clientX:45, clientY:45,
        }))
        if (reason === 'blur') window.dispatchEvent(new Event('blur'))
        else document.dispatchEvent(new PointerEvent('pointercancel', {pointerId:1}))
      }, [cancellation, secondPointer])
      assert.deepEqual(await selected.evaluateAll(nodes => nodes.map(n => n.icon.data.name)),
        await items.evaluateAll(nodes => nodes.slice(0, 2).map(n => n.icon.data.name)))
      await page.mouse.up()
      assert.equal(await selected.count(), 2)
    }
    await names.nth(2).click({modifiers:['ControlOrMeta']})
    assert.equal(await selected.count(),3)
    await names.nth(2).click({modifiers:['ControlOrMeta']})
    assert.equal(await selected.count(),2)
    await page.waitForTimeout(240)
    await names.first().evaluate(label => {
      events.length = 0
      label.click()
      list.destroy()
    })
    await page.waitForTimeout(240)
    assert.equal(await page.evaluate(() => events.filter(e => e[0]==='click').length),0)
    const d = await page.locator('#drag').boundingBox()
    await page.mouse.move(d.x+2,d.y+2)
    await page.mouse.down()
    await page.evaluate(() => drag.destroy())
    const count = await page.evaluate(() => hits.length)
    await page.mouse.move(d.x+70,d.y+70)
    await page.mouse.up()
    assert.equal(await page.evaluate(() => hits.length),count)
    assert.equal(await page.locator('.ui-drag-selector-select-area').count(),0)
    console.log('scroll during drag, multi-selection, platform modifier toggle, destroy during click and active drag')
  }
} finally {
  await app.close()
}
