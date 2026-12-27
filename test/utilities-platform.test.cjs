// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { test } = require('node:test')
const vm = require('node:vm')
const { buildSync } = require('esbuild')

// Bundle the same deep imports used by the renderer and the Node packaging scripts.
const { text: bundle } = buildSync({
  stdin: { contents: `
    export { default as detectOs } from '@scrcpy-plus/utilities/detectOs'
    export { default as isMac } from '@scrcpy-plus/utilities/isMac.js'
    export { default as isWindows } from '@scrcpy-plus/utilities/isWindows.js'
    export { default as isNode } from '@scrcpy-plus/utilities/isNode'
    export { default as isBrowser } from '@scrcpy-plus/utilities/isBrowser'
    export { default as objToStr } from '@scrcpy-plus/utilities/objToStr'
    export { getPlatform } from './src/share/common/util'
  `, resolveDir: process.cwd() },
  bundle: true, write: false, platform: 'browser', format: 'iife', globalName: 'api',
  define: { 'import.meta.env.MODE': '"production"' },
}).outputFiles[0]

function load(globals = {}) {
  return vm.runInNewContext(bundle + '\napi', globals)
}

function host(platform, OSTYPE) {
  return { platform, env: { OSTYPE }, [Symbol.toStringTag]: 'process' }
}

test('platform flags and the shared platform label agree across Node hosts and shell overrides', () => {
  for (const [platform, shell, expected] of [
    ['darwin', '', 'os x'], ['win32', '', 'windows'], ['linux', '', 'linux'],
    ['android', '', 'unknown'], ['aix', '', 'unknown'], ['linux', 'msys', 'windows'],
    ['darwin', 'cygwin', 'windows'], ['linux', 'MSYS', 'linux'],
  ]) {
    const api = load({ process: host(platform, shell) })
    assert.equal(api.isNode, true)
    assert.equal(api.isBrowser, false)
    assert.equal(api.detectOs(), expected)
    assert.equal(api.isMac, expected === 'os x')
    assert.equal(api.isWindows, expected === 'windows')
    assert.equal(api.getPlatform(), expected === 'os x' ? 'mac' : expected)
  }
})

test('browser UA takes precedence in Electron, while flags retain their import-time values', () => {
  const navigator = { userAgent: 'Macintosh' }
  const api = load({ window: {}, document: { nodeType: 9 }, navigator, process: host('win32') })
  assert.equal(api.isBrowser, true)
  assert.equal(api.isNode, true)
  assert.equal(api.getPlatform(), 'mac')
  assert.equal(api.isMac, true)
  navigator.userAgent = 'Linux; Android'
  assert.equal(api.detectOs(), 'android')
  assert.equal(api.detectOs(''), 'android')
  assert.equal(api.detectOs('iPad; like Mac OS X'), 'ios')
  navigator.userAgent = ''
  assert.equal(api.detectOs(), 'windows')
  assert.equal(api.isWindows, false)
  assert.equal(api.isMac, true)
})

test('user agent token precedence, workers and process shims match deep-import behaviour', () => {
  const api = load({ window: {}, document: { nodeType: 1 }, navigator: { userAgent: 'Windows' },
    process: { platform: 'win32' } })
  assert.equal(api.isNode, false)
  assert.equal(api.isBrowser, false)
  assert.equal(api.detectOs(), 'unknown')
  for (const [ua, expected] of [
    ['Windows Phone; Android', 'windows phone'], ['Win64; Android', 'windows'],
    ['Android; iPhone', 'android'], ['iPoD; Mac; Linux', 'ios'], ['Mac; Linux', 'os x'],
    ['linux x86_64', 'linux'], ['CrOS', 'unknown'], ['OS X', 'unknown'],
  ]) assert.equal(api.detectOs(ua), expected)
})

test('pack and resource ESM imports resolve to the values exposed by the Node package index', async () => {
  const nodeIndex = require('@scrcpy-plus/utilities')
  assert.equal((await import('@scrcpy-plus/utilities/isMac.js')).default, nodeIndex.isMac)
  assert.equal((await import('@scrcpy-plus/utilities/isWindows.js')).default, nodeIndex.isWindows)
  assert.equal(require('@scrcpy-plus/utilities/detectOs'), nodeIndex.detectOs)
})

test('object classification retains the intrinsic captured when the module loaded', () => {
  const realm = vm.createContext({})
  const api = load(realm)
  vm.runInContext("Object.prototype.toString = function() { return 'changed' }", realm)
  assert.equal(api.objToStr(3), '[object Number]')
  assert.equal(api.objToStr(null), '[object Null]')
  assert.equal(api.objToStr({ [Symbol.toStringTag]: 'Device' }), '[object Device]')
})
