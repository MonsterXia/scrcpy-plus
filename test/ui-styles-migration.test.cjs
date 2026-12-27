const assert = require('node:assert/strict')
const { test, after } = require('node:test')
const fs = require('node:fs')
const path = require('node:path')
const { JSDOM } = require('jsdom')
const { build } = require('esbuild')
const { execFileSync } = require('node:child_process')

// Both module formats expose browser controls, so install the DOM before loading Utilities.
const dom = new JSDOM('<body></body>')
global.window = dom.window
global.document = dom.window.document
after(() => dom.window.close())

test('renderer inventory reports each bundled widget stylesheet once, including CSS-only packages', async () => {
  const { localPackage } = await import('../script/lib/local-packages.mjs')
  const widgets = require('../vendor/manifest.json').packages.map(localPackage).filter(pkg => pkg.folder.startsWith('ui-'))
  const report = JSON.parse(execFileSync(process.execPath, ['script/check-ui-inputs.mjs'], {
    cwd: path.resolve(__dirname, '..'), encoding: 'utf8',
  }))
  for (const { name, folder } of widgets) {
    // The native desktop menu uses the JavaScript bridge without the browser menu styles.
    const expected = folder === 'ui-menu' ? [] : [path.basename(require.resolve(name + '/css'))]
    assert.deepEqual(report[folder].rendererCssInputs, expected, name)
  }
  assert.ok(report['ui-menu'].rendererJs.length)
  assert.deepEqual(report['ui-tab'].rendererJs, [])
})

test('Setting React entry supports standalone server rendering without a document', () => {
  const program = `
    const assert = require('node:assert/strict')
    const { createElement } = require('react')
    const { renderToString } = require('react-dom/server')
    const path = require('node:path')
    const dir = path.dirname(require.resolve('@scrcpy-plus/ui-setting/package.json'))
    const cjs = require(path.join(dir, 'cjs/setting/react.js'))
    import('@scrcpy-plus/ui-setting/react').then(esm => {
      for (const entry of [cjs, esm]) {
        const html = renderToString(createElement(entry.default, {}, createElement(entry.UiSettingHtml, {}, 'OK')))
        assert.ok(html.includes('ui-setting-item-html') && html.includes('>OK<'))
      }
    })
  `
  execFileSync(process.execPath, ['-e', program], { cwd: path.resolve(__dirname, '..'), stdio: 'pipe' })
})

test('settings accept a RegExp from another window and retain its search cursor', async () => {
  const { default: Setting } = await import('@scrcpy-plus/ui-setting')
  const panel = new Setting(document.createElement('div'))
  panel.appendTitle('haystack')
  panel.appendTitle('needle')
  const filter = require('node:vm').runInNewContext('/needle/g')
  filter.lastIndex = 2
  panel.setOption('filter', filter)
  assert.equal(panel.container.textContent, 'needle')
  assert.equal(filter.lastIndex, 2)
  panel.destroy()
})

test('settings React runs its predicate and retains both field and panel change callbacks', async t => {
  const React = require('react')
  const { createRoot } = require('react-dom/client')
  const { default: Setting, UiSettingCheckbox } = await import('@scrcpy-plus/ui-setting/react')
  global.IS_REACT_ACT_ENVIRONMENT = true
  const element = document.body.appendChild(document.createElement('div'))
  const root = createRoot(element), changes = []
  t.after(async () => { await React.act(async () => root.unmount()); element.remove() })
  await React.act(async () => root.render(React.createElement(Setting, {
    filter: item => item.key === 'visible' && item.text().includes('Visible'),
    onChange: (...args) => changes.push(['panel', ...args]),
  }, ...['visible', 'hidden'].map(keyName => React.createElement(UiSettingCheckbox, {
    key: keyName, keyName, value: false, title: keyName === 'visible' ? 'Visible' : 'Hidden',
    onChange: (...args) => changes.push(['field', ...args]),
  })))))
  assert.equal(element.querySelectorAll('input').length, 1)
  assert.match(element.textContent, /^Visible$/)
  await React.act(async () => element.querySelector('input').click())
  assert.deepEqual(changes, [['field', true, false], ['panel', 'visible', true, false]])
})

test('removing a controlled UiTab item sends no close request back to the parent', async t => {
  const React = require('react')
  const { createRoot } = require('react-dom/client')
  const { default: Tab, UiTabItem } = await import('@scrcpy-plus/ui-tab/react')
  global.IS_REACT_ACT_ENVIRONMENT = true
  const element = document.body.appendChild(document.createElement('div'))
  const root = createRoot(element), closed = []
  t.after(async () => { await React.act(async () => root.unmount()); element.remove() })
  const render = ids => React.act(async () => root.render(React.createElement(Tab, {
    onClose: id => closed.push(id),
  }, ids.map(id => React.createElement(UiTabItem, { key: id, id, title: id, closable: true })))))
  await render(['a', 'b', 'c'])
  await render(['a', 'c'])
  assert.deepEqual(closed, [])
  await React.act(async () => element.querySelector('[data-id="c"] .ui-tab-close').click())
  assert.deepEqual(closed, ['c'])
})

const names = ['tab', 'setting', 'command-palette']
const types = ['Button', 'Checkbox', 'Html', 'Input', 'Markdown', 'Number', 'Select', 'Separator', 'Title']
for (const name of names) {
  const prefix = 'ui-' + name
  const pkg = '@scrcpy-plus/' + prefix
  test(pkg + ' resolves its browser, React, CSS and physical CJS entries', async () => {
    const json = require.resolve(pkg + '/package.json')
    const { main } = require(json)
    const cjs = require(path.join(path.dirname(json), main))
    const esm = await import(pkg)
    const wrappers = await import(pkg + '/react')
    const cjsReact = require(path.join(path.dirname(json), 'cjs', name, 'react.js'))
    assert.equal(cjs, cjs.default)
    assert.equal(typeof cjs, 'function')
    const components = ['default']
    if (name === 'setting') {
      for (const type of types) components.push('UiSetting' + type)
      assert.deepEqual(Object.keys(esm).sort(), [...components, 'UiSettingItem'].sort())
    }
    if (name === 'tab') components.push('UiTabItem')
    assert.deepEqual(Object.keys(wrappers).sort(), components.sort())
    for (const key of components) {
      assert.equal(typeof wrappers[key], 'function')
      assert.equal(typeof cjsReact[key], 'function')
    }
    for (const Widget of [cjs, esm.default]) {
      const host = document.createElement('div')
      host.className = 'caller-owned'
      const widget = new Widget(host)
      assert.equal(widget.$container.get(0), host)
      assert.equal(widget.c('.item selected'), '.' + prefix + '-item ' + prefix + '-selected')
      const changes = []
      widget.on('changeOption', (...args) => changes.push(args))
      widget.setOption({ theme: 'dark' })
      widget.setOption('theme', 'dark')
      assert.ok(host.classList.contains(prefix + '-theme-dark'))
      assert.deepEqual(changes, [['theme', 'dark', 'light']])
      const sub = new Widget(document.createElement('div'))
      widget.addSubComponent(sub)
      assert.equal(sub.getOption('theme'), 'dark')
      let released = 0
      sub.once('destroy', () => released++)
      widget.destroy()
      widget.destroy()
      assert.equal(released, 1)
      assert.equal(host.className, 'caller-owned')
      assert.equal(host.childElementCount, 0)
    }
    const css = require.resolve(pkg + '/css')
    assert.equal(css, require.resolve(pkg + '/' + prefix + '.css'))
    assert.doesNotMatch(fs.readFileSync(css, 'utf8'), /@font-face|url\s*\(/i)
    for (const specifier of [pkg, pkg + '/react']) {
      const result = await build({ stdin: { contents: 'export * from ' + JSON.stringify(specifier) + '; export { default } from ' + JSON.stringify(specifier), resolveDir: process.cwd() },
        bundle: true, write: false, metafile: true, platform: 'browser', format: 'esm' })
      assert.ok(Object.keys(result.metafile.inputs).every(input => !input.includes('/share/') && !/ui-(tab|setting|command-palette)\/src\//.test(input)))
    }
  })
}
