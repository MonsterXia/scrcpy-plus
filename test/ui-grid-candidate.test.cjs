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

test('grid declarations infer row types and require text for labels, dataset values and cell formatting', () => {
  const ts = require('typescript')
  const input = require('node:path').join(__dirname, 'fixtures/ui-data-grid.tsx')
  const program = ts.createProgram([input], {
    strict: true, noEmit: true, skipLibCheck: true, target: ts.ScriptTarget.ES2022,
    jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler,
  })
  assert.deepEqual(ts.getPreEmitDiagnostics(program).map(d => ts.flattenDiagnosticMessageText(d.messageText, '\n')), [])
})

test('row accessibility follows keyed updates and removes stale attributes when disabled', t => {
  const grid = makeGrid(t, {
    rowAccessibility: row => ({ label: row.name, dataset: { pageId: row.id } }),
  })
  grid.setData([{ n: 1, name: 'First', id: 'old' }, { n: 2, name: 'Next' }], 'n')
  const [first, next] = grid.nodes.map(node => node.container)
  assert.equal(grid.container.tabIndex, -1)
  assert.equal(first.tabIndex, 0)
  assert.equal(first.getAttribute('aria-label'), 'First')
  assert.equal(first.dataset.pageId, 'old')
  first.focus()
  grid.setData([[{ n: 1, name: 'Changed' }, { selectable: false }], { n: 2, name: 'Next' }], 'n')
  assert.equal(grid.nodes[0].container, first)
  assert.equal(first.getAttribute('aria-label'), 'Changed')
  assert.equal(first.hasAttribute('data-page-id'), false)
  assert.equal(first.hasAttribute('tabindex'), false)
  assert.equal(document.activeElement, next)
  grid.setOption('rowAccessibility', row => ({ label: 'Updated ' + row.n, dataset: { index: String(row.n) } }))
  assert.equal(next.getAttribute('aria-label'), 'Updated 2')
  assert.equal(next.dataset.index, '2')
  grid.setOption('rowAccessibility', undefined)
  assert.equal(next.hasAttribute('aria-label'), false)
  assert.equal(next.hasAttribute('data-index'), false)
  assert.equal(next.hasAttribute('tabindex'), false)
  assert.equal(grid.container.tabIndex, 0)
})

test('column format displays text, sorts raw numbers and follows the column across layout changes', t => {
  const memory = { id: 'bytes', title: 'Memory', sortable: true, comparator: (a, b) => a - b,
    format: value => '<' + Math.round(value / 1024) + 'kB>' }
  const name = { id: 'name', title: 'Name' }
  const grid = makeGrid(t, { columns: [memory, name] })
  grid.setData([{ bytes: 1026, name: 'B' }, { bytes: 1025, name: 'A' }], 'name')
  const row = grid.nodes[0].container
  assert.equal(row.firstElementChild.textContent, '<1kB>')
  assert.equal(row.firstElementChild.children.length, 0)
  grid.container.querySelector('th').click()
  assert.equal(grid.container.querySelector('tbody tr').lastElementChild.textContent, 'A')
  grid.setOption('columns', [name, memory])
  assert.equal(row.lastElementChild.textContent, '<1kB>')
  grid.setOption('columns', [name, { ...memory, format: value => value + ' bytes' }])
  assert.equal(row.lastElementChild.textContent, '1026 bytes')
  grid.setOption('columns', [name, { ...memory, format: undefined }])
  assert.equal(row.lastElementChild.textContent, '1026')
})

test('keyboard traversal skips disabled records beyond the virtual window and uses sorted order', t => {
  const grid = makeGrid(t, { height: 80, selectOnNavigate: true,
    rowAccessibility: row => ({ label: row.name, dataset: { key: String(row.n) } }) })
  const data = Array.from({ length: 100 }, (_, n) => [{ n, name: 'Row ' + n }, { selectable: n % 25 === 0 }])
  grid.setData(data, 'n')
  const key = name => document.activeElement.dispatchEvent(new window.KeyboardEvent('keydown', { key: name, bubbles: true }))
  grid.nodes[0].container.focus()
  key('ArrowDown')
  assert.equal(document.activeElement, grid.nodes[25].container)
  assert.equal(grid.getActiveNode(), grid.nodes[25])
  assert.equal(document.activeElement.getAttribute('aria-label'), 'Row 25')
  const header = grid.container.querySelector('th')
  header.click()
  header.click()
  assert.equal(document.activeElement.dataset.key, '25', 'sorting keeps the focused record in view')
  key('ArrowUp')
  assert.equal(document.activeElement, grid.nodes[50].container)
  assert.equal(document.activeElement.dataset.key, '50')
  assert.equal(grid.getActiveNode(), grid.nodes[50])
  grid.setData(data.map(([row, settings]) => [
    row.n === 50 ? { n: 50, name: 'Updated' } : { ...row, n: row.n + 100 }, settings,
  ]), 'n')
  assert.equal(document.activeElement.dataset.key, '50', 'the same keyed row survives a refresh into a new sort position')
  assert.equal(document.activeElement.getAttribute('aria-label'), 'Updated')
  assert.ok(grid.container.querySelectorAll('tbody tr').length < 20)
})

test('prepending data leaves the scroll position alone when the focused row is only in overscan', t => {
  const rows = Array.from({ length: 100 }, (_, n) => ({ n }))
  for (const [index, scrollTop] of [[0, 80], [3, 0]]) {
    const grid = makeGrid(t, { height: 80, rowAccessibility: row => ({ label: String(row.n) }) })
    grid.setData(rows, 'n')
    const viewport = grid.container.querySelector('.ui-data-grid-data-container')
    viewport.scrollTop = index * 20
    const focused = grid.nodes[index].container
    focused.focus()
    viewport.scrollTop = scrollTop
    viewport.dispatchEvent(new window.Event('scroll'))
    assert.equal(document.activeElement, focused)
    grid.setData([{ n: -1 }, ...rows], 'n')
    assert.equal(viewport.scrollTop, scrollTop)
    assert.equal(document.activeElement, focused)
  }
})

test('a CPU sample moving an offscreen process out of overscan transfers focus without selecting another process', t => {
  const grid = makeGrid(t, { height: 180, rowHeight: 28, selectOnNavigate: true,
    columns: [{ id: 'cpu', title: 'CPU', sortable: true, comparator: (a, b) => a - b }],
    rowAccessibility: row => ({ label: String(row.id) }) })
  const rows = Array.from({ length: 100 }, (_, id) => ({ id, cpu: id }))
  grid.setData(rows, 'id')
  grid.container.querySelector('th').click()
  const first = grid.nodes[0]
  grid.selectSingle(first)
  first.container.focus()
  const viewport = grid.container.querySelector('.ui-data-grid-data-container')
  viewport.scrollTop = 84
  viewport.dispatchEvent(new window.Event('scroll'))
  assert.equal(document.activeElement, first.container)
  grid.setData([{ id: 0, cpu: 999 }, ...rows.slice(1)], 'id')
  assert.equal(viewport.scrollTop, 84)
  assert.equal(first.container.isConnected, false)
  // After ID 0 moves to the end, IDs 4 through 9 intersect the 160px viewport.
  assert.ok(grid.nodes.slice(4, 10).some(node => node.container === document.activeElement))
  assert.equal(grid.getActiveNode(), first)
})

test('refresh follows a partially visible focused row when its key moves beyond the window', t => {
  const grid = makeGrid(t, { height: 80, rowAccessibility: row => ({ label: String(row.n) }) })
  const rows = Array.from({ length: 100 }, (_, n) => ({ n }))
  grid.setData(rows, 'n')
  const first = grid.nodes[0].container
  first.focus()
  const viewport = grid.container.querySelector('.ui-data-grid-data-container')
  viewport.scrollTop = 19
  viewport.dispatchEvent(new window.Event('scroll'))
  grid.setData([...rows.slice(1), rows[0]], 'n')
  assert.equal(viewport.scrollTop, rows.length * 20 - 60)
  assert.equal(document.activeElement, first)
})

test('scrolling into a window of disabled rows retains keyboard access without making them selectable', t => {
  const grid = makeGrid(t, { height: 80, rowAccessibility: row => ({ label: row.name }) })
  grid.setData(Array.from({ length: 100 }, (_, n) => [{ n, name: 'Row ' + n }, { selectable: n === 0 || n === 99 }]))
  grid.nodes[0].container.focus()
  const viewport = grid.container.querySelector('.ui-data-grid-data-container')
  viewport.scrollTop = 900
  viewport.dispatchEvent(new window.Event('scroll'))
  assert.ok(document.activeElement === grid.container)
  assert.equal(grid.container.querySelector('tbody [tabindex="0"]'), null)
  grid.container.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
  assert.equal(document.activeElement.getAttribute('aria-label'), 'Row 99')
  assert.equal(grid.getActiveNode(), null)
})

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
