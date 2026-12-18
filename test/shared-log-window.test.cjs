const assert = require('node:assert/strict')
const { spawn } = require('node:child_process')
const { EventEmitter, once } = require('node:events')
const { format } = require('node:util')
const { test } = require('node:test')
const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const { setup, load } = require('./helpers/workspace-renderer.cjs')
setup()

function fixture({ filePath = 'chosen-log.txt', filesystem } = {}) {
  const channels = new Map()
  const windows = []
  const events = []
  const writes = []
  const process = new EventEmitter()
  for (const name of ['stdout', 'stderr']) {
    process[name] = Object.assign(new EventEmitter(), {
      write(data, encoding, callback) {
        assert.equal(this, process[name])
        writes.push({ name, data })
        const done = typeof encoding === 'function' ? encoding : callback
        if (done) done()
        return name === 'stdout'
      },
    })
  }
  const windowApi = {
    create(options) {
      const win = Object.assign(new EventEmitter(), {
        options, destroyed: false, focuses: 0,
        webContents: {
          mainFrame: {},
          send: (...args) => events.push([options.name, ...args]),
          isDestroyed: () => win.destroyed,
        },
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
  const saves = [], writesToDisk = []
  const dialogResult = { canceled: false, filePath }
  const writeDiagnostic = (...args) => process.stderr.write(format(...args) + '\n')
  const console = { warn: writeDiagnostic, error: writeDiagnostic }
  const terminal = load('src/share/main/window/terminal.ts', {
    '../lib/window': windowApi,
    '../../common/i18n': { t: key => key },
    'node:fs/promises': filesystem ?? {
      mkdtemp: async () => 'fixture-staging',
      writeFile: async (...args) => writesToDisk.push(args),
      rename: async () => {},
      rm: async () => {},
    },
    electron: {
      ipcMain: { handle(channel, callback) {
        assert.equal(channels.has(channel), false, 'register an IPC handler only once')
        channels.set(channel, callback)
      } },
      dialog: { showSaveDialog: async (...args) => { saves.push(args); return dialogResult } },
    },
  }, { Buffer, console, process })
  return { terminal, windows, process, console, events, writes, channels, saves, writesToDisk, dialogResult }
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

test('export accepts only the log window main frame and writes UTF-8 after the user picks a destination', async () => {
  const { terminal, windows, channels, saves, writesToDisk, dialogResult } = fixture()
  terminal.showWin()
  const save = channels.get('saveApplicationLogs')
  assert.equal(typeof save, 'function')
  const sender = windows[0].webContents
  await assert.rejects(save({ sender, senderFrame: {} }, 'intercepted'))
  assert.deepEqual(saves, [])
  const event = { sender, senderFrame: sender.mainFrame }
  const text = '12:00:00.000 W app: 中文'
  assert.equal(await save(event, text), true)
  assert.equal(saves[0][0], windows[0])
  assert.equal(saves[0][1].defaultPath, 'scrcpy-plus-logs.txt')
  assert.deepEqual(writesToDisk.map(([file, data]) => [file, data]), [[path.join('fixture-staging', 'export'), text]])
  dialogResult.canceled = true
  assert.equal(await save(event, 'discarded'), false)
  assert.equal(writesToDisk.length, 1)
})

test('application log export preserves an approved existing file after a partial write fails', async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'scrcpy-app-logs-'))
  t.after(() => fs.rm(directory, { recursive: true, force: true }))
  const filePath = path.join(directory, 'existing.txt')
  await fs.writeFile(filePath, 'previous log')
  let fail = true
  const f = fixture({ filePath, filesystem: { ...fs, async writeFile(file, data, options) {
    if (!fail) return fs.writeFile(file, data, options)
    await fs.writeFile(file, 'partial', options)
    throw Error('synthetic disk failure')
  } } })
  f.terminal.showWin()
  const sender = f.windows[0].webContents
  const event = { sender, senderFrame: sender.mainFrame }
  const save = f.channels.get('saveApplicationLogs')
  await assert.rejects(save(event, 'replacement'), /synthetic disk failure/)
  assert.equal(await fs.readFile(filePath, 'utf8'), 'previous log')
  assert.deepEqual(await fs.readdir(directory), ['existing.txt'])
  fail = false
  assert.equal(await save(event, 'replacement'), true)
  assert.equal(await fs.readFile(filePath, 'utf8'), 'replacement')
  assert.deepEqual(await fs.readdir(directory), ['existing.txt'])
})

test('log history retains recent output within its size limit', () => {
  const { terminal, process, channels } = fixture()
  terminal.init()
  terminal.showWin()
  process.stdout.write('old diagnostic\n')
  process.stdout.write('a'.repeat(512 * 1024))
  process.stderr.write('recent exception\n')
  const text = channels.get('getLogs')().join('')
  assert.ok(text.length <= 512 * 1024)
  assert.ok(text.endsWith('recent exception\n'))
  assert.equal(text.includes('old diagnostic'), false)
})

test('log capture reconstructs split UTF-8 writes without mixing stdout and stderr', () => {
  const { terminal, process, channels } = fixture()
  terminal.init()
  terminal.showWin()
  const bytes = Buffer.from('日志\n')
  process.stdout.write(bytes.subarray(0, 1))
  process.stderr.write(Buffer.from('warning\n'))
  process.stdout.write(bytes.subarray(1))
  assert.deepEqual(Array.from(channels.get('getLogs')()), ['warning\n', '日志\n'])
})

test('direct console warnings and failures get log levels without changing console output', () => {
  const f = fixture()
  f.terminal.init()
  f.terminal.showWin()
  f.console.warn('ReplayKit fallback: %s', 'timeout')
  f.console.error('12:00:00.000 E mirror: Already classified')
  f.process.emit('unhandledRejection', 'unhandled startup failure')
  f.process.stderr.write('raw diagnostic\n')
  const logs = Array.from(f.channels.get('getLogs')())
  assert.match(logs[0], /^\d{2}:\d{2}:\d{2}\.\d{3} W console: ReplayKit fallback: timeout\n$/)
  assert.equal(logs[1], '12:00:00.000 E mirror: Already classified\n')
  assert.match(logs[2], /^\d{2}:\d{2}:\d{2}\.\d{3} E console: unhandled startup failure\n$/)
  assert.equal(logs[3], 'raw diagnostic\n')
  assert.equal(f.writes[0].data, 'ReplayKit fallback: timeout\n')
  assert.equal(f.writes[2].data, 'unhandled startup failure\n')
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

test('a detached stderr pipe cannot send the terminal into an uncaught exception loop', async () => {
  const child = spawn(process.execPath, ['-e', `
    const { errorMonitor } = require('node:events')
    const load = require('./test/helpers/load-automation.cjs')
    const terminal = load('src/share/main/window/terminal.ts', {
      electron: {}, '../lib/window': {}, '../../common/i18n': {},
    })
    let uncaught = 0
    // Bound the regression even if a nextTick loop starves the event loop.
    process.on('uncaughtExceptionMonitor', () => { if (++uncaught >= 8) process.exit(80) })
    terminal.init()
    process.stdin.once('data', () => {
      process.stderr.once(errorMonitor, error => {
        setImmediate(() => process.stdout.write(JSON.stringify({ code: error.code, uncaught })))
      })
      process.stderr.write('detached')
    })
    process.stderr.write('ready')
  `], { cwd: path.resolve(__dirname, '..'), timeout: 10000, killSignal: 'SIGKILL' })
  let output = '', startup = ''
  child.stdout.on('data', data => { output += data })
  child.stderr.on('data', data => {
    startup += data
    if (!startup.includes('ready')) return
    child.stderr.once('close', () => child.stdin.end('go'))
    child.stderr.destroy()
  })
  const [code, signal] = await once(child, 'close')
  assert.equal(signal, null)
  assert.equal(code, 0, startup)
  const result = JSON.parse(output)
  assert.equal(result.uncaught, 0)
  // Windows named pipes may report a different disconnect error.
  if (process.platform === 'win32') assert.ok(result.code)
  else assert.equal(result.code, 'EPIPE')
})

test('stream failures do not echo back to the terminal and unrelated errors remain visible', () => {
  const { terminal, process, writes, channels, events } = fixture()
  terminal.init()
  terminal.init()
  terminal.showWin()
  for (const stream of [process.stdout, process.stderr]) {
    assert.equal(stream.listenerCount('error'), 1)
    const broken = Object.assign(Error('broken pipe'), { code: 'EPIPE' })
    let observed
    stream.once('error', error => { observed = error })
    stream.emit('error', broken)
    assert.equal(observed, broken)
  }
  assert.deepEqual(writes, [])
  assert.deepEqual(Array.from(channels.get('getLogs')()), [])
  process.stderr.emit('error', Object.assign(Error('disk is full'), { code: 'ENOSPC' }))
  assert.deepEqual(writes, [])
  assert.match(channels.get('getLogs')()[0], / E stderr: Error: disk is full/)
  assert.equal(events[0][2], channels.get('getLogs')()[0])
  process.emit('uncaughtException', Object.assign(Error('device connection'), { code: 'EPIPE' }))
  assert.match(writes[0].data, /device connection/)
  assert.match(channels.get('getLogs')()[1], / E console: Error: device connection/)
})

test('opening the tool directly makes its read and clear handlers available', () => {
  const { terminal, channels } = fixture()
  terminal.showWin()
  assert.deepEqual(Array.from(channels.get('getLogs')()), [])
  assert.equal(channels.get('clearLogs')(), 0)
})

test('desktop bridge reads the same history with or without a private stream marker', async () => {
  const { terminal, windows, process, channels } = fixture()
  terminal.init()
  process.stdout.write('first\n')
  process.stderr.write('第二条\n')
  terminal.showWin()
  const sender = windows[0].webContents
  const ipcRenderer = new EventEmitter()
  ipcRenderer.invoke = async (channel, ...args) => channels.get(channel)({ sender }, ...args)
  sender.send = (channel, ...args) => ipcRenderer.emit(channel, {}, ...args)
  const electron = { ipcRenderer }
  const main = load('src/preload/main.ts', {
    electron,
    'share/preload/main': load('src/share/preload/main.ts', { electron }),
    'share/preload/util': load('src/share/preload/util.ts', { electron }),
  }).default
  const markers = []
  const unsubscribe = main.on('terminalLogBoundary', (...args) => markers.push(args))
  const other = { send() { assert.fail('another window received a private stream marker') } }
  channels.get('getLogs')({ sender: other }, 'not-a-log-read')
  const history = ['first\n', '第二条\n']
  assert.deepEqual(Array.from(await main.getLogs()), history)
  assert.deepEqual(markers, [])
  assert.deepEqual(Array.from(await main.getLogs('read-snapshot')), history)
  assert.equal(await main.clearLogs('clear-snapshot'), 0)
  unsubscribe()
  assert.deepEqual(Array.from(await main.getLogs('after-unsubscribe')), [])
  assert.deepEqual(markers, [['read-snapshot'], ['clear-snapshot']])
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
