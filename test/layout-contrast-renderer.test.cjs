// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { setup, load, React } = require('./helpers/workspace-renderer.cjs')
const createRoot = setup()
const { act, createElement: h } = React

test('contrast samples native pixels, refuses invalid edits and releases failed or cancelled decodes', async t => {
  const host = document.body.appendChild(document.createElement('div'))
  const root = createRoot(host)
  const pending = [], crops = []
  const prototype = window.HTMLCanvasElement.prototype
  const prior = prototype.getContext
  prototype.getContext = () => ({
    drawImage(_source, ...crop) { crops.push(crop) },
    getImageData(_x, _y, width, height) {
      const data = new Uint8ClampedArray(width * height * 4).fill(255)
      return { data, width, height }
    },
  })
  t.after(async () => {
    await act(async () => root.unmount())
    host.remove()
    prototype.getContext = prior
  })
  const { Contrast } = load('src/renderer/main/components/layout/Contrast.tsx', {
    'common/util': { t: key => key },
  }, { Image: class {
    naturalWidth = 800
    naturalHeight = 1200
    set src(value) { pending.push(this); this.url = value }
    removeAttribute(key) { if (key === 'src') delete this.url }
  } })
  const image = { url: 'data:image/png;base64,AA==', width: 400, height: 600 }
  function View() {
    const [review, change] = React.useState()
    return h(Contrast, { image, review, change })
  }
  const render = key => act(async () => root.render(h(View, { key })))
  const get = query => host.querySelector('[data-contrast-' + query + ']')
  const fill = (key, value) => act(async () => {
    const field = get(key)
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(field, value)
    field.dispatchEvent(new window.Event('input', { bubbles: true }))
  })
  await render(0)
  const cancelled = pending[0].onload
  await render(1)
  assert.equal(pending[0].url, undefined)
  await act(async () => cancelled())
  assert.equal(get('image'), null)
  await act(async () => pending[1].onerror())
  assert.match(host.textContent, /contrastError/)
  await render(2)
  await act(async () => pending[2].onload())
  await fill('x', '790')
  await fill('y', '1100')
  assert.deepEqual(crops.at(-1), [788, 1098, 5, 5, 0, 0, 5, 5])
  await act(async () => get('source="bg"').click())
  await fill('x', '0')
  await fill('y', '1199')
  assert.deepEqual(crops.at(-1), [0, 1197, 3, 3, 0, 0, 3, 3])
  assert.ok(get('uncertain'))
  assert.match(get('ratio').textContent, /1\.00:1/)
  await fill('color="fg"', '#000000')
  assert.match(get('adjusted').textContent, /21\.00:1/)
  await fill('color="fg"', 'bad')
  assert.equal(get('adjusted'), null)
  assert.ok(get('decision').disabled)
  await fill('y', '1200')
  assert.equal(get('ratio'), null)
  assert.match(host.textContent, /contrastBounds/)
  await act(async () => [...host.querySelectorAll('button')].find(b => b.textContent === 'contrastReset').click())
  assert.equal(get('x').value, '')
  assert.equal(get('uncertain'), null)
  assert.equal(host.querySelector('[role="alert"]'), null)
  prototype.getContext = () => null
  await fill('x', '10')
  await fill('y', '10')
  assert.match(host.textContent, /contrastError/)
})
