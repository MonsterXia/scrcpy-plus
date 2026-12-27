// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { readFileSync, realpathSync } = require('node:fs')
const { dirname, join, resolve } = require('node:path')
const { test } = require('node:test')
const { runInNewContext } = require('node:vm')

// An isolated checkout can point directly at its generated package, without
// falling through to the ancestor checkout's installed `utilities` dependency.
const packageDir = process.env.UTILITIES_TEST_PACKAGE
  ? realpathSync(resolve(process.env.UTILITIES_TEST_PACKAGE))
  : undefined

function entry(name) {
  if (!packageDir) return require.resolve(`@scrcpy-plus/utilities/${name}`)
  const file = require.resolve(join(packageDir, `${name}.js`))
  assert.equal(dirname(file), packageDir, `unexpected generated entry for ${name}`)
  return file
}

const load = name => require(entry(name))

test('text helpers have matching deep, Node and browser exports and retain arity', () => {
  const arities = {
    capitalize: 1, upperCase: 1, ltrim: 2, rtrim: 2, centerAlign: 2, pad: 3,
    dotCase: 1, spaceCase: 1, snakeCase: 1, pascalCase: 1, indent: 3,
    stripIndent: 1, stripBom: 1, stripNum: 1, escapeRegExp: 1,
    escapeJsStr: 1, replaceAll: 3,
  }
  const node = load('node')
  // Check browser index wiring without loading unrelated DOM-only modules in Node.
  const browser = {}
  const specifiers = new Set(Object.keys(arities).map(name => `./${name}`))
  runInNewContext(readFileSync(entry('browser'), 'utf8'), {
    exports: browser,
    require: specifier => specifiers.has(specifier) ? load(specifier.slice(2)) : undefined,
  })
  for (const [name, arity] of Object.entries(arities)) {
    const helper = load(name)
    assert.equal(node[name], helper, name)
    assert.equal(browser[name], helper, name)
    assert.equal(helper.length, arity, name)
  }
})

test('capitalize works on the first code unit; upperCase coerces and delegates to locale casing', () => {
  const capitalize = load('capitalize')
  const upperCase = load('upperCase')
  assert.equal(capitalize(''), '')
  assert.equal(capitalize('ßTANBUL'), 'SStanbul')
  // A supplementary lowercase letter stays unchanged at the start.
  assert.equal(capitalize('\u{10428}ZZ'), '\u{10428}zz')
  assert.equal(capitalize('ΟΣ'), 'Οσ')
  assert.throws(() => capitalize(null), TypeError)
  assert.equal(upperCase(null), '')
  assert.equal(upperCase(42), '42')
  const localText = new String('i')
  localText.toLocaleUpperCase = () => 'locale result'
  assert.equal(upperCase({ toString: () => localText }), 'locale result')
})

test('directional trims use literal UTF-16 units rather than substrings or Unicode code points', () => {
  const ltrim = load('ltrim')
  const rtrim = load('rtrim')
  assert.equal(ltrim('__ab__', ['ab', '_']), 'ab__')
  assert.equal(rtrim('__ab__', ['ab', '_']), '__ab')
  assert.equal(ltrim('  x  ', []), '  x  ')
  assert.equal(rtrim('  x  ', ''), '  x  ')
  assert.equal(ltrim('😀x', ['😀']), '😀x')
  assert.equal(rtrim('x😀', '😀'), 'x')
  assert.equal(ltrim('😀x', ['\ud83d']), '\ude00x')
  assert.equal(rtrim('x😀', ['\ude00']), 'x\ud83d')
  assert.equal(ltrim('****', '*'), '')
  assert.equal(rtrim('****', '*'), '')
})

test('default directional trims use legacy aliases; fallback whitespace is asymmetric', () => {
  const ltrim = load('ltrim')
  const rtrim = load('rtrim')
  assert.equal(ltrim('\u00a0\ufeff\tfoo ', null), 'foo ')
  assert.equal(rtrim(' foo\u00a0\ufeff\t', undefined), ' foo')
  const left = new String('\u00a0\ufeff\tfoo ')
  const right = new String(' foo\u00a0\ufeff \r\n\t\f\v')
  left.trimLeft = right.trimRight = undefined
  // These instances still have trimStart/trimEnd; those are not the fallbacks.
  assert.equal(ltrim(left), 'foo ')
  assert.equal(rtrim(right), ' foo\u00a0\ufeff')
  left.trimLeft = function () { return this === left ? 'legacy left alias' : '' }
  assert.equal(ltrim(left), 'legacy left alias')
  right.trimRight = 'truthy but not callable'
  assert.throws(() => rtrim(right), TypeError)
})

test('case variants split each acronym letter but keep non-separator whitespace and punctuation', () => {
  const input = '.-_XMLHttp2Request  éΣ\tZ--'
  const cases = { dotCase: '.', spaceCase: ' ', snakeCase: '_' }
  for (const [name, separator] of Object.entries(cases)) {
    const convert = load(name)
    assert.equal(convert(input), ['x', 'm', 'l', 'http2', 'request', 'éς\t', 'z'].join(separator))
    assert.equal(convert(' - . _ '), '')
    assert.throws(() => convert(null), TypeError)
  }
  const pascalCase = load('pascalCase')
  assert.equal(pascalCase('ß.foo-élan-!bar'), 'SSFooéLan!Bar')
  assert.equal(pascalCase('\tfoo-bar'), '\tfooBar')
  assert.equal(pascalCase(' - . _ '), '')
})

test('centerAlign pads only the left, splits only LF, and coerces the longest item as implicit width', () => {
  const centerAlign = load('centerAlign')
  assert.equal(centerAlign('xyz\nq\r\n', 6), ' xyz\n  q\r\n   ')
  assert.equal(centerAlign(['😀', 'x'], 5), ' 😀\n  x')
  assert.equal(centerAlign(['abcdefgh', 'x']), 'abcdefgh\nx')
  assert.equal(centerAlign(['008', '009', 'x']), '  008\n  009\n   x')
  assert.equal(centerAlign('8\na\r\nbb'), '   8\n   a\r\n   bb')
  assert.throws(() => centerAlign(Array(2), 6), TypeError)
  // The tag-based fallback accepts this array-like input; native isArray does not.
  const tagged = { 0: 'a', 1: 'bb', length: 2, [Symbol.toStringTag]: 'Array' }
  if (load('isArr')(tagged)) assert.equal(centerAlign(tagged, 5), '  a\n bb')
  else assert.throws(() => centerAlign(tagged, 5), TypeError)
})

test('pad crops paired pattern buffers, including odd, fractional and surrogate boundaries', () => {
  const pad = load('pad')
  assert.equal(pad('ab', 5, 'ab'), 'babab')
  assert.equal(pad('abc', 5, 'ab'), 'babca')
  assert.equal(pad('ab', 4.7, 'ab'), 'baba')
  assert.equal(pad('x', 4, '😀'), '\ude00x😀')
  assert.equal(pad(null, 3, 'ab'), 'bab')
  assert.equal(pad('x', 4, ''), ' x  ')
  assert.equal(pad('abc', NaN, 'ab'), 'abc')
  assert.equal(pad('abc', 2), 'abc')
})

test('indent supports numeric shorthand and preserves multiline replacement semantics', () => {
  const indent = load('indent')
  assert.equal(indent('a\r\n  \r\nb\u2028\tc\u2029', '*>', 1), '*>a\r\n  \r\n*>b\u2028*>\tc\u2029')
  assert.equal(indent('x\ny', new Number(2), 3), '  x\n  y')
  assert.equal(indent('x\ny', undefined, 2), '  x\n  y')
  assert.equal(indent('x\ny', 'x', null), 'x\ny')
  assert.equal(indent('x\ny', '$`', 1), 'x\nx\ny')
  assert.equal(indent('x\ny', '$&', 1), 'x\ny')
})

test('stripIndent ignores flush-left and blank margins, and splices only truthy cooked substitutions', () => {
  const stripIndent = load('stripIndent')
  assert.equal(stripIndent('\n    one\r\n\ttwo\r\n  three\r\n    \r\nplain\r\n'),
    'one\r\n\ttwo\r\n three\r\n   \r\nplain')
  assert.equal(stripIndent('\u00a0\n    a\n\u00a0b\n    c\n\u00a0'), 'a\n\u00a0b\n   c')
  assert.equal(stripIndent`
    a${0}
      b${false}
    c${null}
    d${NaN}
    e${''}
    f${'!'}
    g`, 'a\n  b\nc\nd\ne\nf!\ng')
  assert.equal(stripIndent`\n    a${{ toString: () => '\n  b' }}\n    c`, 'a\nb\n  c')
  assert.equal(stripIndent`\``, '`')
})

test('stripBom removes exactly one initial BOM and stripNum rounds significant digits', () => {
  const stripBom = load('stripBom')
  const stripNum = load('stripNum')
  assert.equal(stripBom('\ufeff\ufeffa\ufeff'), '\ufeffa\ufeff')
  assert.equal(stripBom(' \ufeffa'), ' \ufeffa')
  assert.equal(stripBom(''), '')
  assert.throws(() => stripBom(null), TypeError)
  assert.equal(stripNum(0.1 + 0.2, undefined), 0.3)
  assert.equal(stripNum(12345.6789, 3), 12300)
  assert.equal(stripNum(-0), 0)
  assert.equal(stripNum(Infinity, 0), Infinity)
  assert.equal(stripNum(NaN, 101), NaN)
  assert.throws(() => stripNum(1, null), RangeError)
  assert.throws(() => stripNum(1, 101), RangeError)
  assert.throws(() => stripNum('1'), TypeError)
})

test('escapers retain literal output for non-ASCII code units and do not JSON-escape other controls', () => {
  const escapeRegExp = load('escapeRegExp')
  const escapeJsStr = load('escapeJsStr')
  const regexText = 'a_ Z09-/!?é😀\\\n'
  const escaped = escapeRegExp(regexText)
  assert.equal(escaped, 'a_\\ Z09\\-\\/\\!\\?\\é\\\ud83d\\\ude00\\\\\\\n')
  assert.equal(new RegExp(`^${escaped}$`).test(regexText), true)
  assert.throws(() => escapeRegExp(null), TypeError)
  const jsText = `x"'\\\n\r\u2028\u2029\t\0\b`
  const literal = escapeJsStr(jsText)
  assert.equal(literal, `x\\"\\'\\\\\\n\\r\\u2028\\u2029\t\0\b`)
  assert.equal(runInNewContext(`"${literal}"`), jsText)
  assert.equal(runInNewContext(`'${literal}'`), jsText)
  assert.equal(escapeJsStr(null), '')
})

test('replaceAll treats the needle literally, applying RegExp replacement tokens and callback arguments', () => {
  const replaceAll = load('replaceAll')
  assert.equal(replaceAll('a.a.a', '.', "[$&/$`/$'/$$/$1]"), 'a[./a/a.a/$/$1]a[./a.a/a/$/$1]a')
  assert.equal(replaceAll('💡', '', '-'), '-\ud83d-\udca1-')
  assert.equal(replaceAll('aaa', 'aa', 'x'), 'xa')
  assert.equal(replaceAll('a.b.a.b', 'a.b', (match, offset, str) => `${match}@${offset}:${str.length}`),
    'a.b@0:7.a.b@4:7')
  assert.throws(() => replaceAll('a', /a/g, 'b'), TypeError)
})

test('replaceAll reads the receiver method before escaping the needle', () => {
  const replaceAll = require(entry('replaceAll'))
  let changed = false
  const source = {
    get replace() { return changed ? () => 'after' : String.prototype.replace },
    toString() { return 'a' },
  }
  const needle = {
    replace() { changed = true; return 'a' },
  }
  assert.equal(replaceAll(source, needle, 'b'), 'b')
})
