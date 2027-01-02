// SPDX-License-Identifier: MIT
// Standalone Electron child. Use the real merge, preload, renderer and input handlers.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { setTimeout: delay } = require('node:timers/promises')
const electron = require('electron')
const { app, BrowserWindow, ipcMain } = electron
const load = require('../../helpers/load-automation.cjs')
const locale = process.env.PANES_LOCALE
const evidence = process.env.PANES_EVIDENCE
const report = { locale, theme: locale === 'zh-CN' ? 'dark' : 'light', electron: process.versions.electron,
  pid: process.pid, steps: [], requests: [], inputs: [], errors: [], passed: false }

async function until(test, description) {
  const deadline = Date.now() + 5000
  while (!await test()) {
    assert.deepEqual(report.errors, [])
    assert.ok(Date.now() < deadline, 'Timeout waiting for ' + description)
    await delay(25)
  }
}

function mouse(tile, type, x, y) {
  tile.doc.sendInputEvent({ type, x, y, button: 'left', clickCount: 1,
    modifiers: type === 'mouseUp' ? [] : ['leftbuttondown'] })
}
async function center(tile, selector) {
  const point = await tile.read(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)})
    const rect = el.getBoundingClientRect()
    const x = Math.round(rect.x + rect.width / 2), y = Math.round(rect.y + rect.height / 2)
    return el.contains(document.elementFromPoint(x, y)) && { x, y }
  })()`)
  assert.ok(point, tile.deviceKey + ' cannot reach ' + selector)
  return point
}
async function drag(tile, destination) {
  await tile.window.focusMirrorTile()
  const start = await center(tile, '#merged-mirror-label')
  const end = await center(destination, '#merged-mirror-label')
  const x = end.x + destination.view.getBounds().x - tile.view.getBounds().x
  const y = end.y + destination.view.getBounds().y - tile.view.getBounds().y
  mouse(tile, 'mouseDown', start.x, start.y)
  await until(() => tile.read('document.activeElement.id === "merged-mirror-label"'), 'pointer capture on heading')
  mouse(tile, 'mouseMove', x, y)
  mouse(tile, 'mouseUp', x, y)
}
function move(tile, keyCode) {
  for (const type of ['keyDown', 'keyUp'])
    tile.doc.sendInputEvent({ type, keyCode, modifiers: ['alt'] })
}

async function capturePane(tile, name) {
  const file = locale + '-' + name + '.png'
  const image = await tile.doc.capturePage()
  assert.ok(!image.isEmpty())
  fs.writeFileSync(path.join(evidence, file), image.toPNG())
  return file
}

async function touch(tile) {
  const { x, y } = await center(tile, 'canvas')
  const offset = report.inputs.length
  mouse(tile, 'mouseDown', x, y)
  mouse(tile, 'mouseUp', x, y)
  await until(() => report.inputs.length >= offset + 2, 'canvas input on ' + tile.deviceKey)
  const received = report.inputs.slice(offset)
  const key = tile.deviceKey
  const harmony = tile.platform === 'harmony'
  assert.deepEqual(received.map(input => input.slice(0, 3)), harmony
    ? [[key, 'touchDown', key], [key, 'touchUp', key]]
    : [[key, 'touch', 'down'], [key, 'touch', 'up']])
  for (const [, , , x, y] of received) {
    assert.ok(Math.abs(x / (harmony ? 180 : 1) - 0.5) < 0.02)
    assert.ok(Math.abs(y / (harmony ? 320 : 1) - 0.5) < 0.02)
  }
}

async function exercise() {
  assert.equal(path.resolve(app.getPath('userData')), path.resolve(process.env.SCRCPY_PLUS_PROFILE))
  const labels = require('../../../src/common/langs/' + locale + '.json')
  const api = load('src/main/window/mergedMirrors.ts', {
    electron,
    'share/main/lib/window': {
      create({ width, height, minWidth, minHeight, acceptFirstMouse }) {
        const host = new BrowserWindow({ show: false, width, height, minWidth, minHeight, acceptFirstMouse })
        host.setMenu(null)
        return host
      },
    },
  })
  ipcMain.handle('mergedPane', (event, request) => {
    report.requests.push({ key: api.mergedDeviceKey(event.sender), sender: event.sender.id, request })
    return api.requestMergedPane(event, request)
  })
  const { add, tiles, present } = require('./devices.cjs')(report)
  const a = add('android', 'Twins', [52, 143, 181])
  const b = add('android', 'Twins', [33, 146, 118])
  Object.assign(a.target, { androidAttachment: 1, androidUsbSource: 'adb' })
  Object.assign(b.target, { androidAttachment: 2, androidUsbSource: 'direct' })
  const h = add('harmony', 'Harmony', [193, 119, 42])
  const i = add('ios', 'iPhone', [137, 83, 164])
  const active = [...tiles]
  const key = tile => tile.deviceKey
  assert.notEqual(a.heading.name, b.heading.name)
  await Promise.all(tiles.map(async tile => {
    const page = tile.platform === 'harmony' ? 'screencast' : 'native-mirror'
    await tile.doc.loadFile(path.resolve('dist/renderer/index.html'), { query: { page } })
    tile.frame = tile.doc.mainFrame
    tile.doc.on('did-start-navigation', () => report.errors.push('Unexpected navigation on ' + key(tile)))
  }))
  // Harmony fits its canvas in requestAnimationFrame, which can wait for the
  // hidden child to acquire a visible host.
  api.showMergedMirrors(() => active)
  const host = api.getMergedMirrorWindow()
  await Promise.all(tiles.map(tile => until(async () => tile.window.mirrorRatio === 180 / 320 &&
    await tile.read('document.querySelector("canvas")?.width === 180'), 'initial frame on ' + key(tile))))
  const pins = new Map(tiles.map(tile => [tile, api.pinMergedTile(key(tile), 'video')]))
  let expectedInputs = 0
  function recordInputs(name, tile, count) {
    expectedInputs += count
    assert.equal(report.inputs.length, expectedInputs)
    report.steps.push({ name, device: key(tile), inputs: report.inputs.slice(-count) })
  }
  async function tap(tile, focus = true) {
    if (focus) await tile.window.focusMirrorTile()
    await touch(tile)
    recordInputs('tap', tile, 2)
  }
  async function check(name, order, focused, capture = false, layout = 'row', primary) {
    const step = { name, expected: order.map(key) }
    report.steps.push(step)
    await until(async () => {
      const states = await Promise.all(order.map(tile => tile.read(`(() => {
        const label = document.getElementById('merged-mirror-label')
        const canvas = document.querySelector('canvas')
        const panel = document.getElementById(document.querySelector('button[aria-controls$="-tools"]').getAttribute('aria-controls'))
        const color = [...canvas.getContext('2d').getImageData(canvas.width / 2, canvas.height / 2, 1, 1).data]
        return { position: +label.dataset.position, count: +label.dataset.count, revision: +label.dataset.revision,
          layout: label.dataset.layout, role: label.dataset.role, text: label.innerText,
          description: label.getAttribute('aria-label'), color,
          language: document.documentElement.lang, dark: document.body.classList.contains('-theme-with-dark-background'),
          toolsHidden: getComputedStyle(panel).visibility === 'hidden',
          focused: document.hasFocus() && document.activeElement === label,
          header: label.getBoundingClientRect().bottom, canvas: canvas.getBoundingClientRect().top }
      })()`)))
      step.tiles = states.map((state, index) => ({ ...state, id: order[index].doc.id, bounds: order[index].view.getBounds() }))
      return states.every((state, index) => state.position === index + 1 && state.count === order.length &&
        state.layout === layout && state.toolsHidden && state.revision > 0 &&
        state.role === (primary ? primary === order[index] ? 'primary' : 'thumbnail' : undefined) &&
        state.revision === states[0].revision && state.header <= state.canvas + 1 &&
        order[index].rgb.every((channel, j) => Math.abs(channel - state.color[j]) <= 4) &&
        (!focused || state.focused === (focused === order[index])))
    }, name)
    assert.deepEqual(api.mergedTapChoices().map(item => item.key), step.expected)
    assert.equal(api.getMergedMirrorWindow(), host)
    let last = -1
    for (const [index, tile] of order.entries()) {
      const state = step.tiles[index]
      if (layout === 'row' && !primary) assert.ok(state.bounds.x > last && state.bounds.width > 0)
      last = state.bounds.x + state.bounds.width - 1
      assert.equal(state.language, locale)
      assert.equal(state.dark, report.theme === 'dark')
      assert.ok(state.text.includes(tile.heading.name) && state.text.includes(tile.heading.detail))
      assert.ok(state.description.includes(labels.mergedPaneMove
        .replace('{{position}}', String(index + 1)).replace('{{count}}', String(order.length))))
      assert.ok(tile.rgb.every((channel, j) => Math.abs(channel - state.color[j]) <= 4))
      assert.ok(tile.window.mirrorView === tile.view && host.contentView.children.includes(tile.view))
      assert.ok(tile.view.webContents === tile.doc && tile.doc.mainFrame === tile.frame)
      assert.equal(api.mergedDeviceKey(tile.doc), key(tile))
      assert.ok(pins.get(tile)(), 'Recording pin changed for ' + key(tile))
    }
    assert.equal(report.inputs.length, expectedInputs, 'Pane movement must not send input')
    assert.deepEqual(report.errors, [])
    if (capture) step.captures = await Promise.all(order.map((tile, index) => capturePane(tile, name + '-' + (index + 1))))
    return step
  }

  await check('initial', [a, b, h, i], undefined, true)
  await require('./selection.cjs')({ a, b, h, i, report, mouse, center, until, capturePane, labels })
  await require('./power.cjs')({ a, b, h, i, report, mouse, center, until, capturePane, labels, tap })
  await require('./mapping.cjs')({ a, b, h, i, api, report, mouse, center, until, capturePane, labels })
  await drag(a, h)
  await check('drag-right', [b, h, a, i], a, true)
  move(a, 'Left')
  await check('key-left', [b, a, h, i], a)
  move(a, 'Right')
  await check('key-right', [b, h, a, i], a)
  // Check both identical models, including the one that will leave the host.
  await tap(b)
  await drag(i, b)
  await check('drag-left', [i, b, h, a], i)
  present(i, true)
  await until(() => i.view.getBounds().width > b.view.getBounds().width * 2, 'landscape layout')
  await check('rotated', [i, b, h, a], i, true)
  active.splice(active.indexOf(b), 1)
  await until(() => !b.window.mirrorHost, 'middle pane detached')
  b.window.hide()
  assert.ok(!pins.get(b)() && b.window.contentView.children.includes(b.view))
  assert.equal(api.mergedDeviceKey(b.doc), undefined)
  await until(() => b.read('document.getElementById("merged-mirror-label").hidden'), 'removed heading hidden')
  await check('removed', [i, h, a], i)
  move(i, 'Right')
  await check('reordered', [h, i, a], i, true)
  assert.deepEqual(report.requests.map(({ key, request }) => [key, request.action, request.delta]), [
    [key(a), 'drop', undefined], [key(a), 'move', -1], [key(a), 'move', 1],
    [key(i), 'drop', undefined], [key(i), 'move', 1],
  ])
  for (const tile of [h, i, a]) await tap(tile)
  await require('./layouts.cjs')({ report, host, api, active, pins, a, b, h, i,
    until, check, mouse, center, drag, tap, capturePane, labels })
  await require('./spotlight.cjs')({ report, host, api, active, pins, a, h, i,
    until, check, mouse, center, tap, recordInputs, present, capturePane, labels })
  // Apply two saved orders to exactly the same live documents. The actual
  // discovery order is different and a same-model peer stays independent.
  const restored = [a, h, i]
  for (const [layout, order] of [['grid', [i, h, a]], ['column', [h, a, i]], ['row', restored]]) {
    const arrangement = { layout, deviceKeys: order.map(key) }
    const oldInput = api.pinMergedTile(key(i))
    api.showMergedMirrors(() => restored, arrangement)
    assert.ok(!oldInput())
    assert.deepEqual(api.getMergedArrangement(), arrangement)
    for (const tile of order) pins.set(tile, api.pinMergedTile(key(tile), 'video'))
    await check('preset-' + layout, order, undefined, true, layout)
    const [first, second, third] = order.map(tile => tile.view.getBounds())
    if (layout === 'column') assert.ok(first.y < second.y && second.y < third.y)
    if (layout === 'grid') assert.ok(first.x < second.x && first.y < third.y && first.x === third.x)
    assert.ok(!b.window.mirrorHost && b.window.contentView.children.includes(b.view) && b.doc.mainFrame === b.frame)
    assert.deepEqual(report.controlChanges, [])
  }
  await require('./crop.cjs')({ report, order: restored, until, check, mouse, center, recordInputs, present, capturePane, labels })
  assert.deepEqual(report.errors, [])
  api.closeMergedMirrors()
  for (const tile of tiles) {
    assert.ok(tile.window.contentView.children.includes(tile.view) && tile.doc.mainFrame === tile.frame)
    tile.doc.close()
  }
  await until(() => tiles.every(tile => tile.doc.isDestroyed()), 'closing owned views')
  report.passed = true
}

app.on('window-all-closed', () => {})
app.whenReady().then(exercise).catch(error => {
  report.error = error.stack
  console.error(error)
}).finally(() => {
  fs.writeFileSync(path.join(evidence, locale + '.json'), JSON.stringify(report, null, 2) + '\n')
  app.exit(report.passed ? 0 : 1)
})
