const assert = require('node:assert/strict')
const { test } = require('node:test')
const path = require('node:path')
const Module = require('node:module')
const { buildSync } = require('esbuild')
const { observable, runInAction } = require('mobx')
const { setup, load, React } = require('./helpers/workspace-renderer.cjs')
const createRoot = setup(),
  { act } = React
const computedStyle = window.getComputedStyle.bind(window)
window.getComputedStyle = (element) => computedStyle(element)
window.matchMedia = () => ({
  matches: false,
  addEventListener() {},
  removeEventListener() {},
  addListener() {},
  removeListener() {},
})
global.ResizeObserver = window.ResizeObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
}
global.MutationObserver = window.MutationObserver
global.HTMLElement = window.HTMLElement
global.Element = window.Element
global.requestAnimationFrame = (callback) => setTimeout(callback, 0)
global.cancelAnimationFrame = clearTimeout
window.HTMLDialogElement.prototype.showModal = function () {
  this.setAttribute('open', '')
}
window.HTMLDialogElement.prototype.close = function () {
  this.removeAttribute('open')
}
Object.defineProperty(window.HTMLElement.prototype, 'clientHeight', {
  get: () => 400,
})
Object.defineProperty(window.HTMLElement.prototype, 'clientWidth', {
  get: () => 800,
})
window.HTMLElement.prototype.getBoundingClientRect = () => ({
  x: 0,
  y: 0,
  top: 0,
  left: 0,
  right: 800,
  bottom: 400,
  width: 800,
  height: 400,
})
function realWidget(name) {
  const filename = path.resolve(
    `node_modules/@scrcpy-plus/ui-${name}/esm/${name}/react.js`,
  )
  const result = buildSync({
    entryPoints: [filename],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    write: false,
    define: { module: 'undefined' },
    external: ['react', 'react-dom', 'react/jsx-runtime'],
  })
  const module = new Module(filename)
  module.paths = require.resolve.paths('react')
  module._compile(result.outputFiles[0].text, filename)
  return module.exports
}
const RealGrid = realWidget('data-grid')
const RealLogViewer = realWidget('log-viewer')
const RealToolbar = realWidget('toolbar')
const RealTab = realWidget('tab')
const RealPalette = realWidget('command-palette')
const ToolbarIcon = load('src/share/renderer/components/ToolbarIcon.tsx', {
  '@scrcpy-plus/ui-toolbar/react': RealToolbar,
}).default
const translate = (key, values) =>
  values?.name ? `${key}: ${values.name}` : key
const delay = () =>
  act(async () => new Promise((resolve) => setTimeout(resolve, 45)))
function deferred() {
  let resolve, reject
  const promise = new Promise((yes, no) => {
    resolve = yes
    reject = no
  })
  return { promise, resolve, reject }
}
function button(host, name) {
  return [...host.querySelectorAll('button')].find(
    (node) =>
      node.textContent === name ||
      node.getAttribute('aria-label') === name ||
      node.getAttribute('aria-label')?.startsWith(`${name}:`) ||
      node.querySelector(`[title="${name}"]`),
  )
}
async function fixture(
  t,
  file,
  {
    store = observable({
      toolDevice: { key: 'A', name: 'Device' },
      panel: 'shell',
      theme: 'light',
    }),
    main = {},
    mocks = {},
    globals = {},
    props = {},
  } = {},
) {
  const desktop = { on: () => () => {}, activateShell: async () => {}, ...main }
  if (file === 'process/Process') {
    const responseScope = (key, { connectionGeneration }) => {
      assert.ok(Number.isSafeInteger(connectionGeneration) && connectionGeneration > 0)
      return key.startsWith('android:')
        ? { platform: 'android', connectionGeneration, androidUserId: '12' }
        : { platform: 'harmony', connectionGeneration }
    }
    if (main.getBundles) desktop.getBundles = async (...args) => ({
      names: await main.getBundles(...args), scope: responseScope(args[0], args[2]),
    })
    if (main.getProcesses) desktop.getProcesses = async (...args) => {
      const result = await main.getProcesses(...args)
      return Array.isArray(result) ? { rows: result, scope: responseScope(args[0], args[1]) } : result
    }
  }
  const host = document.body.appendChild(document.createElement('div')),
    root = createRoot(host)
  const View = load(
    `src/renderer/main/components/${file}.tsx`,
    {
      '../../store': store,
      'common/util': { t: translate },
      'share/renderer/lib/hooks': { useWindowResize() {} },
      'share/renderer/lib/contextMenu': () => {},
      'share/renderer/lib/util': { notify() {} },
      '@scrcpy-plus/ui-data-grid/react': RealGrid,
      '@scrcpy-plus/ui-log-viewer/react': RealLogViewer,
      '@scrcpy-plus/ui-toolbar/react': RealToolbar,
      '@scrcpy-plus/ui-tab/react': RealTab,
      '@scrcpy-plus/ui-command-palette/react': RealPalette,
      'share/renderer/components/ToolbarIcon': ToolbarIcon,
      '@scrcpy-plus/ui-modal': { confirm: async () => true },
      ...mocks,
    },
    { main: desktop, ResizeObserver: window.ResizeObserver, ...globals },
  ).default
  const render = (values) =>
    act(async () =>
      root.render(React.createElement(View, { ...props, ...values })),
    )
  await render()
  t.after(async () => {
    await act(async () => root.unmount())
    host.remove()
  })
  return { host, root, store, render }
}

function processStore() {
  return observable({
    toolDevice: { key: 'A', platform: 'harmony', connectionGeneration: 7 },
    panel: 'process',
    process: {
      onlyBundle: false,
      set(key, value) {
        this[key] = value
      },
    },
  })
}
const processes = [
  { pid: '1', name: 'com.example.app', '%cpu': '1', res: '1M' },
  { pid: '2', name: 'system', '%cpu': '0', res: '2M' },
]
test('process real UI rows support keyboard selection, stop confirmation and immediate bundle filtering', async (t) => {
  const stopped = [],
    f = await fixture(t, 'process/Process', {
      store: processStore(),
      main: {
        getBundles: async () => ['com.example.app'],
        getProcesses: async () => processes,
        stopBundle: async (...args) => stopped.push(args),
      },
    })
  await delay()
  const row = f.host.querySelector('.ui-data-grid-node')
  assert.equal(row.tabIndex, 0)
  row.focus()
  await act(async () =>
    row.dispatchEvent(
      new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
    ),
  )
  assert.equal(button(f.host, 'stop').disabled, false)
  await act(async () => button(f.host, 'stop').click())
  assert.ok(f.host.querySelector('[role="alertdialog"]'))
  assert.ok(f.host.querySelector('[inert]'))
  await act(async () => f.host.querySelector('[data-confirm-accept]').click())
  assert.deepEqual(structuredClone(stopped), [['A', 'com.example.app', { platform: 'harmony', connectionGeneration: 7 }]])
  await act(async () => f.host.querySelector('input[type="checkbox"]').click())
  await delay()
  assert.equal(f.host.querySelectorAll('.ui-data-grid-node').length, 1)
})

test('Harmony sampling is scoped to a recognized row, active page and HDC generation', async t => {
  const store = processStore()
  const reads = [], cancels = []
  const f = await fixture(t, 'process/Process', {
    store, globals: { crypto: require('node:crypto') },
    main: {
      getBundles: async () => ['com.example.app'],
      getProcesses: async () => [...processes, { pid: '3', name: 'com.example.app:worker' },
        { pid: '4', name: 'com.example.app/truncated' }],
      sampleHarmonyProcess: async (device, request, target) => {
        if (!target) return cancels.push(request)
        const reply = deferred()
        reads.push({ device, request, target, reply })
        return reply.promise
      },
    },
  })
  const select = async pid => act(async () => f.host.querySelector('[data-process-pid="' + pid + '"]').click())
  const click = async key => act(async () => button(f.host, key).click())
  const point = { state: 'ok', uid: '20001', start: '123', rssKiB: 4608 }
  await delay()
  for (const pid of [2, 4]) {
    await select(pid)
    assert.ok(button(f.host, 'processSampleStart').disabled)
  }
  await select(1)
  await click('processSampleStart')
  await click('pause')
  await click('resume')
  await select(3)
  await click('processSampleStart')
  assert.deepEqual(structuredClone(reads[2].target), {
    pid: 3, generation: 7, name: 'com.example.app:worker', bundle: 'com.example.app',
  })
  await act(async () => runInAction(() => { store.toolDevice.connectionGeneration = 8 }))
  assert.deepEqual(cancels, reads.map(read => read.request))
  await delay()
  assert.ok(button(f.host, 'processSampleStart').disabled)
  await select(1)
  await click('processSampleStart')
  assert.equal(reads[3].target.generation, 8)
  await act(async () => { for (const read of reads.slice(0, 3)) read.reply.resolve(point) })
  assert.equal(f.host.querySelectorAll('[data-point]').length, 0)
  await act(async () => runInAction(() => { store.panel = 'devices' }))
  assert.equal(cancels[3], reads[3].request)
  await act(async () => reads[3].reply.resolve(point))
  assert.equal(f.host.querySelector('[data-harmony-performance]'), null)
})

test('Harmony RSS keeps identity across pause and stops on changed UID, restart, exit or restricted data', async t => {
  const store = processStore()
  const point = { state: 'ok', uid: '20001', start: '123', rssKiB: 4608 }
  const samples = []
  const f = await fixture(t, 'process/Process', {
    store, globals: { crypto: require('node:crypto') },
    main: {
      getBundles: async () => ['com.example.app'],
      getProcesses: async () => processes,
      sampleHarmonyProcess: async () => samples.shift(),
    },
  })
  const click = async key => act(async () => button(f.host, key).click())
  await delay()
  await act(async () => f.host.querySelector('[data-process-pid="1"]').click())
  for (const next of [{ ...point, uid: '20002' }, { ...point, start: '345' },
    { state: 'denied' }, { state: 'unavailable' }, { state: 'gone' }]) {
    samples.push(point, next)
    await click('processSampleStart')
    assert.equal(f.host.querySelector('[data-reading="memory"]').textContent, '4.5')
    assert.equal(f.host.querySelectorAll('[data-reading]').length, 1)
    assert.match(f.host.textContent, /VmRSS 4608 kB/)
    await click('pause')
    await click('resume')
    assert.equal(f.host.querySelector('[data-sampling]').dataset.sampling, 'stopped')
    assert.equal(f.host.querySelector('[data-reading="memory"]').textContent, '—')
    assert.deepEqual([...f.host.querySelectorAll('[data-point]')].map(row => row.dataset.point),
      [next.state === 'ok' ? 'changed' : next.state, 'paused', 'ok'])
  }
})

test('Android process sampling cancels stale reads on pause, selection change and page exit', async t => {
  const store = processStore()
  store.toolDevice = { key: 'android:test', platform: 'android', connectionGeneration: 2 }
  const calls = [], stale = deferred()
  const f = await fixture(t, 'process/Process', {
    store, globals: { crypto: require('node:crypto') },
    main: {
      getProcesses: async () => ({
        scope: { platform: 'android', androidUserId: '0', connectionGeneration: 2 },
        rows: [1, 2].map(n => ({ pid: String(n), uid: '10100', name: 'app.demo:' + n, bundleName: 'app.demo' })),
      }),
      sampleAndroidProcess: async (...args) => {
        calls.push(args)
        if (args[2]) return stale.promise
      },
    },
  })
  await delay()
  const select = async n => act(async () => f.host.querySelector('[data-process-pid="' + n + '"]').click())
  const click = async key => act(async () => button(f.host, key).click())
  assert.ok(button(f.host, 'processSampleStart').disabled)
  await select(1)
  const frames = f.host.querySelector('[data-frames-enable]')
  assert.equal(frames.checked, false)
  await act(async () => frames.click())
  await click('processSampleStart')
  assert.equal(calls[0][2].pid, 1)
  assert.equal(calls[0][2].bundle, 'app.demo')
  assert.ok(frames.disabled)
  await click('pause')
  assert.equal(calls[1][1], calls[0][1])
  assert.equal(calls[1][2], undefined)
  await click('resume')
  await select(2)
  assert.equal(calls[3][1], calls[2][1])
  assert.equal(f.host.querySelector('[data-sampling]').dataset.sampling, 'stopped')
  await act(async () => frames.click())
  await click('processSampleStart')
  assert.equal(calls[4][2].pid, 2)
  assert.equal(calls[4][2].bundle, undefined)
  await act(async () => { store.panel = 'devices' })
  assert.equal(calls[5][1], calls[4][1])
  await act(async () => stale.resolve({ state: 'ok', start: '1', ticks: 1, rss: 1234 }))
  assert.equal(f.host.querySelector('[data-sampling]'), null)
  assert.equal(calls.length, 6)
})

test('Android trend resets on a user change and on losing the tool connection', async t => {
  const store = processStore()
  store.toolDevice = { key: 'android:test', platform: 'android', connectionGeneration: 2 }
  let user = '0'
  const f = await fixture(t, 'process/Process', {
    store, globals: { crypto: require('node:crypto') },
    main: {
      getProcesses: async () => ({
        scope: { platform: 'android', androidUserId: user, connectionGeneration: 2 },
        rows: [{ pid: '1', uid: user === '0' ? '10100' : '1010100', name: 'app.demo', bundleName: 'app.demo' }],
      }),
      sampleAndroidProcess: async () => ({ state: 'ok', start: '55', ticks: 10, rss: 2048 }),
    },
  })
  async function start() {
    await delay()
    await act(async () => f.host.querySelector('[data-process-pid="1"]').click())
    await act(async () => button(f.host, 'processSampleStart').click())
    assert.equal(f.host.querySelector('[data-reading="memory"]').textContent, '2.0')
  }
  await start()
  user = '10'
  await act(async () => button(f.host, 'refresh').click())
  assert.equal(f.host.querySelector('[data-trends]'), null)
  assert.equal(f.host.querySelector('[data-sampling]').dataset.sampling, 'stopped')
  await start()
  await act(async () => runInAction(() => { store.toolDevice = undefined }))
  assert.equal(f.host.querySelector('[data-sampling]'), null)
})

test('process stop is bound to the originating device and selected PID survives a refresh', async (t) => {
  const stopped = [],
    f = await fixture(t, 'process/Process', {
      store: processStore(),
      main: {
        getBundles: async () => ['com.example.app'],
        getProcesses: async () => processes.map((p) => ({ ...p })),
        stopBundle: async (...args) => stopped.push(args),
      },
    })
  await delay()
  await act(async () =>
    f.host
      .querySelector('.ui-data-grid-node')
      .dispatchEvent(
        new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
      ),
  )
  await act(async () => button(f.host, 'refresh').click())
  assert.equal(button(f.host, 'stop').disabled, false)
  await act(async () => button(f.host, 'stop').click())
  await act(async () =>
    runInAction(() => {
      f.store.toolDevice = { key: 'B', platform: 'harmony', connectionGeneration: 8 }
    }),
  )
  const accept = f.host.querySelector('[data-confirm-accept]')
  if (accept) await act(async () => accept.click())
  assert.deepEqual(stopped, [])
})

test('process resets the real grid and stale confirmation on inactivity and failed refresh', async t => {
  let failed = false
  const stopped = []
  const f = await fixture(t, 'process/Process', { store: processStore(), main: {
    getBundles: async () => ['com.example.app'],
    getProcesses: async () => {
      if (failed) throw new Error('lost process snapshot')
      return processes
    },
    stopBundle: async (...args) => stopped.push(args),
  } })
  const row = () => f.host.querySelector('[data-process-pid="1"]')
  const select = async () => {
    await act(async () => row().click())
    assert.ok(row().classList.contains('ui-data-grid-selected'))
    assert.equal(button(f.host, 'stop').disabled, false)
  }
  const cleared = () => {
    assert.ok(!row().classList.contains('ui-data-grid-selected'))
    assert.equal(button(f.host, 'stop').disabled, true)
    assert.equal(f.host.querySelector('[data-confirm-accept]'), null)
  }
  await select()
  await act(async () => button(f.host, 'stop').click())
  assert.ok(f.host.querySelector('[data-confirm-accept]'))
  for (const panel of ['shell', 'process']) {
    await act(async () => runInAction(() => { f.store.panel = panel }))
    cleared()
  }
  await select()
  for (failed of [true, false]) {
    await act(async () => button(f.host, 'refresh').click())
    cleared()
  }
  await select()
  assert.deepEqual(stopped, [])
})

test('process refresh clears a reused PID and refreshes the Harmony bundle inventory', async t => {
  const store = processStore()
  runInAction(() => { store.process.onlyBundle = true })
  let name = 'com.example.alpha'
  const f = await fixture(t, 'process/Process', { store, main: {
    getBundles: async () => [name],
    getProcesses: async () => [{ pid: '42', name, user: 'user' }],
  } })
  await delay()
  await act(async () => f.host.querySelector('[data-process-pid="42"]').click())
  assert.equal(button(f.host, 'stop').disabled, false)
  name = 'com.example.beta'
  await act(async () => button(f.host, 'refresh').click())
  await delay()
  const row = f.host.querySelector('[data-process-pid="42"]')
  assert.ok(row)
  assert.match(row.getAttribute('aria-label'), /beta/)
  assert.equal(button(f.host, 'stop').disabled, true)
  assert.equal(row.classList.contains('ui-data-grid-selected'), false)
})

test('process CPU sorting compares decimal percentages numerically', async t => {
  const f = await fixture(t, 'process/Process', { store: processStore(), main: {
    getBundles: async () => [],
    getProcesses: async () => [
      { pid: '1', name: 'first', '%cpu': '9.9' },
      { pid: '2', name: 'second', '%cpu': '9.10' },
    ],
  } })
  await delay()
  await act(async () => f.host.querySelector('th[data-id="%cpu"] button').click())
  await delay()
  assert.deepEqual(Array.from(f.host.querySelectorAll('[data-process-pid]'), row => row.dataset.processPid), ['2', '1'])
})

test('a periodic refresh closes a stop confirmation when the selected process exits', async t => {
  const stopped = []
  const original = global.setTimeout
  const polls = []
  let rows = processes
  const f = await fixture(t, 'process/Process', { store: processStore(), main: {
    getBundles: async () => ['com.example.app'],
    getProcesses: async () => rows,
    stopBundle: async (...args) => stopped.push(args),
  }, globals: {
    setTimeout: (callback, ms) => { if (ms === 5000) { polls.push(callback); return undefined } return original(callback, ms) },
  } })
  await delay()
  await act(async () => f.host.querySelector('[data-process-pid="1"]').click())
  await act(async () => button(f.host, 'stop').click())
  assert.ok(f.host.querySelector('[role="alertdialog"]'))
  rows = [processes[1]]
  assert.ok(polls.length)
  await act(async () => { void polls.shift()() })
  await delay()
  assert.equal(f.host.querySelector('[role="alertdialog"]'), null)
  assert.deepEqual(stopped, [])
})

test('process late old-device results cannot overwrite the new device', async (t) => {
  const old = deferred(),
    f = await fixture(t, 'process/Process', {
      store: processStore(),
      main: {
        getBundles: async () => [],
        getProcesses: (key) =>
          key === 'A'
            ? old.promise
            : Promise.resolve([{ pid: '3', name: 'new-device', res: '1M' }]),
      },
    })
  await act(async () =>
    runInAction(() => {
      f.store.toolDevice = { key: 'B', platform: 'harmony', connectionGeneration: 8 }
    }),
  )
  await act(async () => old.resolve(processes))
  await delay()
  assert.match(
    f.host.querySelector('[data-process-pid="3"]').getAttribute('aria-label'),
    /new-device/,
  )
  assert.equal(f.host.querySelector('[data-process-pid="1"]'), null)
})

test('process rejection displays recovery and retry works without unhandled rejection', async (t) => {
  const pending = deferred()
  let calls = 0
  const f = await fixture(t, 'process/Process', {
    store: processStore(),
    main: {
      getBundles: async () => [],
      getProcesses: () =>
        ++calls === 1 ? pending.promise : Promise.resolve(processes),
    },
  })
  await act(async () => pending.reject(Error('synthetic failure')))
  assert.ok(f.host.querySelector('[role="alert"]'))
  await act(async () => button(f.host, 'refresh').click())
  await delay()
  assert.match(
    f.host.querySelector('[data-process-pid="1"]').getAttribute('aria-label'),
    /com.example.app/,
  )
})

test('process polls only on the active page and a rejected poll schedules recovery', async (t) => {
  const scheduled = new Map()
  let sequence = 0,
    calls = 0
  const f = await fixture(t, 'process/Process', {
    store: processStore(),
    main: {
      getBundles: async () => [],
      getProcesses: async () => {
        calls++
        if (calls === 2) throw Error('poll failure')
        return processes
      },
    },
    globals: {
      setTimeout(fn, ms) {
        if (ms !== 5000) return setTimeout(fn, ms)
        const id = { sequence: sequence++ }
        scheduled.set(id, fn)
        return id
      },
      clearTimeout(id) {
        if (scheduled.has(id)) scheduled.delete(id)
        else clearTimeout(id)
      },
    },
  })
  assert.equal(calls, 1)
  const tick = async () => {
    const [id, fn] = scheduled.entries().next().value
    scheduled.delete(id)
    await act(async () => fn())
  }
  await tick()
  assert.ok(f.host.querySelector('[role="alert"]'))
  assert.equal(scheduled.size, 1, 'failure must not kill subsequent polling')
  await tick()
  assert.equal(f.host.querySelector('[role="alert"]'), null)
  await act(async () =>
    runInAction(() => {
      f.store.panel = 'shell'
    }),
  )
  assert.equal(scheduled.size, 0)
  assert.equal(calls, 3)
  await act(async () =>
    runInAction(() => {
      f.store.panel = 'process'
    }),
  )
  assert.equal(calls, 4)
})

test('process Android uses backend package identity and existing applications-only preference', async (t) => {
  const store = processStore()
  runInAction(() => {
    store.toolDevice = { key: 'android:fixture', platform: 'android', connectionGeneration: 2 }
    store.process.onlyBundle = true
  })
  let enumerations = 0
  const stopped = []
  const f = await fixture(t, 'process/Process', {
    store,
    main: {
      getProcesses: async () => [
        { pid: 17, name: 'worker:service', bundleName: 'com.example.worker' },
        { pid: 18, name: 'com.example.unowned' },
      ],
      getBundles: async () => { enumerations++; return [] },
      stopBundle: async (...args) => stopped.push(args),
    },
  })
  await delay()
  assert.equal(enumerations, 0)
  assert.ok(f.host.querySelector('[data-process-pid="17"]'))
  assert.equal(f.host.querySelector('[data-process-pid="18"]'), null)
  assert.equal(f.host.querySelector('input[type="checkbox"]').checked, true)
  await act(async () => f.host.querySelector('[data-process-pid="17"]').click())
  await act(async () => button(f.host, 'stop').click())
  await act(async () => f.host.querySelector('[data-confirm-accept]').click())
  assert.deepEqual(structuredClone(stopped), [['android:fixture', 'com.example.worker',
    { platform: 'android', connectionGeneration: 2, androidUserId: '12' }]])
})

test('process disconnect, loading, empty and filtered states stay distinct', async (t) => {
  const store = processStore()
  runInAction(() => { store.toolDevice = null })
  const read = deferred()
  const f = await fixture(t, 'process/Process', {
    store, main: { getProcesses: () => read.promise, getBundles: async () => [] },
  })
  const status = () => f.host.querySelector('[role="status"]').textContent
  assert.equal(status(), 'targetNotConnected')
  await act(async () => runInAction(() => { store.toolDevice = { key: 'A', platform: 'harmony', connectionGeneration: 7 } }))
  assert.equal(status(), 'processLoading')
  await act(async () => read.resolve([]))
  assert.equal(status(), 'processEmpty')
  await act(async () => f.host.querySelector('input[type="checkbox"]').click())
  assert.equal(status(), 'processNoResults')
})

test('process hidden pending read cannot schedule a poll even after unmount', async (t) => {
  const read = deferred()
  let polls = 0
  const f = await fixture(t, 'process/Process', {
    store: processStore(),
    main: { getProcesses: () => read.promise, getBundles: async () => [] },
    globals: {
      setTimeout(fn, ms) {
        if (ms === 5000) { polls++; return }
        return setTimeout(fn, ms)
      },
    },
  })
  await act(async () => runInAction(() => { f.store.panel = 'shell' }))
  await act(async () => f.root.render(null))
  await act(async () => read.resolve(processes))
  assert.equal(polls, 0)
})

test('shell can close its last tab, add a new tab, and opening shortcuts runs nothing', async (t) => {
  const writes = []
  const f = await fixture(t, 'shell/Shell', {
    mocks: {
      './Term': (props) =>
        React.createElement('div', { 'data-term-visible': props.visible }),
    },
    main: { writeShell: async (...args) => writes.push(args) },
  })
  const close = button(f.host, 'closeShell')
  assert.ok(close, 'a native close control is keyboard accessible')
  await act(async () => close.click())
  assert.match(f.host.textContent, /shellEmpty/)
  await act(async () => button(f.host, 'add').click())
  assert.equal(f.host.querySelectorAll('[role="tab"]').length, 1)
  await act(async () => button(f.host, 'shortcut').click())
  assert.ok(f.host.querySelector('dialog[open]'))
  assert.deepEqual(writes, [])
})

function terminalBoundary() {
  const instances = [],
    resize = [],
    menus = [],
    fit = []
  class Terminal {
    constructor() {
      this.options = {}
      this.unicode = {}
      this.rows = 32
      this.cols = 110
      this.disposed = false
      this.input = null
      instances.push(this)
    }
    loadAddon() {}
    open() {}
    write(data) {
      assert.equal(this.disposed, false)
      this.lastWrite = data
    }
    focus() {
      assert.equal(this.disposed, false)
    }
    reset() {
      assert.equal(this.disposed, false)
    }
    clear() {}
    dispose() {
      this.disposed = true
    }
    onResize(fn) {
      this.resized = fn
      return { dispose: () => { this.resized = null } }
    }
    onBinary(fn) {
      this.binary = fn
      return { dispose: () => { this.binary = null } }
    }
    onData(fn) {
      this.input = fn
      return {
        dispose: () => {
          this.input = null
        },
      }
    }
  }
  return {
    instances,
    resize,
    menus,
    fit,
    mocks: {
      '@xterm/xterm': { Terminal },
      '@xterm/xterm/css/xterm.css': {},
      '@xterm/addon-fit': {
        FitAddon: class {
          fit() {
            fit.push(true)
          }
        },
      },
      '@xterm/addon-canvas': { CanvasAddon: class {} },
      '@xterm/addon-webgl': { WebglAddon: class {} },
      '@xterm/addon-unicode11': { Unicode11Addon: class {} },
      'common/theme': {},
      '@scrcpy-plus/utilities/isHidden': () => false,
      'share/renderer/lib/contextMenu': (_, template) => menus.push(template),
    },
    globals: {
      ResizeObserver: class {
        constructor(fn) {
          this.fn = fn
          resize.push(this)
        }
        observe() {}
        disconnect() {
          this.closed = true
        }
      },
    },
  }
}
test('terminal late create is killed after unmount and never touches disposed xterm', async (t) => {
  const pending = deferred(),
    killed = [],
    b = terminalBoundary()
  const f = await fixture(t, 'shell/Term', {
    ...b,
    main: {
      on: () => () => {},
      createShell: () => pending.promise,
      killShell: async (id) => killed.push(id),
    },
    props: { visible: true, onCreate() {}, onSessionIdChange() {} },
  })
  await act(async () => f.root.unmount())
  await act(async () => pending.resolve('late'))
  assert.deepEqual(killed, ['late'])
  assert.equal(b.instances[0].input, null)
})

test('terminal reset invalidates a pending create, visibility fits without killing, cleanup detaches input and observer', async (t) => {
  const first = deferred(),
    second = deferred(),
    b = terminalBoundary(),
    killed = [],
    writes = [],
    sessions = []
  let n = 0
  const f = await fixture(t, 'shell/Term', {
    ...b,
    main: {
      on: () => () => {},
      createShell: () => (++n === 1 ? first.promise : second.promise),
      killShell: async (id) => killed.push(id),
      writeShell: async (...args) => writes.push(args),
    },
    props: {
      visible: true,
      onCreate() {},
      onSessionIdChange: (id) => sessions.push(id),
    },
  })
  await act(async () =>
    f.host
      .querySelector('.term')
      .dispatchEvent(new window.MouseEvent('contextmenu', { bubbles: true })),
  )
  await act(async () =>
    b.menus[0].find((item) => item.label === 'reset').click(),
  )
  await act(async () => second.resolve('current'))
  await act(async () => first.resolve('obsolete'))
  assert.deepEqual(killed, ['obsolete'])
  assert.equal(sessions.at(-1), 'current')
  await act(async () => b.instances[0].input('hello'))
  assert.deepEqual(writes, [['current', 'hello']])
  await f.render({ visible: false })
  assert.deepEqual(killed, ['obsolete'])
  await f.render({ visible: true })
  assert.ok(b.resize.length, 'native ResizeObserver observes the terminal')
  await act(async () => f.root.unmount())
  assert.deepEqual(killed, ['obsolete', 'current'])
  assert.equal(b.instances[0].input, null)
  assert.equal(b.resize[0].closed, true)
})

test('a shortcut write that finishes after its tab closes cannot focus disposed xterm', async (t) => {
  const b = terminalBoundary(),
    pending = deferred(),
    writes = []
  let sequence = 0
  const f = await fixture(t, 'shell/Shell', {
    ...b,
    main: {
      on: () => () => {},
      createShell: async () => `session-${++sequence}`,
      killShell: async () => {},
      writeShell: (...args) => {
        writes.push(args)
        return pending.promise
      },
    },
  })
  await act(async () => button(f.host, 'shortcut').click())
  assert.deepEqual(writes, [])
  const command = [...f.host.querySelectorAll('dialog button')].find((node) =>
    node.textContent.includes('reboot'),
  )
  assert.ok(command)
  await act(async () => command.click())
  assert.deepEqual(writes, [['session-1', 'reboot\n']])
  await act(async () => button(f.host, 'closeShell').click())
  assert.equal(b.instances[0].disposed, true)
  await act(async () => pending.resolve())
  await delay()
})

test('terminal create and input errors are visible and reset retries the actual session', async (t) => {
  const b = terminalBoundary()
  let sequence = 0
  const f = await fixture(t, 'shell/Term', {
    ...b,
    main: {
      on: () => () => {},
      createShell: async () => {
        if (++sequence === 1) throw Error('open failed')
        return 'recovered'
      },
      killShell: async () => {},
      writeShell: async () => {
        throw Error('input failed')
      },
    },
    props: { visible: true, onCreate() {}, onSessionIdChange() {} },
  })
  assert.ok(f.host.querySelector('[role="alert"]'))
  await act(async () => button(f.host, 'retry').click())
  assert.equal(f.host.querySelector('[role="alert"]'), null)
  await act(async () => b.instances[0].input('test'))
  assert.ok(f.host.querySelector('[role="alert"]'))
})

async function logFixture(t, overrides = {}, onLogViewer, mocks = {}, toolDevice = { key: 'A', name: 'Device' }) {
  const listeners = new Map(),
    closed = [],
    control = [],
    opens = [],
    downloads = []
  const f = await fixture(t, 'deviceLogs/DeviceLogs', {
    store: observable({ toolDevice, panel: 'hilog' }),
    main: {
      on: (event, fn) => {
        listeners.set(event, fn)
        return () => listeners.delete(event)
      },
      openDeviceLogs: (key) => {
        const d = deferred()
        opens.push({ ...d, key })
        return d.promise
      },
      closeDeviceLogs: async (id) => closed.push(id),
      pauseDeviceLogs: async (id) => control.push(['pause', id]),
      resumeDeviceLogs: async (id) => control.push(['resume', id]),
      ...overrides,
    },
    mocks: {
      '@scrcpy-plus/utilities/download': (...args) => downloads.push(args),
      ...mocks,
      ...(onLogViewer
        ? {
            '@scrcpy-plus/ui-log-viewer/react': (props) =>
              React.createElement(RealLogViewer.default || RealLogViewer, {
                ...props,
                onCreate: (widget) => {
                  onLogViewer(widget)
                  props.onCreate?.(widget)
                },
              }),
          }
        : {}),
    },
  })
  return { ...f, listeners, closed, control, opens, downloads }
}

for (const [platform, generation] of [['android', 'androidAttachment'], ['harmony', 'connectionGeneration']]) {
  test('quality reads only explicitly indexed exception totals for the current ' + platform + ' connection', async t => {
    const shared = load('src/renderer/main/components/quality/logEvidence.ts')
    const device = { key: platform + ':A', name: 'Device', platform, state: 'ready', [generation]: 1 }
    const f = await logFixture(t, {}, undefined, { '../quality/logEvidence': shared }, device)
    const read = (target = f.store.toolDevice) => ({ ...shared.logEvidence(target) })
    const toggle = () => act(async () => f.host.querySelector('[data-log-exceptions]').click())
    const select = panel => act(async () => runInAction(() => { f.store.panel = panel }))
    const emit = (pid, message) => f.listeners.get('deviceLogEntry')('log', {
      date: new Date(1000), pid, tid: 2, level: 6, tag: 'Runtime', processName: 'private.app', message,
    })
    await act(async () => f.opens[0].resolve('log'))
    await act(async () => {
      emit(42, 'FATAL EXCEPTION: main\n at private.app.run(Main.java:2)')
      emit(43, 'RuntimeException: secret\n at private.app.run(Main.java:3)')
      emit(44, 'FATAL EXCEPTION: main')
      emit(45, 'ordinary error')
    })
    assert.deepEqual(read(), { state: 'empty' })
    await toggle()
    await select('quality')
    assert.deepEqual(read(), { state: 'ready', crash: 1, stack: 1, partial: 1 })
    assert.deepEqual(f.control, [['resume', 'log'], ['pause', 'log']])
    assert.equal(f.opens.length, 1)
    for (const other of [null, { ...device, key: platform + ':B' }, { ...device, [generation]: 2 },
      { ...device, [generation]: undefined }, { ...device, state: 'offline' }, { ...device, ambiguousIdentity: true }]) {
      assert.deepEqual(read(other), { state: 'released' })
    }
    await act(async () => runInAction(() => { f.store.toolDevice[generation]++ }))
    assert.deepEqual(read(device), { state: 'released' })
    assert.deepEqual(read(), { state: 'released' })
    assert.deepEqual(f.closed, ['log'])
    assert.equal(f.opens.length, 1)
    await select('hilog')
    await act(async () => f.opens[1].resolve('replacement'))
    await toggle()
    assert.deepEqual(read(), { state: 'ready', crash: 0, stack: 0, partial: 0 })
    await act(async () => f.root.unmount())
    assert.deepEqual(read(), { state: 'released' })
  })
}

test('quality releases exception counts on close, clear and stream restart', async t => {
  const shared = load('src/renderer/main/components/quality/logEvidence.ts')
  const device = { key: 'A', platform: 'harmony', connectionGeneration: 7 }
  const f = await logFixture(t, {}, undefined, { '../quality/logEvidence': shared }, device)
  const read = () => ({ ...shared.logEvidence(device) })
  const click = name => act(async () => button(f.host, name).click())
  const append = () => act(async () => f.listeners.get('deviceLogEntry')('log', {
    date: new Date(1000), pid: 1, tid: 2, level: 6, tag: 'Runtime', message: 'FATAL EXCEPTION: main',
  }))
  await act(async () => f.opens[0].resolve('log'))
  await append()
  for (const action of ['deviceLogExceptions', 'clear', 'restart']) {
    await click('deviceLogExceptions')
    assert.deepEqual(read(), { state: 'ready', crash: 0, stack: 0, partial: 1 })
    await click(action)
    assert.deepEqual(read(), { state: 'released' })
    if (action === 'clear') await append()
  }
  await act(async () => f.opens[1].resolve('next'))
  assert.deepEqual(read(), { state: 'released' })
})

test('device logs: closes late opens and restart generations, hiding pauses and showing resumes without reopening', async (t) => {
  const f = await logFixture(t)
  await act(async () => button(f.host, 'restart').click())
  assert.equal(f.opens.length, 2)
  await act(async () => f.opens[1].resolve('new'))
  await act(async () => f.opens[0].resolve('old'))
  assert.deepEqual(f.closed, ['old'])
  await act(async () =>
    runInAction(() => {
      f.store.panel = 'shell'
    }),
  )
  assert.deepEqual(f.control.at(-1), ['pause', 'new'])
  await act(async () =>
    runInAction(() => {
      f.store.panel = 'hilog'
    }),
  )
  assert.deepEqual(f.control.at(-1), ['resume', 'new'])
  assert.equal(f.opens.length, 2)
  await act(async () => f.root.unmount())
  assert.deepEqual(f.closed, ['old', 'new'])
})

test('device logs: late open after unmount is closed and failed opens offer retry', async (t) => {
  const f = await logFixture(t)
  await act(async () => f.opens[0].reject(Error('synthetic open failure')))
  assert.ok(f.host.querySelector('[role="alert"]'))
  await act(async () => button(f.host, 'restart').click())
  await act(async () => f.root.unmount())
  await act(async () => f.opens[1].resolve('late'))
  assert.deepEqual(f.closed, ['late'])
})

test('a workflow can resume only the selected open log stream for one run', async t => {
  const shared = load('src/renderer/main/components/deviceLogs/workflowLogs.ts')
  let viewer
  const logs = await logFixture(t, {}, current => { viewer = current }, { './workflowLogs': shared })
  const targets = ['A', 'B'].map(key => ({ key, name: 'Device', platform: 'harmony', state: 'ready' }))
  const requests = []
  const flow = await fixture(t, 'devices/AutomationPanel', {
    mocks: { '../deviceLogs/workflowLogs': shared },
    props: { active: true, initial: ['B'], targets, sessions: [], setBusy() {} },
    main: {
      getMainStore: async () => [],
      phoneWorkflow(request) {
        if (request.command !== 'run') return Promise.resolve({})
        const call = deferred()
        requests.push({ ...call, control: logs.control.at(-1) })
        return call.promise
      },
    },
  })
  const option = () => flow.host.querySelector('[data-flow="logs"]')
  const click = element => act(async () => element.click())
  const run = () => click(flow.host.querySelector('[data-action="flow-run"]'))
  const select = () => click(flow.host.querySelector('[data-flow-device="A"]'))
  const page = panel => act(async () => runInAction(() => { logs.store.panel = panel }))
  const emit = (id, message) => act(async () => logs.listeners.get('deviceLogEntry')(id, {
    date: new Date(1000), pid: 1, tid: 2, level: 6, tag: 'Runtime', message,
  }))
  await act(async () => {
    const action = flow.host.querySelector('[data-flow="action"]')
    action.value = 'observe'
    action.dispatchEvent(new window.Event('change', { bubbles: true }))
  })
  await click(flow.host.querySelector('[data-action="flow-add"]'))
  await page('devices')
  await select()
  assert.equal(option(), null)
  await select()
  await act(async () => logs.opens[0].resolve('first'))
  assert.equal(option(), null, 'a selected device of the same model does not qualify')
  await select()
  assert.equal(option().checked, false)
  await run()
  assert.deepEqual(requests[0].control, ['pause', 'first'])
  await emit('first', 'hidden')
  await act(async () => requests[0].resolve({}))
  await click(option())
  await select()
  await select()
  assert.equal(option().checked, false, 'deselection revokes opt-in')
  await click(option())
  await run()
  assert.deepEqual(requests[1].control, ['resume', 'first'])
  await emit('other', 'wrong source')
  await emit('first', 'one\n stack')
  await act(async () => requests[1].reject(Error('workflow interrupted')))
  assert.deepEqual(logs.control.at(-1), ['pause', 'first'])
  assert.equal(option().checked, false)
  await emit('first', 'after completion')
  assert.deepEqual(viewer.snapshot('all').map(row => row.message), ['one\n stack'])
  assert.equal(logs.opens.length, 1)

  await click(option())
  await run()
  await page('hilog')
  await click(button(logs.host, 'pause'))
  await page('devices')
  await emit('first', 'manually paused')
  await act(async () => requests[2].resolve({}))
  assert.equal(option(), null)
  assert.equal(viewer.snapshot('all').length, 1)
  await page('hilog')
  await click(button(logs.host, 'resume'))
  await page('devices')
  await click(option())
  await run()
  await act(async () => logs.listeners.get('deviceLogsEnded')('first'))
  await page('hilog')
  await click(button(logs.host, 'restart'))
  await page('devices')
  await act(async () => logs.opens[1].resolve('replacement'))
  assert.deepEqual(logs.control.at(-1), ['pause', 'replacement'])
  await emit('first', 'late')
  await emit('replacement', 'same key after reconnect')
  await act(async () => requests[3].resolve({}))
  assert.equal(option().checked, false)
  assert.equal(viewer.snapshot('all').length, 0)
})

test('an Android reattachment revokes workflow log access without reopening a hidden reader', async t => {
  const shared = load('src/renderer/main/components/deviceLogs/workflowLogs.ts')
  const logs = await logFixture(t, {}, undefined, { './workflowLogs': shared })
  const phone = { key: 'android:A', platform: 'android', name: 'Phone', androidAttachment: 1 }
  const change = values => act(async () => runInAction(() => Object.assign(logs.store, values)))
  await change({ toolDevice: phone })
  await act(async () => logs.opens[1].resolve('first'))
  await change({ panel: 'devices' })
  const original = shared.workflowLogFor([phone])
  const replacement = { ...phone, androidAttachment: 2 }
  assert.equal(shared.workflowLogFor([replacement]), undefined)
  const stop = shared.receiveDuringRun(original, [phone.key])
  assert.deepEqual(logs.control.at(-1), ['resume', 'first'])
  await change({ toolDevice: replacement })
  assert.deepEqual(logs.closed, ['first'])
  assert.equal(logs.opens.length, 2)
  assert.equal(shared.receivingDuringRun('first'), false)
  await change({ panel: 'hilog' })
  await act(async () => logs.opens[2].resolve('next'))
  await change({ panel: 'devices' })
  assert.equal(shared.workflowLogFor([replacement]).id, 'next')
  assert.equal(shared.receiveDuringRun(original, [phone.key]), undefined)
  assert.deepEqual(logs.control.at(-1), ['pause', 'next'])
  stop()
})

async function setLogFilter(host, label, value) {
  const input = host.querySelector('input[type="search"][aria-label="' + label + '"]')
  assert.ok(input, 'Missing log filter: ' + label)
  await act(async () => {
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(input, value)
    input.dispatchEvent(new window.Event('input', { bubbles: true }))
  })
}

test('device logs: a short pause or hidden page breaks even an identical exception source', async t => {
  const f = await logFixture(t)
  await act(async () => f.opens[0].resolve('log'))
  const emit = message => f.listeners.get('deviceLogEntry')('log', {
    date: new Date(1000), pid: 1, tid: 2, level: 6, tag: 'Runtime', message,
  })
  const select = panel => act(async () => runInAction(() => { f.store.panel = panel }))
  for (const pause of [true, false]) {
    await act(async () => emit('FATAL EXCEPTION: main'))
    if (pause) await act(async () => button(f.host, 'pause').click())
    else await select('shell')
    await act(async () => emit('not received'))
    if (pause) await act(async () => button(f.host, 'resume').click())
    else await select('hilog')
    await act(async () => emit('java.lang.RuntimeException: handled\n at run (Index.ets:4:9)'))
    await act(async () => button(f.host, 'deviceLogExceptions').click())
    const groups = [...f.host.querySelectorAll('[data-exception-kind]')]
    assert.deepEqual(groups.map(g => g.dataset.exceptionKind), ['partial', 'stack'])
    assert.equal(groups[0].querySelector('pre').textContent, 'FATAL EXCEPTION: main')
    await act(async () => button(f.host, 'clear').click())
  }
})

test('device logs: message search combines literal text with metadata for retained and incoming logs', async t => {
  let widget
  const f = await logFixture(t, {}, value => { widget = value })
  await act(async () => f.opens[0].resolve('log'))
  const emit = (message, tag = 'Network', processName = 'com.test') =>
    f.listeners.get('deviceLogEntry')('log', {
      date: new Date(), pid: 1, tid: 1, level: 4, type: 0, domain: '00001', tag, processName, message,
    })
  const messages = () => widget.displayEntries.map(row => row.message)
  await act(async () => {
    emit('连接 [A.B] Timeout')
    emit('A timeout')
    emit('metadata only', 'Network [A.B] Timeout')
    emit('[a.b] timeout', 'Storage')
    emit('[A.B] timeout', 'Network', 'other.app')
  })
  await setLogFilter(f.host, 'processName', 'com.test')
  await setLogFilter(f.host, 'tag', 'net')
  await setLogFilter(f.host, 'deviceLogSearchMessage', '  [a.b] tIMEout  ')
  assert.deepEqual(messages(), ['连接 [A.B] Timeout'])
  await setLogFilter(f.host, 'deviceLogSearchMessage', '重试')
  assert.deepEqual(messages(), [])
  assert.match(f.host.textContent, /deviceLogNoResults/)
  await act(async () => emit('重试', 'Storage'))
  assert.match(f.host.textContent, /deviceLogNoResults/)
  await act(async () => emit('正在重试…'))
  assert.deepEqual(messages(), ['正在重试…'])
  assert.doesNotMatch(f.host.textContent, /deviceLogNoResults/)
  await act(async () => button(f.host, 'deviceLogSaveFiltered').click())
  assert.match(f.downloads[0][0], /^[^\n]+\/Network: 正在重试…$/)
  await act(async () => button(f.host, 'deviceLogSaveAll').click())
  assert.equal(f.downloads[1][0].split('\n').length, 7)
  await setLogFilter(f.host, 'deviceLogSearchMessage', '  ')
  assert.deepEqual(messages(), ['连接 [A.B] Timeout', 'A timeout', 'metadata only', '正在重试…'])
  assert.equal(f.opens.length, 1)
})

test('a hidden device log panel replies with frozen, complete matches for the current device only', async t => {
  const replies = []
  const f = await logFixture(t, { replyReportLogs: async (_, data) => replies.push(data) })
  await act(async () => f.opens[0].resolve('log'))
  const emit = message => f.listeners.get('deviceLogEntry')('log', {
    date: new Date(1000), pid: 1, tid: 2, level: 5, tag: 'Net', processName: 'com.example.app:worker', message,
  })
  await act(async () => { emit('one\n stack'); emit('unrelated') })
  await setLogFilter(f.host, 'processName', ':worker')
  await setLogFilter(f.host, 'deviceLogSearchMessage', 'stack')
  await act(async () => runInAction(() => { f.store.panel = 'devices' }))
  f.listeners.get('requestReportLogs')('request', 'B')
  assert.equal(replies.pop(), 'unavailable')
  f.listeners.get('requestReportLogs')('request', 'A')
  const frozen = replies.pop()
  assert.equal(frozen.stream, 'log')
  assert.equal(Object.hasOwn(frozen, 'traces'), false)
  assert.match(frozen.conditions, /processName · :worker/)
  assert.doesNotMatch(frozen.conditions, /bundleName/)
  assert.match(frozen.conditions, /stack/)
  assert.equal(frozen.rows[0].time, 1000)
  assert.match(frozen.rows[0].text, /one\n stack$/)
  await act(async () => runInAction(() => { f.store.panel = 'hilog' }))
  await act(async () => emit('another stack'))
  assert.equal(frozen.rows.length, 1)
  await act(async () => button(f.host, 'clear').click())
  f.listeners.get('requestReportLogs')('request', 'A')
  assert.equal(replies.pop().rows.length, 0)
})

test('workflow traces preserve the full time span and exclude filtered records, partial stacks and stray text', async t => {
  const replies = []
  const f = await logFixture(t, { replyReportLogs: async (_, data) => replies.push(data) })
  await act(async () => f.opens[0].resolve('log'))
  const emit = (ms, message, pid = 42, processName = 'com.app:worker') => {
    f.listeners.get('deviceLogEntry')('log', {
      date: new Date(ms), pid, tid: 7, level: 6, tag: 'Runtime', processName, message,
    })
  }
  const read = () => {
    f.listeners.get('requestReportLogs')('request', 'A', true)
    return JSON.parse(JSON.stringify(replies.pop()))
  }
  const error = 'TypeError: keep'
  const frame = '    at keep (Index.ets:42:7)'
  await act(async () => {
    emit(1000, error)
    emit(1010, 'unrelated', 43, 'other.app')
    emit(1020, frame)
    // A hidden middle frame invalidates the whole second stack.
    emit(1100, error)
    emit(1110, '    at hidden (Index.ets:1:1)')
    emit(1120, frame)
    // Only the exception lines of a matching multiline record are candidates.
    emit(1200, ['sensitive', error, frame, 'unrelated', 'FATAL EXCEPTION: main'].join('\n'))
    // A message cannot override the process attached to the HiLog record.
    emit(1250, ['FATAL EXCEPTION: main', 'Process: other.app, PID: 42', error, frame].join('\n'))
    emit(1300, error)
  })
  await act(async () => button(f.host, 'pause').click())
  await act(async () => button(f.host, 'resume').click())
  await act(async () => emit(1301, frame))
  await setLogFilter(f.host, 'deviceLogSearchMessage', 'keep')
  const snapshot = read()
  assert.equal(snapshot.rows.length, 8)
  const trace = { kind: 'stack', processName: 'com.app:worker', lines: [error, frame] }
  assert.deepEqual(snapshot.traces, [
    { ...trace, time: 1000, end: 1020 },
    { ...trace, time: 1200, end: 1200 },
  ])
})

test('workflow traces isolate multiple Logcat crashes in one record and require PID-bound process evidence', async t => {
  const replies = []
  const f = await logFixture(t, { replyReportLogs: async (_, data) => replies.push(data) })
  await act(async () => runInAction(() => {
    f.store.toolDevice = { key: 'android:A', platform: 'android', name: 'Phone' }
  }))
  const id = 'android:logcat:1'
  await act(async () => f.opens[1].resolve(id))
  const crash = (name, pid) => [
    'FATAL EXCEPTION: main', 'Process: ' + name + ', PID: ' + pid,
    'java.lang.Exception: ' + name, '    at example.Main.start(Main.java:42)',
  ]
  const first = crash('com.example', 42)
  const second = crash('other.app', 42)
  await act(async () => f.listeners.get('deviceLogEntry')(id, {
    date: new Date(2000), pid: 42, tid: 7, level: 7, tag: 'AndroidRuntime',
    message: [...first, ...second, ...crash('wrong.pid', 77)].join('\n'),
  }))
  f.listeners.get('requestReportLogs')('request', 'android:A', true)
  const snapshot = JSON.parse(JSON.stringify(replies.pop()))
  assert.equal(snapshot.rows.length, 1)
  assert.deepEqual(snapshot.traces, [
    { time: 2000, end: 2000, kind: 'crash', processName: 'com.example', lines: first },
    { time: 2000, end: 2000, kind: 'crash', processName: 'other.app', lines: second },
  ])
})

test('workflow traces share the original log character budget only when explicitly requested', async t => {
  const replies = []
  const f = await logFixture(t, { replyReportLogs: async (_, data) => replies.push(data) })
  await act(async () => f.opens[0].resolve('log'))
  await act(async () => f.listeners.get('deviceLogEntry')('log', {
    date: new Date(1000), pid: 42, tid: 7, level: 6, tag: 'Runtime', processName: 'com.app',
    message: 'TypeError: ' + 'x'.repeat(1024 * 1024) + '\n    at main (Index.ets:42:7)',
  }))
  const request = f.listeners.get('requestReportLogs')
  request('request', 'A', 'true')
  assert.equal(replies.pop().rows.length, 1)
  request('request', 'A', true)
  assert.equal(replies.pop(), 'tooLarge')
})

test('device logs: filtering exposes no results while Save still exports hidden records', async (t) => {
  const f = await logFixture(t)
  await act(async () => f.opens[0].resolve('log'))
  await act(async () =>
    f.listeners.get('deviceLogEntry')('log', {
      date: '2026-11-03T00:00:00Z',
      pid: 1,
      tid: 1,
      level: 4,
      type: 0,
      domain: '00000',
      tag: 'test',
      processName: 'com.example.app',
      message: 'retained-message',
    }),
  )
  const priority = f.host.querySelectorAll('select')[1]
  await act(async () => {
    priority.value = '6'
    priority.dispatchEvent(new window.Event('change', { bubbles: true }))
  })
  assert.match(f.host.textContent, /deviceLogNoResults/)
  await act(async () => button(f.host, 'deviceLogSaveFiltered').click())
  assert.equal(f.downloads.length, 0)
  await act(async () => button(f.host, 'deviceLogSaveAll').click())
  assert.match(f.downloads[0][0], /retained-message/)
  await act(async () => {
    priority.value = '2'
    priority.dispatchEvent(new window.Event('change', { bubbles: true }))
  })
  assert.doesNotMatch(f.host.textContent, /deviceLogNoResults/)
})

test('device logs: export retains the same bounded entries as real Ui, paused events do not enter the buffer, clear empties export', async (t) => {
  let widget
  const copied = [],
    menus = []
  const logReplies = []
  const f = await logFixture(
    t,
    { replyReportLogs: async (_, data) => logReplies.push(data) },
    (value) => {
      widget = value
    },
    {
      'share/renderer/lib/clipboard': { copyText: async value => { copied.push(value); return true } },
      'share/renderer/lib/contextMenu': (_, template) => menus.push(template),
    },
  )
  await act(async () => f.opens[0].resolve('log'))
  const emit = (message) =>
    f.listeners.get('deviceLogEntry')('log', {
      date: '2026-11-03T00:00:00Z',
      pid: 1,
      tid: 1,
      level: 4,
      type: 0,
      domain: '00000',
      tag: 'test',
      message,
    })
  // UI removes 1,000 oldest records when the 10,000 limit + batch is reached.
  const logSnapshot = () => {
    f.listeners.get('requestReportLogs')('request', 'A', true)
    return logReplies.pop()
  }
  await setLogFilter(f.host, 'deviceLogSearchMessage', 'message-0')
  await act(async () => {
    for (let i = 0; i < 10999; i++) emit(`message-${i}`)
  })
  assert.equal(widget.displayEntries.length, 1)
  const beforeEviction = logSnapshot()
  assert.equal(beforeEviction.evicted, false)
  assert.equal(beforeEviction.clockSample.device, new Date('2026-11-03T00:00:00Z').getTime())
  assert.ok(Number.isSafeInteger(beforeEviction.clockSample.received))
  await act(async () => emit('message-10999'))
  const afterEviction = logSnapshot()
  assert.equal(afterEviction.evicted, true)
  assert.equal(afterEviction.rows.length, 0)
  assert.equal(afterEviction.clockSample, undefined)
  assert.equal(widget.displayEntries.length, 0)
  assert.match(f.host.textContent, /deviceLogNoResults/)
  assert.ok(button(f.host, 'deviceLogSaveFiltered').disabled)
  await setLogFilter(f.host, 'deviceLogSearchMessage', '')
  assert.doesNotMatch(f.host.textContent, /deviceLogNoResults/)
  await act(async () => button(f.host, 'pause').click())
  await act(async () => emit('paused-message'))
  await act(async () => button(f.host, 'deviceLogSaveFiltered').click())
  const lines = f.downloads[0][0].split('\n')
  assert.equal(lines.length, 10000)
  assert.match(lines[0], /message-1000$/)
  assert.match(lines.at(-1), /message-10999$/)
  assert.equal(
    widget.entries.length,
    lines.length,
    'real UI retained buffer agrees with export',
  )
  assert.equal(
    widget.displayEntries.length,
    lines.length,
    'real UI display buffer agrees with export',
  )
  assert.doesNotMatch(f.downloads[0][0], /paused-message/)
  // Ui's stored data-idx predates batch eviction. The UI must copy the
  // actual visible row, even when the engine's shifted entry lookup differs.
  // jsdom has no measured log heights. Materialize a real retained row in its
  // owning widget so its actual delegated context-menu handler can receive it.
  const row = widget.entries[0].container
  widget.container.appendChild(row)
  const visibleMessage = row.querySelector('.ui-log-viewer-message').textContent
  await act(async () =>
    row.dispatchEvent(new window.MouseEvent('contextmenu', { bubbles: true })),
  )
  await act(async () =>
    menus
      .at(-1)
      .find((item) => item.label === 'copy')
      .click(),
  )
  assert.deepEqual(copied, [visibleMessage])
  await act(async () => button(f.host, 'clear').click())
  assert.equal(logSnapshot().evicted, false)
  assert.ok(button(f.host, 'deviceLogSaveFiltered').disabled)
  assert.ok(button(f.host, 'deviceLogSaveAll').disabled)
  assert.equal(widget.entries.length, 0)
  assert.equal(
    widget.displayEntries.length,
    0,
    'clear must also reset UI display bookkeeping before future eviction',
  )
})

test('Android shell binds before draining the first output, forwards binary input and shows only Android shortcuts', async (t) => {
  const b = terminalBoundary(), listeners = new Map(), writes = []
  const sizes = []
  const id = 'opaque-shell-handle'
  const f = await fixture(t, 'shell/Shell', {
    ...b,
    store: observable({ toolDevice: { key: 'android:A', platform: 'android' }, panel: 'shell', theme: 'light' }),
    main: {
      on(event, fn) { listeners.set(event, fn); return () => listeners.delete(event) },
      createShell: async () => id,
      resizeAndroidShell: async (...args) => { sizes.push(args) },
      activateShell: async session => {
        assert.equal(session, id)
        assert.deepEqual(sizes, [[id, 32, 110]])
        listeners.get('shellData')(id, 'initial prompt $ ')
      },
      writeShell: async (session, data) => {
        assert.equal(session, id)
        writes.push(data)
      },
      killShell: async () => {},
    },
  })
  assert.equal(b.instances[0].lastWrite, 'initial prompt $ ')
  assert.deepEqual(writes, [])
  assert.deepEqual(sizes, [[id, 32, 110]])
  await act(async () => b.instances[0].resized({ rows: 40, cols: 140 }))
  assert.deepEqual(sizes.at(-1), [id, 40, 140])
  await act(async () => b.instances[0].binary('\u0000\u00fe'))
  assert.deepEqual(Array.from(writes[0]), [0, 254])
  await act(async () => button(f.host, 'shortcut').click())
  assert.match(f.host.textContent, /getprop ro.product.model/)
  assert.doesNotMatch(f.host.textContent, /bm get|hidumper/)
  const battery = [...f.host.querySelectorAll('dialog button')].find(node => node.textContent.includes('dumpsys battery'))
  await act(async () => battery.click())
  assert.equal(writes.at(-1), 'dumpsys battery\n')
  await act(async () => listeners.get('shellEnded')(id))
  assert.match(f.host.textContent, /shellEnded/)
  await act(async () => f.root.unmount())
  assert.equal(b.instances[0].binary, null)
  assert.equal(b.instances[0].resized, null)
})

test('the log viewer alone supplies a searchable PID label for unresolved HiLog process names', async t => {
  let viewer
  const f = await logFixture(t, {}, value => { viewer = value })
  await act(async () => f.opens[0].resolve('stream'))
  const entry = { date: new Date(), pid: 42, tid: 43, level: 4, type: 0, domain: '00001', tag: 'Ui', message: 'line' }
  await act(async () => f.listeners.get('deviceLogEntry')('stream', entry))
  await setLogFilter(f.host, 'processName', 'pid-99')
  assert.equal(button(f.host, 'deviceLogSaveFiltered').disabled, true)
  await setLogFilter(f.host, 'processName', 'pid-42')
  assert.equal(button(f.host, 'deviceLogSaveFiltered').disabled, false)
  assert.equal(entry.processName, undefined)
  const [displayed] = viewer.snapshot('filtered')
  assert.equal(displayed.processLabel, 'pid-42')
  assert.equal('package' in displayed, false)
})

test('Android logcat searches folded lines alongside PID, exports the original and handles EOF', async (t) => {
  let widget
  const f = await logFixture(t, {}, value => { widget = value })
  await act(async () => runInAction(() => {
    f.store.toolDevice = { key: 'android:A', platform: 'android', name: 'Phone' }
  }))
  const id = 'android:logcat:1'
  await act(async () => f.opens[1].resolve(id))
  assert.equal(f.host.querySelector('h1').textContent, 'androidLogcat')
  assert.ok(f.host.querySelector('input[aria-label="androidLogPid"]'))
  assert.ok(f.host.querySelector('option[value="7"]'))
  const message = '  first\nsecond  \n'
  await act(async () => f.listeners.get('deviceLogEntry')(id, {
    date: new Date(), pid: 42, tid: 43, level: 7, tag: 'CrashTag', message,
  }))
  const [displayed] = widget.snapshot('all')
  assert.equal(displayed.pid, 42)
  assert.equal(displayed.processLabel, '42')
  assert.equal('package' in displayed, false)
  const preview = () => widget.displayEntries[0].container.querySelector('.ui-log-viewer-message').textContent
  assert.equal(preview(), '  first')
  await setLogFilter(f.host, 'deviceLogSearchMessage', ' SECOND ')
  assert.equal(preview(), 'second  ')
  await setLogFilter(f.host, 'androidLogPid', '99')
  assert.equal(widget.displayEntries.length, 0)
  assert.match(f.host.textContent, /deviceLogNoResults/)
  await setLogFilter(f.host, 'androidLogPid', '42')
  assert.equal(preview(), 'second  ')
  assert.doesNotMatch(f.host.textContent, /deviceLogNoResults/)
  await act(async () => button(f.host, 'deviceLogSaveFiltered').click())
  assert.ok(f.downloads[0][0].endsWith(` F CrashTag: ${message}`), 'export preserves the original message and tag')
  await setLogFilter(f.host, 'deviceLogSearchMessage', '')
  assert.equal(preview(), '  first')
  await act(async () => f.listeners.get('deviceLogsEnded')(id))
  assert.ok(f.host.querySelector('[role="alert"]'))
  assert.equal(button(f.host, 'pause').disabled, true)
})

test('terminal keeps hidden output and draft input on its own session, then detaches on device replacement', async t => {
  const boundary = terminalBoundary()
  const listeners = new Map(), writes = [], killed = []
  const store = observable({ toolDevice: { key: 'first' }, panel: 'shell', theme: 'light' })
  const f = await fixture(t, 'shell/Term', {
    ...boundary, store, props: { visible: true, onCreate() {}, onSessionIdChange() {} },
    main: {
      on(event, fn) { listeners.set(event, fn); return () => listeners.delete(event) },
      createShell: async key => 'session-' + key,
      writeShell: async (...args) => writes.push(args),
      killShell: async id => killed.push(id),
    },
  })
  const original = boundary.instances[0]
  await act(async () => original.input('unfinished draft'))
  await f.render({ visible: false })
  const oldData = listeners.get('shellData')
  await act(async () => oldData('session-first', 'background output'))
  assert.equal(original.lastWrite, 'background output')
  const before = boundary.fit.length
  boundary.resize[0].fn()
  assert.equal(boundary.fit.length, before)
  await f.render({ visible: true })
  assert.equal(boundary.instances.length, 1)
  assert.ok(boundary.fit.length > before)
  await act(async () => runInAction(() => { store.toolDevice = { key: 'second' } }))
  assert.deepEqual(killed, ['session-first'])
  await act(async () => oldData('session-first', 'late output'))
  const replacement = boundary.instances[1]
  await act(async () => {
    listeners.get('shellData')('session-first', 'wrong id')
    replacement.input('new draft')
  })
  assert.equal(replacement.lastWrite, undefined)
  assert.deepEqual(writes, [['session-first', 'unfinished draft'], ['session-second', 'new draft']])
})

test('terminal clipboard result from before a reset cannot enter the replacement session', async t => {
  const boundary = terminalBoundary(), clipboard = deferred(), writes = []
  let serial = 0
  const f = await fixture(t, 'shell/Term', {
    ...boundary, props: { visible: true, onCreate() {}, onSessionIdChange() {} },
    globals: { ...boundary.globals, navigator: { clipboard: { readText: () => clipboard.promise } } },
    main: { on: () => () => {}, createShell: async () => String(++serial),
      killShell: async () => {}, writeShell: async (...args) => writes.push(args) },
  })
  await act(async () => f.host.querySelector('.term').dispatchEvent(new window.MouseEvent('contextmenu', { bubbles: true })))
  const action = name => boundary.menus[0].find(item => item.label === name).click()
  await act(async () => { void action('paste'); action('reset') })
  await act(async () => clipboard.resolve('old draft'))
  assert.equal(serial, 2)
  assert.deepEqual(writes, [])
})

test('terminal releases a created handle when fitting fails before adoption', async () => {
  const b = terminalBoundary(), states = [], killed = []
  const term = new b.mocks['@xterm/xterm'].Terminal()
  const { bindDeviceSession } = load('src/renderer/main/components/shell/deviceSession.ts', {}, {
    main: { on: () => () => {}, createShell: async () => 'created', killShell: id => killed.push(id) },
  })
  const session = bindDeviceSession(term, {
    device: 'device', current: () => true, fit() { throw Error('fit failed') },
    status: value => states.push(value), publish() {},
  })
  await session.start()
  session.dispose()
  assert.deepEqual(states, ['loading', 'error'])
  assert.deepEqual(killed, ['created'])
})

for (const stage of ['resize', 'activate']) {
  test('terminal releases its Android shell when initial ' + stage + ' fails', async () => {
    const b = terminalBoundary(), states = [], killed = [], actions = []
    const term = new b.mocks['@xterm/xterm'].Terminal()
    const { bindDeviceSession } = load('src/renderer/main/components/shell/deviceSession.ts', {}, {
      main: {
        on: () => () => {}, createShell: async () => 'opaque', killShell: id => killed.push(id),
        resizeAndroidShell: async () => {
          actions.push('resize')
          if (stage === 'resize') throw Error('size failed')
        },
        activateShell: async () => { actions.push('activate'); throw Error('adoption failed') },
      },
    })
    const session = bindDeviceSession(term, {
      android: true, device: 'phone', current: () => true, fit() {}, publish() {}, status: value => states.push(value),
    })
    await session.start()
    assert.equal(session.id, '')
    session.dispose()
    assert.deepEqual(actions, stage === 'resize' ? ['resize'] : ['resize', 'activate'])
    assert.equal(states.at(-1), 'error')
    assert.deepEqual(killed, ['opaque'])
  })
}

test('terminal Android initial prompt acknowledgement preserves a later input failure', async () => {
  const b = terminalBoundary(), states = [], drain = deferred(), started = deferred()
  const term = new b.mocks['@xterm/xterm'].Terminal()
  const { bindDeviceSession } = load('src/renderer/main/components/shell/deviceSession.ts', {}, {
    main: { on: () => () => {}, createShell: async () => 'android:current', killShell() {},
      resizeAndroidShell: async () => {}, writeShell: async () => { throw Error('input failed') },
      activateShell: async () => {
        started.resolve()
        await drain.promise
      } },
  })
  const session = bindDeviceSession(term, {
    android: true, device: 'fixture', current: () => true, fit() {}, publish() {}, status: value => states.push(value),
  })
  const opening = session.start()
  await started.promise
  await term.input('draft')
  drain.resolve()
  await opening
  session.dispose()
  assert.deepEqual(states, ['loading', 'ready', 'error'])
})

test('device logs: expired row menu cannot clear records from a restarted stream', async t => {
  let widget, menu
  const f = await logFixture(t, {}, current => { widget = current }, {
    'share/renderer/lib/contextMenu': (_, template) => { menu = template },
  })
  const emit = (id, message) => f.listeners.get('deviceLogEntry')(id, {
    date: new Date(), pid: 1, tid: 2, level: 4, tag: 'test', message,
  })
  await act(async () => f.opens[0].resolve('first'))
  await act(async () => emit('first', 'old'))
  const row = widget.entries[0].container
  widget.container.appendChild(row)
  await act(async () => row.dispatchEvent(new window.MouseEvent('contextmenu', { bubbles: true })))
  await act(async () => button(f.host, 'restart').click())
  await act(async () => f.opens[1].resolve('replacement'))
  await act(async () => emit('replacement', 'new'))
  await act(async () => menu.find(item => item.label === 'clear').click())
  assert.equal(button(f.host, 'deviceLogSaveAll').disabled, false)
  await act(async () => button(f.host, 'deviceLogSaveAll').click())
  assert.match(f.downloads[0][0], /new$/)
})

test('device logs: switching panels retains filters and export, drops hidden output, and cleans up on device switch', async t => {
  const f = await logFixture(t)
  const entry = { date: new Date(), level: 5, type: 1, domain: '123', tag: 'sample',
    pid: 12, tid: 34, processName: 'pkg', message: 'multi\nline' }
  await act(async () => f.opens[0].resolve('first'))
  const receive = f.listeners.get('deviceLogEntry')
  await act(async () => receive('first', entry))
  const filter = f.host.querySelector('input[type="search"]')
  await act(async () => {
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(filter, 'no-match')
    filter.dispatchEvent(new window.Event('input', { bubbles: true }))
  })
  await act(async () => runInAction(() => { f.store.panel = 'devices' }))
  await act(async () => receive('first', { ...entry, message: 'hidden' }))
  await act(async () => runInAction(() => { f.store.panel = 'hilog' }))
  assert.equal(f.opens.length, 1)
  assert.equal(filter.value, 'no-match')
  await act(async () => button(f.host, 'deviceLogSaveAll').click())
  assert.match(f.downloads[0][0], /12 {4}34 {4}W I123\/sample: multi\nline$/)
  assert.doesNotMatch(f.downloads[0][0], /hidden/)
  await act(async () => runInAction(() => { f.store.toolDevice = { key: 'B', name: 'Second' } }))
  await act(async () => f.opens[1].resolve('second'))
  await act(async () => receive('first', entry))
  assert.deepEqual(f.closed, ['first'])
  assert.ok(button(f.host, 'deviceLogSaveAll').disabled)
  assert.ok(button(f.host, 'deviceLogSaveFiltered').disabled)
  await act(async () => f.root.unmount())
  assert.deepEqual(f.closed, ['first', 'second'])
  assert.equal(f.listeners.size, 0)
})
