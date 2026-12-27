// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const fs = require('node:fs')
const { test } = require('node:test')
const { buildSync } = require('esbuild')
const { setup } = require('./helpers/workspace-renderer.cjs')
setup()
const Grid = require('@scrcpy-plus/ui-data-grid')
const Menu = require('@scrcpy-plus/ui-menu')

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
  assert.equal(grid.container.classList.contains('ui-data-grid'), false)
  assert.equal(grid.container.hasAttribute('tabindex'), false)
  assert.equal(grid.container.children.length, 0)
})

test('CJS and ESM package graphs exclude historical shared modules, Utilities and embedded fonts', async () => {
  for (const [name, entries] of [['ui-menu', ['']], ['ui-data-grid', ['', '/react']]]) {
    for (const suffix of entries) {
      const specifier = '@scrcpy-plus/' + name + suffix
      assert.equal(typeof (require(specifier).default ?? require(specifier)), 'function')
      assert.equal(typeof (await import(specifier)).default, 'function')
      for (const format of ['cjs', 'esm']) {
        const contents = format === 'esm' ? 'export { default } from ' + JSON.stringify(specifier)
          : 'module.exports = require(' + JSON.stringify(specifier) + ')'
        const { metafile } = buildSync({ stdin: { contents, resolveDir: process.cwd() },
          platform: 'browser', format, bundle: true, write: false, metafile: true, external: ['react', 'react/*'] })
        const inputs = Object.keys(metafile.inputs)
        assert.ok(inputs.some(file => file.includes(name + '/' + format + '/')))
        assert.ok(!inputs.some(file => file.includes('/share/') || file.includes('/utilities/')), inputs.join('\n'))
      }
    }
    const css = fs.readFileSync(require.resolve('@scrcpy-plus/' + name + '/css'), 'utf8')
    assert.doesNotMatch(css, /@font-face|url\(/i)
    assert.match(css, new RegExp('\\.' + name))
  }
})

test('unweighted columns keep their default percentage alongside explicit weights', t => {
  const grid = makeGrid(t, { columns: [
    { id: 'title', title: 'Title', weight: 20 }, { id: 'url', title: 'URL' }, { id: 'type', title: 'Type', weight: 10 },
  ] })
  const shares = grid.container.querySelectorAll('.ui-data-grid-header col')
  assert.deepEqual([...shares].map(col => Math.round(parseFloat(col.style.width) * 6)), [189, 316, 95])
})

test('clicking empty space drops the selection but sorting keeps it', t => {
  const grid = makeGrid(t)
  grid.setData([{ n: '1', name: 'Row' }])
  grid.selectSingle(grid.nodes[0])
  let changes = 0
  grid.on('deselect', () => changes++)
  grid.container.querySelector('th').click()
  assert.equal(grid.getSelected().length, 1)
  grid.container.querySelector('.ui-data-grid-data-container').click()
  assert.equal(grid.getSelected().length, 0)
  assert.equal(changes, 1)
})

test('double click operates on the full selected group and a single click collapses it', async t => {
  const grid = makeGrid(t, { multiSelections: true })
  grid.setData([{ n: '1' }, { n: '2' }], 'n')
  const [first, second] = grid.nodes
  grid.selectSingle(first)
  second.container.dispatchEvent(new window.MouseEvent('click', { bubbles: true, ctrlKey: true }))
  let double
  grid.on('dblclick', (_, nodes) => { double = nodes })
  first.container.click()
  first.container.click()
  first.container.dispatchEvent(new window.MouseEvent('dblclick', { bubbles: true }))
  assert.deepEqual(double, [first, second])
  await new Promise(resolve => setTimeout(resolve, 220))
  assert.deepEqual(grid.getSelected(), [first, second])
  first.container.click()
  await new Promise(resolve => setTimeout(resolve, 220))
  assert.deepEqual(grid.getSelected(), [first])
})

test('comparators receive element text and filters include hidden columns and ignore surrounding whitespace', t => {
  const columns = [{ id: 'name', title: 'Name', sortable: true, comparator: (a, b) => a.localeCompare(b) },
    { id: 'tag', title: 'Tag', visible: false }]
  const grid = makeGrid(t, { columns })
  const rows = ['Zulu', 'Alpha'].map((name, i) => {
    const span = document.createElement('span')
    span.textContent = name
    return { name: span, tag: 'hidden' + i }
  })
  grid.setData(rows)
  grid.container.querySelector('th').click()
  assert.deepEqual([...grid.container.querySelectorAll('tbody td')].map(cell => cell.textContent), ['Alpha', 'Zulu'])
  grid.setOption('filter', '   HIDDEN0   ')
  assert.equal(grid.container.querySelectorAll('tbody tr').length, 1)
  assert.equal(grid.container.querySelector('tbody td').textContent, 'Zulu')
})

test('virtual scroll transfers focus to the nearest visible cell control in either direction', t => {
  const grid = makeGrid(t, { columns: [{ id: 'action', title: 'Action' }], height: 220 })
  const rows = Array.from({ length: 150 }, (_, i) => {
    const button = document.createElement('button')
    button.textContent = 'action' + i
    return { action: button }
  })
  grid.setData(rows)
  const viewport = grid.container.querySelector('.ui-data-grid-data-container')
  Object.defineProperty(viewport, 'clientHeight', { value: 200 })
  rows[0].action.focus()
  const scroll = top => { viewport.scrollTop = top; viewport.dispatchEvent(new window.Event('scroll')) }
  scroll(1800)
  assert.equal(document.activeElement, rows[90].action)
  scroll(200)
  assert.equal(document.activeElement, rows[19].action)
})

test('manual row rendering and virtual stripes stay tied to the data record', t => {
  const grid = makeGrid(t, { height: 220 })
  grid.setData(Array.from({ length: 60 }, (_, n) => ({ n, name: 'row' + n })))
  const row = grid.nodes[0]
  row.data.name = 'changed'
  row.render()
  assert.equal(row.container.lastElementChild.textContent, 'changed')
  const viewport = grid.container.querySelector('.ui-data-grid-data-container')
  Object.defineProperty(viewport, 'clientHeight', { value: 200 })
  const parity = top => {
    viewport.scrollTop = top
    viewport.dispatchEvent(new window.Event('scroll'))
    return grid.nodes[34].container.sectionRowIndex % 2
  }
  assert.equal(parity(600), parity(620))
})

test('resizing publishes the adjusted weights before notifying and retains them across translation', t => {
  const grid = makeGrid(t)
  const columns = grid.getOption('columns')
  grid.container.querySelectorAll('th').forEach(cell => { cell.getBoundingClientRect = () => ({ width: 300 }) })
  let reported
  grid.on('changeColumn', () => { reported = grid.getOption('columns').map(column => column.weight) })
  const grip = grid.container.querySelector('.ui-data-grid-resizer')
  grip.onpointerdown({ button: 0, clientX: 300, preventDefault() {} })
  window.dispatchEvent(new window.MouseEvent('pointermove', { clientX: 360 }))
  window.dispatchEvent(new window.MouseEvent('pointerup'))
  assert.deepEqual(reported, [60, 40])
  grid.setOption('columns', columns.map(column => ({ ...column, title: '文' + column.id })))
  assert.deepEqual(grid.getOption('columns').map(column => column.weight), reported)
})

test('fit measures the parent content box, header and vertical borders', t => {
  const parent = document.body.appendChild(document.createElement('section'))
  const host = parent.appendChild(document.createElement('div'))
  parent.style.padding = '10px 0 15px'
  Object.defineProperty(parent, 'clientHeight', { value: 250 })
  Object.defineProperty(host, 'offsetHeight', { value: 100 })
  Object.defineProperty(host, 'clientHeight', { value: 98 })
  const grid = new Grid(host, { columns: [{ id: 'name', title: 'Name' }] })
  t.after(() => { grid.destroy(); parent.remove() })
  Object.defineProperty(host.querySelector('.ui-data-grid-header-container'), 'offsetHeight', { value: 23 })
  grid.fit()
  assert.equal(host.querySelector('.ui-data-grid-data-container').style.height, '200px')
})

test('double click cancels only the pending clicks on its own row', async t => {
  const grid = makeGrid(t)
  grid.setData([{ n: 'A' }, { n: 'B' }])
  const [first, second] = grid.nodes
  const events = []
  for (const type of ['click', 'dblclick']) {
    grid.on(type, (_, row) => events.push([type, row.data.n]))
  }
  first.container.click()
  second.container.click()
  second.container.click()
  second.container.dispatchEvent(new window.MouseEvent('dblclick', { bubbles: true }))
  await new Promise(resolve => setTimeout(resolve, 220))
  assert.deepEqual(events, [['dblclick', 'B'], ['click', 'A']])
})

test('modified context clicks act on the selected group or the single new row', t => {
  const grid = makeGrid(t, { multiSelections: true })
  grid.setData(['A', 'B', 'C'].map(n => ({ n })))
  const [a, b, c] = grid.nodes
  const menus = []
  grid.on('contextmenu', (_, rows) => menus.push(rows.map(row => row.data.n)))
  grid.selectSingle(a)
  b.container.dispatchEvent(new window.MouseEvent('click', { bubbles: true, ctrlKey: true }))
  b.container.dispatchEvent(new window.MouseEvent('contextmenu', { bubbles: true, shiftKey: true }))
  c.container.dispatchEvent(new window.MouseEvent('contextmenu', { bubbles: true, ctrlKey: true }))
  assert.deepEqual(menus, [['A', 'B'], ['C']])
})
