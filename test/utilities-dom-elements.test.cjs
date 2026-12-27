// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { after, test } = require('node:test')
const { JSDOM } = require('jsdom')

const dom = new JSDOM('<!doctype html><body></body>')
global.window = dom.window
global.document = window.document
global.getComputedStyle = window.getComputedStyle.bind(window)
after(() => dom.window.close())

const $ = require('@scrcpy-plus/utilities/$')
const safeEls = require('@scrcpy-plus/utilities/$safeEls')
const offset = require('@scrcpy-plus/utilities/$offset')
const insert = require('@scrcpy-plus/utilities/$insert')
const property = require('@scrcpy-plus/utilities/$property')
const remove = require('@scrcpy-plus/utilities/$remove')
const show = require('@scrcpy-plus/utilities/$show')

test('normalizes selections and live lists, preserving array identity', () => {
  document.body.innerHTML = '<i></i><i></i>'
  const list = document.body.getElementsByTagName('i')
  const nodes = Array.from(list)
  assert.equal(safeEls(nodes), nodes)
  for (const input of ['i', new String('i'), list, $('i'), document.querySelectorAll('i')]) {
    assert.deepEqual(safeEls(input), nodes)
  }
  assert.deepEqual(safeEls(nodes[0]), [nodes[0]])
  assert.deepEqual(safeEls(''), [])
  assert.throws(() => safeEls('['), { name: 'SyntaxError' })
  remove(list)
  assert.equal(list.length, 0)
  remove(nodes)
})

test('measures the first titlebar in page coordinates and rounds only the dimensions', () => {
  document.body.innerHTML = '<header class="cet-titlebar"></header>'
  document.body.firstChild.getBoundingClientRect = () => ({ left: 1.5, top: 3.75, width: 60.25, height: 23.5 })
  window.pageXOffset = 4
  window.pageYOffset = 8
  assert.deepEqual($('.cet-titlebar').offset(), { left: 5.5, top: 11.75, width: 60, height: 24 })
  assert.throws(() => offset([]), TypeError)
})

test('inserts markup at each target and moves a node to the last target', () => {
  for (const [method, expected] of [
    ['before', '<b></b><i></i><b></b><u></u><i></i>'],
    ['after', '<i></i><b></b><i></i><u></u><b></b>'],
    ['append', '<i><b></b></i><i><b></b><u></u></i>'],
    ['prepend', '<i><b></b></i><i><u></u><b></b></i>'],
  ]) {
    document.body.innerHTML = '<i></i><i></i>'
    insert[method]('i', '<b></b>')
    const node = document.createElement('u')
    insert[method]($('i'), node)
    assert.equal(document.body.innerHTML, expected)
    assert.equal(document.querySelector('u'), node)
  }
  const orphan = document.createElement('i')
  insert.after(orphan, document.createElement('u'))
  assert.equal(orphan.parentNode, null)
})

test('reads the first property and broadcasts setters including empty strings', () => {
  document.body.innerHTML = '<input value="one"><input value="two"><p></p>'
  assert.equal(property.val('input'), 'one')
  assert.equal(property.val('p'), undefined)
  assert.equal(property.val('input', ''), undefined)
  assert.deepEqual(Array.from(document.querySelectorAll('input'), el => el.value), ['', ''])
  assert.equal(property.html([]), '')
  assert.equal(property.text([], 'unused'), undefined)
  property.html('p', '<b>text</b>')
  assert.equal(property.text('p'), 'text')
  property.text('p', '<b>')
  assert.equal(property.html('p'), '&lt;b&gt;')
})

test('shows hidden elements with the tag default while retaining visible inline styles', () => {
  document.body.innerHTML = '<style>article { display:none }</style><article></article><article style="display:flex"></article>'
  const [hidden, visible] = document.querySelectorAll('article')
  show('article')
  assert.equal(hidden.style.display, 'block')
  assert.equal(visible.style.display, 'flex')
  assert.equal(document.documentElement.querySelectorAll('article').length, 2)
})


test('cleans up the display probe when a custom element reparents itself', () => {
  document.body.innerHTML = '<main></main>'
  window.customElements.define('moving-probe', class extends window.HTMLElement {
    connectedCallback() {
      if (this.parentNode === document.documentElement) document.querySelector('main').appendChild(this)
    }
  })
  const element = document.body.appendChild(document.createElement('moving-probe'))
  element.style.display = 'none'
  show(element)
  assert.equal(document.querySelector('main').childElementCount, 0)
  assert.equal(document.querySelectorAll('moving-probe').length, 1)
})

test('property setters skip read-only elements and propagate errors from custom setters', () => {
  document.body.innerHTML = '<output></output><input>'
  const output = document.querySelector('output')
  const input = document.querySelector('input')
  Object.defineProperty(output, 'value', { configurable: true, get: () => 'read-only' })
  property.val('output,input', 'next')
  assert.equal(output.value, 'read-only')
  assert.equal(input.value, 'next')
  const failure = new TypeError('custom setter failed')
  Object.defineProperty(output, 'value', { set() { throw failure } })
  assert.throws(() => property.val('output,input', 'later'), error => error === failure)
  assert.equal(input.value, 'next')
})
