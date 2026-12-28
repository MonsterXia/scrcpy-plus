// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const { test } = require('node:test')
const load = require('./helpers/load-automation.cjs')

test('Harmony tool IPC closes the old document on navigation and fences its receivers', () => {
  const handlers = new Map()
  const { initHarmonyToolDocument, registerHarmonyToolHandler } = load('src/main/lib/hdc/toolDocument.ts', {
    electron: { ipcMain: { handle: (name, fn) => handlers.set(name, fn) } },
    'share/common/util': { isDev: () => true },
    'share/main/lib/util': { resolve: filename => filename },
  })
  const sent = []
  const frame = () => ({ url: 'http://localhost:8080/', send: (...args) => sent.push(args) })
  const workspace = Object.assign(new EventEmitter(), { mainFrame: frame(), isDestroyed: () => false })
  initHarmonyToolDocument(workspace)
  registerHarmonyToolHandler('owner', owner => owner)
  const claim = (senderFrame = workspace.mainFrame) => handlers.get('owner')({ sender: workspace, senderFrame })
  assert.throws(() => claim(), /unavailable/)
  workspace.emit('did-navigate')
  const previousFrame = workspace.mainFrame
  const previous = claim()
  previous.send('first')
  workspace.emit('did-start-navigation', { isMainFrame: true, isSameDocument: true })
  assert.equal(claim(), previous)
  workspace.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false })
  assert.equal(previous.signal.aborted, true)
  assert.throws(() => claim(), /unavailable/)
  previous.send('stale')
  workspace.mainFrame = frame()
  workspace.emit('did-navigate')
  assert.throws(() => claim(previousFrame), /unavailable/)
  const next = claim()
  assert.notEqual(next, previous)
  next.send('next')
  workspace.emit('render-process-gone')
  assert.equal(next.signal.aborted, true)
  assert.deepEqual(sent, [['first'], ['next']])
  workspace.emit('did-navigate')
  const final = claim()
  workspace.emit('destroyed')
  assert.equal(final.signal.aborted, true)
  assert.throws(() => claim(), /unavailable/)
})
