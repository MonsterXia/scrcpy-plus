const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const fs = require('node:fs')
const path = require('node:path')
const { test } = require('node:test')
const vm = require('node:vm')
const { transformSync } = require('esbuild')

function fixture() {
  const channels = new Map()
  const windows = []
  const events = []
  const writes = []
  const process = new EventEmitter()
  for (const name of ['stdout', 'stderr']) {
    process[name] = {
      write(data, encoding, callback) {
        assert.equal(this, process[name])
        writes.push({ name, data })
        const done = typeof encoding === 'function' ? encoding : callback
        if (done) done()
        return name === 'stdout'
      },
    }
  }
  const windowApi = {
    create(options) {
      const win = Object.assign(new EventEmitter(), {
        options, destroyed: false, focuses: 0,
        webContents: { send: (...args) => events.push([options.name, ...args]), isDestroyed: () => win.destroyed },
        focus() {
          assert.equal(this.destroyed, false, 'only a live log window may be focused')
          this.focuses++
        },
        isDestroyed() { return this.destroyed },
        destroy() {
          if (!this.destroyed) {
            this.destroyed = true
            this.emit('closed')
          }
        },
      })
      windows.push(win)
      return win
    },
    loadPage(win, query) { win.page = query.page },
    sendTo(...args) { events.push(args) },
  }
  const filename = path.resolve('src/share/main/window/terminal.ts')
  const code = transformSync(fs.readFileSync(filename, 'utf8'), { loader: 'ts', format: 'cjs' }).code
  const module = { exports: {} }
  vm.runInNewContext(code, {
    module, exports: module.exports, Buffer, console, process,
    require(id) {
      if (id.endsWith('/lib/window')) return windowApi
      if (id === 'electron') return { ipcMain: { handle(channel, callback) {
        assert.equal(channels.has(channel), false, 'register an IPC handler only once')
        channels.set(channel, callback)
      } } }
      return require(id)
    },
  }, { filename })
  return { terminal: module.exports, windows, process, events, writes, channels }
}

test('the log window focuses only a live singleton and can reopen after direct destruction', () => {
  const { terminal, windows } = fixture()
  terminal.init()
  terminal.showWin()
  terminal.showWin()
  assert.equal(windows.length, 1)
  assert.equal(windows[0].page, 'terminal')
  assert.equal(windows[0].focuses, 1)
  windows[0].destroy()
  terminal.showWin()
  assert.equal(windows.length, 2)
  assert.equal(windows[1].page, 'terminal')
})

test('initializing twice keeps stream callbacks, backpressure and log events single', () => {
  const { terminal, process, writes, events, channels } = fixture()
  terminal.init()
  terminal.init()
  terminal.showWin()
  let callbacks = 0
  assert.equal(process.stdout.write('one\n', 'utf8', () => callbacks++), true)
  const bytes = Buffer.from('中文\n')
  assert.equal(process.stderr.write(bytes, () => callbacks++), false)
  assert.equal(callbacks, 2)
  assert.deepEqual(writes, [{name:'stdout',data:'one\n'}, {name:'stderr',data:bytes}])
  assert.deepEqual(events.filter(row => row[1] === 'addLog'), [
    ['terminal', 'addLog', 'one\n'],
    ['terminal', 'addLog', '中文\n'],
  ])
  assert.deepEqual(Array.from(channels.get('getLogs')()), ['one\n', '中文\n'])
  assert.equal(channels.get('clearLogs')(), 0)
  assert.deepEqual(Array.from(channels.get('getLogs')()), [])
})

test('opening the tool directly makes its read and clear handlers available', () => {
  const { terminal, channels } = fixture()
  terminal.showWin()
  assert.deepEqual(Array.from(channels.get('getLogs')()), [])
  assert.equal(channels.get('clearLogs')(), 0)
})

test('only the requesting log window receives its stream ordering marker', () => {
  const { terminal, windows, events, channels } = fixture()
  terminal.init()
  terminal.showWin()
  const sender = windows[0].webContents
  const other = { send() { assert.fail('another window received a private stream marker') } }
  channels.get('getLogs')({sender: other}, 'not-a-log-read')
  channels.get('getLogs')({sender})
  channels.get('getLogs')({sender}, 'read-snapshot')
  channels.get('clearLogs')({sender}, 'clear-snapshot')
  assert.deepEqual(events, [
    ['terminal', 'terminalLogBoundary', 'read-snapshot'],
    ['terminal', 'terminalLogBoundary', 'clear-snapshot'],
  ])
})

test('a show requested during a close is replayed only after the old window closes', () => {
  const { terminal, windows } = fixture()
  terminal.showWin()
  const first = windows[0]
  first.emit('close', { defaultPrevented: false })
  terminal.showWin()
  terminal.showWin()
  assert.equal(windows.length, 1)
  first.destroy()
  assert.equal(windows.length, 2)
  assert.equal(windows[1].page, 'terminal')
  windows[1].emit('close', { defaultPrevented: false })
  windows[1].destroy()
  assert.equal(windows.length, 2, 'ordinary close stays closed')
})

test('a cancelled close ignores its reopen request and later destruction stays final', () => {
  const { terminal, windows } = fixture()
  terminal.showWin()
  const first = windows[0]
  const event = { defaultPrevented: false }
  first.emit('close', event)
  terminal.showWin()
  event.defaultPrevented = true
  terminal.showWin()
  assert.equal(windows.length, 1)
  first.destroy()
  assert.equal(windows.length, 1)
})

test('show restores a minimized log window before requesting focus', () => {
  const { terminal, windows } = fixture()
  terminal.showWin()
  const first = windows[0]
  let minimized = true
  first.isMinimized = () => minimized
  first.restore = () => { minimized = false }
  first.focus = () => assert.equal(minimized, false)
  terminal.showWin()
  assert.equal(windows.length, 1)
  assert.equal(minimized, false)
})
