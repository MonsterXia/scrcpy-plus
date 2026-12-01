// Builds the public browser entries and exercises them in an isolated Electron window.
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { createRequire } from 'node:module'
import { build } from 'esbuild'
import { _electron } from 'playwright-core'
import * as sass from 'sass'

const require = createRequire(import.meta.url)
const packages = ['tab', 'setting', 'command-palette']
const dir = path.resolve('.superpowers', 'styles-' + (process.argv[2] || 'candidate'))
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
  styles.push(sass.compile('src/share/renderer/luna.scss', { logger: sass.Logger.silent }).css)
  await fs.writeFile(path.join(dir, 'widgets.css'), styles.join('\n'))
}
if (process.argv.includes('--prepare')) process.exit(0)
await fs.writeFile(path.join(dir, 'index.html'), '<meta charset=utf-8><link rel=stylesheet href=widgets.css><script defer src=widgets.js></script><body class=custom-titlebar></body>')
const entry = path.join(dir, 'main.cjs')
await fs.writeFile(entry, `const {app, BrowserWindow} = require('electron')
app.setPath('userData', require('path').join(__dirname, 'profile'))
app.whenReady().then(() => { global.win = new BrowserWindow({width: 520, height: 700, show: false}); win.loadFile(require('path').join(__dirname, 'index.html')) })
`)
const app = await _electron.launch({ executablePath: require('electron'), args: [entry] })
try {
  const page = await app.firstWindow()
  page.on('pageerror', error => console.error(error.message))
  await page.waitForFunction(() => Boolean(window.Tab))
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
      close.click()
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
      const color = getComputedStyle(search).backgroundColor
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
      palette.destroy()
      key(document, 'j', 74, true)
      check(clicked === 7, 'command shortcut cleanup')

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
      const paletteProps = { theme, placeholder: title, commands: [], onClose: () => closed++ }
      render(h(paletteReact.default, { ...paletteProps, visible: true }))
      key(shell.querySelector('input'), 'Escape', 27)
      check(closed === 1, 'React onClose')
      render(h(paletteReact.default, { ...paletteProps, visible: false }))
      check(getComputedStyle(shell.firstChild).display === 'none', 'React controlled close')
      root.unmount()
      key(document, 'p', 80, true)
      check(!document.querySelector('.luna-command-palette'), 'unmount')
      document.body.replaceChildren()
      return { locale, theme, color }
    }, { locale, theme })
    assert.ok(result.color)
    console.log(JSON.stringify(result))
  }
} finally { await app.close() }

