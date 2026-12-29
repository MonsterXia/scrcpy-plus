// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { webContents } = require('electron')
const entry = 'button[data-pane-spotlight]'
const tools = 'button[aria-controls$="-tools"]'
const thumbnail = 'button#merged-pane-thumbnail'
const restore = 'button#merged-pane-restore'
const revision = '+document.getElementById("merged-mirror-label").dataset.revision'

// Verify that the overlay owns pointer hits on the heading, tools and phone,
// including when a thumbnail still has an editable target from an earlier tap.
function controls() {
  const label = document.getElementById('merged-mirror-label')
  const thumb = document.getElementById('merged-pane-thumbnail')
  const back = document.getElementById('merged-pane-restore')
  const tools = document.querySelector('button[aria-controls$="-tools"]')
  const name = button => button?.checkVisibility() ?
    button.getAttribute('aria-label') || button.textContent.trim() : null
  const top = label.getBoundingClientRect().top + 16
  const hits = [[20, top], [innerWidth / 2, top], [innerWidth - 20, top], [innerWidth / 2, innerHeight / 2]]
  return { thumbnail: name(thumb), restore: name(back),
    shortcuts: label.getAttribute('aria-keyshortcuts'), tabIndex: label.tabIndex,
    inert: document.getElementById('app').inert,
    tools: tools.checkVisibility(),
    panel: getComputedStyle(document.getElementById(tools.getAttribute('aria-controls'))).visibility,
    covered: hits.every(([x, y]) => thumb?.contains(document.elementFromPoint(x, y))) }
}

module.exports = async function spotlight({ report, host, api, active, pins, a, h, i,
  until, check, mouse, center, tap, recordInputs, present, capturePane, labels }) {
  const order = [h, i, a]
  const bounds = () => order.map(tile => tile.view.getBounds())
  const pair = [h.view.getBounds(), i.view.getBounds()]
  let connected = true
  a.live = () => connected
  active.push(a)
  await until(() => a.window.mirrorHost === host, 'Android rejoined the grid')
  assert.ok(!pins.get(a)())
  pins.set(a, api.pinMergedTile(a.deviceKey, 'video'))
  const inputPins = new Map(order.map(tile => [tile, api.pinMergedTile(tile.deviceKey)]))
  const grid = bounds()

  async function click(tile, selector) {
    const { x, y } = await center(tile, selector)
    mouse(tile, 'mouseDown', x, y)
    mouse(tile, 'mouseUp', x, y)
  }
  // Never select the intended WebContents on behalf of the production code.
  function press(tile, keyCode, modifiers = []) {
    const focused = webContents.getFocusedWebContents()
    assert.equal(focused?.id, tile.doc.id)
    for (const type of ['keyDown', 'keyUp']) focused.sendInputEvent({ type, keyCode, modifiers })
  }
  async function state(name, primary, focused = primary) {
    const step = await check('spotlight-' + name, order, focused, true, 'grid', primary)
    const large = primary?.view.getBounds()
    const [width, height] = host.getContentSize()
    if (large) {
      assert.ok(primary.doc.isFocused() && large.x === 0 && large.width > width / 2)
      assert.equal(large.y + large.height, height)
    } else assert.deepEqual(bounds(), order.length === 3 ? grid : pair)
    let bottom = 0
    for (const [index, tile] of order.entries()) {
      assert.ok(inputPins.get(tile)(), 'Input pin changed for ' + tile.deviceKey)
      const current = await tile.read('(' + controls + ')()')
      step.tiles[index].controls = current
      const small = !!primary && tile !== primary
      assert.equal(current.inert, small)
      assert.equal(current.tools, !small)
      assert.equal(current.tabIndex, small ? -1 : 0)
      if (tile === primary) {
        assert.ok(step.tiles[index].description.includes(labels.mergedPanePrimary))
        for (const key of ['Alt+ArrowUp', 'Alt+ArrowDown', 'Escape']) assert.ok(current.shortcuts.includes(key))
      }
      assert.equal(current.restore, tile === primary ? labels.mergedPaneRestore : null)
      if (small) {
        assert.equal(current.panel, 'hidden')
        const rect = tile.view.getBounds()
        assert.ok(rect.x > large.width && rect.x + rect.width === width && rect.y >= (bottom || large.y))
        bottom = rect.y + rect.height
        if (order.length === 2) {
          assert.ok(Math.abs((rect.y - large.y) - (height - bottom)) <= 1)
          assert.ok(Math.abs(rect.height + large.y - height / 2) <= 1)
        }
        const name = [tile.heading.name, tile.heading.detail].filter(Boolean).join(' · ')
        assert.equal(current.thumbnail, labels.mergedPaneSwitch.replace('{{name}}', name))
        assert.ok(current.covered)
      } else assert.equal(current.thumbnail, null)
    }
    if (large && order.length === 3) assert.equal(bottom, height)
    assert.deepEqual(report.controlChanges, [], 'Unexpected change of control, sync primary or recording')
  }
  async function transition(tile, action, name, primary, perform) {
    const offset = report.requests.length
    const request = { ...action, revision: await tile.read(revision) }
    await perform()
    await state(name, primary, primary ?? tile)
    assert.deepEqual(report.requests.slice(offset), [{ key: tile.deviceKey, sender: tile.doc.id, request }])
  }
  async function enter(tile, name) {
    await click(tile, tools)
    await until(() => tile.read(`!!document.querySelector('[data-visible="true"] ${entry}')`), 'spotlight entry')
    const text = await tile.read(`(() => {
      const button = document.querySelector('${entry}')
      button.scrollIntoView({ block: 'center', behavior: 'instant' })
      return button.textContent.trim()
    })()`)
    assert.equal(text, labels.mergedPaneSpotlight)
    await until(() => tile.read(`getComputedStyle(document.querySelector('${entry}').closest('[data-visible]')).opacity === '1'`), 'open toolbar')
    report.steps.push({ name: name + '-tools', captures: [await capturePane(tile, name + '-tools')] })
    await transition(tile, { action: 'spotlight' }, name, tile, () => click(tile, entry))
  }
  async function sendEnter(tile) {
    await tap(tile, false)
    assert.ok(await tile.read('document.hasFocus() && document.activeElement.tagName === "TEXTAREA"'))
    const offset = report.inputs.length
    press(tile, 'Enter')
    await until(() => report.inputs.length > offset, 'Enter on ' + tile.deviceKey)
    const key = tile.deviceKey
    assert.deepEqual(report.inputs[offset].slice(0, 4), tile === h
      ? [key, 'screencastInput', key, { type: 'keys', keys: [2054] }] : [key, 'key', 66])
    recordInputs('enter', tile, 1)
  }

  await state('grid')
  await enter(i, 'ios')
  h.rgb = [75, 140, 104]
  a.rgb = [207, 115, 77]
  present(h)
  present(a)
  await state('live-thumbnails', i)
  i.rgb = [87, 92, 158]
  present(i)
  await until(() => i.window.mirrorRatio === 180 / 320, 'primary rotated back to portrait')
  await state('portrait', i)
  await sendEnter(i)
  await click(i, tools)
  await until(() => i.read("getComputedStyle(document.getElementById('ios-mirror-tools')).opacity === '1'"), 'primary tools visible')
  await transition(a, { action: 'spotlight' }, 'android', a, async () => {
    await click(a, thumbnail)
    await until(() => i.read('document.querySelector("h1").dataset.role === "thumbnail"'), 'previous primary became a thumbnail')
    assert.equal((await i.read('(' + controls + ')()')).panel, 'hidden')
    await until(() => i.read(`document.querySelector('${tools}').getAttribute('aria-expanded') === 'false'`),
      'thumbnail retired the expanded panel')
  })
  await transition(a, { action: 'cycle', delta: 1 }, 'next', h, () => press(a, 'Down', ['alt']))
  await transition(h, { action: 'cycle', delta: -1 }, 'previous', a, () => press(h, 'Up', ['alt']))
  await sendEnter(a)
  await transition(h, { action: 'spotlight' }, 'harmony', h, () => click(h, thumbnail))
  await sendEnter(h)
  await transition(h, { action: 'restore' }, 'restore', undefined, () => click(h, restore))
  await enter(h, 'reopened')
  await transition(h, { action: 'restore' }, 'escape', undefined, () => press(h, 'Escape'))

  // A disconnected source can keep its last frame until removed. Neither
  // losing nor recovering it should automatically enlarge any pane.
  await enter(a, 'before-disconnect')
  for (const live of [false, true]) {
    const before = await a.read(revision)
    connected = live
    await until(async () => await a.read(revision) > before, 'live state changed')
    await state(live ? 'reconnected' : 'disconnected')
  }
  await enter(a, 'before-remove')
  active.splice(active.indexOf(a), 1)
  order.pop()
  await until(() => !a.window.mirrorHost, 'primary detached')
  a.window.hide()
  assert.ok(!pins.get(a)() && !inputPins.get(a)() && a.window.contentView.children.includes(a.view))
  assert.equal(api.mergedDeviceKey(a.doc), undefined)
  await state('removed')
  await enter(i, 'reselected')
  await transition(i, { action: 'restore' }, 'final-grid', undefined, () => click(i, restore))
}
