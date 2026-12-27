// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { after, test } = require('node:test')
const fs = require('node:fs')
const vm = require('node:vm')
const { JSDOM } = require('jsdom')

const dom = new JSDOM('<!doctype html><body></body>')
const { window } = dom
Object.assign(global, { window, document: window.document, Node: window.Node, XPathResult: window.XPathResult })
after(() => dom.window.close())

const copy = require('@scrcpy-plus/utilities/copy')
const h = require('@scrcpy-plus/utilities/h')
const isHidden = require('@scrcpy-plus/utilities/isHidden')
const toEl = require('@scrcpy-plus/utilities/toEl')
const xpath = require('@scrcpy-plus/utilities/xpath')

test('copy selects the original UTF-16 text and removes its field after success or error', () => {
  const text = '测试📱'
  let calls = []
  const error = new Error('clipboard unavailable')
  document.execCommand = command => {
    const field = document.querySelector('textarea')
    calls.push([command, field.readOnly, field.value, field.selectionStart, field.selectionEnd])
    return true
  }
  copy(text, (...args) => calls.push(args))
  assert.deepEqual(calls, [['copy', true, text, 0, text.length], []])
  assert.equal(document.querySelector('textarea'), null)
  document.execCommand = () => false
  copy(text, denied => assert.match(String(denied), /write failed/))
  assert.equal(document.querySelector('textarea'), null)
  calls = []
  document.execCommand = () => { throw error }
  copy(text, err => calls.push(err))
  assert.deepEqual(calls, [error])
  assert.equal(document.querySelector('textarea'), null)
})

test('notification element construction keeps child identity, literal text and event callbacks', () => {
  let clicks = 0
  const child = document.createElement('i')
  const button = h('button#previous.red#active.blue', { title: 'Run', onclick: () => clicks++, disabled: true }, '<b>', child)
  assert.equal(button.outerHTML, '<button id="active" class="red blue" title="Run">&lt;b&gt;<i></i></button>')
  assert.equal(button.lastChild, child)
  button.click()
  assert.equal(clicks, 1)
  assert.equal(h('.only', 'text').tagName, 'DIV')
  assert.equal(h('section', child).firstChild, child)
})

test('markup conversion returns the first node including whitespace and handles unavailable ranges', () => {
  function check(convert) {
    assert.equal(convert(''), undefined)
    assert.equal(convert('  <b>v</b>').nodeType, Node.TEXT_NODE)
    assert.equal(convert('<!--comment--><b>v</b>').nodeType, Node.COMMENT_NODE)
    assert.equal(convert('<i>first</i><i>second</i>').textContent, 'first')
  }
  check(toEl)
  const fallbackDocument = document.implementation.createHTMLDocument('')
  fallbackDocument.createRange = undefined
  const mod = { exports: {} }
  vm.runInNewContext(fs.readFileSync(require.resolve('@scrcpy-plus/utilities/toEl'), 'utf8'), { module: mod, exports: mod.exports, document: fallbackDocument })
  check(mod.exports)
})

test('layout tree XPath preserves sibling indices, ID anchors and non-element steps', () => {
  const layout = new window.DOMParser().parseFromString('<Layout><item/><item id="last"><view/>text<!--note--></item></Layout>', 'application/xml')
  const item = layout.getElementById('last')
  assert.equal(xpath(item), '/Layout/item[2]')
  assert.equal(xpath(item.firstChild, true), '//*[@id="last"]/view')
  assert.equal(xpath(item.childNodes[1]), '/Layout/item[2]/text()')
  assert.equal(xpath(item.lastChild), '/Layout/item[2]/comment()')
  assert.equal(xpath(item.getAttributeNode('id')), '/@id')
  assert.equal(xpath(layout), '/')
  assert.deepEqual(xpath('/html/body'), [document.body])
  assert.throws(() => xpath('['))
})

test('optimized XPath uniquely selects nodes with quoted or duplicate IDs', () => {
  const xml = new window.DOMParser().parseFromString(
    '<Layout><item id="a&amp;quot;b"/><item id="a&quot;b"/><item id="a&quot;b&apos;c"/><item id="dup"/><item id="dup"/></Layout>',
    'application/xml',
  )
  for (const item of xml.documentElement.children) {
    const expression = xpath(item, true)
    const matches = xml.evaluate(expression, xml, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null)
    assert.equal(matches.snapshotLength, 1, expression)
    assert.equal(matches.snapshotItem(0), item)
  }
})

test('pointer names choose presence at import time and retain the same removal event', () => {
  const source = fs.readFileSync(require.resolve('@scrcpy-plus/utilities/pointerEvent'), 'utf8')
  for (const [root, expected] of [[{}, ['mousedown', 'mousemove', 'mouseup']], [{ ontouchstart: null }, ['touchstart', 'touchmove', 'touchend']], [{ PointerEvent: undefined, ontouchstart: null }, ['pointerdown', 'pointermove', 'pointerup']]]) {
    const mod = { exports: {} }
    vm.runInNewContext(source, { module: mod, exports: mod.exports, require: () => root })
    root.PointerEvent = function () {}
    assert.deepEqual(['down', 'move', 'up'].map(mod.exports), expected)
  }
})

test('terminal visibility distinguishes position, ancestor opacity and viewport precedence', () => {
  document.body.innerHTML = '<section style="overflow:hidden;opacity:0"><main style="position:fixed"></main></section>'
  const terminal = document.querySelector('main')
  const section = terminal.parentElement
  terminal.getBoundingClientRect = () => ({ left: 0, top: 0, right: 20, bottom: 20, height: 20, width: 20 })
  section.getBoundingClientRect = () => ({ left: 30, top: 30, right: 50, bottom: 50 })
  assert.equal(isHidden(terminal), false)
  assert.equal(isHidden(terminal, { opacity: true }), true)
  assert.equal(isHidden(terminal, { overflow: true }), true)
  assert.equal(isHidden(terminal, { overflow: true, viewport: true }), false)
  section.style.display = 'none'
  assert.equal(isHidden(terminal), true)
})

test('screenshot downloads keep Blob identity, MIME, filename and ephemeral anchor lifetime', t => {
  const createUrl = require('@scrcpy-plus/utilities/createUrl')
  const download = require('@scrcpy-plus/utilities/download')
  const seen = []
  t.mock.method(URL, 'createObjectURL', blob => { seen.push(blob); return 'blob:test-screenshot' })
  const options = {}
  createUrl(['a', 'b'], options)
  assert.equal(options.type, 'text/plain')
  assert.equal(seen[0].size, 2)
  assert.equal(seen[0].type, 'text/plain')
  const file = new window.File(['x'], 'same.txt')
  createUrl(file)
  assert.equal(seen[1], file)
  const image = new window.Blob(['png data'], { type: 'image/png' })
  let clicked
  let bubbled = false
  document.body.addEventListener('click', () => { bubbled = true }, { once: true })
  t.mock.method(window.HTMLAnchorElement.prototype, 'click', function () {
    clicked = [this.parentNode === document.body, this.download, this.getAttribute('href')]
    this.dispatchEvent(new window.Event('click', { bubbles: true }))
  })
  download(image, '截图.png', 'image/png')
  assert.equal(seen[2], image)
  assert.deepEqual(clicked, [true, '截图.png', 'blob:test-screenshot'])
  assert.equal(bubbled, false)
  assert.equal(document.querySelector('[download]'), null)
})

test('downloads release only their own Blob URLs after click dispatch completes', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const download = require('@scrcpy-plus/utilities/download')
  const seen = [], released = []
  t.mock.method(URL, 'createObjectURL', () => {
    const url = `blob:fixture-download-${seen.length}`
    seen.push(url)
    return url
  })
  t.mock.method(URL, 'revokeObjectURL', url => released.push(url))
  t.mock.method(window.HTMLAnchorElement.prototype, 'click', function () {
    assert.ok(!released.includes(this.getAttribute('href')))
  })
  for (let i = 0; i < 3; i++) download('fixture', `${i}.txt`)
  assert.deepEqual(released, [])
  t.mock.timers.runAll()
  assert.deepEqual(released, seen)
})

test('loadImg installs both handlers before assigning src and forwards the image or error', () => {
  const source = fs.readFileSync(require.resolve('@scrcpy-plus/utilities/loadImg'), 'utf8')
  class TestImage {
    set src(value) {
      assert.equal(typeof this.onload, 'function')
      assert.equal(typeof this.onerror, 'function')
      if (value === 'ok') this.onload()
      else this.onerror(failure)
    }
  }
  const failure = new Error('invalid image')
  const mod = { exports: {} }
  vm.runInNewContext(source, { module: mod, exports: mod.exports, Image: TestImage })
  let received
  mod.exports('ok', (...args) => { received = args })
  assert.equal(received[0], null)
  assert.ok(received[1] instanceof TestImage)
  mod.exports('fail', (...args) => { received = args })
  assert.deepEqual(received, [failure])
  mod.exports('fail')
})
