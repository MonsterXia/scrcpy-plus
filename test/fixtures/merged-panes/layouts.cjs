// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { screen } = require('electron')
const tools = 'button[aria-controls$="-tools"]'
const picker = 'select[data-merged-layout]'

// Return one point inside the pane but outside the displayed phone bitmap.
// Native canvases use object-fit. Harmony sizes the canvas itself to fit.
function margins() {
  const canvas = document.querySelector('canvas')
  const area = document.getElementById('app').getBoundingClientRect()
  const rect = canvas.getBoundingClientRect()
  const scale = Math.min(rect.width / canvas.width, rect.height / canvas.height)
  const x = rect.left + rect.width / 2, y = rect.top + rect.height / 2
  const horizontal = x - canvas.width * scale / 2 - area.left
  const vertical = y - canvas.height * scale / 2 - area.top
  const px = Math.round(horizontal > vertical ? area.left + horizontal / 2 : x)
  const py = Math.round(horizontal > vertical ? y : area.top + vertical / 2)
  return {
    x: px, y: py, hit: document.elementFromPoint(px, py)?.tagName,
    gap: Math.max(horizontal, vertical), scale, fit: getComputedStyle(canvas).objectFit,
    size: [canvas.width, canvas.height], viewport: [innerWidth, innerHeight],
    fittedScale: Math.min(area.width / canvas.width, area.height / canvas.height),
  }
}

function verifyBounds(host, order, layout) {
  const [width, height] = host.getContentSize()
  const columns = layout === 'row' ? order.length : layout === 'column' ? 1 : 2
  const rows = Math.ceil(order.length / columns)
  const boxes = order.map(tile => tile.view.getBounds())
  const first = boxes[0]
  const inset = -first.y
  const minimum = Math.min(184, Math.floor((width - 12 * (columns - 1)) / columns))
  assert.equal(first.x, 0)
  for (const [index, rect] of boxes.entries()) {
    const col = index % columns, row = Math.floor(index / columns)
    assert.ok(rect.width >= minimum && rect.height > 44)
    assert.ok(Math.abs(rect.y + inset - row * (first.height + 12)) <= 1)
    assert.ok(Math.abs(rect.height - first.height) <= 1)
    if (layout !== 'row') assert.ok(Math.abs(rect.width - first.width) <= 1)
    const prev = boxes[index - 1]
    assert.equal(rect.x, col === 0 ? 0 : prev.x + prev.width + 12)
    if (col === columns - 1) assert.equal(rect.x + rect.width, width)
    if (row === rows - 1) assert.equal(rect.y + rect.height, height)
  }
  return { layout, width, height, rows, columns }
}

module.exports = async function layouts({ report, host, api, active, pins, a, b, h, i,
  until, check, mouse, center, drag, tap, capturePane, labels }) {
  const area = screen.getDisplayMatching(host.getBounds()).workArea
  const expanded = Math.min(area.width, 1200)
  const height = Math.min(area.height, 700)
  const press = (tile, keyCode) => {
    for (const type of ['keyDown', 'keyUp']) tile.doc.sendInputEvent({ type, keyCode })
  }
  const click = (tile, point) => {
    mouse(tile, 'mouseDown', point.x, point.y)
    mouse(tile, 'mouseUp', point.x, point.y)
  }
  async function panel(tile, layout, next, screenshot) {
    await tile.window.focusMirrorTile()
    click(tile, await center(tile, tools))
    await until(() => tile.read(`!!document.querySelector('[data-visible="true"] ${picker}')`), 'layout options')
    const options = await tile.read(`(() => {
      const select = document.querySelector('${picker}')
      select.focus()
      select.scrollIntoView({ block: 'center', behavior: 'instant' })
      return { value: select.value, label: select.labels[0].firstChild.textContent.trim(),
        choices: [...select.options].map(option => option.value),
        labels: [...select.options].map(option => option.textContent), focused: document.activeElement === select }
    })()`)
    assert.equal(options.value, layout)
    assert.deepEqual(options.choices, ['row', 'column', 'grid'])
    assert.equal(options.label, labels.mergedPaneLayout)
    assert.deepEqual(options.labels, [labels.mergedPaneRow, labels.mergedPaneColumn, labels.mergedPaneGrid])
    assert.ok(options.focused)
    const point = await center(tile, picker)
    const offset = report.requests.length
    if (screenshot) {
      await until(() => tile.read(`getComputedStyle(document.querySelector('${picker}').closest('[data-visible]')).opacity === '1'`), 'open toolbar')
      screenshot.captures.push(await capturePane(tile, screenshot.name + '-tools'))
    }
    if (next) {
      click(tile, point)
      await until(() => tile.read(`!!document.querySelector('${picker}:open')`), 'open layout picker')
      const code = next === 'grid' ? 'End' : next === 'row' ? 'Home' : layout === 'row' ? 'Down' : 'Up'
      press(tile, code)
      press(tile, 'Enter')
    } else press(tile, 'Escape')
    await until(() => tile.read(`document.activeElement.matches('${tools}[aria-expanded="false"]')`), 'tools focus')
    if (next) {
      await until(() => report.requests.length > offset, 'layout request')
      const [{ key, request }] = report.requests.slice(offset)
      assert.equal(key, tile.deviceKey)
      assert.equal(request.action, 'layout')
      assert.equal(request.layout, next)
    }
    assert.equal(report.requests.length, offset + (next ? 1 : 0))
    return options.labels
  }
  async function resize(width) {
    const initial = host.getBounds().width
    for (const value of [Math.round((initial + width) / 2), width]) {
      host.setBounds({ x: area.x, y: area.y, width: value, height })
      await until(() => Math.abs(host.getBounds().width - value) <= 1, 'host resize')
    }
    // Let Chromium deliver ResizeObserver and the Harmony canvas fit.
    await i.read('new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))')
  }
  async function inspect(order, layout) {
    const prefix = order.length + '-' + layout
    const minimum = host.getMinimumSize()[0]
    await resize(minimum)
    const narrow = await check(prefix + '-narrow', order, undefined, true, layout)
    narrow.size = verifyBounds(host, order, layout)
    for (const [index, tile] of order.entries()) {
      narrow.tiles[index].options = await panel(tile, layout, undefined, tile === h ? narrow : undefined)
    }
    await resize(expanded)
    const wide = await check(prefix, order, undefined, true, layout)
    wide.size = verifyBounds(host, order, layout)
    if (layout === 'row') assert.ok(i.view.getBounds().width > h.view.getBounds().width)
    for (const [index, tile] of order.entries()) {
      const point = await tile.read('(' + margins + ')()')
      wide.tiles[index].letterbox = point
      assert.equal(point.fit, 'contain')
      assert.deepEqual(point.size, tile === i ? [320, 180] : [180, 320])
      assert.ok(Math.abs(point.scale - point.fittedScale) < 0.01, 'Frame must fit the available content')
      assert.equal(point.hit, tile === h ? 'DIV' : 'CANVAS')
      assert.ok(point.scale > 0 && point.gap > 4, 'Expected unused space on ' + tile.deviceKey)
      const offset = report.inputs.length
      await tile.window.focusMirrorTile()
      click(tile, point)
      await tile.read('new Promise(done => requestAnimationFrame(() => done(true)))')
      assert.equal(report.inputs.length, offset, 'A margin click must not reach a phone')
      await tap(tile)
    }
  }
  async function remove(tile) {
    active.splice(active.indexOf(tile), 1)
    await until(() => !tile.window.mirrorHost, 'grid member removed')
    tile.window.hide()
    assert.ok(!pins.get(tile)())
  }

  active.push(b)
  await until(() => b.window.mirrorHost === host, 'fourth pane rejoined')
  assert.ok(!pins.get(b)(), 'A removed video pin must not revive')
  pins.set(b, api.pinMergedTile(b.deviceKey, 'video'))
  for (const order of [[h, i, a, b], [h, i, b], [h, i]]) {
    if (order.length < 4) {
      await check(order.length + '-remaining', order, undefined, true, 'grid')
      verifyBounds(host, order, 'grid')
      await panel(h, 'grid', 'row')
    }
    await inspect(order, 'row')
    await panel(i, 'row', 'column')
    await inspect(order, 'column')
    await panel(order.at(-1), 'column', 'grid')
    await inspect(order, 'grid')
    if (order.length === 4) {
      await drag(h, b)
      await check('grid-drag', [i, a, b, h], h, true, 'grid')
      verifyBounds(host, [i, a, b, h], 'grid')
      await drag(h, i)
      await check('grid-restored', order, h, false, 'grid')
      await remove(a)
    } else if (order.length === 3) await remove(b)
  }
}
