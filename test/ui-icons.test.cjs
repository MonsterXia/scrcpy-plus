// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const path = require('node:path')
const fs = require('node:fs')
const { test } = require('node:test')
const { JSDOM } = require('jsdom')
const { build } = require('esbuild')

for (const format of ['cjs', 'esm']) {
  test(format + ' icon and selector entries support chaining, filtering, labels and teardown', async () => {
    const { window } = new JSDOM('<main></main>')
    try {
      const pkg = name => '@scrcpy-plus/ui-' + name
      async function load(name) {
        if (format === 'esm') return (await import(pkg(name))).default
        const info = require(pkg(name) + '/package.json')
        return require(path.resolve(path.dirname(require.resolve(pkg(name) + '/package.json')), info.main))
      }
      const List = await load('icon-list')
      const Drag = await load('drag-selector')
      assert.equal(typeof List, 'function')
      assert.equal(typeof Drag, 'function')
      const host = window.document.querySelector('main')
      const peer = window.document.createElement('b')
      host.append(peer)
      const drag = new Drag(host)
      assert.equal(drag.isSelected(peer), false)
      drag.destroy()
      assert.ok(host.contains(peer))
      const list = new List(host, { filter: /name/gi })
      const data = { name: 'Name &amp; &lt;safe&gt;', src: 'test.png?a=1&amp;b=2',
        style: { borderRadius: '20%', width:24, marginTop:3, opacity:0.5 } }
      list.setIcons([data, data])
      const items = () => [...host.querySelectorAll('.ui-icon-list-item')]
      assert.equal(items().length, 2)
      const first = items()[0]
      assert.equal(first.icon.data, data)
      assert.equal(first.querySelector('.ui-icon-list-name').title, 'Name & <safe>')
      assert.equal(first.querySelector('safe'), null)
      assert.equal(first.querySelector('img').getAttribute('src'), 'test.png?a=1&b=2')
      assert.equal(first.querySelector('img').style.borderRadius, '20%')
      assert.equal(first.querySelector('img').style.width, '24px')
      assert.equal(first.querySelector('img').style.marginTop, '3px')
      assert.equal(first.querySelector('img').style.opacity, '0.5')
      const log = []
      list.once('select', icon => log.push(icon.data))
      first.querySelector('img').click()
      list.setOption({ size: 64, filter: () => true })
      assert.equal(items()[0], first)
      assert.equal(first.style.width, '80px')
      list.setOption('filter', 'missing')
      assert.equal(items().length, 0)
      assert.deepEqual(log, [data])
      list.append({name:'Missing', src:'local.svg'})
      assert.equal(items().length, 1)
      assert.equal(list.getOption('size'), 64)
      list.clear()
      assert.equal(items().length, 0)
      list.destroy()
      list.destroy()
      assert.deepEqual([...host.classList], [])
    } finally {
      window.close()
    }
  })
}

test('generated icon entries resolve only the two rewritten components and React', async () => {
  for (const format of ['esm', 'cjs']) {
    for (const [name, entry] of [['drag-selector','index'], ['icon-list','index'], ['icon-list','react']]) {
      const component = 'vendor/packages/ui-' + name
      const result = await build({
        entryPoints:[path.join(component, format, name, entry + '.js')],
        bundle:true, platform:'browser', write:false, metafile:true, logLevel:'silent',
        external:['react','react/jsx-runtime'],
      })
      for (const source of Object.keys(result.metafile.inputs)) {
        assert.match(source.replaceAll('\\','/'), /^vendor\/packages\/ui-(icon-list|drag-selector)\/(cjs|esm)\/(icon-list|drag-selector)\/(index|react|widget)\.js$/)
      }
      const css = fs.readFileSync(path.join(component, 'ui-' + name + '.css'),'utf8')
      assert.doesNotMatch(css, /@font-face|url\(/i)
    }
  }
})
