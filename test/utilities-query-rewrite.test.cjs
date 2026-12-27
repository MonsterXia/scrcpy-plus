// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const path = require('node:path')
const { test } = require('node:test')

const packageDir = process.env.UTILITIES_TEST_PACKAGE
function utilities(name) {
  return require(packageDir ? path.resolve(packageDir, name) : `@scrcpy-plus/utilities/${name}`)
}
const query = utilities('query')
const isAbsoluteUrl = utilities('isAbsoluteUrl')
const isUrl = utilities('isUrl')
const sameOrigin = utilities('sameOrigin')
const fileUrl = utilities('fileUrl')
const extractUrls = utilities('extractUrls')
const linkify = utilities('linkify')
const isEmail = utilities('isEmail')
const Url = utilities('Url')

test('query parsing strips one prefix and preserves bare, empty and repeated fields', () => {
  assert.deepEqual(query.parse(' \uFEFF?&a=1&&x=a=b&%78=%2B+&flag&empty= '), {
    '': ['null', 'null'], a: '1', x: ['a=b', '++'], flag: 'null', empty: '',
  })
  assert.deepEqual(query.parse('??next=1'), { '?next': '1' })
  assert.deepEqual(query.parse('#x=2#fragment'), { x: '2#fragment' })
  assert.deepEqual(query.parse(''), { '': 'null' })
  assert.equal(Object.getPrototypeOf(query.parse('x=1')), Object.prototype)
  assert.throws(() => query.parse('%=2'), URIError)
  assert.throws(() => query.parse('valid=1&broken=%E0%A4'), URIError)
})

test('query stringification preserves sparse and nested arrays, object coercion and array-like keys', () => {
  const entries = [undefined, undefined, null, true, {}, [], { x: 1 }, ['n', 'm']]
  delete entries[0]
  assert.equal(query.stringify({ a: entries, empty: {}, b: 'x+y#' }),
    'a=undefined&a=undefined&a=null&a=true&a=%5Bobject%20Object%5D&7=n&7=m&b=x%2By%23')
  assert.equal(query.stringify({ '': ['a', 'b'] }), '0=a&1=b')
  assert.equal(query.stringify({ length: 2, 0: 'first', 1: 'last', skip: 'x' }), '0=first&1=last')
  const own = Object.assign(Object.create({ skip: 1 }), { z: 'x y' })
  assert.equal(query.stringify(own), 'z=x%20y')
})

test('the public query codec still composes with Url query and fragment handling', () => {
  const source = 'http://Host?twice=1&twice=2&flag&space=x+y#fragment?twice=3'
  const url = new Url(source)
  assert.deepEqual(url.query, { twice: ['1', '2'], flag: 'null', space: 'x+y' })
  assert.equal(url.toString(), 'http://Host/?twice=1&twice=2&flag=null&space=x%2By#fragment?twice=3')
})

test('absolute URL recognition and URL-like recognition are distinct, non-normalizing predicates', () => {
  for (const [input, absolute, urlLike] of [
    ['http://Host.test', true, true], ['HTTP://Host.test', false, true],
    ['x+y://host.test', true, false], ['1://host.test', false, true],
    ['custom:', true, false], [' custom:', false, false], ['//localhostWhatever', false, true],
    ['//127.0', false, false], ['//.abc', false, false], ['//a.😀', false, true],
    ['//a.b/', false, true], ['//a.b', false, false], ['//a.bb\n', false, false],
    ['//localhost\u00a0', false, false], ['http://[::1]:81/', true, false],
  ]) {
    assert.equal(isAbsoluteUrl(input), absolute, input)
    assert.equal(isUrl(input), urlLike, input)
  }
  const stringLike = { [Symbol.toPrimitive](hint) { assert.equal(hint, 'string'); return 'http://a.test' } }
  assert.equal(isAbsoluteUrl(stringLike), true)
  assert.equal(isUrl(stringLike), true)
  assert.throws(() => isUrl(Symbol('not a string')), TypeError)
})

test('sameOrigin uses Url hostname spelling and the legacy signed 32-bit/default ports', () => {
  assert.equal(sameOrigin('HTTPS://user@Host/a', 'https://Host:00080/b#x'), true)
  assert.equal(sameOrigin('https://Host/', 'https://host/'), false)
  assert.equal(sameOrigin('https://Host:4294967296/', 'https://Host/'), true)
  assert.equal(sameOrigin('ftp://Host/', 'ftp://Host:80/'), true)
  assert.equal(sameOrigin('https://Host:0/', 'https://Host:443/'), false)
  assert.equal(sameOrigin('//a.test/path', '//b.test/elsewhere'), true)
  assert.throws(() => sameOrigin('http://a/', 'https://b/?bad=%'), URIError)
})

test('fileUrl normalizes slash runs without resolving filesystem paths or accepting bad UTF-16', () => {
  assert.equal(fileUrl(''), 'file:///')
  assert.equal(fileUrl('./a/../b'), 'file:///./a/../b')
  assert.equal(fileUrl('C:\\a+b%20'), 'file:///C:/a+b%2520')
  assert.equal(fileUrl('\\\\server\\share\\a #?%.txt'), 'file:///server/share/a%20%23%3F%25.txt')
  assert.equal(fileUrl('/x;@$/海🐟'), 'file:///x;@$/%E6%B5%B7%F0%9F%90%9F')
  assert.throws(() => fileUrl('/x\ud800'), URIError)
})

test('extractUrls preserves last-occurrence order and the legacy punctuation and Unicode boundaries', () => {
  assert.deepEqual(extractUrls('HTTP://A Http://B HTTP://A http://a'), ['Http://B', 'HTTP://A', 'http://a'])
  assert.deepEqual(extractUrls('http://a,b ftp://c] https://x🙂y (http://aa\u2003) http://-skip'),
    ['http://a', 'ftp://c', 'https://x', 'http://aa'])
  assert.deepEqual(extractUrls('xhttp://. ftp://host/http://nested http://eg/é–z;!'),
    ['http://.', 'ftp://host/http://nested', 'http://eg/é–z;!'])
  assert.deepEqual(extractUrls('mailto:a@b.t //host https://'), [])
})

test('link extraction and replacement work without Object.create', () => {
  const input = 'https://example.test/ http://another.test/ https://example.test/'
  const create = Object.create
  let urls, linked
  try {
    Object.create = undefined
    urls = extractUrls(input)
    linked = linkify(input, url => `{${url}}`)
  } finally {
    Object.create = create
  }
  assert.deepEqual(urls, ['http://another.test/', 'https://example.test/'])
  assert.equal(linked, '{https://example.test/} {http://another.test/} {https://example.test/}')
})

test('linkify runs literal global replacements in extraction order, exposing the current input', () => {
  const calls = []
  const input = 'http://a/x http://a'
  const output = linkify(input, (url, offset, text) => {
    calls.push([url, offset, text])
    return `{${url}}`
  })
  assert.equal(output, '{{http://a}/x} {http://a}')
  assert.deepEqual(calls, [
    ['http://a/x', 0, input],
    ['http://a', 1, '{http://a/x} http://a'],
    ['http://a', 13, '{http://a/x} http://a'],
  ])
  assert.equal(linkify('URL https://a.test/?x=1+2&y=3.', null),
    'URL <a href="https://a.test/?x=1+2&y=3.">https://a.test/?x=1+2&y=3.</a>')
  assert.equal(linkify('no links'), 'no links')
})

test('isEmail is an unanchored same-line heuristic, not mailbox validation', () => {
  for (const input of ['Name <a@b.c>', 'a@b.c\ntrailer', 'a@a@b.c', ' @ . ']) {
    assert.equal(isEmail(input), true, input)
  }
  for (const input of ['@b.c', 'a@b.', 'a@.c', 'a@b\u2028.c', 'a@\nb.c']) {
    assert.equal(isEmail(input), false, input)
  }
  assert.equal(isEmail({ toString: () => 'a@b.c' }), true)
  assert.throws(() => isEmail(Symbol('not a string')), TypeError)
})
