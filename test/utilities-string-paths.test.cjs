// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { test } = require('node:test')
const startWith = require('@scrcpy-plus/utilities/startWith')
const endWith = require('@scrcpy-plus/utilities/endWith')
const trim = require('@scrcpy-plus/utilities/trim')
const isStrBlank = require('@scrcpy-plus/utilities/isStrBlank')

test('resource path normalization collapses mixed separators and preserves other path text', async () => {
  const { default: normalizePath } = await import('@scrcpy-plus/utilities/normalizePath.js')
  for (const [input, expected] of [
    ['', ''], ['\\\\host\\share\\', '/host/share/'], ['C:\\a\\/../b/.', 'C:/a/../b/.'],
    ['https://a//b?x', 'https:/a/b?x'], ['///', '/'], ['a\nb', 'a\nb'],
  ]) assert.equal(normalizePath(input), expected)
})

test('package and file name checks compare a case-sensitive prefix or suffix, including empty strings', () => {
  for (const [name, part, prefix, suffix] of [
    ['', '', true, true], ['.hap', '', true, true], ['h', '.h', false, false],
    ['aba', 'ab', true, false], ['aba', 'ba', false, true], ['aba', 'aba', true, true],
    ['tool.HAP', '.hap', false, false], ['a😄', '\ude04', false, true],
  ]) {
    assert.equal(startWith(name, part), prefix)
    assert.equal(endWith(name, part), suffix)
  }
})

test('blank HDC paths use ASCII whitespace while default trim recognizes Unicode whitespace', () => {
  assert.equal(isStrBlank('\t\n\v\f\r '), true)
  for (const char of ['\u00a0', '\u2003', '\u2028', '\ufeff']) {
    assert.equal(isStrBlank(char), false)
    assert.equal(trim(char + '内容' + char), '内容')
  }
  assert.equal(trim('\u200btext\u200b'), '\u200btext\u200b')
  assert.equal(trim(' \t\n '), '')
  assert.equal(trim(' \n x \n y \t '), 'x \n y')
})

test('explicit trimming matches end code units against literal characters or exact array entries', () => {
  for (const [input, chars, expected] of [
    [' x ', '', ' x '], [' x ', [], ' x '], ['baaab', ['ab', 'b'], 'aaa'],
    ['[a.b]', '[].', 'a.b'], ['😄x😄', ['😄'], '😄x😄'], ['😄x😄', '😄', 'x'],
    ['aba', ['a', 'b'], ''], ['a b a', 'ab', ' b '],
  ]) assert.equal(trim(input, chars), expected)
})

test('trim works in a realm without the optional native trim and array indexOf methods', () => {
  const { runInNewContext } = require('node:vm')
  const { buildSync } = require('esbuild')
  const { text } = buildSync({
    entryPoints: [require.resolve('@scrcpy-plus/utilities/trim')], bundle: true,
    platform: 'browser', format: 'iife', globalName: 'trim', write: false,
  }).outputFiles[0]
  assert.equal(runInNewContext(
    'String.prototype.trim = undefined; Array.prototype.indexOf = undefined;\n' +
    text + '\ntrim(trim(" \\uFEFF_x_ "), ["_"])',
  ), 'x')
  for (const [disabled, expected] of [
    [['trim'], 'x'],
    [['trimRight'], 'x'],
    [['trim', 'trimRight'], 'x\u00a0'],
  ]) {
    const removeMethods = disabled.map(name => 'String.prototype.' + name + ' = undefined').join('\n')
    assert.equal(runInNewContext(text + '\n' + removeMethods + '\ntrim("\\uFEFF x\\u00a0\\t")', {}), expected)
  }
})
