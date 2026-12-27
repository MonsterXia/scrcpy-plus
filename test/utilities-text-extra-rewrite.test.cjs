// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { readFileSync, realpathSync } = require('node:fs')
const { homedir } = require('node:os')
const { basename, dirname, join, normalize, resolve, sep } = require('node:path')
const { test } = require('node:test')
const { runInNewContext } = require('node:vm')

const packageDir = process.env.UTILITIES_TEST_PACKAGE
  ? realpathSync(resolve(process.env.UTILITIES_TEST_PACKAGE))
  : undefined

function entry(name) {
  if (!packageDir) return require.resolve(`@scrcpy-plus/utilities/${name}.js`)
  const file = require.resolve(join(packageDir, `${name}.js`))
  assert.equal(dirname(file), packageDir, `unexpected generated entry for ${name}`)
  return file
}
const load = name => require(entry(name))

function strictKeys() {
  try { load('keys')(undefined); return false }
  catch (error) { assert.ok(error instanceof TypeError); return true }
}

test('extra text helpers retain deep and aggregate exports, arities, and the Node-only tildify entry', () => {
  const arities = {
    abbrev: 0, char: 1, deburr: 1, durationFormat: 1, format: 0, fraction: 1,
    highlight: 1, isFullWidth: 1, longest: 1, ms: 1, normalizePhone: 2, slugify: 1,
    strWidth: 1, stripAnsi: 1, stripCmt: 1, stripColor: 1, stripHtmlTag: 1,
    tildify: 1, truncate: 2, unescape: 1, wordWrap: 2,
  }
  const node = load('node')
  const browser = {}
  const names = new Set(Object.keys(arities).map(name => `./${name}`))
  runInNewContext(readFileSync(entry('browser'), 'utf8'), {
    exports: browser,
    require: specifier => names.has(specifier) ? load(specifier.slice(2)) : undefined,
  })
  for (const [name, arity] of Object.entries(arities)) {
    const fn = load(name)
    assert.equal(fn.length, arity, name)
    assert.equal(node[name], fn, name)
    if (name === 'tildify') assert.equal(Object.hasOwn(browser, name), false)
    else assert.equal(browser[name], fn, name)
  }
})

test('abbrev keeps full names, skips ambiguous or prototype keys, and uses code-unit prefixes', () => {
  const abbrev = load('abbrev')
  const expanded = abbrev('fool', 'foo', 'foo', 'constructor', 'constructoral', '😀a', '😀b')
  assert.deepEqual(expanded, {
    constructora: 'constructoral', constructoral: 'constructoral', foo: 'foo', fool: 'fool',
    '😀a': '😀a', '😀b': '😀b',
  })
  assert.equal(Object.hasOwn(expanded, 'constructor'), false)
  assert.equal(Object.hasOwn(expanded, '\ud83d'), false)
  assert.deepEqual(abbrev('😀'), { '\ud83d': '😀', '😀': '😀' })
  assert.deepEqual(abbrev(''), {})
})

test('char delegates native code-point bounds and deburr uses its specific Latin and mark tables', () => {
  const char = load('char')
  const deburr = load('deburr')
  assert.equal(char(0x10ffff), '\u{10ffff}')
  assert.equal(char(0xd800), '\ud800')
  assert.equal(char('65'), 'A')
  for (const value of [-1, 0x110000, 65.1, NaN]) assert.throws(() => char(value), RangeError)
  assert.equal(deburr('Æ Ð Œ ſ ŉ ß Ŀ Đ Việt ﬃ a\u1ab0 a\u20dd a\ufe20'), "Ae D Oe s 'n ss L D Việt ﬃ a\u1ab0 a a")
  assert.equal(deburr('Ångström Α\u0301 × ÷'), 'Angstrom Α × ÷')
  assert.throws(() => deburr(null), TypeError)
})

test('durationFormat preserves quoted spans, missing dd, signed remainders and JS coercion', () => {
  const durationFormat = load('durationFormat')
  assert.equal(durationFormat(90_061_234, 'dd d h hh m mm s ss l ll "dd" \'h\''), ' 1 1 01 1 01 1 01 234 234 dd h')
  assert.equal(durationFormat(-1, 'd dd h hh m mm s ss l ll'), '-1  -1 -1 -1 -1 -1 -1 -1 0-1')
  assert.equal(durationFormat('1090.9'), '00:00:01')
  assert.equal(durationFormat(NaN), '00:00:00')
  assert.equal(durationFormat(Infinity), 'NaN:NaN:NaN')
  assert.throws(() => durationFormat(1, null), TypeError)
})

test('printf-like format only consumes arguments for known tokens and keeps legacy JSON results', () => {
  const format = load('format')
  assert.equal(format('%q|%%s|%d|%f|%o|%s', 'x', '3.9', ' 5.2', undefined, null), '%q|%x|3|5.2|undefined|')
  assert.equal(format('%s/%d/%', 'ok'), 'ok/%d/%')
  assert.equal(format('%s', '$&$`'), '$&$`')
  const cycle = {}
  cycle.self = cycle
  assert.equal(format('%o|%o|%o', cycle, 1n, () => 42), '[Error Stringify]|[Error Stringify]|undefined')
})

test('fraction and ms retain floating-point artifacts, range choices and strict input syntax', () => {
  const fraction = load('fraction')
  const ms = load('ms')
  assert.equal(fraction(-0), '0')
  assert.equal(fraction(-3), '-3/1')
  assert.equal(fraction(0.1 + 0.2), '7500000000000001/25000000000000000')
  assert.equal(fraction(1e-10), '4835703278458517/4.835703278458517e+25')
  assert.throws(() => fraction(Infinity), TypeError)
  assert.equal(ms('.5 h'), 1_800_000)
  assert.equal(ms('1y'), 31_557_600_000)
  for (const text of ['1s\n', '2ms', ' 2s', '2S', '-2s', '1.s', '1\th']) assert.equal(ms(text), 0)
  assert.equal(ms(999.999), '1000ms')
  assert.equal(ms(59_999), '60s')
  assert.equal(ms(-999_999), '-999999ms')
  assert.equal(ms(Infinity), 'Infinityy')
})

test('highlight uses nested HTML grammars, writable defaults and replacement-string tokens', () => {
  const highlight = load('highlight')
  const style = { keyword: '', string: '', number: '', operator: '', comment: '' }
  assert.equal(highlight('<style>.a {color: #aabbcc;}</style><script>let x=1;</script>', 'html', style),
    '<span class="keyword">&lt;style&gt;</span>.a {<span class="keyword">color:</span> ' +
    '<span class="number">#aabbcc</span>;}<span class="keyword">&lt;/style&gt;</span>' +
    '<span class="keyword">&lt;script&gt;</span><span class="keyword">let</span> x' +
    '<span class="operator">=</span><span class="number">1</span>;<span class="keyword">&lt;/script&gt;</span>')
  const injected = { keyword: '$&' }
  assert.equal(highlight('const', 'js', injected), '<span class="keyword" style="___keywords___">const</span>')
  assert.equal(injected.comment, 'color:#63a35c;')
  assert.equal(highlight('<a href="hi">&amp;</a><!-- const -->', 'html', style),
    '<span class="keyword">&lt;a href=<span class="string">"hi"</span>&gt;</span>&amp;' +
    '<span class="keyword">&lt;/a&gt;</span><span class="comment">&lt;!-- const --&gt;</span>')
  if (strictKeys()) assert.throws(() => highlight('x<>', 'unknown'), TypeError)
  else assert.equal(highlight('x<>', 'unknown'), 'x&lt;&gt;')
})

test('display widths keep historical range holes and count the trailing surrogate separately', () => {
  const full = load('isFullWidth')
  const width = load('strWidth')
  for (const point of [0x1100, 0x115f, 0x232a, 0x303e, 0x3040, 0x3247, 0x3250, 0x20000, 0x3fffd]) {
    assert.equal(full(point), true, point.toString(16))
  }
  for (const point of [0x10ff, 0x1160, 0x303f, 0x3248, 0x1f600, 0x3fffe, 0x4e00 + 0.5, '19968', Infinity]) {
    assert.equal(full(point), false, String(point))
  }
  assert.equal(full(new Number(0x4e00)), true)
  assert.equal(full(new Number(0x2329)), false)
  assert.equal(full(new Number(0x303f)), true)
  assert.equal(width('😀'), 2)
  assert.equal(width('𠀀'), 3)
  assert.equal(width('😀𠀀\u0301\u200d\u0000\u007f\u0085'), 8)
  assert.equal(width('Ａ\x1b[31m漢\x1b[0m\r\n '), 5)
})

test('longest returns the original first winner, using collection size rather than stringification', () => {
  const longest = load('longest')
  const a = { x: 0, y: 0 }
  const b = { length: 2, 0: 'first', 1: 'second' }
  assert.equal(longest([a, b, 'x']), a)
  assert.equal(longest(['x', b, a]), b)
  assert.equal(longest('912'), '9')
  assert.equal(longest([]), undefined)
  if (strictKeys()) assert.throws(() => longest([, 'a']), TypeError)
  else assert.equal(longest([, 'a']), 'a')
})

test('normalizePhone and slugify keep permissive parsing, mutation and exact replacement rules', () => {
  const phone = load('normalizePhone')
  const slugify = load('slugify')
  assert.equal(phone(' +44 35 012 ', { countryCode: 44, trunkPrefix: true }), '+445012')
  assert.equal(phone('+1-22', { countryCode: 44 }), '+44122')
  assert.equal(phone('０８１-12ext.Ⅲ7', { countryCode: 44 }), '+44127')
  assert.equal(phone('---', { countryCode: 0, trunkPrefix: true }), '+0')
  assert.equal(slugify(' déjà  Œ™♥฿元 ₣₹ „ 我\t~.'), '-deja--OEtmlovebahtyuan-frenchindian--\t~.')
  const replacements = { a: '', ' ': '.', '\ud83d': 'L', '\udca1': 'R' }
  assert.equal(slugify('a--B 💡  §ā', replacements), 'a--B.LR..a')
  assert.equal(replacements[' '], '.')
  assert.equal(replacements['♥'], 'love')
  assert.equal(replacements['₹'], 'indian')
})

test('ANSI and color strippers differ, and HTML/entity filters are deliberately narrow', () => {
  const ansi = load('stripAnsi')
  const color = load('stripColor')
  const html = load('stripHtmlTag')
  const unescape = load('unescape')
  assert.equal(ansi('a\x9b31mb\x1b[2Jc\x1b[1;2;3md\x1b[31|e\x1b[12345mf'), 'abcd|emf')
  assert.equal(color('a\x1b[31mb\x1b[31|c\x1b[1;2;3md\x9b31me\x1b[0Kf'), 'abc\x1b[1;2;3md\x9b31mef')
  assert.equal(html('A<x a=">">B<!-- x > y -->C<3>D<oops'), 'A">B y -->CD<oops')
  assert.equal(html('x<>y<\nz>Q'), 'xyQ')
  assert.equal(unescape('&amp;lt; &#x27; &#X27; &apos; &#39; &#x60; &LT;'), "&lt; ' &#X27; &apos; &#39; ` &LT;")
  const same = new String('no entity')
  assert.equal(unescape(same), same)
  assert.equal(unescape(null), null)
})

test('stripCmt preserves its simple regex/quote states and historical end trimming', () => {
  const strip = load('stripCmt')
  assert.equal(strip('abc// tail'), 'a')
  assert.equal(strip('abc/* tail'), 'a')
  assert.equal(strip('a/*/b'), 'ab')
  assert.equal(strip('abc// tail\r\ndef'), 'abc\ndef')
  assert.equal(strip('`a//b`\n"/*hi*/" /z/ // c\nx'), '`a\n"/*hi*/" /z/ \nx')
  assert.equal(strip('x / div // kee?\n z'), 'x / div // kee?\n z')
  assert.equal(strip(null), 'null')
})

test('tildify preserves normalized path boundaries and trailing separators', () => {
  const tildify = load('tildify')
  const home = homedir()
  assert.equal(tildify('foo/../bar/'), `bar${sep}`)
  if (normalize(home) === home && !home.endsWith(sep)) {
    assert.equal(tildify(home), '~')
    assert.equal(tildify(join(home, 'child') + sep), `~${sep}child${sep}`)
    const neighbor = join(dirname(home), basename(home) + '-neighbor')
    assert.equal(tildify(neighbor), neighbor)
  }
  assert.throws(() => tildify(null), TypeError)
})

test('truncate retains defaults side effects, exact-boundary behavior and surrogate splitting', () => {
  const truncate = load('truncate')
  const opts = { separator: '-' }
  assert.equal(truncate('x', 8, opts), 'x')
  assert.deepEqual(opts, { separator: '-', ellipsis: '...' })
  assert.equal(truncate('abc', 3), '...')
  assert.equal(truncate('p-one-two', 6, { ellipsis: '!', separator: '-' }), 'p-one!')
  assert.equal(truncate('p-one-two', 7, { ellipsis: '!', separator: '-' }), 'p-one!')
  assert.equal(truncate('😀b', 2, { ellipsis: '·', separator: ' ' }), '\ud83d·')
  assert.equal(truncate('abc', NaN), '...')
  assert.throws(() => truncate('abc', 1, { ellipsis: null }), TypeError)
})

test('wordWrap keeps whitespace, LF-only lines, code-unit slicing and invalid width behavior', () => {
  const wrap = load('wordWrap')
  assert.equal(wrap('   \n\nfoo \tbar\r baz', 4), '\n\nfoo \n\tbar\n baz')
  assert.equal(wrap('abcdefghijkl', 5), 'abcde\nfghij\nkl')
  assert.equal(wrap(' abcd\u2028xy', 2), 'ab\ncd\nxy')
  assert.equal(wrap('hi 😀', 1), 'h\ni\n\ud83d\n\ude00')
  assert.equal(wrap('a', -1), '')
  assert.throws(() => wrap('a', 0), SyntaxError)
})

test('deburr loads on hosts without Object.keys', () => {
  const module = { exports: {} }
  const code = readFileSync(entry('deburr'), 'utf8')
  runInNewContext('Object.keys = undefined;\n' + code, {
    module, exports: module.exports,
    require: specifier => load(specifier.slice(2)),
  })
  assert.equal(module.exports('Ångström'), 'Angstrom')
})
