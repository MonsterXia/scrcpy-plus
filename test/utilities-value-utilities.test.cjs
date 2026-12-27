// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { test } = require('node:test')
const className = require('@scrcpy-plus/utilities/className')
const escape = require('@scrcpy-plus/utilities/escape')
const fileSize = require('@scrcpy-plus/utilities/fileSize')
const toNum = require('@scrcpy-plus/utilities/toNum')

test('className joins ordered groups without trimming or deduplicating', () => {
  assert.equal(className('a', false, null, undefined, 0, NaN, -2, ['a', { yes: 1, no: '' }]), 'a -2 a yes')
  assert.equal(className('left', [[], ['inner', []]], 'right'), 'left  inner  right')
  assert.equal(className('left ', ' right'), 'left   right')
  assert.equal(className(new String('boxed'), new Number(0)), 'boxed 0')
})

test('className retains object enumeration and array-like index rules', () => {
  const flags = Object.assign(Object.create({ inherited: true }), { 2: true, 1: {}, on: true, off: 0 })
  flags[Symbol('hidden')] = true
  Object.defineProperty(flags, 'hidden', { value: true })
  assert.equal(className(flags), '1 2 on')
  assert.equal(className({ 0: true, 2: 'yes', length: 3, ignored: true }), '0 2')
})

test('className joins nested groups with the legacy array detection fallback', () => {
  const { runInNewContext } = require('node:vm')
  const { buildSync } = require('esbuild')
  const { text } = buildSync({
    entryPoints: [require.resolve('@scrcpy-plus/utilities/className')], bundle: true,
    platform: 'browser', format: 'iife', globalName: 'joinClasses', write: false,
  }).outputFiles[0]
  const program = 'Array.isArray = undefined;\n' + text
  assert.equal(runInNewContext(program + '\njoinClasses("root", ["child"])'), 'root child')
  assert.equal(runInNewContext(program + '\njoinClasses("root", { 0: "child", length: 1, [Symbol.toStringTag]: "Array" })'), 'root child')
})

test('escape replaces all six HTML-sensitive characters, once per input character', () => {
  assert.equal(escape(`中文 &<>"'\u0060 &amp;\n>`), '中文 &amp;&lt;&gt;&quot;&#x27;&#x60; &amp;amp;\n&gt;')
  assert.equal(escape('plain / ='), 'plain / =')
  const safe = new String('safe')
  assert.equal(escape(safe), safe)
  assert.equal(escape(new String('<')), '&lt;')
  assert.equal(escape(null), null)
})

test('escape retains the original mutable runtime map shared with unescape', () => {
  const map = escape.map
  assert.deepEqual(Object.keys(map), ['&', '<', '>', '"', "'", '`'])
  assert.equal(require('@scrcpy-plus/utilities/unescape')('&lt;&gt;'), '<>')
  try {
    map['<'] = '[lt]'
    assert.equal(escape('<'), '[lt]')
    escape.map = { '<': '[new]' }
    assert.equal(escape('<'), '[lt]')
  } finally {
    map['<'] = '&lt;'
    escape.map = map
  }
})

test('fileSize formats the existing binary units and precision', () => {
  for (const [input, expected] of [
    [0, '0'], [-1024, '0'], [1023, '1023'], [1024, '1K'], [1536, '1.5K'],
    [1048575, '1024K'], [2 ** 20, '1M'], [2 ** 30, '1G'], [2 ** 40, '1T'],
    [0.5, NaN], [2 ** 50, NaN], [Infinity, NaN], [NaN, NaN],
  ]) assert.equal(fileSize(input), expected)
})

test('fileSize parses uppercase binary suffixes and does not broaden the input grammar', () => {
  for (const [input, expected] of [
    ['12.5', 13], ['1.5K', 1536], ['2   M', 2 ** 21], ['3G', 3 * 2 ** 30], ['1T', 2 ** 40],
    [new String('4K'), 4096], ['', 0], [' 2K', 0], ['2k', 0], ['-2K', 0], ['2KB', 0],
    ['2\tK', 0], ['1e3', 0], ['.5K', 0], ['2K ', 0],
  ]) assert.equal(fileSize(input), expected)
})

test('toNum keeps unary-plus semantics and preserves tagged Number values', () => {
  for (const [input, expected] of [
    [-0, -0], ['-0', -0], [null, 0], [true, 1], [false, 0], [undefined, NaN], ['', 0],
    [' \n0x10 ', 16], ['1e2', 100], ['12px', NaN], ['Infinity', Infinity],
  ]) assert.equal(toNum(input), expected)
  const boxed = new Number(5)
  assert.equal(toNum(boxed), boxed)
  for (const input of [1n, Symbol('1'), { valueOf: () => 1n }]) {
    assert.throws(() => toNum(input), TypeError)
  }
})

test('toNum uses the original receiver and the default primitive hint for an object result', () => {
  const hints = []
  const fallback = { [Symbol.toPrimitive](hint) { hints.push(hint); return '42' } }
  const input = {
    get valueOf() { hints.push('get'); return function () { assert.equal(this, input); return fallback } },
  }
  assert.equal(toNum(input), 42)
  assert.deepEqual(hints, ['get', 'get', 'default'])
  assert.equal(toNum({ valueOf: null, toString: () => '12' }), 12)
  const error = new Error('valueOf failed')
  assert.throws(() => toNum({ valueOf() { throw error } }), thrown => thrown === error)
})
