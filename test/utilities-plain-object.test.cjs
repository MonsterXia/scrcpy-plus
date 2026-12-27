// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { test } = require('node:test')
const vm = require('node:vm')

test('plain objects use the constructor prototype across realms and preserve lookup errors', () => {
  const isPlainObj = require('@scrcpy-plus/utilities/isPlainObj')
  assert.equal(isPlainObj(vm.runInNewContext('({ x: 1 })')), true)
  for (const value of [null, undefined, 42, Object.create(null), new Date(), [], () => {}]) {
    assert.equal(isPlainObj(value), false)
  }
  assert.equal(isPlainObj({ constructor: {} }), false)
  const error = new Error('constructor getter failed')
  assert.throws(() => isPlainObj({ get constructor() { throw error } }), e => e === error)
  assert.throws(() => isPlainObj({ constructor: () => {} }), TypeError)
})

test('plain-object classification follows the selected array predicate in both indexes', async t => {
  const { buildUtilities } = await import('../script/lib/utilities-build.mjs')
  const root = path.dirname(require.resolve('@scrcpy-plus/utilities/node'))
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'utilities-plain-object-test-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  fs.mkdirSync(path.join(dir, 'src'))
  for (const name of ['isPlainObj', 'isObj', 'isArr', 'isFn', 'has', 'objToStr']) {
    const file = name + '.ts'
    fs.copyFileSync(path.join(root, 'src', file), path.join(dir, 'src', file))
  }
  const tagged = { [Symbol.toStringTag]: 'Array' }
  assert.equal(require('@scrcpy-plus/utilities/isPlainObj')(tagged), true)
  buildUtilities(dir, { testMode: true })
  const deep = require(path.join(dir, 'isPlainObj'))
  assert.equal(deep(tagged), false)
  assert.equal(deep({}), true)
  for (const env of ['node', 'browser']) assert.equal(require(path.join(dir, env)).isPlainObj, deep)
})
