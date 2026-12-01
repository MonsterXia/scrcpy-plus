const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const { test } = require('node:test')
const { transformSync } = require('esbuild')

function fixture() {
  const windows = []
  const loads = []
  const messages = []
  const factory = {
    create() {
      const win = new EventEmitter()
      win.isDestroyed = () => Boolean(win.destroyed)
      win.isMinimized = () => Boolean(win.minimized)
      win.restore = () => { win.minimized = false }
      win.focus = () => { win.focused = true }
      win.webContents = Object.assign(new EventEmitter(), {
        isDestroyed: win.isDestroyed,
        send(channel, value) {
          assert.equal(win.isDestroyed(), false)
          messages.push([win, channel, value])
        },
      })
      win.finishClose = () => {
        win.destroyed = true
        win.emit('closed')
      }
      windows.push(win)
      return win
    },
    getWin() {
      const win = windows.at(-1)
      return win && !win.isDestroyed() ? win : undefined
    },
    loadPage(win, query) { loads.push({ win, query }) },
  }
  const file = path.resolve('src/share/main/window/video.ts')
  const code = transformSync(fs.readFileSync(file, 'utf8'), { format: 'cjs', loader: 'ts' }).code
  const module = { exports: {} }
  vm.runInNewContext(code, {
    module, exports: module.exports, queueMicrotask,
    require(id) {
      if (id.endsWith('/lib/window')) return factory
      throw new Error('Unexpected dependency ' + id)
    },
  }, { filename: file })
  return { ...module.exports, windows, loads, messages }
}

test('the latest URL is replayed to its own live video window', () => {
  const { showWin, windows, loads, messages } = fixture()
  showWin('first')
  const old = windows[0]
  old.minimized = true
  showWin('latest')
  assert.ok(old.focused)
  assert.equal(old.minimized, false)
  old.webContents.emit('did-finish-load')
  assert.deepEqual(messages.at(-1), [old, 'setVideoUrl', 'latest'])
  assert.equal(loads.length, 1)
  assert.equal(loads[0].query.page, 'video')
  assert.equal(loads[0].query.videoUrl, 'first')
  old.finishClose()
  showWin('new document')
  const fresh = windows[1]
  const previous = messages.length
  old.webContents.emit('did-finish-load')
  assert.equal(messages.length, previous)
  fresh.webContents.emit('did-finish-load')
  assert.deepEqual(messages.at(-1), [fresh, 'setVideoUrl', 'new document'])
})

test('a request during close opens the latest video when the old window is gone', () => {
  const { showWin, windows, loads } = fixture()
  showWin('first')
  const old = windows[0]
  old.emit('close', { defaultPrevented: false })
  showWin('second')
  showWin('latest')
  old.finishClose()
  assert.equal(windows.length, 2)
  assert.equal(loads[1].query.videoUrl, 'latest')
})

test('a cancelled close delivers a pending video to the original document', async () => {
  const { showWin, windows, messages } = fixture()
  showWin('first')
  const win = windows[0]
  const event = { defaultPrevented: false }
  win.emit('close', event)
  showWin('latest')
  event.defaultPrevented = true
  await Promise.resolve()
  assert.equal(windows.length, 1)
  assert.deepEqual(messages.at(-1), [win, 'setVideoUrl', 'latest'])
})
