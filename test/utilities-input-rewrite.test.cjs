// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const path = require('node:path')
const { after, test } = require('node:test')
const { JSDOM } = require('jsdom')

// Do not resolve `utilities` through node_modules: isolated worktrees can inherit
// the main checkout's dependency links. Fallback can point to a separate build.
const packageDir = path.resolve(process.env.UTILITIES_TEST_PACKAGE || path.join(__dirname, '../vendor/packages/utilities'))
const load = name => require(path.join(packageDir, `${name}.js`))
const dom = new JSDOM('<!doctype html><body></body>')
const { document, KeyboardEvent, MouseEvent } = dom.window
const originalDocument = global.document
global.document = document
after(() => {
  dom.window.close()
  if (originalDocument === undefined) delete global.document
  else global.document = originalDocument
})
const hotkey = load('hotkey')
const keyCode = load('keyCode')
const Select = load('Select')
const delegate = load('delegate')

function keyboard(target, keyCode, options = {}) {
  const event = new KeyboardEvent('keydown', { bubbles: true, keyCode, ...options })
  target.dispatchEvent(event)
  return event
}

function click(target) {
  const event = new MouseEvent('click', { bubbles: true, cancelable: true })
  assert.equal(target.dispatchEvent(event), !event.defaultPrevented)
  return event
}

function tree() {
  document.body.innerHTML = '<main><section class="match"><button class="match"><span>x</span></button></section></main><aside></aside>'
  return ['main', 'section', 'button', 'span', 'aside'].map(tag => document.querySelector(tag))
}

test('Utilities indexes expose keyCode in both environments and the DOM modules only in browser', () => {
  for (const [module, inNode] of [['keyCode', true], ['hotkey', false], ['Select', false], ['delegate', false]]) {
    for (const [entry, enabled] of [['node', inNode], ['browser', true]]) {
      const runtime = readFileSync(path.join(packageDir, `${entry}.js`), 'utf8')
      const types = readFileSync(path.join(packageDir, `${entry}.d.ts`), 'utf8')
      assert.equal(runtime.includes(`exports.${module} = require('./${module}');`), enabled)
      assert.equal(types.includes(`export import ${module} = require('./${module}');`), enabled)
    }
  }
})

test('keyCode maps legacy punctuation, modifiers, function keys and numeric ranges in both directions', () => {
  for (const [name, code] of [
    ['shift', 16], ['ctrl', 17], ['alt', 18], ['esc', 27], ['windows menu', 93],
    ['a', 65], ['z', 90], ['0', 48], ['9', 57], ['numpad 0', 96], ['numpad 9', 105],
    ['numpad +', 107], ['numpad /', 111], ['f1', 112], ['f12', 123], [',', 188], ['\\', 220],
  ]) {
    assert.equal(keyCode(name), code)
    assert.equal(keyCode(code), name)
  }
  assert.equal(keyCode(new String('enter')), 13)
  assert.equal(keyCode('65'), undefined)
  assert.equal(keyCode('A'), undefined)
  assert.equal(keyCode('escape'), undefined)
  assert.equal(keyCode(108), undefined)
})

test('hotkey uses numeric event codes and normalizes modifier order, whitespace and duplicates', () => {
  const [, , button] = tree()
  const seen = []
  function listener(event) { seen.push([event, this]) }
  hotkey.on(' shift + a + ctrl + a, shift ', listener)
  try {
    keyboard(button, 65, { shiftKey: true })
    keyboard(button, 90, { ctrlKey: true, shiftKey: true, key: 'a' })
    const a = keyboard(button, 65, { ctrlKey: true, shiftKey: true, altKey: true, metaKey: true, key: 'z' })
    const shift = keyboard(button, 16, { shiftKey: true })
    assert.deepEqual(seen.map(([event]) => event), [a, shift])
    assert.notEqual(seen[0][1], document)
    assert.equal(typeof seen[0][1].emit, 'function')
    assert.equal(seen[0][1], seen[1][1])
    hotkey.off('a+shift+ctrl', listener)
    keyboard(button, 65, { ctrlKey: true, shiftKey: true })
    keyboard(button, 16, { shiftKey: true })
    assert.equal(seen.length, 3)
  } finally {
    hotkey.off('ctrl+shift+a, shift', listener)
  }
})

test('hotkey delivers element subscriptions before document listeners and keeps removals scoped', () => {
  const [element, , button, , outside] = tree()
  const seen = []
  function local(event) { 'use strict'; seen.push(['element', event.target, this]) }
  function global(event) { seen.push(['document', event.target]) }
  hotkey.on('b', { element }, local)
  hotkey.on('b', {}, global)
  try {
    keyboard(button, 66)
    keyboard(outside, 66)
    assert.deepEqual(seen, [['element', button, undefined], ['document', button], ['document', outside]])
    hotkey.off(' b ', { element }, local)
    keyboard(button, 66)
    assert.deepEqual(seen.slice(3), [['document', button]])
  } finally {
    hotkey.off('b', { element }, local)
    hotkey.off('b', {}, global)
  }
})

test('hotkey document dispatch snapshots callbacks and off removes one registration', () => {
  const [, , button] = tree()
  const seen = []
  function first() { seen.push('first'); hotkey.off('c', second) }
  function second() { seen.push('second') }
  hotkey.on('c', first)
  hotkey.on('c, c', second)
  try {
    keyboard(button, 67)
    keyboard(button, 67)
    keyboard(button, 67)
    assert.deepEqual(seen, ['first', 'second', 'second', 'first', 'second', 'first'])
  } finally {
    hotkey.off('c', first)
    hotkey.off('c, c', second)
  }
})

test('hotkey retains the legacy partial removal behavior for multiple element listeners', () => {
  const [element, , button] = tree()
  const seen = []
  function first() { seen.push('first') }
  function second() { seen.push('second') }
  hotkey.on('d', { element }, first)
  hotkey.on('d', { element }, second)
  const [{ listener: orphan }] = element._hotkeyListeners.d
  // The old loop uses its original length after splicing. It throws before
  // detaching the first native listener, but the registration lookup is changed.
  assert.throws(() => hotkey.off('d', { element }, first), TypeError)
  assert.deepEqual(element._hotkeyListeners.d.map(entry => entry.origin), [second])
  keyboard(button, 68)
  hotkey.off('d', { element }, second)
  keyboard(button, 68)
  assert.deepEqual(seen, ['first', 'second', 'first'])
  element.removeEventListener('keydown', orphan)
})

test('Select chains descendant queries in per-root order, including overlap, on the shared Select prototype', () => {
  const [main, section, button, span] = tree()
  const roots = new Select('main, section')
  const result = roots.find('.match, span')
  const visits = []
  assert.ok(roots instanceof Select)
  assert.ok(result instanceof Select)
  assert.equal(roots.length, 2)
  assert.equal(result.length, 5)
  assert.equal(result.each(function (index, element) {
    assert.equal(this, element)
    assert.equal(result[index], element)
    visits.push([index, element])
  }), result)
  assert.deepEqual(visits, [[0, section], [1, button], [2, span], [3, button], [4, span]])
  assert.equal(new Select(document).find('main')[0], main)
  assert.equal(new Select(new String('main'))[0], main)
  assert.equal(new Select(main).find('main').length, 0)
  assert.equal(new Select().find('[').length, 0) // no root gets queried
  assert.throws(() => new Select(main).find('['), { name: 'SyntaxError' })
  assert.equal(new Select('body').toString(), 'Select')
  assert.equal(typeof Select.extend, 'function')
})

test('Select.each visits the initial length even when the receiver grows', () => {
  const [main, section] = tree()
  const selection = new Select(main)
  const seen = []
  selection.each(function (index, element) {
    seen.push([index, element])
    selection[selection.length++] = section
  })
  assert.deepEqual(seen, [[0, main]])
  assert.equal(selection[1], section)
})

test('delegate visits text-target ancestors from inside out before direct handlers, with root-scoped selectors', () => {
  const [root, outer, inner, span] = tree()
  root.className = 'match'
  const seen = []
  let wrapped
  function listener(name) {
    return function (event) {
      if (!wrapped) wrapped = event
      assert.equal(event, wrapped)
      assert.equal(event.curTarget, this)
      seen.push([name, this])
    }
  }
  delegate.add(root, 'click', '', listener('direct'))
  delegate.add(root, 'click', '.match', listener('all'))
  delegate.add(root, 'click', ':scope > .match', listener('root child'))
  const text = span.firstChild
  const native = click(text)
  assert.deepEqual(seen, [['all', inner], ['all', outer], ['root child', outer], ['direct', root]])
  assert.ok(wrapped instanceof delegate.Event)
  assert.equal(wrapped.origEvent, native)
  assert.equal(native.target, text)
  assert.equal(wrapped.curTarget, root)
  assert.equal(wrapped.isPropagationStopped(), false)
})

test('delegate false return cancels native bubbling but not same-target handlers', () => {
  const [root, , inner, span] = tree()
  const seen = []
  let state
  delegate.add(root, 'click', '.match', function () { seen.push(this); return false })
  delegate.add(root, 'click', '.match', event => {
    state = [event.isDefaultPrevented(), event.isPropagationStopped(), event.isImmediatePropagationStopped()]
    seen.push('peer')
  })
  delegate.add(root, 'click', '', () => seen.push('direct'))
  root.addEventListener('click', () => seen.push('native peer'))
  const nativeParent = () => seen.push('native parent')
  document.body.addEventListener('click', nativeParent)
  try {
    assert.equal(click(span).defaultPrevented, true)
  } finally {
    document.body.removeEventListener('click', nativeParent)
  }
  assert.deepEqual(seen, [inner, 'peer', 'native peer'])
  assert.deepEqual(state, [true, true, false])
})

test('delegate immediate propagation also stops native listeners without preventing default', () => {
  const [root, , inner] = tree()
  const seen = []
  let wrapped
  delegate.add(root, 'click', '.match', event => { wrapped = event; event.stopImmediatePropagation() })
  delegate.add(root, 'click', '.match', () => seen.push('delegated peer'))
  root.addEventListener('click', () => seen.push('native peer'))
  assert.equal(click(inner).defaultPrevented, false)
  assert.equal(wrapped.isImmediatePropagationStopped(), true)
  assert.equal(wrapped.isPropagationStopped(), true)
  assert.deepEqual(seen, [])
})

test('delegate dispatch snapshots matches; exact removal and wildcard removal retain callback identity', () => {
  const [root, outer, inner] = tree()
  let seen = []
  function record() { seen.push(this) }
  function update() {
    delegate.remove(root, 'click', 'button', record)
    delegate.remove(root, 'click', 'button', update)
    delegate.add(root, 'click', 'section', record)
  }
  delegate.add(root, 'click', 'button', update)
  delegate.add(root, 'click', 'button', record)
  delegate.add(root, 'click', 'button', record)
  delegate.add(root, 'click', '', record)
  click(inner)
  assert.deepEqual(seen, [inner, inner, root])
  seen = []
  click(inner)
  assert.deepEqual(seen, [outer, root])
  seen = []
  delegate.remove(root, 'click', '', record)
  click(inner)
  assert.deepEqual(seen, [])
})

test('$ and $event use the worktree Select prototype and delegate implementation', () => {
  const [root, , button] = tree()
  const $ = load('$')
  const $event = load('$event')
  const selection = new Select(root).find('button')
  assert.equal(Object.getPrototypeOf(selection), Object.getPrototypeOf($(button)))
  assert.equal(selection.attr('title', 'from Select'), selection)
  assert.equal(button.title, 'from Select')
  const seen = []
  function listener(event) { seen.push([this, event.origEvent]) }
  $event.on(root, 'click', 'button', listener)
  assert.deepEqual(seen, [])
  const event = click(button)
  assert.deepEqual(seen, [[button, event]])
  $event.off(root, 'click', 'button', listener)
  click(button)
  assert.equal(seen.length, 1)
})
