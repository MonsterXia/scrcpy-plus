const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const { EventEmitter } = require('node:events')
const { transformSync } = require('esbuild')

// Execute the real window, IPC session coordinator, UiDriver subclass and
// uitest handlers. Only Electron, optional seeded drivers and transport are fake.
exports.screencastMain = function (
  send = async () => ({ sessionId: 'session' }),
  options = {},
) {
  const handlers = new Map(),
    modules = new Map(),
    drivers = new Map()
  const windows = [],
    attempts = [],
    deliveries = [],
    calls = []
  const sessions = new Map(),
    generations = new Map()
  let current,
    driver,
    mainShows = 0
  const errors = []
  const screencastStore = options.screencastStore ?? new Map()
  let endpoint = { host: '127.0.0.1', port: 8710 }
  const deviceEvents = new EventEmitter()
  const cleanupRoutes = new Map()
  const routeGenerations = new Map()
  const retireCleanupRoute = (key) => {
    for (const [device, route] of cleanupRoutes) {
      if (key !== undefined && device !== key) continue
      cleanupRoutes.delete(device)
      routeGenerations.set(device, (routeGenerations.get(device) ?? 1) + 1)
      route.abort(new Error('Fixture cleanup route changed'))
    }
  }
  deviceEvents.on('remove', retireCleanupRoute)
  deviceEvents.on('trackerLost', () => retireCleanupRoute())
  deviceEvents.on('serverChanged', () => retireCleanupRoute())
  let targetRequests = 0,
    initializationStops = 0,
    initializationQueries = 0
  const hdcClient = require('@scrcpy-plus/hdc-client')
  class TransportUiDriver extends hdcClient.UiDriver {
    constructor(...args) {
      super(...args)
      const [target] = args
      if (options.controlClosed) this.closeControlConnection = () => {
        options.controlClosed(target)
        super.closeControlConnection()
      }
      if (options.bootstrap) return
      if (options.controlPort) {
        // Keep the real UITest bootstrap, framing and socket ownership.
        this.start = async () => { this.port = options.controlPort(target); return false }
        return
      }
      let initialized = false
      this.send = async (...args) => {
        if (args[1] === 'getDisplaySize' && !initialized) {
          initialized = true
          initializationQueries++
          await options.initialize?.(target)
        }
        args[4]?.()
        calls.push(args[1])
        return options.transport ? options.transport(target, ...args.slice(0, 4)) : send(...args.slice(0, 4))
      }
    }
  }
  const windowBoundary = {
    create(options) {
      const win = new EventEmitter()
      win.options = options
      let destroyed = false
      win.isDestroyed = () => destroyed
      win.getBounds = () => ({ x: 0, y: 0, width: 500, height: 640 })
      win.setMinimumSize = win.setBounds = win.setAlwaysOnTop = () => {}
      win.focus = () => {
        assert.equal(
          destroyed,
          false,
          'must not focus a destroyed BrowserWindow',
        )
        win.focuses++
      }
      win.focuses = 0
      const wc = (win.webContents = new EventEmitter())
      wc.isDestroyed = () => destroyed
      const deliver = (...args) => {
        assert.equal(destroyed, false)
        attempts.push(['screencast', ...args])
        deliveries.push({ win, args })
      }
      wc.send = deliver
      wc.mainFrame = { send: deliver }
      win.destroy = () => {
        if (destroyed) return
        destroyed = true
        win.emit('closed')
        wc.emit('destroyed')
      }
      win.close = () => {
        assert.equal(
          destroyed,
          false,
          'must not close a destroyed BrowserWindow',
        )
        const event = { defaultPrevented: false, preventDefault() { this.defaultPrevented = true } }
        win.emit('close', event)
        if (!event.defaultPrevented) win.destroy()
      }
      win.on('closed', () => {
        if (current === win) current = undefined
      })
      win.id = windows.length + 1
      windows.push(win)
      current = win
      return win
    },
    loadPage(win) {
      win.webContents.emit('did-navigate')
    },
    getWin: (name) => (name === 'main' ? { show: () => mainShows++ } : current),
  }
  function load(file) {
    file = path.resolve(__dirname, file)
    if (modules.has(file)) return modules.get(file).exports
    const module = { exports: {} }
    modules.set(file, module)
    const { code } = transformSync(fs.readFileSync(file, 'utf8'), {
      loader: 'ts',
      format: 'cjs',
    })
    vm.runInNewContext(code, {
      module,
      exports: module.exports,
      AbortController,
      AbortSignal,
      Date,
      setTimeout,
      clearTimeout,
      queueMicrotask,
      process,
      Buffer,
      console: { error: (...args) => errors.push(args), warn() {}, info() {} },
      require(id) {
        if (id === 'electron')
          return {
            ipcMain: { handle: (name, handler) => handlers.set(name, handler) },
            screen: {
              getDisplayMatching: () => ({
                workArea: { x: 0, y: 0, width: 1920, height: 1080 },
              }),
            },
          }
        if (id === 'share/main/lib/window') return windowBoundary
        if (id === 'share/main/lib/util')
          return {
            handleEvent: (name, handler) =>
              handlers.set(name, (_event, ...args) => handler(...args)),
            resolveResources: () => 'synthetic-sdk-not-read',
            getUserDataPath: () => 'synthetic-cache-not-written',
          }
        if (id === '../hdc') return { deviceEvents }
        if (id === '../../window/mappedKeys') return options.mappedKeys ?? { isMappedTouch: () => false }
        if (id === './base') return {
          HdcConnectionChanged: class extends Error {},
          bindHdcRoute(key, expectedGeneration) {
            if (expectedGeneration !== undefined && expectedGeneration !== (routeGenerations.get(key) ?? 1)) {
              throw new Error('HDC device lifetime changed')
            }
            let route = cleanupRoutes.get(key)
            if (!route) cleanupRoutes.set(key, route = new AbortController())
            const { signal } = route
            return {
              endpoint, signal, generation: routeGenerations.get(key) ?? 1,
              assertCurrent: () => signal.throwIfAborted(),
              async shell(command, cancel) {
                signal.throwIfAborted()
                cancel?.throwIfAborted()
                const result = await options.routeShell(key, command, cancel)
                signal.throwIfAborted()
                cancel?.throwIfAborted()
                return result
              },
            }
          },
        }
        if (id === '../lib/store') return { getScreencastStore: () => screencastStore }
        if (id === './mirrorPreferences') return options.mirrorPreferences ?? {}
        if (id === './uitestDriverPool') {
          const { UiTestDriverPool, openUiTestDriver } = load(path.resolve(path.dirname(file), id + '.ts'))
          return { UiTestDriverPool: class extends UiTestDriverPool {
            constructor(client) {
              super(client, async (source, service, key, background, assertCurrent, canRecover, writes, checkAuthority) => {
                const seeded = drivers.get(key)
                if (!seeded) return openUiTestDriver(source, service, key, background, assertCurrent, canRecover, writes, checkAuthority)
                if (!background && canRecover()) await seeded.nativeVideo?.recoverOrphans(true, canRecover)
                return seeded
              })
            }
          } }
        }
        if (id === './nativeVideo' && options.nativeVideoModule) return options.nativeVideoModule
        if (id === './nativeVideo')
          return { NativeVideo: class {
            constructor(route) { this.route = route }
            async available() { return options.nativeAvailable?.(this.route) ?? true }
            async confirmSocketFree() { return options.confirmSocketFree?.() ?? true }
            async prepare(scale, valid) { return options.nativePrepare?.(this.route, scale, valid) ?? false }
            async recoverOrphans() { await options.nativeRecover?.(this.route) }
            async start() { return false }
            async stop() { await options.nativeStop?.(this.route) }
          } }
        if (id === './controlRecovery' && !options.realControlRecovery) return { ControlRecovery: class {
          async remember() {}
          async reset() { throw new Error('Synthetic device recovery is not configured') }
        } }
        if (id === './finiteShell' && file.endsWith('captureKeepAwake.ts')) {
          return { runFiniteShell: options.powerShell ?? (async () => '') }
        }
        if (id === './finiteShell' && options.bootstrap) {
          return { runFiniteShell: (key, command, { onDispatch }) => options.bootstrap.shell(command, onDispatch, key) }
        }
        if (id === './finiteShell' && options.inputShell) return { runFiniteShell: options.inputShell }
        if (id.endsWith('.json')) return require(path.resolve(path.dirname(file), id))
        if (id.startsWith('.'))
          return load(path.resolve(path.dirname(file), id + '.ts'))
        if (id === '@scrcpy-plus/hdc-client') return { ...hdcClient, UiDriver: TransportUiDriver }
        if (id.startsWith('@scrcpy-plus/utilities/') || id.startsWith('node:'))
          return require(id)
        throw new Error(`Unexpected dependency: ${id}`)
      },
    })
    return module.exports
  }
  const { CaptureUiDriver } = load('../../src/main/lib/hdc/captureDriver.ts')
  function addDriver(key, transport = send) {
    const item = new CaptureUiDriver({})
    item.send = (...args) => {
      args[4]?.()
      calls.push(args[1])
      return transport(...args.slice(0, 4))
    }
    drivers.set(key, item)
    return item
  }
  driver = addDriver('synthetic-target')
  const windowModule = load('../../src/main/window/screencast.ts')
  const uitest = load('../../src/main/lib/hdc/uitest.ts')
  uitest.init({
    get options() { return endpoint },
    async getTarget(key) {
      targetRequests++
      const targetEndpoint = endpoint
      if (options.getTarget) await options.getTarget()
      if (options.bootstrap?.target) return options.bootstrap.target(key, targetEndpoint)
      return {
        connectKey: key,
        client: { options: targetEndpoint },
        async listForwards() {
          return [{ local: 'tcp:' + options.bootstrap.port, remote: 'tcp:8012' }]
        },
        async shell(command) {
          if (options.bootstrap) {
            options.bootstrap.legacy(command)
            return { readAll: async () => Buffer.from(await options.bootstrap.shell(command)) }
          }
          assert.equal(
            command,
            'pidof uitest',
            'initialization must not kill a synthetic or real agent',
          )
          initializationStops++
          return {
            readAll: async () => {
              await options.initialize?.()
              return Buffer.from('')
            },
          }
        },
      }
    },
  })
  const invoke = (
    name,
    args,
    win = current,
    frame = win?.webContents.mainFrame,
  ) =>
    Promise.resolve().then(() =>
      handlers.get(name)(
        { sender: win?.webContents, senderFrame: frame },
        ...args,
      ),
    )
  async function create(key = 'synthetic-target', win = current) {
    const id = await invoke('createCaptureSession', [key], win)
    sessions.set(win, id)
    generations.set(id, 0)
    return id
  }
  return {
    reportActions: load('../../src/main/automation/reportActions.ts').reportActions,
    recorder: load('../../src/main/automation/mirrorRecording.ts').mirrorRecording,
    systemKey: uitest.inputSystemKey,
    layout: uitest.dumpWindowHierarchy,
    prepareTarget: uitest.prepareTarget,
    waitForRead: load('../../src/main/automation/adapters/waitForRead.ts').waitForRead,
    setEndpoint: value => { endpoint = value; deviceEvents.emit('serverChanged', value.port) },
    trackerEvent: (...args) => deviceEvents.emit(...args),
    // Discovery binds the route when reading a ready target, even if no
    // capture on the transient USB connection has been requested yet.
    discoverRoute(key) {
      if (!cleanupRoutes.has(key)) cleanupRoutes.set(key, new AbortController())
    },
    loseTracker: () => { endpoint = { ...endpoint }; deviceEvents.emit('trackerLost') },
    closeCapture: win => load('../../src/main/lib/hdc/captureSessions.ts').closeCaptureWindow(win.webContents),
    trustedInput: (win, key, operation) => load('../../src/main/lib/hdc/captureSessions.ts').withTrustedCaptureInput(win.webContents, key, operation),
    inputGate: (...args) => load('../../src/main/lib/hdc/captureSessions.ts').setCaptureInputGate(...args),
    inputQueue: () => new (load('../../src/main/automation/input.ts').DeviceInputQueue)(),
    prepare: (valid = () => true, key = 'synthetic-target') => load('../../src/main/lib/hdc/captureSessions.ts').prepareCapture(key, 0.5, valid, async () => drivers.get(key)),
    cancelPreparation: (key = 'synthetic-target') => load('../../src/main/lib/hdc/captureSessions.ts').cancelCapturePreparation(key),
    shutdown: () => load('../../src/main/lib/hdc/captureSessions.ts').shutdownCaptures(),
    windows,
    calls,
    attempts,
    deliveries,
    driver,
    drivers,
    errors,
    invoke,
    hasHandler: name => handlers.has(name),
    create,
    addDriver,
    setAutomationHooks: windowModule.setAutomationHooks,
    isCaptureDocument: windowModule.isCaptureDocument,
    show(target = { key: 'synthetic-target', name: 'Synthetic', platform: 'harmony', ohosVersion: '', sdkVersion: '' }, gui = true) {
      assert.equal(target.platform, 'harmony', 'showWin requires a discovered HarmonyOS target')
      return windowModule.showWin(target, gui)
    },
    listSessions: windowModule.listSessions,
    closeSession: windowModule.closeSession,
    diagnose: windowModule.diagnoseCapture,
    reconcileConnection: windowModule.reconcileConnection,
    changeServer(port) {
      windowModule.changeServer(port)
      endpoint = { ...endpoint, port }
      deviceEvents.emit('serverChanged', port)
    },
    close: windowModule.closeWin,
    mainShows: () => mainShows,
    current: () => current,
    evictDriver: (key = 'synthetic-target') => drivers.delete(key),
    initialization: () => ({ targetRequests, initializationStops, initializationQueries }),
    session: () => sessions.get(current),
    startSession: (id, scale = 0.5, generation = 1, win = current) =>
      invoke('startCaptureScreen', [id, scale, generation], win),
    stopSession: (id, win = current) => invoke('stopCaptureScreen', [id], win),
    async start(key = 'synthetic-target', scale = 0.5) {
      const win = current
      const id = sessions.get(win) || (await create(key, win))
      const generation = generations.get(id) + 1
      generations.set(id, generation)
      return invoke('startCaptureScreen', [id, scale, generation], win)
    },
    stop: () => invoke('stopCaptureScreen', [sessions.get(current)]),
  }
}
