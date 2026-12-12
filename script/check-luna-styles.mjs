// Builds the public browser entries and exercises them in an isolated Electron window.
// Page callbacks run with DOM APIs and the globals provided by widgets.js and form.js.
/* global window, document, getComputedStyle, KeyboardEvent, MouseEvent,
   Tab, Setting, Palette, tabReact, settingReact, paletteReact, React, createRoot, flushSync, pathForm */
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { createRequire } from 'node:module'
import { build } from 'esbuild'
import { _electron } from 'playwright-core'
import * as sass from 'sass'
import { build as viteBuild } from 'vite'

const require = createRequire(import.meta.url)
const packages = ['tab', 'setting', 'command-palette']
const nativePicker = process.argv.includes('--macos-native-picker')
if (nativePicker) assert.equal(process.platform, 'darwin', 'Native picker mode requires macOS')
const label = process.argv[2] || 'candidate'
assert.match(label, /^[a-zA-Z0-9_-]+$/)
const dir = path.resolve('.superpowers', 'styles-' + label)
await fs.mkdir(dir, { recursive: true })
if (!process.argv.includes('--replay')) {
  const imports = packages.flatMap((name, i) => [
    `import * as js${i} from 'luna-${name}'`, `import * as react${i} from 'luna-${name}/react'`,
  ])
  const contents = imports.join('\n') + `
    import * as React from 'react'
    import {createRoot} from 'react-dom/client'
    import {flushSync} from 'react-dom'
    Object.assign(window, {Tab:js0.default, Setting:js1.default, Palette:js2.default,
      tabReact:react0, settingReact:react1, paletteReact:react2, React, createRoot, flushSync})
  `
  await build({ stdin: { contents, resolveDir: process.cwd() }, bundle: true, outfile: path.join(dir, 'widgets.js'),
    define: { 'process.env.NODE_ENV': '"production"' } })
  const styles = await Promise.all(packages.map(name => fs.readFile(require.resolve('luna-' + name + '/css'), 'utf8')))
  for (const file of ['src/share/renderer/luna.scss', 'src/renderer/luna.scss']) {
    styles.push(sass.compile(file, { logger: sass.Logger.silent }).css)
  }
  await fs.writeFile(path.join(dir, 'widgets.css'), styles.join('\n'))
}
const consumer = path.resolve('test/fixtures/luna-styles/setting-path.tsx')
if (!process.argv.includes('--replay')) await viteBuild({ logLevel: 'warn', define: { 'process.env.NODE_ENV': '"production"' }, build: {
  outDir: path.join(dir, 'form'),
  lib: { entry: consumer, name: 'pathForm', formats: ['iife'], fileName: () => 'form.js' },
  rollupOptions: { input: consumer, output: { assetFileNames: 'form[extname]' } },
} })
if (process.argv.includes('--prepare')) process.exit(0)
const hasForm = await fs.access(path.join(dir, 'form/form.js')).then(() => true, () => false)
if (nativePicker) assert.ok(hasForm, 'Build the directory picker fixture first')
const formAssets = hasForm ? '<link rel=stylesheet href=form/form.css><script defer src=form/form.js></script>' : ''
await fs.writeFile(path.join(dir, 'index.html'), '<meta charset=utf-8><link rel=stylesheet href=widgets.css><script defer src=widgets.js></script>' + formAssets + '<body class=custom-titlebar></body>')
const entry = path.join(dir, 'main.cjs')
await fs.writeFile(entry, `const {app, BrowserWindow} = require('electron')
app.setPath('userData', require('path').join(__dirname, 'profile'))
app.whenReady().then(() => { global.win = new BrowserWindow({width: 520, height: 700, show: false}); win.loadFile(require('path').join(__dirname, 'index.html')) })
`)
const app = await _electron.launch({ executablePath: require('electron'), args: [entry] })
try {
  const page = await app.firstWindow()
  page.on('pageerror', error => console.error(error.message))
  await page.waitForFunction(withForm => Boolean(window.Tab && (!withForm || window.pathForm)), hasForm, { timeout: 10000 })
  for (const locale of ['zh-CN', 'en-US']) for (const theme of ['light', 'dark']) {
    const result = await page.evaluate(async ({ locale, theme }) => {
      const check = (condition, message) => { if (!condition) throw Error(message) }
      const host = () => document.body.appendChild(document.createElement('div'))
      const key = (el, name, code, ctrlKey = false) => el.dispatchEvent(new KeyboardEvent('keydown', { key: name, keyCode: code, ctrlKey, bubbles: true, cancelable: true }))
      document.documentElement.lang = locale
      const title = locale === 'zh-CN' ? '设备设置' : 'Device settings'
      const extra = locale === 'zh-CN' ? '应用' : 'Applications'
      const eventLog = []
      const tab = new Tab(host(), { theme })
      for (const type of ['select', 'deselect', 'close']) tab.on(type, id => eventLog.push([type, id]))
      tab.append({ id: 'a', title })
      tab.insert(0, { id: 'b', title: extra, closeable: true })
      tab.select('b')
      const close = tab.container.querySelector('.luna-tab-close')
      check(close && close.getBoundingClientRect().width > 0, 'close glyph collapsed')
      let outsideClicks = 0
      const countClick = () => outsideClicks++
      document.body.addEventListener('click', countClick)
      close.click()
      check(outsideClicks === 0, 'close click propagation')
      tab.remove('a')
      check(tab.length === 1 && tab.container.querySelector('.luna-tab-selected').dataset.id === 'a', 'selected replacement')
      tab.setOption('height', 43)
      check(tab.container.getBoundingClientRect().height === 43, 'tab height')
      tab.deselect()
      check(eventLog.some(e => e[0] === 'close' && e[1] === 'b'), 'tab close event')
      tab.destroy()

      const setting = new Setting(host(), { theme })
      const changes = []
      setting.on('change', (...args) => changes.push(args))
      setting.appendTitle(title, 2)
      check(setting.appendSeparator() === setting.appendSeparator(), 'separator collapse')
      const input = setting.appendInput('text', '', title, '**bold**')
      const field = input.container.querySelector('input')
      field.value = title
      field.dispatchEvent(new Event('change', { bubbles: true }))
      input.disable()
      check(field.disabled && input.container.querySelector('strong'), 'input/description')
      input.enable()
      input.setValue('reset')
      const box = setting.appendCheckbox('check', false, title)
      box.container.querySelector('label').click()
      const select = setting.appendSelect('choice', 'x', title, { [extra]: 'x' })
      select.setOptions({ [title]: 'y' })
      select.setValue('y')
      const number = setting.appendNumber('size', 2, title, { min: 0, max: 8, range: true })
      number.setValue(6)
      check(number.container.querySelector('.luna-setting-range-track-progress').style.width === '75%', 'range progress')
      let clicked = 0
      setting.appendButton(title, () => clicked++).container.querySelector('button').click()
      for (const args of [[title], [title, extra]]) {
        let buttonEvent
        const model = setting.appendButton(...args, function(event) { buttonEvent = [this, event.origEvent] })
        const element = model.container.querySelector('button')
        element.click()
        check(buttonEvent[0] === element && buttonEvent[1] instanceof MouseEvent, 'both button overloads deliver original click')
      }
      const markup = setting.appendMarkdown('## ' + title + '\n\n**A** [link](https://example.org)\n\n<em>literal</em>')
      check(markup.container.querySelector('h2')?.textContent === title && markup.container.querySelector('strong') && !markup.container.querySelector('em'), 'markdown')
      const custom = document.createElement('button')
      setting.appendHtml(custom)
      setting.setOption('filter', item => item === input)
      check(setting.container.children.length === 1 && setting.container.contains(field), 'filter')
      setting.setOption('filter', '')
      check(clicked === 1 && changes.length === 2 && changes[0][2] === '' && changes[1][1] === true, 'change tuples')
      input.container.click()
      input.container.focus()
      check(getComputedStyle(input.container).outlineStyle === 'none', 'global setting focus override')
      setting.remove(input)
      setting.clear()
      setting.destroy()

      const palette = new Palette(host(), { theme, placeholder: title, commands: [
        { title, handler: () => clicked++ }, { title: extra, shortcut: 'ctrl+j', handler: () => clicked += 2 }
      ] })
      key(document, 'p', 80, true)
      const search = palette.container.querySelector('input')
      check(search === document.activeElement && search.placeholder === title, 'shortcut focus')
      check(getComputedStyle(palette.container).top === '31px', 'Windows titlebar offset')
      document.body.classList.add('platform-mac')
      check(getComputedStyle(palette.container).top === '28px', 'macOS titlebar rule')
      document.body.classList.remove('platform-mac', 'custom-titlebar')
      check(getComputedStyle(palette.container).top === '0px', 'ordinary titlebar')
      document.body.classList.add('custom-titlebar')
      const bodyStyle = getComputedStyle(palette.container.querySelector('.luna-command-palette-body'))
      check(bodyStyle.paddingTop === '4px' && bodyStyle.borderRadius === '2px' &&
        getComputedStyle(palette.container).zIndex === '1000', 'app palette geometry')
      outsideClicks = 0
      search.click()
      check(outsideClicks === 0, 'palette body click propagation')
      document.body.removeEventListener('click', countClick)
      const color = getComputedStyle(search).backgroundColor
      check(color === (theme === 'dark' ? 'rgb(20, 20, 20)' : 'rgb(255, 255, 255)'), 'palette theme color')
      key(search, 'ArrowDown', 40)
      key(search, 'Enter', 13)
      check(clicked === 3 && getComputedStyle(palette.container).display === 'none', 'palette selection')
      palette.show()
      search.value = extra.slice(0, 2)
      search.dispatchEvent(new Event('input', { bubbles: true }))
      check(palette.container.querySelectorAll('li').length === 1, 'filtered command')
      palette.container.querySelector('li').click()
      key(document, 'j', 74, true)
      check(clicked === 7, 'click and shortcut')
      palette.setOption('commands', [{title, shortcut: 'ctrl+k', handler: () => clicked++}])
      key(document, 'j', 74, true)
      key(document, 'k', 75, true)
      check(clicked === 8, 'command shortcut replacement')
      palette.show()
      search.value = 'xyz-unmatched'
      search.dispatchEvent(new Event('input', { bubbles: true }))
      check(getComputedStyle(palette.container.querySelector('ul')).display === 'none', 'empty results')
      palette.container.click()
      check(getComputedStyle(palette.container).display === 'none', 'outside click')
      palette.destroy()
      key(document, 'k', 75, true)
      check(clicked === 8, 'command shortcut cleanup')

      const shell = host()
      const root = createRoot(shell)
      const h = React.createElement
      const render = children => flushSync(() => root.render(children))
      let selected, closed = 0
      render(h(tabReact.default, { theme, onSelect: id => selected = id }, h(tabReact.LunaTabItem, {id: 'tab', title, selected: true})))
      const until = performance.now() + 3000
      while (!shell.querySelector('.luna-tab-selected') && performance.now() < until) await new Promise(resolve => setTimeout(resolve, 20))
      check(selected === 'tab' && shell.querySelector('.luna-tab-title')?.textContent === title, 'React tab')
      render(h(settingReact.default, { theme }, h(settingReact.LunaSettingMarkdown, {markdown: '**' + title + '**'}), h(settingReact.LunaSettingHtml, {}, h('button', {}, extra))))
      check(shell.querySelector('strong').textContent === title && shell.querySelector('button').textContent === extra, 'React setting markdown / html')
      const settingChanges = []
      const children = [
        h(settingReact.LunaSettingTitle, { key: 'title', title, level: 2 }),
        h(settingReact.LunaSettingSeparator, { key: 'sep1' }), h(settingReact.LunaSettingSeparator, { key: 'sep2' }),
        h(settingReact.LunaSettingInput, { key: 'text', keyName: 'text', title, value: extra, disabled: true }),
        h(settingReact.LunaSettingNumber, { key: 'range', keyName: 'range', title, min: 0, max: 10, value: 4, range: true }),
        h(settingReact.LunaSettingSelect, { key: 'select', keyName: 'select', title, options: { A: 'a', B: 'b' }, value: 'b' }),
        h(settingReact.LunaSettingCheckbox, { key: 'check', keyName: 'check', title, description: '**bold**', value: false }),
        h(settingReact.LunaSettingButton, { key: 'button', title, description: extra, onClick: () => settingChanges.push('button') }),
      ]
      const formProps = { theme, separatorCollapse: true, onChange: (...args) => settingChanges.push(args) }
      render(h(settingReact.default, formProps, children))
      check(shell.querySelectorAll('.luna-setting-item-separator').length === 1, 'React separator collapse')
      check(shell.querySelector('input[type=text]').disabled && shell.querySelector('input[type=range]').value === '4' &&
        shell.querySelector('select').value === 'b', 'React field values')
      shell.querySelector('label').click()
      shell.querySelector('button').click()
      check(JSON.stringify(settingChanges) === JSON.stringify([['check', true, false], 'button']), 'React field events')
      render(h(settingReact.default, { ...formProps, filter: /no-such-title/ }, children))
      check(!shell.querySelector('.luna-setting-item'), 'React filter')
      const paletteProps = { theme, placeholder: title, commands: [], onClose: () => closed++ }
      render(h(paletteReact.default, { ...paletteProps, visible: true }))
      key(shell.querySelector('input'), 'Escape', 27)
      check(closed === 1, 'React onClose')
      render(h(paletteReact.default, { ...paletteProps, visible: false }))
      check(getComputedStyle(shell.firstChild).display === 'none', 'React controlled close')
      root.unmount()
      if (window.pathForm) {
        const unmountForm = pathForm.mount(shell, locale, theme, title)
        const browse = shell.querySelector('.luna-setting-control .button')
        check(browse.textContent === (locale === 'zh-CN' ? '浏览' : 'Browse…'), 'Directory picker locale')
        const pathInput = shell.querySelector('input')
        check(getComputedStyle(pathInput).minWidth === '300px', 'Directory picker fixture stylesheet')
        let paths = []
        window.main = { async showOpenDialog(options) { check(options.properties[0] === 'openDirectory', 'picker options'); return { filePaths: paths } } }
        browse.click()
        await new Promise(resolve => setTimeout(resolve, 0))
        check(pathInput.value === '', 'cancelled picker')
        paths = ['C:/设备/选择']
        browse.click()
        const pathDeadline = performance.now() + 2000
        while (pathInput.value !== paths[0] && performance.now() < pathDeadline) await new Promise(resolve => setTimeout(resolve, 10))
        check(pathInput.value === paths[0], 'accepted picker')
        const previous = pathInput.value
        paths = []
        browse.click()
        await new Promise(resolve => setTimeout(resolve, 0))
        check(pathInput.value === previous, 'cancel preserves the selected directory')
        unmountForm()
      }
      key(document, 'p', 80, true)
      check(!document.querySelector('.luna-command-palette'), 'unmount')
      document.body.replaceChildren()
      return { locale, theme, color }
    }, { locale, theme })
    assert.ok(result.color)
    console.log(JSON.stringify(result))
  }
  if (nativePicker) await checkNativePicker(app, page)
} finally { await app.close() }

async function checkNativePicker(app, page) {
  const run = await fs.mkdtemp(path.join(dir, 'native-picker-'))
  const folder = path.join(run, 'Luna 验收')
  const helper = path.join(run, 'picker-input')
  const title = 'Scrcpy Plus folder probe ' + path.basename(run)
  try {
    await fs.mkdir(folder)
    await promisify(execFile)('swiftc', ['script/check-macos-folder-picker.swift', '-o', helper])
    await page.exposeFunction('openTestFolder', options => {
      assert.deepEqual(options.properties, ['openDirectory'])
      return app.evaluate(({ dialog }, config) => dialog.showOpenDialog(config),
        { ...options, defaultPath: folder, title })
    })
    await app.evaluate(({ app }) => { app.focus({ steal: true }); globalThis.win.show(); globalThis.win.focus() })
    await page.waitForFunction(() => document.hasFocus(), undefined, { timeout: 10000 })
    await page.evaluate(() => {
      window.folderRequests = 0
      window.folderResults = []
      window.main = { async showOpenDialog(options) {
        window.folderRequests++
        const result = await window.openTestFolder(options)
        window.folderResults.push(result)
        return result
      } }
      pathForm.mount(document.body.appendChild(document.createElement('main')), 'en-US', 'light', 'Folder')
    })
    const browse = page.locator('main .luna-setting-control .button')
    const field = page.locator('main .luna-setting-control input')
    const initial = 'existing setting'
    await field.fill(initial, { timeout: 10000 })
    for (const [index, button] of ['CancelButton', 'OKButton'].entries()) {
      await browse.click({ timeout: 10000 })
      await page.waitForFunction(count => window.folderRequests === count, index + 1, { timeout: 10000 })
      await promisify(execFile)(helper, [String(app.process().pid), title, button])
      await page.waitForFunction(count => window.folderResults.length === count, index + 1, { timeout: 10000 })
      const result = await page.evaluate(() => window.folderResults.at(-1))
      const canceled = index === 0
      assert.equal(result.canceled, canceled)
      assert.deepEqual(result.filePaths, canceled ? [] : [folder])
      await page.waitForFunction(value => document.querySelector('main input').value === value, canceled ? initial : folder, { timeout: 10000 })
    }
    console.log('Native directory picker cancellation and selection passed')
  } finally {
    await fs.rm(run, { recursive: true, force: true })
  }
}
