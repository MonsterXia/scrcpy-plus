// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { webcrypto } = require('node:crypto')
const { setup, load } = require('./helpers/workspace-renderer.cjs')
setup()
const Menu = require('@scrcpy-plus/ui-menu')

test('menu insertion, submenus, disabled items, focus and dismissal survive repeated shows', () => {
  const trigger = document.body.appendChild(document.createElement('button'))
  trigger.focus()
  let clicks = 0
  const menu = Menu.build([{ label: 'Blocked', enabled: false }, { label: 'Tools', submenu: [
    { label: 'Run', click: () => clicks++ },
  ] }])
  menu.insert(0, { type: 'checkbox', label: 'Choice', checked: true })
  menu.setOption('theme', 'dark')
  for (let i = 1; i <= 2; i++) {
    menu.show(10, 12)
    const buttons = menu.container.querySelectorAll('button')
    assert.equal(buttons[0].getAttribute('aria-checked'), 'true')
    assert.ok(buttons[1].disabled)
    buttons[2].click()
    document.querySelector('[role="menu"]:last-child button').click()
    assert.equal(clicks, i)
    assert.equal(document.querySelector('[role="menu"]'), null)
    assert.equal(document.activeElement, trigger)
  }
  const unopened = new Menu()
  menu.show(0, 0, unopened)
  unopened.destroy()
  document.querySelector('.ui-menu-glass-pane').click()
  assert.equal(menu.container.isConnected, false)
  menu.destroy()
  trigger.remove()
})

test('Electron bridge serializes nested and reusable templates at show time and ignores obsolete callbacks', () => {
  const calls = []
  let select
  const main = { on(_, fn) { select = fn }, showContextMenu(...args) { calls.push(args) } }
  load('src/share/renderer/lib/contextMenu.ts', { '@scrcpy-plus/ui-menu': Menu }, { main, crypto: webcrypto })
  try {
    const seen = []
    const template = [{ label: 'Tools', type: 'submenu', submenu: [{ label: 'Run', click: () => seen.push('nested') }] }]
    const first = Menu.build(template)
    first.show(4.25, 10)
    const oldKey = calls[0][2][0].submenu[0].click
    const other = Menu.build([{ label: 'Second', click: () => seen.push('other') }])
    select(oldKey)
    other.show(2, 3)
    const otherKey = calls[1][2][0].click
    first.show(8, 9)
    select(otherKey)
    const [x, y, items] = calls[2]
    assert.deepEqual([x, y], [8, 9])
    const key = items[0].submenu[0].click
    assert.equal(typeof key, 'string')
    assert.notEqual(key, oldKey)
    select(key)
    select(key)
    assert.deepEqual(seen, ['nested', 'nested'])
    assert.equal(typeof template[0].submenu[0].click, 'function')
  } finally {
    Menu.present = undefined
  }
})
