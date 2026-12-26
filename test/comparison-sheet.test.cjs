// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { test } = require('node:test')
const { wrapCaption } = require('./helpers/load-automation.cjs')(
  'src/renderer/main/components/devices/comparisonSheet.ts')

test('collage captions retain long Chinese and joined characters without splitting graphemes', () => {
  const text = '页面状态'.repeat(10) + '👩‍💻' + 'e\u0301'
  const width = s => [...new Intl.Segmenter().segment(s)].length
  const lines = wrapCaption(text, 3, width)
  assert.equal(lines.join(''), text)
  assert.ok(lines.every(line => width(line) <= 3))
  assert.deepEqual(lines.at(-1), '态👩‍💻e\u0301')
  assert.deepEqual(wrapCaption('  ', 3, width), [])
})
