// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const fs = require('node:fs')
const path = require('node:path')
const { test } = require('node:test')
const vm = require('node:vm')
const { transformSync } = require('esbuild')

function electronMetric(pid, type, percentCPUUsage, workingSetSize, creationTime) {
  return {
    pid,
    type,
    creationTime,
    cpu: { percentCPUUsage },
    memory: { workingSetSize },
  }
}

function loadProcessManager() {
  const handlers = new Map()
  const effects = []
  const debugWindows = []
  const extraMetrics = []
  let rendererCreationTime = 100
  let metricReads = 0
  let inspectorAddress = 'ws://127.0.0.1:443/session'
  let development = true

  const sender = Object.assign(new EventEmitter(), {
    id: 5,
    mainFrame: {},
    isDestroyed: () => false,
    getOSProcessId: () => 25,
    getTitle: () => 'Selected window',
    openDevTools: options => effects.push(['inspect', options.mode]),
  })
  class DebugWindow extends EventEmitter {
    constructor() {
      super()
      debugWindows.push(this)
    }
    async loadURL(url) {
      effects.push(['debug', url])
    }
  }

  const modules = {
    electron: {
      app: {
        getAppMetrics() {
          metricReads++
          return [
            electronMetric(10, 'Browser', 2.5, 4096, 50),
            electronMetric(25, 'Tab', 4, 1024, rendererCreationTime),
            ...extraMetrics,
          ]
        },
        quit: () => effects.push('quit'),
      },
      webContents: {
        getAllWebContents: () => [sender],
        fromId: id => id === sender.id ? sender : undefined,
      },
      BrowserWindow: DebugWindow,
      ipcMain: {
        handle(channel, handler) {
          assert.equal(handlers.has(channel), false, channel)
          handlers.set(channel, handler)
        },
      },
    },
    'node:os': { cpus: () => [1, 2, 3, 4] },
    'node:inspector': { url: () => inspectorAddress },
    '../../common/i18n': { t: key => key },
    '../../common/util': { isDev: () => development },
    '../lib/window': {
      create() {
        return Object.assign(new EventEmitter(), {
          isDestroyed: () => false,
          webContents: sender,
        })
      },
      loadPage() {},
    },
  }

  const filename = path.resolve(__dirname, '../src/share/main/window/process.ts')
  const { code } = transformSync(fs.readFileSync(filename, 'utf8'), {
    loader: 'ts',
    format: 'cjs',
  })
  const module = { exports: {} }
  vm.runInNewContext(code, {
    exports: module.exports,
    module,
    require: id => modules[id],
    URL,
    URLSearchParams,
    process: { pid: 10, kill: pid => effects.push(['signal', pid]) },
  }, { filename })
  const manager = module.exports
  manager.showWin()

  const owner = { sender, senderFrame: sender.mainFrame }
  return {
    manager,
    effects,
    debugWindows,
    extraMetrics,
    invoke: (channel, ...args) => handlers.get(channel)(owner, ...args),
    invokeForeign: (channel, ...args) =>
      handlers.get(channel)({ sender: {}, senderFrame: {} }, ...args),
    invokeSubframe: (channel, ...args) =>
      handlers.get(channel)({ sender, senderFrame: {} }, ...args),
    reuseRendererPid() { rendererCreationTime++ },
    metricReads: () => metricReads,
    configureInspector(isDevelopment, address) {
      development = isDevelopment
      inspectorAddress = address
    },
  }
}

test('list and totals share a pending sample, preserve provider order and retry failures', async () => {
  const { manager, invoke, metricReads } = loadProcessManager()
  const providerEvents = []
  let resume
  let fail = false

  manager.addProcess(async () => {
    providerEvents.push('begin')
    await new Promise(resolve => { resume = resolve })
    providerEvents.push('end')
  })
  manager.addProcess(async () => {
    providerEvents.push('extra')
    if (fail) throw new Error('provider failed')
    return { pid: 30, name: 'Worker', type: 'App', cpu: 2, memory: 128 }
  })

  const list = invoke('getProcessData')
  const totals = manager.getCpuAndMem()
  assert.equal(metricReads(), 1)
  assert.deepEqual(providerEvents, ['begin'])

  resume()
  const rows = await list
  assert.deepEqual(providerEvents, ['begin', 'end', 'extra'])
  assert.deepEqual(
    Array.from(rows, row => [
      row.pid, row.name, row.cpu, row.memory, row.webContentsId, row.managed, row.creationTime,
    ]),
    [
      [10, 'mainProcess', 10, 4096, undefined, true, 50],
      [25, 'Selected window', 16, 1024, 5, true, 100],
      [30, 'Worker', 2, 128, undefined, false, undefined],
    ],
  )
  assert.deepEqual({ ...await totals }, { cpu: 7, memory: 5248 })

  fail = true
  const failedSample = manager.getCpuAndMem()
  resume()
  await assert.rejects(failedSample, /provider failed/)

  fail = false
  const retry = invoke('getProcessData')
  resume()
  assert.equal((await retry).length, 3)
})

test('process actions reject unknown PIDs, foreign senders, subframes, external rows and PID reuse', async () => {
  const { manager, invoke, invokeForeign, invokeSubframe, reuseRendererPid, effects } =
    loadProcessManager()
  manager.addProcess(async () => ({
    pid: 30, name: 'Worker', type: 'Extra', cpu: 0, memory: 0,
  }))

  invoke('killProcess', 25)
  await invoke('getProcessData')
  for (const pid of [-1, 0, 1.25, 30, 123456]) invoke('killProcess', pid)
  invokeForeign('killProcess', 25)
  invokeSubframe('killProcess', 25)
  invokeForeign('openDevtools', 5)
  invoke('openDevtools', -1)
  invoke('killProcess', 25, 99)
  assert.deepEqual(effects, [])

  invoke('openDevtools', 5)
  reuseRendererPid()
  invoke('openDevtools', 5)
  invoke('killProcess', 25, 100)
  assert.deepEqual(effects, [['inspect', 'detach']])

  await invoke('getProcessData')
  invoke('killProcess', 25, 100)
  invoke('killProcess', 25, 101)
  invoke('killProcess', 25, 101)
  assert.deepEqual(effects, [['inspect', 'detach'], ['signal', 25]])

  invoke('killProcess', 10, 50)
  assert.equal(effects.at(-1), 'quit')
})

test('development debugging requires the existing loopback inspector of this process', () => {
  const { manager, configureInspector, invokeForeign, debugWindows, effects } = loadProcessManager()
  const unavailable = [
    [true, undefined],
    [true, 'ws://192.0.2.1:9229/id'],
    [false, 'ws://127.0.0.1:9229/id'],
  ]
  for (const [development, address] of unavailable) {
    configureInspector(development, address)
    manager.debugMainProcess()
  }
  assert.equal(debugWindows.length, 0)

  configureInspector(true, 'ws://127.0.0.1:41055/id')
  invokeForeign('debugMainProcess')
  assert.equal(debugWindows.length, 0)

  manager.debugMainProcess()
  const frontend = new URL(effects[0][1])
  assert.equal(frontend.protocol, 'devtools:')
  assert.equal(frontend.searchParams.get('ws'), '127.0.0.1:41055/id')
})

test('unnamed Electron rows stay blank and providers registered during a read join the next sample', async () => {
  const { manager, invoke, extraMetrics } = loadProcessManager()
  extraMetrics.push(electronMetric(99, 'GPU', 0, 400, 1000))
  extraMetrics.push({
    ...electronMetric(98, 'Utility', 0, 300, 900),
    serviceName: 'Background service',
  })
  let release
  let paused = true
  manager.addProcess(async () => {
    if (paused) await new Promise(resolve => { release = resolve })
    return { pid: 30, name: 'First', type: 'External', cpu: 0, memory: 0 }
  })

  const inProgress = invoke('getProcessData')
  manager.addProcess(async () => ({
    pid: 31, name: 'Second', type: 'External', cpu: 0, memory: 0,
  }))
  paused = false
  release()
  const initial = await inProgress
  assert.deepEqual(
    Array.from(initial, row => [row.pid, row.type, row.name]),
    [
      [10, 'Browser', 'mainProcess'],
      [25, 'Tab', 'Selected window'],
      [99, 'GPU', ''],
      [98, 'Utility', 'Background service'],
      [30, 'External', 'First'],
    ],
  )
  const next = await invoke('getProcessData')
  assert.deepEqual(Array.from(next, row => row.pid), [10, 25, 99, 98, 30, 31])
})
