// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { test } = require('node:test')
const { observable, runInAction } = require('mobx')
const { setup, load, React } = require('./helpers/workspace-renderer.cjs')

const createRoot = setup()
const { act } = React

async function mount(t, Component) {
  const host = document.body.appendChild(document.createElement('div'))
  const root = createRoot(host)
  t.after(async () => {
    await act(async () => root.unmount())
    host.remove()
  })
  await act(async () => root.render(React.createElement(Component)))
  return host
}

test('only successful samples appear in charts, with one CPU and two GB decimal places', async t => {
  const requests = []
  const timers = new Set()
  const Graph = load('src/share/renderer/process/components/Graph.tsx', {
    '@scrcpy-plus/ui-performance-monitor/react': ({ title, data }) =>
      React.createElement('output', { 'data-chart': title }, data()),
    '../store': { theme: 'light' },
    'common/theme': {},
    '../../../common/i18n': { t: key => key },
  }, {
    main: {
      getCpuAndMem: () => new Promise((resolve, reject) => {
        requests.push({ resolve, reject })
      }),
    },
    setTimeout(callback) {
      timers.add(callback)
      return callback
    },
    clearTimeout: callback => timers.delete(callback),
  }).default

  const host = await mount(t, Graph)
  assert.equal(host.querySelector('output'), null, 'pending charts have no number')
  assert.equal(host.querySelector('[role="status"]')?.textContent, 'toolLoading')

  await act(async () => requests[0].reject(new Error('unavailable')))
  assert.ok(host.querySelector('[role="alert"]'))
  assert.equal(host.querySelector('output'), null)

  await act(async () => host.querySelector('button').click())
  await act(async () => requests[1].resolve({ cpu: 12.3456789, memory: 2.3456789 * 1048576 }))
  const mountedCharts = [...host.querySelectorAll('output')]
  assert.deepEqual(mountedCharts.map(chart => chart.textContent), ['12.3', '2.35'])

  const [poll] = timers
  timers.delete(poll)
  await act(async () => { void poll() })
  await act(async () => requests[2].reject(new Error('unavailable again')))
  assert.ok(host.querySelector('[role="alert"]'))
  assert.deepEqual(
    [...host.querySelectorAll('output')],
    mountedCharts,
    'a later failure retains both existing chart instances and data',
  )
})

test('stale rows stay visible but cannot be inspected or stopped through a pending dialog', async t => {
  const row = {
    pid: 13,
    name: 'Last seen',
    type: 'Tab',
    webContentsId: 7,
    cpu: 1,
    memory: 1024,
    creationTime: 1,
    managed: true,
  }
  const store = observable({
    error: false,
    process: row,
    processes: [row],
    filter: '',
    loading: false,
    refresh: async () => {},
  })
  const commands = []
  const Toolbar = load('src/share/renderer/process/components/Toolbar.tsx', {
    '../store': store,
    '../../../common/i18n': { t: key => key },
    '../../common/i18n': { t: key => key },
    '../../../common/util': { isDev: () => false },
  }, {
    main: {
      killProcess: () => commands.push('kill'),
      openDevtools: () => commands.push('inspect'),
    },
  }).default

  const host = await mount(t, Toolbar)
  function actionButtons() {
    return [...host.querySelectorAll('button')].filter(button =>
      ['inspect', 'stop'].includes(button.textContent))
  }
  await act(async () => actionButtons().find(button => button.textContent === 'stop').click())
  await act(async () => runInAction(() => { store.error = true }))
  assert.ok(host.textContent.includes('toolProcessUnavailable'))

  await act(async () => host.querySelector('[data-confirm-accept]').click())
  assert.ok(actionButtons().every(button => button.disabled))
  assert.deepEqual(commands, [])
})
