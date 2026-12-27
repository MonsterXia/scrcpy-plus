// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { spawnSync } = require('node:child_process')
const path = require('node:path')
const { test } = require('node:test')

const packageDir = process.env.UTILITIES_TEST_PACKAGE
function resolveUtilities(name) {
  return require.resolve(packageDir ? path.resolve(packageDir, name) : `@scrcpy-plus/utilities/${name}`)
}
const Url = require(resolveUtilities('Url'))
const getUrlParam = require(resolveUtilities('getUrlParam'))

test('Url separates scheme, authority, query and fragment without WHATWG normalization', () => {
  const source = '  X+1://first@us%3Aer@MiX.Example:0042?tag=+&tag=%2B&bare&code=a=b#fragment?tag=x  '
  const parsed = Url.parse(source)
  assert.deepEqual(parsed, {
    protocol: 'x+1:', auth: 'first@us:er', hostname: 'MiX.Example', hash: '#fragment?tag=x',
    query: { tag: ['+', '+'], bare: 'null', code: 'a=b' }, port: '0042', pathname: '/', slashes: true,
  })
  assert.equal(Url.stringify(parsed), 'x+1://first%40us%3Aer@MiX.Example:0042/?tag=%2B&tag=%2B&bare=null&code=a%3Db#fragment?tag=x')
})

test('Url distinguishes schemeless paths, opaque schemes and bracketed authorities', () => {
  for (const [source, protocol, slashes, hostname, port, pathname] of [
    ['//Example.net:99/x?flag#frag', '', false, '', '', '//Example.net:99/x'],
    ['MAILTO:user@Example.net?subject=Hi', 'mailto:', false, '', '', 'user@Example.net'],
    ['http://[::1]:001/path', 'http:', true, '[::1]', '001', '/path'],
    ['http://Example.net:/', 'http:', true, 'Example.net', '', '/'],
    ['http://Example.net:text/', 'http:', true, 'Example.net:text', '', '/'],
    ['1+custom://Host/path/../segment', '1+custom:', true, 'Host', '', '/path/../segment'],
  ]) {
    const parsed = Url.parse(source)
    assert.deepEqual([parsed.protocol, parsed.slashes, parsed.hostname, parsed.port, parsed.pathname],
      [protocol, slashes, hostname, port, pathname], source)
  }
})

test('Url retains a bare authority as pathname unless a path, query or fragment starts', () => {
  const source = 'http://Host:0090'
  const bare = Url.parse(source)
  assert.equal(bare.hostname, 'Host')
  assert.equal(bare.port, '0090')
  assert.equal(bare.pathname, 'Host:0090')
  assert.equal(Url.stringify(bare), 'http://Host:0090Host:0090')
  for (const suffix of ['/', '?x=y', '#part']) assert.equal(Url.parse(source + suffix).pathname, '/')
  const emptyQuery = Url.parse('/section?')
  assert.deepEqual(emptyQuery.query, { '': 'null' })
  assert.equal(Url.stringify(emptyQuery), '/section?=null')
  assert.equal(new Url().toString(), '/')
})

test('Url query edits preserve identity, string coercion, chaining and removal rules', () => {
  const url = new Url('/section?keep=a&keep=b&remove=old&=blank#section')
  const query = url.query
  const values = Object.assign(Object.create({ inherited: 1 }), { count: 0, nullable: null })
  assert.equal(url.setQuery('replace', 42).setQuery(values).rmQuery(['remove', 'unknown']), url)
  assert.equal(url.query, query)
  assert.deepEqual(query, { keep: ['a', 'b'], '': 'blank', replace: '42', count: '0', nullable: '' })
  assert.equal(url.rmQuery('').query[''], 'blank')
  assert.equal(url.rmQuery(['']).toString(), '/section?keep=a&keep=b&replace=42&count=0&nullable=#section')

  // The legacy methods silently ignore writes and deletes on a frozen query.
  Object.freeze(query)
  assert.equal(url.setQuery('replace', 7).rmQuery('replace').query.replace, '42')
})

test('Url remains a Utilities Class whose initialization and formatting use the public statics', t => {
  const Child = Url.extend({})
  const child = new Child('/child?mode=local')
  assert.ok(child instanceof Url)
  assert.equal(child.toString(), '/child?mode=local')

  const fields = Url.parse('/custom')
  const parse = t.mock.method(Url, 'parse', () => fields)
  const stringify = t.mock.method(Url, 'stringify', url => url.pathname + '!')
  const receiver = Object.create(Url.prototype)
  assert.equal(Url.call(receiver, 'input'), receiver)
  assert.equal(receiver.toString(), '/custom!')
  assert.deepEqual(parse.mock.calls[0].arguments, ['input'])
  assert.equal(stringify.mock.calls[0].arguments[0], receiver)
})

test('getUrlParam returns decoded, repeated, empty and missing values unchanged', () => {
  const source = '/?%E9%A1%B5=Value+plus&tag=1&tag=2&empty=&flag#?missing=not-a-query'
  assert.equal(getUrlParam('页', source), 'Value+plus')
  assert.deepEqual(getUrlParam('tag', source), ['1', '2'])
  assert.equal(getUrlParam('empty', source), '')
  assert.equal(getUrlParam('flag', source), 'null')
  assert.equal(getUrlParam('missing', source), undefined)
  assert.equal(getUrlParam('tag'), undefined)
})

test('malformed percent escapes throw in authority and query but remain literal in path and fragment', () => {
  assert.throws(() => Url.parse('http://bad%ZZ@host/'), URIError)
  assert.throws(() => getUrlParam('good', '/?good=1&bad=%E0%A4'), URIError)
  assert.throws(() => Url.parse('/?%=value'), URIError)
  assert.equal(new Url('/%ZZ#?bad=%E0%A4').toString(), '/%ZZ#?bad=%E0%A4')
})

test('getUrlParam in a browser-like realm defaults to the current location only for falsy URLs', () => {
  const result = spawnSync(process.execPath, ['-e', `
    const assert = require('node:assert/strict')
    global.window = { location: { href: 'file:///index.html?page=main' } }
    global.document = { nodeType: 9 }
    const getUrlParam = require(process.argv[1])
    assert.equal(getUrlParam('page'), 'main')
    window.location.href = 'file:///index.html?page=preview%20window'
    assert.equal(getUrlParam('page', ''), 'preview window')
    assert.equal(getUrlParam('page', '   '), undefined)
    assert.equal(getUrlParam('page', '/?page=explicit'), 'explicit')
  `, resolveUtilities('getUrlParam')], { encoding: 'utf8' })
  assert.ifError(result.error)
  assert.equal(result.status, 0, result.stderr)
})
