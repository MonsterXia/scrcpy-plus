// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { test } = require('node:test')
const { EventEmitter } = require('node:events')
const { load, setup } = require('./helpers/workspace-renderer.cjs')
setup()

function listen(t) {
  const input = document.createElement('textarea')
  const canvas = document.createElement('canvas')
  const restore = Object.getOwnPropertyDescriptor(document, 'hasFocus')
  Object.defineProperty(document, 'hidden', { configurable: true, value: false })
  Object.defineProperty(document, 'hasFocus', { configurable: true, value: () => true })
  document.body.append(input, canvas)
  input.focus()
  const bus = new EventEmitter()
  const view = {
    addEventListener: (type, fn) => bus.on(type, fn),
    removeEventListener: (type, fn) => bus.off(type, fn),
    setInterval: fn => { view.tick = fn },
    clearInterval: () => { delete view.tick },
  }
  const { listenMappedKeys } = load('src/renderer/screencast/lib/mappedKeyInput.ts', {}, { window: view })
  const calls = [], notices = [], stopped = []
  const send = async value => {
    calls.push(value)
    return { status: value.action === 'down' ? 'pressed' : 'released' }
  }
  const state = { current: true, pointing: false }
  const close = listenMappedKeys(input, canvas, 'grant', [{ code: 'KeyA' }, { code: 'KeyB' }],
    send, () => state.current, () => state.pointing, notice => notices.push(notice), reason => { stopped.push(reason); close() })
  t.after(() => {
    close()
    delete document.hidden
    input.remove()
    canvas.remove()
    if (restore) Object.defineProperty(document, 'hasFocus', restore)
    else delete document.hasFocus
  })
  const key = (overrides = {}, type = 'keydown') => {
    let consumed = false
    bus.emit(type, {
      target: input, code: 'KeyA', key: 'a', isTrusted: true, ...overrides,
      preventDefault() { consumed = true }, stopImmediatePropagation() {},
    })
    return consumed
  }
  return { bus, view, input, canvas, calls, notices, stopped, key, state }
}

test('desktop editors, shortcuts, dead keys, IME candidates and synthetic keys retain their own handlers', t => {
  const f = listen(t)
  for (const override of [{ isTrusted: false }, { target: document.createElement('input') }, { code: 'KeyZ' },
    { shiftKey: true }, { metaKey: true }, { altKey: true }, { ctrlKey: true }, { key: 'Dead' },
    { key: 'Process' }, { keyCode: 229 }, { isComposing: true }]) assert.equal(f.key(override), false)
  f.input.dispatchEvent(new window.Event('compositionstart'))
  assert.equal(f.key(), false)
  f.input.dispatchEvent(new window.Event('compositionend'))
  assert.deepEqual(f.calls, [])
  assert.equal(f.key(), true)
  f.input.dispatchEvent(new window.Event('compositionstart'))
  assert.deepEqual(f.stopped, ['stopped'])
  assert.equal(f.bus.listenerCount('keyup'), 0)
  assert.equal(f.key(), false)
})

test('one contact suppresses key repeat, mouse and wheel until the original keyup', async t => {
  const f = listen(t)
  f.state.pointing = true
  assert.equal(f.key(), true)
  f.state.pointing = false
  assert.deepEqual(f.calls, [])
  assert.equal(f.key(), true)
  assert.equal(f.key({ repeat: true }), true)
  assert.equal(f.key({ code: 'KeyB' }), true)
  assert.equal(f.key({ code: 'KeyB' }, 'keyup'), false)
  assert.equal(f.key({ target: f.canvas }, 'pointerdown'), true)
  assert.equal(f.key({ target: f.canvas }, 'wheel'), true)
  assert.equal(f.key({ ctrlKey: true }, 'keyup'), true)
  assert.equal(f.key({ code: 'Enter', key: 'Enter' }), true)
  assert.equal(f.key({ code: 'KeyC', key: 'c' }), true)
  assert.equal(f.key({ code: 'Tab', key: 'Tab', shiftKey: true }), false)
  assert.equal(f.key(), true)
  assert.equal(f.key({}, 'keyup'), true)
  assert.equal(f.notices.filter(n => n === 'busy').length, 7)
  assert.deepEqual(f.calls.map(c => [c.action, c.code, c.id]), [['down', 'KeyA', 'grant'], ['up', 'KeyA', 'grant']])
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(f.key({ target: f.canvas }, 'pointerdown'), false)
  f.state.current = false
  f.view.tick()
  assert.deepEqual(f.stopped, ['changed'])
  assert.equal(f.key(), false)
})

test('after cancellation or a pane switch, only ordinary keys started on this input repeat', t => {
  const input = document.createElement('textarea')
  input.dataset.mappingInput = ''
  document.body.append(input)
  input.focus()
  const bus = new EventEmitter()
  const view = {
    addEventListener: (type, fn, capture) => bus.on(type + !!capture, fn),
    removeEventListener: (type, fn, capture) => bus.off(type + !!capture, fn),
  }
  const { guardMirrorRepeats } = load('src/renderer/screencast/lib/mappedKeyInput.ts', {}, { window: view })
  const close = guardMirrorRepeats()
  t.after(() => { close(); input.remove() })
  const key = (repeat, mapped = false, code = 'KeyA') => {
    let consumed = false
    const event = { target: input, code, repeat, isTrusted: true, preventDefault() { consumed = true }, stopImmediatePropagation() {} }
    bus.emit('keydowntrue', event)
    // Only normal events ever reach the bubble-phase listener.
    if (!consumed && !mapped) bus.emit('keydownfalse', event)
    return consumed
  }
  assert.equal(key(false, true), false)
  assert.equal(key(true), true)
  assert.equal(key(true, false, 'KeyB'), true)
  assert.equal(key(false), false)
  assert.equal(key(true), false)
  bus.emit('keyuptrue', { code: 'KeyA' })
  assert.equal(key(true), true)
  assert.equal(key(false), false)
  bus.emit('focusouttrue')
  assert.equal(key(true), true)
  assert.equal(key(false), false)
  assert.equal(key(false, true), false)
  assert.equal(key(true), true)
  assert.equal(key(true, false, 'Tab'), false)
})

test('leaving the mirror input relinquishes the grant even if focus immediately returns', t => {
  const f = listen(t)
  f.key()
  f.input.blur()
  f.input.focus()
  assert.equal(f.key(), false)
  assert.equal(f.key({}, 'keyup'), false)
  assert.deepEqual(f.stopped, ['stopped'])
  assert.equal(f.calls.length, 1)
})
