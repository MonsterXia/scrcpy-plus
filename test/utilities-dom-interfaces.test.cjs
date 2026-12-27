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
const Select = require('@scrcpy-plus/utilities/Select')
const event = require('@scrcpy-plus/utilities/$event')
const viewportScale = require('@scrcpy-plus/utilities/viewportScale')

test('Select and $ share chain methods, multi-element setters and first-element getters', () => {
  document.body.innerHTML = '<section><i></i><i></i></section>'
  const items = new Select('section').find('i')
  assert.ok(items instanceof Select)
  assert.equal(items.attr({ title: 'icons' }).data('priority', '2').text('x'), items)
  assert.deepEqual(Array.from(document.querySelectorAll('i'), node => [node.title, node.dataset.priority, node.textContent]),
    [['icons', '2', 'x'], ['icons', '2', 'x']])
  assert.equal(items.first().get(0), items.get(0))
  assert.equal(items.last().get(0), items.get(1))
  assert.equal(items.eq(-1).length, 0)
  assert.equal(items.parent().get(0), document.querySelector('section'))
  assert.equal(items.rmAttr(['title', 'data-priority']), items)
  assert.equal(items.attr('title'), null)
  assert.throws(() => $('.missing').parent(), TypeError)
})

test('class methods preserve group matching, duplicate tokens and SVG className semantics', () => {
  document.body.innerHTML = '<i class="a"></i><i></i><svg></svg>'
  const items = $('i')
  items.addClass(['b', 'b'])
  assert.deepEqual(Array.from(document.querySelectorAll('i'), el => el.className), ['a b b', 'b b'])
  assert.equal(items.hasClass('a'), true)
  items.toggleClass('a')
  assert.equal(items.first().hasClass('a'), false)
  assert.equal(items.last().hasClass('a'), true)
  $('svg, i').addClass('shared')
  assert.equal(document.querySelector('svg').getAttribute('class'), null)
  assert.ok(items.first().hasClass('shared'))
})

test('styles broadcast numeric lengths and unitless values, with computed fallback', () => {
  document.body.innerHTML = '<style>i { display: block }</style><i></i><i></i>'
  const items = $('i')
  assert.equal(items.css('display'), 'block')
  // jsdom's CSS parser skips the first declaration after a leading semicolon.
  assert.equal(items.css({ color: 'red', width: 12, opacity: 0.5, zIndex: 2 }), items)
  for (const el of document.querySelectorAll('i')) {
    assert.equal(el.style.width, '12px')
    assert.equal(el.style.opacity, '0.5')
    assert.equal(el.style.zIndex, '2')
  }
})

test('toolbar listener replacement and delegated removal preserve callback identity and order', () => {
  document.body.innerHTML = '<button><span></span></button>'
  const button = document.querySelector('button')
  const child = button.firstChild
  const calls = []
  function direct(e) { calls.push(['direct', this, e.curTarget]) }
  function delegated(e) { calls.push(['child', this, e.curTarget]) }
  const buttonSelection = $(button)
  assert.equal(buttonSelection.on('click', direct), buttonSelection)
  event.on(button, 'click', 'span', delegated)
  child.click()
  assert.deepEqual(calls, [['child', child, child], ['direct', button, button]])
  assert.equal(buttonSelection.off('click', direct), buttonSelection)
  event.off(button, 'click', 'span', delegated)
  child.click()
  assert.equal(calls.length, 2)
})

test('ready flushes waiting callbacks in order and schedules later and nested registrations', async () => {
  Object.defineProperty(document, 'readyState', { configurable: true, value: 'loading' })
  delete require.cache[require.resolve('@scrcpy-plus/utilities/ready')]
  const ready = require('@scrcpy-plus/utilities/ready')
  const calls = []
  ready(() => { calls.push('first'); ready(() => calls.push('nested')) })
  ready(() => calls.push('second'))
  document.dispatchEvent(new window.Event('DOMContentLoaded'))
  document.dispatchEvent(new window.Event('DOMContentLoaded'))
  assert.deepEqual(calls, ['first', 'second'])
  await new Promise(resolve => ready(resolve))
  assert.deepEqual(calls, ['first', 'second', 'nested'])
  delete document.readyState
})

test('viewport scale reads current metadata and preserves bounds, separators and duplicates', () => {
  const meta = document.head.appendChild(document.createElement('meta'))
  meta.name = 'viewport'
  for (const [content, expected] of [
    ['', 1], ['initial-scale=8', 5], ['initial-scale=0.1', 0.25],
    ['maximum-scale=4, initial-scale=3', 3], ['minimum-scale=2,maximum-scale=1', 2],
    ['initial-scale=2,initial-scale=3', 3], ['initial-scale=2;minimum-scale=1', 1],
    ['initial-scale = 4', 1], ['initial-scale=2=ignored', 2],
  ]) {
    meta.content = content
    assert.equal(viewportScale(), expected, content)
  }
  meta.remove()
  assert.equal(viewportScale(), 1)
})

test('CommonJS style setters continue past getter-only styles', () => {
  document.body.innerHTML = '<i style="display:none"></i><i style="display:none"></i>'
  const [first, second] = document.querySelectorAll('i')
  Object.defineProperty(first.style, 'cssText', { get: () => '' })
  Object.defineProperty(first.style, 'display', { get: () => 'none' })
  $('i').css({ color: 'red', width: 12 }).show()
  assert.equal(second.style.width, '12px')
  assert.notEqual(second.style.display, 'none')
})
