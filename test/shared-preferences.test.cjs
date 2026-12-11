// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const { test } = require('node:test')
const vm = require('node:vm')
const fs = require('node:fs')
const { buildSync, transformSync } = require('esbuild')

test('theme preference writes notify windows even if the effective color stays the same', () => {
  const nativeTheme = new EventEmitter()
  const store = new EventEmitter()
  store.get = () => 'obsolete'
  const events = [], handlers = {}
  const updateWindowEvents = []
  const getTheme = () => nativeTheme.themeSource === 'system' ? 'light' : nativeTheme.themeSource
  const imports = {
    electron: { nativeTheme },
    '../../../main/lib/store': { getSettingsStore: () => store },
    '../../../main/window/update': { notifyUpdateWindowTheme: () => updateWindowEvents.push(getTheme()) },
    './util': { getTheme, handleEvent: (key, handler) => { handlers[key] = handler } },
    './window': { sendAll: channel => events.push(channel) },
  }
  const module = { exports: {} }
  const code = fs.readFileSync('src/share/main/lib/theme.ts', 'utf8')
  vm.runInNewContext(transformSync(code, { loader: 'ts', format: 'cjs' }).code, {
    module, exports: module.exports, require: id => imports[id],
  })
  module.exports.init()
  assert.equal(nativeTheme.themeSource, 'system')
  assert.equal(handlers.getTheme(), 'light')
  store.emit('change', 'theme', 'light')
  assert.deepEqual(events, ['updateTheme'])
  nativeTheme.emit('updated')
  store.emit('change', 'language', 'zh-CN')
  assert.deepEqual(events, ['updateTheme'])
  store.emit('change', 'theme', 'dark')
  assert.equal(handlers.getTheme(), 'dark')
  store.emit('change', 'theme', 'system')
  nativeTheme.emit('updated')
  assert.deepEqual(events, Array(4).fill('updateTheme'))
  assert.deepEqual(updateWindowEvents, ['light', 'dark', 'light', 'light'])
})

test('named loggers share the level and preserve severity, arguments and filtered events', () => {
  const { text } = buildSync({
    entryPoints: ['src/share/common/log.ts'], bundle: true, platform: 'node',
    format: 'cjs', write: false, define: { 'import.meta.env.MODE': '"production"' },
  }).outputFiles[0]
  const output = []
  const module = { exports: {} }
  const console = Object.fromEntries(['log', 'trace', 'info', 'warn', 'error'].map(
    method => [method, (...args) => output.push([method, ...args])],
  ))
  vm.runInNewContext(text, { module, exports: module.exports, console, require })
  const log = module.exports.default
  const logger = log('device')
  const events = []
  logger.on('all', type => events.push(type))
  logger.debug('filtered')
  const detail = { state: 42 }
  logger.warn('message', detail)
  log.setLevel('error')
  logger.info('filtered')
  log('second').warn('filtered')
  log.setLevel(1)
  log('third').debug('visible')
  assert.deepEqual(events, ['debug', 'warn', 'info'])
  assert.equal(output.length, 2)
  assert.match(output[0][1], /^\d{2}:\d{2}:\d{2}\.\d{3}$/)
  assert.deepEqual(output[0], ['warn', output[0][1], 'W', 'device:', 'message', detail])
  assert.deepEqual(output[1], ['log', output[1][1], 'D', 'third:', 'visible'])
})
