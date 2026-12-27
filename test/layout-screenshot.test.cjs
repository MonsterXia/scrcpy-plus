const assert = require('node:assert/strict')
const { test } = require('node:test')
const { setup, load, React } = require('./helpers/workspace-renderer.cjs')
const createRoot = setup()
const { act } = React

test('layout preview draws only a decoded current image and releases pointer handlers', async (t) => {
  const host = document.body.appendChild(document.createElement('div'))
  const root = createRoot(host)
  const images = [],
    drawn = [],
    registered = new Set(),
    viewed = []
  const originalCreate = document.createElement.bind(document)
  document.createElement = function (name) {
    const element = originalCreate(name)
    if (name === 'canvas') {
      element.getContext = () => ({
        clearRect() {},
        drawImage(image) {
          assert.equal(image.loaded, true, 'never draw an undecoded image')
          drawn.push(image)
        },
      })
      const add = element.addEventListener.bind(element),
        remove = element.removeEventListener.bind(element)
      element.addEventListener = (type, fn) => {
        registered.add(fn)
        add(type, fn)
      }
      element.removeEventListener = (type, fn) => {
        registered.delete(fn)
        remove(type, fn)
      }
    }
    return element
  }
  t.after(() => {
    document.createElement = originalCreate
    host.remove()
  })
  class Image {
    constructor() {
      images.push(this)
    }
    set src(value) {
      this.url = value
      assert.equal(
        typeof this.onload,
        'function',
        'handler installed before src',
      )
    }
  }
  const Screenshot = load(
    'src/renderer/main/components/layout/LayoutPreview.tsx',
    {
      '../../store': { layout: { border: false } },
      'common/theme': { colorPrimary: '#2469db' },
      '@scrcpy-plus/ui-image-viewer/react': ({ image }) => {
        viewed.push([image.width, image.height])
        return null
      },
    },
    { Image },
  ).default
  const render = (url) =>
    act(async () =>
      root.render(
        React.createElement(Screenshot, {
          image: { url, width: 10, height: 20 },
          selected: null,
        }),
      ),
    )
  await render('first')
  assert.equal(
    viewed.length,
    0,
    'viewer waits for a decoded canvas with current dimensions',
  )
  const oldImage = images.at(-1),
    late = oldImage.onload
  await render('second')
  const current = images.at(-1)
  assert.notEqual(oldImage, current)
  await act(async () => {
    oldImage.loaded = true
    late()
  })
  assert.equal(drawn.length, 0, 'late image cannot repaint the current canvas')
  await act(async () => {
    current.loaded = true
    current.onload()
  })
  assert.equal(drawn.at(-1), current)
  assert.deepEqual(viewed.at(-1), [10, 20])
  await render('second')
  const recapture = images.at(-1)
  assert.notEqual(recapture, current, 'a new capture can reuse the same URL')
  const delayed = recapture.onload
  const drawCount = drawn.length
  await render('')
  assert.equal(images.at(-1), recapture, 'empty capture starts no decode')
  await act(async () => { recapture.loaded = true; delayed() })
  assert.equal(drawn.length, drawCount, 'clearing the image invalidates its decode')
  await render('last')
  const last = images.at(-1), afterUnmount = last.onload
  await act(async () => root.unmount())
  await act(async () => { last.loaded = true; afterUnmount() })
  assert.equal(drawn.length, drawCount, 'unmounted preview ignores late decode')
  assert.equal(registered.size, 0)
})

test('layout overlays use document order and pick the smallest box at device coordinates', async (t) => {
  const { DOMParser } = require('@xmldom/xmldom')
  const hierarchy = new DOMParser().parseFromString(
    '<Root><A x="-2" y="0" width="8" height="8">' +
      '<B x="0" y="0" width="3" height="3"/></A>' +
      '<C x="0" y="0" width="3" height="3"/>' +
      '<Missing x="" y="0" width="1" height="1"/>' +
      '<Large x="0" y="0" width="1000001" height="1000001"/></Root>',
    'text/xml'
  )
  const strokes = [],
    fills = [],
    selected = []
  const ctx = {
    clearRect() {},
    drawImage() {},
    strokeRect(...rect) {
      strokes.push([this.strokeStyle, this.lineWidth, ...rect])
    },
    fillRect(...rect) {
      fills.push([this.fillStyle, ...rect])
    },
  }
  const host = document.body.appendChild(document.createElement('div'))
  const root = createRoot(host)
  const original = window.HTMLCanvasElement.prototype.getContext
  window.HTMLCanvasElement.prototype.getContext = () => ctx
  t.after(async () => {
    await act(async () => root.unmount())
    window.HTMLCanvasElement.prototype.getContext = original
    host.remove()
  })
  let canvas
  const Screenshot = load(
    'src/renderer/main/components/layout/LayoutPreview.tsx',
    {
      '../../store': { layout: { border: true } },
      'common/theme': { colorPrimary: '#2469db' },
      '@scrcpy-plus/utilities/pointerEvent': (type) => 'mouse' + type,
      '@scrcpy-plus/ui-image-viewer/react': ({ image }) => {
        canvas = image
        return null
      },
    },
    {
      Image: class {
        set src(value) {
          this.onload()
        }
      },
    }
  ).default
  await act(async () =>
    root.render(
      React.createElement(Screenshot, {
        image: { width: 40, height: 40, url: 'screen' },
        hierarchy,
        selected: hierarchy.getElementsByTagName('B').item(0),
        onSelect: (el) => selected.push(el.tagName),
      })
    )
  )
  assert.deepEqual(strokes.slice(-4), [
    ['#2469db', 2, -2, 0, 8, 8],
    ['#2469db', 2, 0, 0, 3, 3],
    ['#2469db', 2, 0, 0, 3, 3],
    ['#2469db', 2, 0, 0, 1000001, 1000001],
  ])
  assert.deepEqual(fills.at(-1), ['rgba(147,196,125,.55)', 0, 0, 3, 3])
  Object.defineProperty(canvas, 'clientWidth', { value: 20 })
  function pointer(type, x, y) {
    const event = new window.MouseEvent('mouse' + type)
    Object.defineProperties(event, {
      offsetX: { value: x },
      offsetY: { value: y },
    })
    canvas.dispatchEvent(event)
  }
  for (const [x, y] of [
    [1, 1],
    [1.3, 0],
    [0, 1.5],
    [4, 4],
  ]) {
    pointer('down', x, y)
    pointer('up', x, y)
  }
  pointer('down', 1, 1)
  pointer('move', 2, 1)
  pointer('up', 2, 1)
  assert.deepEqual(selected, ['C', 'A', 'A', 'Root'])
})
