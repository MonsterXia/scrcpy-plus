// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { test } = require('node:test')
const { JSDOM } = require('jsdom')
const path = require('node:path')
const fs = require('node:fs')
const names = ['image-viewer', 'dom-viewer', 'split-pane']

function fixture(t) {
  const { window } = new JSDOM('<div class="host"></div>')
  t.after(() => window.close())
  const host = window.document.querySelector('div')
  Object.defineProperties(host, { clientWidth: { value: 400 }, clientHeight: { value: 300 } })
  return { host, window, doc: host.ownerDocument }
}

for (const name of names) {
  test(name + ' exposes the ESM and directly constructible CommonJS entries and a scoped container', async t => {
    const pkg = 'luna-' + name
    const { host, doc, window } = fixture(t)
    const metadata = require(pkg + '/package.json')
    const dir = path.dirname(require.resolve(pkg + '/package.json'))
    const commonJS = require(path.join(dir, metadata.main))
    assert.equal(typeof commonJS, 'function')
    assert.equal(commonJS.default, commonJS)
    const esm = await import(pkg)
    assert.equal(typeof esm.default, 'function')
    assert.equal(typeof (await import(pkg + '/react')).default, 'function')
    const nested = doc.createElement('span')
    const options = { image: doc.createElement('canvas'), node: nested, observe: false }
    const viewer = new esm.default(host, options)
    viewer.$container.append(nested)
    const child = viewer.$container.find('span').last()
    assert.equal(child.get(0), nested)
    assert.equal(viewer.c('.a .b'), '.' + pkg + '-a .' + pkg + '-b')
    assert.equal(viewer.c('.' + pkg + '-a:hover'), '.' + pkg + '-a:hover')
    assert.equal(viewer.c('<button id="submit" class="action">Save</button>'),
      '<button id="submit" class="' + pkg + '-action">Save</button>')
    let clicks = 0
    const click = function () { assert.equal(this, nested); clicks++ }
    viewer.$container.on('click', 'span', click)
    nested.dispatchEvent(new window.Event('click', { bubbles: true }))
    viewer.$container.off('click', 'span', click)
    nested.dispatchEvent(new window.Event('click', { bubbles: true }))
    assert.equal(clicks, 1)
    const events = []
    viewer.once('changeOption', (...args) => events.push(args))
    viewer.setOption('theme', 'dark')
    assert.ok(host.classList.contains(pkg + '-theme-dark'))
    viewer.setOption('theme', 'light')
    assert.deepEqual(events, [['theme', 'dark', 'light']])
    nested.remove()
    viewer.destroy()
    assert.equal(host.className, 'host')
    const css = fs.readFileSync(require.resolve(pkg + '/css'), 'utf8')
    assert.ok(css.includes('.' + pkg))
    assert.doesNotMatch(css, /@font-face|data:font\//)
  })
}

test('image geometry uses the original canvas with relative zoom, an explicit pivot and rotation', async t => {
  const { host, doc } = fixture(t)
  const { default: Viewer } = await import('luna-image-viewer')
  const canvas = doc.createElement('canvas')
  canvas.width = 800
  canvas.height = 200
  const viewer = new Viewer(host, { image: canvas })
  assert.equal(host.querySelector('canvas'), canvas)
  assert.equal(canvas.style.width, '360px')
  assert.equal(canvas.style.marginTop, '105px')
  viewer.zoom(0.1)
  assert.equal(Math.round(parseFloat(canvas.style.width)), 396)
  viewer.rotate(90)
  assert.equal(canvas.style.transform, 'rotate(90deg)')
  viewer.zoom(-0.1)
  viewer.zoomTo(1, { x: 10, y: 20 })
  assert.equal(canvas.style.width, '800px')
  assert.ok(Math.abs(parseFloat(canvas.style.marginLeft) - 32.2222) < 0.001)
  viewer.reset()
  assert.equal(canvas.style.transform, 'rotate(0deg)')
  for (let turn = 0; turn < 4; turn++) viewer.rotate(90)
  assert.equal(canvas.style.transform, 'rotate(360deg)')
  canvas.width = 200
  canvas.height = 800
  viewer.reset()
  assert.equal(canvas.style.width, '67.5px')
  assert.equal(canvas.style.height, '270px')
  const css = fs.readFileSync(require.resolve('luna-image-viewer/css'), 'utf8')
  assert.doesNotMatch(css, /transition[^:]*:[^;}]*\b(all|visibility)\b/)
  const next = doc.createElement('canvas')
  viewer.setOption('image', next)
  assert.equal(canvas.isConnected, false)
  viewer.destroy()
  assert.equal(host.children.length, 0)
})

test('DOM selection expands ancestors, tracks mutations and releases detached rows', async t => {
  const { host, window, doc } = fixture(t)
  const { default: Viewer } = await import('luna-dom-viewer')
  const xml = new window.DOMParser().parseFromString('<Root><Child id="keep" ignored="hide"><Leaf/></Child></Root>', 'text/xml')
  const leaf = xml.querySelector('Leaf')
  const viewer = new Viewer(host, { node: xml.documentElement, lowerCaseTagName: false,
    ignoreAttr: (_, name) => name === 'ignored' })
  let selects = 0, deselects = 0
  viewer.on('select', node => { assert.equal(node, leaf); selects++ })
  viewer.on('deselect', () => deselects++)
  viewer.select(leaf)
  viewer.select(leaf)
  assert.equal(selects, 1)
  assert.ok(host.querySelector('.luna-dom-viewer-selected').textContent.includes('Leaf'))
  assert.ok(host.textContent.includes('keep'))
  assert.ok(!host.textContent.includes('hide'))
  viewer.setOption('theme', 'dark')
  assert.equal(host.querySelectorAll('.luna-dom-viewer-theme-light').length, 0)
  leaf.setAttribute('label', '<literal>')
  await new Promise(resolve => setImmediate(resolve))
  assert.ok(host.textContent.includes('<literal>'))
  assert.equal(host.querySelector('literal'), null)
  assert.equal(doc.activeElement, host.querySelector('.luna-dom-viewer-selected'))
  viewer.childNodeDomViewers[0].collapse()
  viewer.collapse()
  leaf.remove()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(deselects, 1)
  viewer.detach()
  assert.equal(viewer.isAttached(), false)
  viewer.attach()
  assert.equal(viewer.isAttached(), true)
  viewer.destroy()
  assert.equal(host.children.length, 0)
})

test('split panes preserve total and hidden weights and emit once on release', async t => {
  const { host, window, doc } = fixture(t)
  const { default: Split } = await import('luna-split-pane')
  const split = new Split(host)
  const elements = [30, 70, 30].map(weight => {
    const el = doc.createElement('section')
    split.append(el, { weight, minSize: 50 })
    return el
  })
  split.update(elements[1], { visible: false })
  assert.deepEqual([elements[0].style.width, elements[2].style.width], ['200px', '200px'])
  const calls = []
  split.on('resize', weights => calls.push(weights))
  function event(type, target, x) {
    const e = new window.MouseEvent(type, { bubbles: true, clientX: x, button: 0 })
    Object.defineProperty(e, 'pointerId', { value: 1 })
    target.dispatchEvent(e)
  }
  const bar = host.querySelector('.luna-split-pane-resizer')
  event('pointerdown', bar, 200)
  event('pointermove', doc, 210)
  assert.deepEqual(calls, [])
  event('pointerup', doc, 230)
  assert.deepEqual(calls, [[34.5, 70, 25.5]])
  event('pointerdown', bar, 230)
  event('pointerup', doc, 230)
  assert.deepEqual(calls[1], calls[0])
  split.setOption('direction', 'vertical')
  assert.equal(elements[0].style.width, '')
  assert.equal(elements[0].style.height, '172.5px')
  event('pointerdown', host.querySelector('.luna-split-pane-resizer'), 0)
  split.destroy()
  event('pointerup', doc, 0)
  assert.equal(calls.length, 2)
  assert.equal(host.children.length, 0)
})

test('split release reapplies minimums and host resizes before notifying consumers', async t => {
  const { doc, window } = fixture(t)
  const host = doc.body.appendChild(doc.createElement('div'))
  let width = 400
  Object.defineProperty(host, 'clientWidth', { get: () => width })
  const { default: Split } = await import('luna-split-pane')
  const split = new Split(host)
  const panes = [[10, 100], [45, 0], [45, 0]].map(([weight, minSize]) => {
    const el = doc.createElement('section')
    split.append(el, { weight, minSize })
    return el
  })
  const readings = []
  split.on('resize', weights => readings.push({ weights, pixels: panes.map(el => parseFloat(el.style.width)) }))
  const bar = host.querySelector('.luna-split-pane-resizer')
  const pointer = (target, type, clientX) => target.dispatchEvent(new window.MouseEvent(type,
    { clientX, button: 0, bubbles: true }))
  pointer(bar, 'pointerdown', 100)
  pointer(doc, 'pointerup', 120)
  assert.deepEqual(readings[0], { weights: [26.4, 28.6, 45], pixels: [105.6, 114.4, 180] })
  pointer(bar, 'pointerdown', 106)
  width = 800
  pointer(doc, 'pointerup', 106)
  assert.deepEqual(readings[1].pixels, [211.2, 228.8, 360])
  split.destroy()
})

test('observed shadow trees refresh and mouse disclosure keeps selection on the visible row', async t => {
  const { host, doc, window } = fixture(t)
  const { default: Viewer } = await import('luna-dom-viewer')
  const parent = doc.createElement('section')
  const shadow = parent.attachShadow({ mode: 'open' })
  const leaf = shadow.appendChild(doc.createElement('b'))
  const viewer = new Viewer(host, { node: parent })
  viewer.expand(true)
  viewer.select(leaf)
  leaf.setAttribute('id', 'changed-shadow-node')
  await new Promise(resolve => setImmediate(resolve))
  assert.ok(host.querySelector('.luna-dom-viewer-selected').textContent.includes('changed-shadow-node'))
  const disclosure = host.querySelector('.luna-dom-viewer-toggle')
  disclosure.dispatchEvent(new window.MouseEvent('mousedown', { bubbles: true }))
  assert.equal(doc.activeElement, disclosure.parentElement)
  disclosure.click()
  assert.equal(viewer.isExpanded, false)
  assert.equal(host.querySelector('.luna-dom-viewer-selected'), doc.activeElement)
  viewer.destroy()
})

test('trackpad bursts zoom once per interval and only the active image reports load errors', async t => {
  const { host, doc, window } = fixture(t)
  const { default: Viewer } = await import('luna-image-viewer')
  const canvas = doc.createElement('canvas')
  canvas.width = 800
  canvas.height = 200
  let now = 100
  Object.defineProperty(window.performance, 'now', { value: () => now })
  const viewer = new Viewer(host, { image: canvas })
  const wheel = () => host.dispatchEvent(new window.WheelEvent('wheel', { deltaY: -1 }))
  for (let i = 0; i < 12; i++) wheel()
  assert.equal(Math.round(parseFloat(canvas.style.width)), 396)
  now += 51
  wheel()
  assert.equal(Math.round(parseFloat(canvas.style.width)), 436)
  const failures = []
  viewer.on('error', e => failures.push(e))
  viewer.setOption('image', 'first.png')
  const first = host.querySelector('img')
  viewer.setOption('image', 'second.png')
  const second = host.querySelector('img')
  first.dispatchEvent(new window.Event('error'))
  const error = new window.Event('error')
  second.dispatchEvent(error)
  viewer.destroy()
  second.dispatchEvent(new window.Event('error'))
  assert.deepEqual(failures, [error])
})
