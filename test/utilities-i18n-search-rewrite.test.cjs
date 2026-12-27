// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { readFileSync, realpathSync } = require('node:fs')
const { dirname, join, resolve } = require('node:path')
const { test } = require('node:test')
const { runInNewContext } = require('node:vm')

// Explicitly select local generated files when running in an isolated checkout.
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

test('deep, Node and browser entries retain exports and function arities', () => {
  const arities = { I18n: 0, fuzzySearch: 2, levenshtein: 2 }
  const node = load('node')
  const browser = {}
  // Execute the generated wiring without importing unrelated DOM-only helpers.
  const names = new Set(Object.keys(arities).map(name => `./${name}`))
  runInNewContext(readFileSync(entry('browser'), 'utf8'), {
    exports: browser,
    require: specifier => names.has(specifier) ? load(specifier.slice(2)) : undefined,
  })
  for (const [name, arity] of Object.entries(arities)) {
    const fn = load(name)
    assert.equal(node[name], fn, name)
    assert.equal(browser[name], fn, name)
    assert.equal(fn.length, arity, name)
  }
})

test('I18n uses exactly the active locale, and language registration updates live dictionaries', () => {
  const I18n = load('I18n')
  const en = { yes: 'Yes', section: { keep: 'old', a: 'A' } }
  const zh = { yes: '是' }
  const dictionaries = { 'en-US': en }
  const i18n = new I18n('en-GB', dictionaries)
  assert.equal(i18n.t('yes'), '') // No language-prefix or first-dictionary fallback.
  assert.equal(i18n.set('zh-CN', zh), undefined)
  assert.equal(dictionaries['zh-CN'], zh)
  assert.equal(i18n.t('yes'), '') // Registration does not select a locale.
  assert.equal(i18n.locale('zh-CN'), undefined)
  assert.equal(i18n.t('yes'), '是')
  assert.equal(i18n.t('section.a'), '')
  zh.yes = '确认'
  assert.equal(i18n.t('yes'), '确认')

  const additions = Object.assign(Object.create({ inherited: 'from prototype' }), { section: { a: 'new' } })
  i18n.set('en-US', additions)
  assert.equal(dictionaries['en-US'], en)
  i18n.locale('en-US')
  assert.equal(i18n.t('yes'), 'Yes')
  assert.equal(i18n.t('section.a'), 'new')
  assert.equal(i18n.t('section.keep'), '')
  assert.equal(i18n.t('inherited'), 'from prototype')
})

test('I18n resolves literal dotted keys before nested strings and consumes caller-owned path arrays', () => {
  const I18n = load('I18n')
  const i18n = new I18n('en', { en: { 'menu.title': 'literal', menu: { title: 'nested' } } })
  assert.equal(i18n.t('menu.title'), 'literal')
  assert.equal(i18n.t('menu["title"]'), 'nested')
  const path = ['menu', 'title']
  assert.equal(i18n.t(path), 'nested')
  assert.deepEqual(path, [])

  const segments = ['menu', 'title']
  const taggedPath = { [Symbol.toStringTag]: 'Array', shift: () => segments.shift() }
  if (load('isArr')(taggedPath)) {
    assert.equal(i18n.t(taggedPath), 'nested')
    assert.deepEqual(segments, [])
  } else {
    assert.throws(() => i18n.t(taggedPath), TypeError)
    assert.deepEqual(segments, ['menu', 'title'])
  }
})

test('I18n interpolates only with truthy data and inserts replacement tokens literally', () => {
  const I18n = load('I18n')
  const text = '{{amount}} / {{person.name}} / {{missing}} / {{ withSpace }} / {{flag}}'
  const i18n = new I18n('en', { en: { text } })
  const dollars = "$&|$$|$`|$'"
  assert.equal(i18n.t('text'), text)
  assert.equal(i18n.t('text', false), text)
  assert.equal(i18n.t('text', { amount: dollars, person: { name: 'Ada' }, ' withSpace ': 0, flag: false }),
    `${dollars} / Ada /  / 0 / false`)
  assert.equal(i18n.t('text', { amount: '{{flag}}', flag: 'visible' }), '{{flag}} /  /  /  / visible')
})

test('I18n calls translators without a receiver, and keeps truthy non-string values as-is', () => {
  const I18n = load('I18n')
  const value = { id: 'record' }
  let calls = 0
  function translate(data) {
    'use strict'
    assert.equal(this, undefined)
    calls++
    return data.result
  }
  const lang = { translate, value, zero: 0, falsy: false, nil: null }
  const i18n = new I18n('en', { en: lang })
  assert.equal(i18n.t('translate'), translate)
  assert.equal(i18n.t('translate', 0), translate)
  assert.equal(calls, 0)
  assert.equal(i18n.t('translate', { result: value }), value)
  assert.equal(i18n.t('translate', { result: false }), '')
  assert.equal(calls, 2)
  assert.equal(i18n.t('value', {}), value)
  for (const key of ['zero', 'falsy', 'nil', 'absent']) assert.equal(i18n.t(key, {}), '')
})

test('I18n retains Class prototype, static helpers and receiver-based initialization', () => {
  const I18n = load('I18n')
  const lang = { en: { yes: 'Yes' } }
  const i18n = new I18n('en', lang)
  const host = Object.create(I18n.prototype)
  assert.equal(I18n.name, 'I18n')
  assert.equal(i18n.constructor, I18n)
  assert.equal(i18n.toString(), 'I18n')
  for (const key of ['initialize', 'set', 't', 'locale']) {
    assert.equal(Object.prototype.propertyIsEnumerable.call(I18n.prototype, key), true)
  }
  for (const key of ['extend', 'inherits', 'methods', 'statics']) assert.equal(typeof I18n[key], 'function')
  assert.equal(I18n.call(host, 'en', lang), host)
  assert.equal(host.t('yes'), 'Yes')
  const Child = I18n.extend({ title() { return this.t('yes') } })
  const child = new Child('en', lang)
  assert.ok(child instanceof I18n)
  assert.equal(child.title(), 'Yes')
})

test('fuzzySearch ranks complete subsequences by distance, keeps ties and returns the original records', () => {
  const fuzzySearch = load('fuzzySearch')
  const commands = ['axB', 'a-b', 'ab', 'BA', 'BxxA', 'ab', 'aaab', 'a' + 'x'.repeat(32) + 'b']
    .map((title, id) => Object.freeze({ title, id, handler() { return id } }))
  Object.freeze(commands)
  const result = fuzzySearch('Ab', commands, { key: 'title' })
  const ids = [2, 5, 0, 1, 6, 7]
  assert.deepEqual(result.map(match => match.id), ids)
  for (const [index, id] of ids.entries()) assert.equal(result[index], commands[id])
  assert.equal(result[0].handler(), 2)
  assert.deepEqual(commands.map(command => command.id), [0, 1, 2, 3, 4, 5, 6, 7])
  assert.deepEqual(fuzzySearch('oo', ['one', 'foo', 'o-o', 'oo', 'nope']), ['oo', 'foo', 'o-o'])
})

test('fuzzySearch preserves case rules, UTF-16 matching and equal-length boxed string behavior', () => {
  const fuzzySearch = load('fuzzySearch')
  const same = new String('ab')
  const longer = new String('aab')
  assert.deepEqual(fuzzySearch('ab', [same, longer, 'ab']), [same, 'ab', longer])
  assert.deepEqual(fuzzySearch('ab', [same, longer, 'ab'], { caseSensitive: true }), ['ab', longer])
  assert.deepEqual(fuzzySearch('i', ['İ', 'i', 'I']), ['i', 'I', 'İ'])
  assert.deepEqual(fuzzySearch('i', ['İ', 'i', 'I'], { caseSensitive: true }), ['i'])
  assert.deepEqual(fuzzySearch('\ud83d', ['x', '😀', '\ud83d', '😃']), ['\ud83d', '😀', '😃'])
  assert.deepEqual(fuzzySearch('', ['abcd', '', 'a', 'xy', 'b']), ['', 'a', 'b', 'xy', 'abcd'])
})

test('fuzzySearch resolves keyed labels without coercing truthy non-strings or cloning path arrays', () => {
  const fuzzySearch = load('fuzzySearch')
  const literal = { 'meta.name': 'x', meta: { name: 'other' } }
  const nested = { meta: { name: 'x' } }
  const missing = { meta: { name: 0 } }
  assert.deepEqual(fuzzySearch('x', [literal, nested, missing, 'x'], { key: 'meta.name' }), [literal, nested, 'x'])
  assert.deepEqual(fuzzySearch('', [nested, missing], { key: 'meta.name' }), [missing, nested])
  const path = ['meta', 'name']
  assert.equal(fuzzySearch('x', [nested], { key: path })[0], nested)
  assert.deepEqual(path, [])
  assert.throws(() => fuzzySearch('x', [nested, nested], { key: ['meta', 'name'] }), TypeError)
  assert.throws(() => fuzzySearch('no match', [nested, { meta: { name: 7 } }], { key: 'meta.name' }), TypeError)
  assert.throws(() => fuzzySearch('x', [nested]), TypeError)
  assert.throws(() => fuzzySearch('x', ['x'], null), TypeError)
})

test('levenshtein counts UTF-16 insertions, deletions and substitutions without transposition', () => {
  const levenshtein = load('levenshtein')
  const cases = [
    ['', '', 0], ['', '😀', 2], ['😀', '😃', 1], ['🍎', '🧪', 2], ['\ud83d', '😀', 1],
    ['ab', 'ba', 2], ['kitten', 'sitting', 3], ['a\u0301', 'á', 2], ['我很好', '我非常好', 2],
  ]
  for (const [a, b, distance] of cases) {
    assert.equal(levenshtein(a, b), distance, `${a} -> ${b}`)
    assert.equal(levenshtein(b, a), distance, `${b} -> ${a}`)
  }
  const prefix = 'p'.repeat(4096)
  const suffix = 's'.repeat(4096)
  assert.equal(levenshtein(prefix + 'x' + suffix, prefix + 'y' + suffix), 1)
  assert.equal(levenshtein(prefix + suffix, prefix + '123' + suffix), 3)
  assert.equal(levenshtein(new String('cat'), 'cat'), 0)
})
