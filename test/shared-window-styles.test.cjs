// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { test } = require('node:test')
const postcss = require('postcss')
const sass = require('sass')
const { appearance, logcat, metrics } = require('../src/common/theme.json')

const rules = new Map()
for (const name of ['main', 'luna']) {
  const { css } = sass.compile('src/share/renderer/' + name + '.scss')
  postcss.parse(css).walkRules(rule => {
    for (const selector of rule.selectors) {
      const values = rules.get(selector) ?? {}
      rule.walkDecls(({ prop, value }) => { values[prop] = value })
      rules.set(selector, values)
    }
  })
}

for (const mode of ['light', 'dark']) {
  const dark = '.-theme-with-dark-background'
  test(mode + ' windows and Luna widgets use the same theme including computed colors', () => {
    const vars = rules.get(mode === 'light' ? ':root' : dark)
    const computed = ['color-primary-bg', 'color-bg-container-darker', 'color-bg-container-lighter']
    for (const name of new Set([...Object.keys(appearance), ...computed])) {
      const value = vars['--' + name]
      assert.ok(value, name)
      assert.equal(vars['--luna-' + name], value, name)
      if (!computed.includes(name)) assert.equal(value, appearance[name][mode], name)
    }
    assert.notEqual(vars['--color-primary-bg'], appearance['color-primary-bg'][mode])
    assert.notEqual(vars['--color-bg-container-darker'], vars['--color-bg-container-lighter'])
  })

  test(mode + ' log tags expose every shade from the shared palette', () => {
    const prefix = (mode === 'dark' ? dark + ' ' : '') + '.luna-logcat-color-'
    for (const [hue, shades] of Object.entries(logcat)) {
      shades[mode].forEach((color, i) => {
        const selector = prefix + hue + '-' + (i + 6)
        assert.equal(rules.get(selector)?.color, color, selector)
      })
    }
  })
}

test('overlays clear the title bar and long notifications wrap above dialogs', () => {
  for (const overlay of ['.luna-modal', '.luna-gallery']) {
    assert.equal(rules.get('.custom-titlebar ' + overlay).top, '31px')
    assert.equal(rules.get('.platform-mac.custom-titlebar ' + overlay).top, '28px')
  }
  const layer = Number(rules.get('.luna-modal')['z-index'])
  assert.equal(layer, metrics['z-index-popup-base'])
  assert.ok(Number(rules.get('.luna-notification')['z-index']) > layer)
  assert.equal(rules.get('.luna-notification-item')['max-width'], '100%')
  assert.equal(rules.get('.luna-notification-content')['overflow-wrap'], 'anywhere')
  assert.equal(rules.get('.luna-notification-icon-container')['flex-shrink'], '0')
})
