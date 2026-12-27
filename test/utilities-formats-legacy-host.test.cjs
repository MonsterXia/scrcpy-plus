// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { test } = require('node:test')
const vm = require('node:vm')

const packageDir = path.resolve(process.env.UTILITIES_TEST_PACKAGE || path.join(__dirname, '../vendor/packages/utilities'))

function legacyModules(missing) {
  const context = vm.createContext({ window: {}, document: { nodeType: 9 } })
  assert.equal(vm.runInContext(`delete ${missing}; typeof ${missing}`, context), 'undefined')
  const cache = new Map()

  function load(name) {
    if (cache.has(name)) return cache.get(name).exports
    const filename = path.join(packageDir, name + '.js')
    const module = { exports: {} }
    cache.set(name, module)
    const run = vm.compileFunction(fs.readFileSync(filename, 'utf8'), ['module', 'exports', 'require'], {
      filename,
      parsingContext: context,
    })
    run(module, module.exports, dependency => {
      assert.match(dependency, /^\.\/[\w$]+$/)
      return load(dependency.slice(2))
    })
    return module.exports
  }

  return load
}

test('easing exports its curves without Object.keys', () => {
  const easing = legacyModules('Object.keys')('easing')
  assert.equal(easing.linear(0.5), 0.5)
  assert.equal(easing.inOutQuad(0.25), 0.125)
  assert.equal(easing.outInExpo(0.5), 0.5)
})

test('Tween loads and interpolates a named easing without Object.keys', () => {
  const Tween = legacyModules('Object.keys')('Tween')
  const target = { x: 0 }
  const tween = new Tween(target).to({ x: 20 }, 100, 'inQuad')
  assert.equal(tween.progress(0.5), tween)
  assert.equal(target.x, 5)
})

test('Color parses abbreviated hex, full hex and both RGB forms without Array.prototype.map', () => {
  const { parse } = legacyModules('Array.prototype.map')('Color')
  for (const [input, val] of [
    ['#abc', [170, 187, 204, 1]],
    ['#0102ff', [1, 2, 255, 1]],
    ['rgb(1, 2, 3)', [1, 2, 3, 1]],
    ['rgba(100%, 0%, 20%, 0.5)', [255, 0, 51, 0.5]],
  ]) {
    assert.deepEqual(structuredClone(parse(input)), { val, model: 'rgb' })
  }
})

test('moment returns local calendar fields without Array.prototype.map', () => {
  const moment = legacyModules('Array.prototype.map')('moment')
  const date = moment('2024-01-02')
  assert.deepEqual(structuredClone(date.toArray()), [2024, 0, 2, 0, 0, 0, 0])
  date.hour(14).minute(5).second(6).millisecond(7)
  assert.deepEqual(structuredClone(date.toArray()), [2024, 0, 2, 14, 5, 6, 7])
})

for (const method of ['map', 'filter', 'every']) {
  test(`table parses and renders without Array.prototype.${method}`, () => {
    const table = legacyModules('Array.prototype.' + method)('table')
    const text = '┌───┬───┐\n│ x │ y │\n├───┼───┤\n│ a │ b │\n└───┴───┘'
    const cells = [['x', 'y'], ['a', 'b']]
    assert.deepEqual(structuredClone(table.parse(text)), cells)
    assert.equal(table(cells), text)
  })
}

test('parseHtml closes tags from the top of the stack without Array.prototype.lastIndexOf', () => {
  const parseHtml = legacyModules('Array.prototype.lastIndexOf')('parseHtml')
  const events = []
  parseHtml('<div>x</div><div><div><b>y</div>z</div></absent><i>', {
    start: name => events.push(['start', name]),
    text: text => events.push(['text', text]),
    end: name => events.push(['end', name]),
  })
  assert.deepEqual(events, [
    ['start', 'div'], ['text', 'x'], ['end', 'div'],
    ['start', 'div'], ['start', 'div'], ['start', 'b'], ['text', 'y'],
    ['end', 'b'], ['end', 'div'], ['text', 'z'], ['end', 'div'],
    ['start', 'i'], ['end', 'i'],
  ])
})
