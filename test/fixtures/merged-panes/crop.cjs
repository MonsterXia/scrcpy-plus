// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const path = require('node:path')
const { nativeImage } = require('electron')
const load = require('../../helpers/load-automation.cjs')
const { contrastRatio, isHexColor } = load('src/renderer/main/lib/layoutContrast.ts')
const tools = 'button[aria-controls$="-tools"]'
const edit = 'button[data-crop-edit]'
const status = '[data-crop-status]'
const stage = '[data-crop-stage]'
const canvas = '#app canvas:not([data-crop-preview])'
// The rectangle at (112, 72) spans both edges of the final off-centre crop
// but never overlaps the raw frame's centre pixel.
const marker = [230, 201, 49]
const point = (rect, x, y) => [Math.round(rect.left + rect.width * x), Math.round(rect.top + rect.height * y)]
const values = tile => tile.read(`[...document.querySelectorAll('[data-crop-field]')].map(el => el.valueAsNumber)`)
const settle = tile => tile.read('new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))')
const near = (rgb, expected) => expected.every((channel, i) => Math.abs(rgb[i] - channel) <= 12)

async function checkNotice(tile, expected) {
  const notice = await tile.read(`(() => {
    const button = document.querySelector('[data-crop-status]')
    const style = getComputedStyle(button)
    // Chromium serializes opaque sRGB fills as #RRGGBB, translucent ones as rgba().
    const color = document.createElement('canvas').getContext('2d')
    color.fillStyle = style.backgroundColor
    const background = color.fillStyle
    color.fillStyle = style.color
    return { text: button.innerText, opacity: style.opacity, background, foreground: color.fillStyle }
  })()`)
  assert.equal(notice.text, expected)
  assert.equal(notice.opacity, '1')
  assert.ok(isHexColor(notice.background) && isHexColor(notice.foreground), 'Crop notice must be opaque')
  notice.contrast = contrastRatio(notice.foreground, notice.background)
  assert.ok(notice.contrast >= 4.5, 'Crop notice contrast: ' + notice.contrast)
  return notice
}

function measure() {
  const canvas = document.querySelector('#app canvas:not([data-crop-preview])')
  const box = canvas.getBoundingClientRect()
  const area = document.getElementById('app').getBoundingClientRect()
  const [width, height] = canvas.dataset.crop?.split(',').slice(-2).map(Number) ?? [canvas.width, canvas.height]
  const scale = Math.min(box.width / width, box.height / height)
  const left = box.left + (box.width - width * scale) / 2
  const top = box.top + (box.height - height * scale) / 2
  const pixel = (x, y) => [...canvas.getContext('2d').getImageData(x, y, 1, 1).data].slice(0, 3)
  return { width: width * scale, height: height * scale, left, top, gap: top - area.top,
    viewport: [innerWidth, innerHeight], source: [canvas.width, canvas.height],
    center: pixel(90, 160), marker: pixel(120, 80), crop: canvas.dataset.crop,
    fit: getComputedStyle(canvas).objectFit, viewBox: getComputedStyle(canvas).getPropertyValue('object-view-box') }
}

// Sample the composited PNG, not the canvas. Coordinates in sendInputEvent
// are CSS pixels, while capturePage may have the monitor's physical scale.
function sample(file, view) {
  const image = nativeImage.createFromPath(path.join(process.env.PANES_EVIDENCE, file))
  const { width, height } = image.getSize()
  const pixels = image.toBitmap()
  return (x, y) => {
    const [px, py] = point(view, x, y)
    const offset = 4 * (Math.floor(py * height / view.viewport[1]) * width + Math.floor(px * width / view.viewport[0]))
    return [pixels[offset + 2], pixels[offset + 1], pixels[offset]]
  }
}

module.exports = async function crop({ report, order, until, check, mouse, center, recordInputs, present, capturePane, labels }) {
  const [android, harmony, ios] = order
  const crops = new Map()
  const initial = report.inputs.length
  async function click(tile, selector) {
    await tile.read(`document.querySelector('${selector}').scrollIntoView({ block: 'nearest', behavior: 'instant' })`)
    const { x, y } = await center(tile, selector)
    mouse(tile, 'mouseDown', x, y)
    mouse(tile, 'mouseUp', x, y)
  }
  function press(tile, keyCode) {
    for (const type of ['keyDown', 'keyUp']) tile.doc.sendInputEvent({ type, keyCode })
  }
  async function open(tile, fromStatus = false) {
    if (fromStatus) await click(tile, status)
    else {
      await click(tile, tools)
      await until(() => tile.read(`!!document.querySelector('[data-visible="true"] ${edit}')`), 'crop tool')
      assert.equal(await tile.read(`document.querySelector('${edit}').textContent`), labels.mirrorCropEdit)
      await click(tile, edit)
    }
    await until(() => tile.read(`!!document.querySelector('dialog[open] ${stage}')`), 'crop editor')
    assert.equal(await tile.read(`document.querySelector('[data-crop-privacy]').textContent`), labels.mirrorCropPrivacy)
    assert.deepEqual(await values(tile), crops.get(tile) ?? [0, 0, 180, 320])
  }
  async function closed(tile) {
    await until(() => tile.read(`!document.querySelector('${stage}')`), 'closed crop editor')
    await settle(tile)
  }
  async function select(tile) {
    const box = await tile.read(`(() => {
      const stage = document.querySelector('${stage}')
      stage.scrollIntoView({ block: 'center', behavior: 'instant' })
      return stage.getBoundingClientRect().toJSON()
    })()`)
    const start = point(box, 65 / 180, 50 / 320)
    const end = point(box, 175 / 180, 110 / 320)
    // Drag backwards so the stage must normalize both axes.
    mouse(tile, 'mouseDown', ...end)
    mouse(tile, 'mouseMove', ...start)
    mouse(tile, 'mouseUp', ...start)
    const x = value => Math.round((value - box.left) * 180 / box.width)
    const y = value => Math.round((value - box.top) * 320 / box.height)
    const left = x(start[0]), top = y(start[1]), width = x(end[0]) - left, height = y(end[1]) - top
    await settle(tile)
    assert.deepEqual(await values(tile), [left, top, width, height])
    await click(tile, '[data-crop-field="left"]')
    press(tile, 'Up')
    await settle(tile)
    assert.deepEqual(await values(tile), [left + 1, top, width, height])
    await click(tile, '[data-crop-zoom]')
    await settle(tile)
    const w = Math.floor(width / 2), h = Math.floor(height / 2)
    const region = [left + 1 + Math.floor((width - w) / 2), top + Math.floor((height - h) / 2), w, h]
    assert.deepEqual(await values(tile), region)
    crops.set(tile, region)
  }
  async function display(tile, name) {
    await closed(tile)
    const view = await tile.read('(' + measure + ')()')
    const file = await capturePane(tile, name)
    const read = sample(file, view)
    const colors = [read(0.5, 0.5), read(0.08, 0.5), read(0.5, 0.08), read(0.8, 0.8)]
    report.steps.push({ name, view, colors, captures: [file] })
    assert.equal(view.fit, 'contain')
    assert.deepEqual(view.source, [180, 320])
    assert.ok(near(view.center, tile.rgb) && near(view.marker, marker), 'Backing frame changed')
    if (crops.has(tile)) {
      assert.equal(view.crop, [180, 320, ...crops.get(tile)].join(','))
      assert.match(view.viewBox, /^inset\(/)
      view.notice = await checkNotice(tile, labels.mirrorCropActive)
      assert.ok(near(colors[0], marker) && near(colors[3], marker), 'Expected marker in displayed crop')
      assert.ok(near(colors[1], tile.rgb) && near(colors[2], tile.rgb), 'Crop origin is incorrect')
      // object-view-box alone may still paint outside the fitted image.
      // Both the input mapping and the actual screen must exclude these pixels.
      assert.ok(view.gap > 8)
      const padding = view.gap / view.height / 2
      view.margins = [read(0.5, -padding), read(0.5, 1 + padding)]
      assert.ok(view.margins.every(rgb => near(rgb, [0, 0, 0])), 'Pixels leaked into the letterbox')
    } else {
      assert.equal(view.crop, undefined)
      assert.ok(near(colors[0], tile.rgb))
      assert.ok(!await tile.read(`!!document.querySelector('${status}')`))
    }
    return view
  }
  async function interact(tile, view) {
    const wheel = ([x, y]) => tile.doc.sendInputEvent({ type: 'mouseWheel', x, y, deltaX: 0, deltaY: -80, canScroll: true })
    const offset = report.inputs.length
    const middle = point(view, 0.5, 0.5)
    const margin = [middle[0], Math.round(view.top - view.gap / 2)]
    mouse(tile, 'mouseDown', ...margin)
    mouse(tile, 'mouseUp', ...margin)
    wheel(margin)
    mouse(tile, 'mouseDown', ...margin)
    mouse(tile, 'mouseMove', ...middle)
    mouse(tile, 'mouseUp', ...middle)
    await settle(tile)
    assert.equal(report.inputs.length, offset, 'Starting in the letterbox must not send input')

    const [left, top, width, height] = crops.get(tile)
    const key = tile.deviceKey
    async function expect(action, [px, py]) {
      const index = report.inputs.length
      if (action === 'scroll') wheel([px, py])
      else mouse(tile, 'mouse' + action, px, py)
      await until(() => report.inputs.length > index, key + ' ' + action)
      const [owner, type, detail, x, y] = report.inputs[index]
      assert.equal(owner, key)
      const expectedX = left + (px - view.left) / view.width * width
      const expectedY = top + Math.max(0, (py - view.top) / view.height * height)
      if (tile === harmony) {
        assert.deepEqual([type, detail, x, y], ['touch' + action, key, Math.round(expectedX), Math.round(expectedY)])
      } else {
        if (action === 'scroll') assert.ok(type === 'scroll' && Math.abs(detail) > 0)
        else assert.deepEqual([type, detail], ['touch', action.toLowerCase()])
        assert.ok(Math.abs(x * 180 - expectedX) < 0.5 && Math.abs(y * 320 - expectedY) < 0.5)
      }
    }
    await expect('Down', middle)
    await expect('Up', middle)
    const end = point(view, 0.8, 0.75)
    await expect('Down', point(view, 0.15, 0.2))
    await expect('Move', end)
    await expect('Up', end)
    // A drag already in progress can continue into the margin, but it must
    // stop at the first visible source pixel instead of reaching hidden UI.
    await expect('Down', middle)
    await expect('Move', margin)
    await expect('Up', margin)
    const scroll = point(view, 0.38, 0.55)
    if (tile === harmony) wheel(scroll)
    else await expect('scroll', scroll)
    await settle(tile)
    recordInputs('crop-input', tile, tile === harmony ? 8 : 9)
  }
  async function isolation(name) {
    const step = await check('crop-' + name, order, undefined, true)
    for (const tile of order) {
      const region = crops.get(tile)
      assert.equal(await tile.read(`document.querySelector('${canvas}').dataset.crop`),
        region && [180, 320, ...region].join(','))
    }
    assert.deepEqual(report.controlChanges, [])
    return step
  }

  for (const tile of order) {
    const name = 'crop-' + tile.platform
    present(tile, false, { marker })
    await until(async () => near((await tile.read('(' + measure + ')()')).marker, marker), 'patterned frame')
    await click(tile, tools)
    await until(() => tile.read(`!!document.querySelector('[data-visible="true"] [data-pane-spotlight]')`), 'spotlight')
    await click(tile, '[data-pane-spotlight]')
    await check(name + '-enlarged', order, tile, false, 'row', tile)
    await open(tile)
    if (tile === android) {
      await click(tile, '[data-crop-field="left"]')
      press(tile, 'Up')
      await settle(tile)
      assert.ok(await tile.read('document.querySelector("[data-crop-apply]").disabled'))
      await click(tile, '[data-crop-cancel]')
      await display(tile, name + '-cancel')
      await open(tile)
    }
    await select(tile)
    report.steps.push({ name: name + '-editor', captures: [await capturePane(tile, name + '-editor')] })
    await click(tile, '[data-crop-apply]')
    const view = await display(tile, name + '-active')
    if (tile === android) {
      await open(tile, true)
      await click(tile, '[data-crop-zoom]')
      press(tile, 'Escape')
      await display(tile, name + '-escape')
      assert.equal(report.inputs.length, initial)
    }
    await interact(tile, view)
    if (tile === android) {
      await open(tile, true)
      await click(tile, '[data-crop-reset]')
      crops.delete(tile)
      await display(tile, name + '-reset')
      await open(tile)
      await select(tile)
      await click(tile, '[data-crop-apply]')
      await closed(tile)
    }
    await click(tile, '#merged-pane-restore')
    await isolation(tile.platform + '-row')
  }
  for (const tile of order) {
    if (tile === android) present(tile, true)
    if (tile === harmony) present(tile, false, { size: [90, 160] })
    if (tile === ios) present(tile, false, { rotation: 180 })
    crops.delete(tile)
    await until(async () => await tile.read(`document.querySelector('${status}')?.textContent`) === labels.mirrorCropChanged,
      tile.platform + ' crop cleared after geometry change')
    const step = await isolation(tile.platform + '-changed')
    step.notice = await checkNotice(tile, labels.mirrorCropChanged)
  }
}
