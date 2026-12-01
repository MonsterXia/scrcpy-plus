// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const fs = require('node:fs')
const { test } = require('node:test')
const { buildSync } = require('esbuild')
const { setup } = require('./helpers/workspace-renderer.cjs')
setup()
const Grid = require('luna-data-grid')
const Menu = require('luna-menu')

function makeGrid(t, options = {}) {
  const host = document.body.appendChild(document.createElement('div'))
  const grid = new Grid(host, { columns: [
    { id: 'n', title: 'Number', sortable: true },
    { id: 'name', title: 'Name' },
  ], selectable: true, ...options })
  t.after(() => { grid.destroy(); host.remove() })
  return grid
}

test('keyed rows keep numeric sorting and range selection across changes in the source data', t => {
  const grid = makeGrid(t, { multiSelections: true })
  const rows = ['2', '10', '3', '4'].map(n => ({ n, name: 'row ' + n }))
  grid.setData(rows, 'n')
  const cell = grid.container.querySelector('th')
  cell.click()
  assert.deepEqual([...grid.container.querySelectorAll('td:first-child')].map(td => td.textContent), ['2', '3', '4', '10'])
  const click = (node, keys) => node.container.dispatchEvent(new window.MouseEvent('click', { bubbles: true, ...keys }))
  click(grid.nodes[0], {})
  click(grid.nodes[2], { ctrlKey: true })
  click(grid.nodes[1], { shiftKey: true })
  const selection = grid.getSelected()
  assert.deepEqual(selection.map(node => node.data.n), ['3', '4', '10'])
  grid.setData(rows.map(row => ({ ...row, name: row.name + ' changed' })), 'n')
  assert.deepEqual(grid.getSelected(), selection)
  grid.setOption('filter', 'row 3')
  assert.deepEqual(grid.getSelected(), [selection[0]])
  assert.equal(grid.container.querySelectorAll('tbody tr').length, 1)
  grid.clear()
  assert.equal(grid.getSelected().length, 0)
})

test('header menu changes survive translation and keyed updates, with one visible column retained', t => {
  const grid = makeGrid(t, { headerContextMenu: true })
  grid.setData([{ n: '1', name: 'First' }], 'n')
  let template
  Menu.present = items => { template = items }
  t.after(() => { Menu.present = undefined })
  const show = () => grid.container.querySelector('th').dispatchEvent(new window.MouseEvent('contextmenu', { bubbles: true }))
  show()
  template[1].click()
  grid.setOption('columns', [{ id: 'n', title: '数值' }, { id: 'name', title: '名称' }])
  show()
  assert.deepEqual(template.map(item => [item.label, item.checked, item.enabled]),
    [['数值', true, false], ['名称', false, true]])
  assert.equal(grid.container.querySelector('th').textContent, '数值')
  template[1].click()
  assert.equal(grid.container.querySelectorAll('th').length, 2)
  assert.equal(grid.nodes[0].container.lastElementChild.textContent, 'First')
})

test('destroy cancels the pending single click and restores the host', async t => {
  const grid = makeGrid(t)
  const cell = document.createElement('span')
  cell.textContent = '<not markup>'
  const row = grid.append({ name: cell })
  assert.equal(grid.container.querySelector('td:last-child > span'), cell)
  let clicks = 0
  grid.on('click', () => clicks++)
  row.container.click()
  grid.destroy()
  await new Promise(resolve => setTimeout(resolve, 220))
  assert.equal(clicks, 0)
  assert.equal(grid.container.classList.contains('luna-data-grid'), false)
  assert.equal(grid.container.hasAttribute('tabindex'), false)
  assert.equal(grid.container.children.length, 0)
})

test('CJS and ESM package graphs exclude historical shared modules, Licia and embedded fonts', async () => {
  for (const [name, entries] of [['luna-menu', ['']], ['luna-data-grid', ['', '/react']]]) {
    for (const suffix of entries) {
      const specifier = name + suffix
      assert.equal(typeof (require(specifier).default ?? require(specifier)), 'function')
      assert.equal(typeof (await import(specifier)).default, 'function')
      for (const format of ['cjs', 'esm']) {
        const contents = format === 'esm' ? 'export { default } from ' + JSON.stringify(specifier)
          : 'module.exports = require(' + JSON.stringify(specifier) + ')'
        const { metafile } = buildSync({ stdin: { contents, resolveDir: process.cwd() },
          platform: 'browser', format, bundle: true, write: false, metafile: true, external: ['react', 'react/*'] })
        const inputs = Object.keys(metafile.inputs)
        assert.ok(inputs.some(file => file.includes(name + '/' + format + '/')))
        assert.ok(!inputs.some(file => file.includes('/share/') || file.includes('/licia/')), inputs.join('\n'))
      }
    }
    const css = fs.readFileSync(require.resolve(name + '/css'), 'utf8')
    assert.doesNotMatch(css, /@font-face|url\(/i)
    assert.match(css, new RegExp('\\.' + name))
  }
})
