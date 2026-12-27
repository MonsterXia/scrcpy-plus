// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { test } = require('node:test')
const dataUrl = require('@scrcpy-plus/utilities/dataUrl')
const isDataUrl = require('@scrcpy-plus/utilities/isDataUrl')
const decodeUriComponent = require('@scrcpy-plus/utilities/decodeUriComponent')

test('screenshot data URLs round-trip opaque image data, commas and padding', () => {
  for (const mime of ['image/png', 'image/jpeg']) {
    const url = dataUrl.stringify(Uint8Array.of(137, 80, 78, 71), mime)
    assert.equal(url, 'data:' + mime + ';base64,iVBORw==')
    assert.deepEqual(dataUrl.parse(url), { data: 'iVBORw==', mime, charset: '', base64: true })
  }
  assert.equal(dataUrl.parse('data:image/svg+xml,%2C,foo').data, '%2C,foo')
  assert.equal(dataUrl.parse('data:, %2C,foo ').data, ',,foo')
})

test('validation accepts parameter tokens and rejects invalid headers and raw URL fragments', () => {
  for (const url of ['DATA:x/y;a=1;BASE64,', 'data:text/plain;a=x.y,%FF', 'data:;base64,AA==']) {
    assert.equal(isDataUrl(url), true)
  }
  for (const url of ['data:text,hello', 'data:,a#b', 'data:;charset=x,x', 'data:x/y;foo=,x']) {
    assert.equal(isDataUrl(url), false)
    assert.equal(dataUrl.parse(url), null)
  }
  assert.deepEqual(dataUrl.parse('DATA:text/plain;charset=A;extra=b;base64, %2C '),
    { mime: 'text/plain', data: '%2C', base64: true, charset: 'A;extra=b' })
})

test('URI decoding recovers adjacent valid bytes and preserves incomplete escapes', () => {
  assert.equal(decodeUriComponent('%E4%B8%AD%C3%zz%F0%9F%98%80'), '中Ã%zz😀')
  assert.equal(decodeUriComponent('a+b%2C%20'), 'a+b, ')
  assert.equal(decodeUriComponent('Ã%A9'), 'Ã©')
})

test('stringify preserves visible option defaults and read-only CommonJS inputs', () => {
  const options = { base64: false }
  assert.equal(dataUrl.stringify([65], 'text/plain', options), 'data:text/plain;base64,QQ==')
  assert.deepEqual(options, { base64: true, charset: '' })
  assert.equal(dataUrl.stringify('a!', 'text/plain', Object.freeze({})), 'data:text/plain,a!')
})

test('recovery uses the previous substitution and trims parsed header slices', () => {
  assert.equal(decodeUriComponent('%25%34%31.%41%'), 'A.%41%')
  assert.equal(decodeUriComponent('%24%26%'), '%24%26%')
  assert.equal(dataUrl.parse('       data:,x').mime, 'data:')
  const options = { base64: false, get charset() { return this.base64 ? 'later' : 'early' } }
  assert.equal(dataUrl.stringify([1], 'text/plain', options), 'data:text/plain;charset=early;base64,AQ==')
})
