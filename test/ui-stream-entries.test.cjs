// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { JSDOM } = require('jsdom')

test('stream packages expose callable CommonJS, native ES modules, types and scoped asset-free CSS', async () => {
  const dom = new JSDOM('<!doctype html><body></body>')
  global.window = dom.window
  global.document = dom.window.document
  try {
    for (const prefix of [
      'ui-virtual-list',
      'ui-log-viewer',
      'ui-performance-monitor',
    ]) {
      const name = '@scrcpy-plus/' + prefix
      assert.equal(typeof require(name), 'function', name)
      assert.equal(require(name).default, require(name))
      assert.equal(typeof (await import(name)).default, 'function')
      const packagePath = require.resolve(name + '/package.json')
      const pkg = require(packagePath)
      for (const entry of ['.', './react'].filter((e) => pkg.exports[e])) {
        assert.ok(
          fs.existsSync(
            path.join(path.dirname(packagePath), pkg.exports[entry].types),
          ),
        )
      }
      if (pkg.exports['./react']) {
        assert.equal(typeof require(name + '/react').default, 'function')
        assert.equal(typeof (await import(name + '/react')).default, 'function')
      }
      const file = require.resolve(name + '/css')
      assert.equal(file, require.resolve(name + '/' + prefix + '.css'))
      assert.doesNotMatch(fs.readFileSync(file, 'utf8'), /url\(|@font-face/i)
    }
  } finally {
    delete global.window
    delete global.document
    dom.window.close()
  }
})
