const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { setup, load } = require('./helpers/workspace-renderer.cjs')
setup()

test('attaching and detaching a live tile updates its accessible header', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8')
  const page = new window.DOMParser().parseFromString(html, 'text/html')
  document.body.replaceChildren(...page.body.children)
  const events = new Map()
  load('src/share/preload/preload.ts', {
    './main': { on: (event, fn) => events.set(event, fn) },
    'custom-electron-titlebar': {}, 'common/theme': {}, electron: {},
    '@scrcpy-plus/utilities/$': {}, '@scrcpy-plus/utilities/isMac': false, '@scrcpy-plus/utilities/getUrlParam': () => '',
  })
  const heading = document.querySelector('h1')
  const root = document.documentElement
  assert.equal(heading.hidden, true)
  for (const [name, detail, inset] of [['nova 15', 'PSN-AL00 · HarmonyOS', 28], ['手机 · 工作', 'iOS', 0], ['Android', '', 0]]) {
    events.get('mergedMirrorLabel')({ name, detail }, inset, 44, 2, 3, 5)
    assert.equal(heading.hidden, false)
    assert.equal(heading.tabIndex, 0)
    assert.equal(heading.dataset.position, '2')
    assert.equal(heading.dataset.count, '3')
    assert.equal(heading.dataset.revision, '5')
    assert.deepEqual(Array.from(heading.children, node => node.textContent), [name, detail].filter(Boolean))
    assert.equal(heading.title, [name, detail].filter(Boolean).join(' · '))
    events.get('mergedMirrorLabel')({ name, detail }, inset, 44, 2, 3, 6, 'grid', 'thumbnail', false)
    assert.equal(heading.tabIndex, -1)
    assert.equal(document.querySelector('#app').inert, true)
    assert.equal(heading.dataset.live, 'false')
    assert.equal(root.style.getPropertyValue('--mirror-tool-inset'), inset + 'px')
    events.get('mergedMirrorLabel')(null)
    assert.equal(document.querySelector('#app').inert, false)
    assert.equal(heading.dataset.role, undefined)
    assert.equal(heading.hidden, true)
    assert.equal(heading.tabIndex, -1)
    assert.equal(heading.hasAttribute('data-position'), false)
    assert.equal(root.hasAttribute('data-mirror-label'), false)
    assert.equal(root.style.getPropertyValue('--mirror-tool-inset'), '')
  }
})

test('header cancels stale or interrupted drags and handles only its own reorder keys', async () => {
  document.body.innerHTML = '<h1 id="merged-mirror-label" tabindex="0" data-position="1" data-count="2" data-revision="8"></h1>'
  const label = document.querySelector('h1')
  const requests = []
  const main = { mergedPane: async r => requests.push({ ...r }) }
  let pointer
  label.hasPointerCapture = id => pointer === id
  label.setPointerCapture = id => { pointer = id }
  label.releasePointerCapture = () => { pointer = undefined }
  load('src/renderer/lib/mergedPanes.ts', {
    'common/util': { t: (_key, { position, count } = {}) => position + '/' + count },
  }, { main, MutationObserver: window.MutationObserver }).installMergedPanes()
  function fire(type, values) {
    const event = Object.assign(new window.Event(type, { bubbles: true, cancelable: true }),
      { isPrimary: true, button: 0, pointerId: 12, clientX: 400, clientY: 15, ...values })
    label.dispatchEvent(event)
    return event.defaultPrevented
  }
  assert.match(label.getAttribute('aria-label'), /1\/2/)
  for (const reason of ['blur', 'pointercancel', 'lostpointercapture', 'Escape', 'rotate']) {
    fire('pointerdown')
    assert.equal(document.activeElement, label)
    assert.equal(pointer, 12)
    if (reason === 'blur') window.dispatchEvent(new window.Event('blur'))
    else if (reason === 'Escape') assert.ok(fire('keydown', { key: 'Escape' }))
    else if (reason === 'rotate') {
      label.dataset.revision = '9'
      await Promise.resolve()
    } else fire(reason)
    fire('pointerup')
    assert.equal(pointer, undefined)
  }
  fire('pointerdown', { button: 2 })
  fire('pointerup')
  assert.equal(fire('keydown', { key: 'ArrowLeft' }), false)
  assert.equal(fire('keydown', { key: 'ArrowLeft', ctrlKey: true, altKey: true }), false)
  assert.deepEqual(requests, [])
  assert.ok(fire('keydown', { key: 'ArrowLeft', altKey: true }))
  fire('pointerdown')
  fire('pointerup')
  assert.deepEqual(requests, [
    { action: 'move', revision: 9, delta: -1 },
    { action: 'drop', revision: 9, x: 400, y: 15 },
  ])
})
