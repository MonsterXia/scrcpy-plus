// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { test } = require('node:test')
const postcss = require('postcss')
const sass = require('sass')
const { appearance, logTagColors, metrics } = require('../src/common/theme.json')

const rules = new Map()
for (const name of ['main', 'widgets']) {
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
  test(mode + ' windows and UI widgets use the same theme including computed colors', () => {
    const vars = rules.get(mode === 'light' ? ':root' : dark)
    const computed = ['color-primary-bg', 'color-bg-container-darker', 'color-bg-container-lighter']
    for (const name of new Set([...Object.keys(appearance), ...computed])) {
      const value = vars['--' + name]
      assert.ok(value, name)
      assert.equal(vars['--ui-' + name], value, name)
      if (!computed.includes(name)) assert.equal(value, appearance[name][mode], name)
    }
    assert.notEqual(vars['--color-primary-bg'], appearance['color-primary-bg'][mode])
    assert.notEqual(vars['--color-bg-container-darker'], vars['--color-bg-container-lighter'])
  })

  test(mode + ' log tags expose every shade from the shared palette', () => {
    const prefix = (mode === 'dark' ? dark + ' ' : '') + '.ui-log-viewer-color-'
    for (const [hue, shades] of Object.entries(logTagColors)) {
      shades[mode].forEach((color, i) => {
        const selector = prefix + hue + '-' + (i + 6)
        assert.equal(rules.get(selector)?.color, color, selector)
      })
    }
  })
}

test('overlays clear the title bar and long notifications wrap above dialogs', () => {
  for (const overlay of ['.ui-modal', '.ui-gallery']) {
    assert.equal(rules.get('.custom-titlebar ' + overlay).top, '31px')
    assert.equal(rules.get('.platform-mac.custom-titlebar ' + overlay).top, '28px')
  }
  const layer = Number(rules.get('.ui-modal')['z-index'])
  assert.equal(layer, metrics['z-index-popup-base'])
  assert.ok(Number(rules.get('.ui-notification')['z-index']) > layer)
  assert.equal(rules.get('.ui-notification-item')['max-width'], '100%')
  assert.equal(rules.get('.ui-notification-content')['overflow-wrap'], 'anywhere')
  assert.equal(rules.get('.ui-notification-icon-container')['flex-shrink'], '0')
})
