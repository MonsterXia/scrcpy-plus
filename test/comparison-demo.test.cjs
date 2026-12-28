// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { observable, runInAction } = require('mobx')
const { setup, load, React } = require('./helpers/workspace-renderer.cjs')
const { act } = React
const createRoot = setup()
const tick = () => new Promise(resolve => setTimeout(resolve, 0))

function drop() {
  const event = new window.Event('drop', { bubbles: true, cancelable: true })
  Object.defineProperty(event, 'dataTransfer', { value: { files: [{ name: 'fake.apk' }] } })
  document.dispatchEvent(event)
}

async function openDemo(t, overrides = {}) {
  const store = observable({
    panel: 'devices', targets: [], discoveryErrors: [],
    overviewTarget: { key: 'saved' }, mirrorTarget: { key: 'saved' },
  })
  const calls = [], installed = [], urls = new Set()
  const main = new Proxy({
    on: () => () => {}, listDeviceFileRecoveries: async () => [],
    getMainStore: async () => undefined,
    getMirrorSessions: async () => [], getMirrorLayout: async () => 'independent',
  }, { get(obj, key) { return obj[key] ?? (async () => { calls.push(key) }) } })
  const globals = {
    main, AbortController, Blob,
    ResizeObserver: class { observe() {} disconnect() {} },
    URL: {
      createObjectURL() { const url = 'blob:' + crypto.randomUUID(); urls.add(url); return url },
      revokeObjectURL(url) { assert.ok(urls.delete(url)) },
    },
  }
  const language = require('./helpers/load-automation.cjs')('src/common/util.ts', { mobx: require('mobx') })
  const mocks = {
    '../../store': store, 'common/util': language,
    './util': { installDroppedBundles: (...args) => installed.push(args) },
    './orderSamples': { orderSamples: async () => ['Android', 'HarmonyOS', 'iOS'].map(name => ({
      id: name, name, shot: { png: new Uint8Array([42]), metadata: { width: 360, height: 720 } },
    })) },
    './comparisonSheet': { renderSheet: async () => new Blob(['preview']) },
    ...overrides,
  }
  const Devices = load('src/renderer/main/components/devices/Devices.tsx', mocks, globals).default
  const usePackageDrop = load('src/renderer/lib/usePackageDrop.ts', mocks, globals).default
  const target = { key: 'android:plugged', name: 'Android', platform: 'android', state: 'ready' }
  function Workspace() {
    usePackageDrop(target)
    return React.createElement(Devices)
  }
  const host = document.body.appendChild(document.createElement('div'))
  const root = createRoot(host)
  t.after(async () => { await act(async () => root.unmount()); host.remove() })
  const query = selector => host.querySelector(selector)
  const all = selector => Array.from(host.querySelectorAll(selector))
  const click = async el => { assert.ok(el); await act(async () => { el.click(); await tick() }) }
  const button = key => all('button').find(el => el.textContent === language.t(key))
  const escape = () => act(async () => {
    document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', cancelable: true }))
  })
  await act(async () => root.render(React.createElement(Workspace)))
  calls.length = 0
  const trigger = query('[data-action="comparison-demo"]')
  await click(trigger)
  return { calls, installed, urls, store, target, trigger, query, all, button, click, escape, language }
}

test('offline samples stay out of discovery, sessions and device actions even when a phone appears', async t => {
  const { calls, installed, urls, store, target, query, all, button, click, escape, language } = await openDemo(t)
  assert.equal(query('dialog h2').textContent, language.t('compareDemoTitle'))
  assert.equal(all('[data-comparison] img').length, 3)
  assert.equal(all('[data-device-row], [data-session-row]').length, 0)
  assert.equal(store.targets.length, 0)
  assert.equal(button('compareCapture'), undefined)
  await act(async () => runInAction(() => store.targets.push(target)))
  assert.equal(all('[data-device-row]').length, 1)
  assert.equal(query('[data-action="comparison-demo"]'), null)
  assert.equal(query('[data-action="compare"]').disabled, true)
  assert.equal(query('[data-action="start-selected"]').disabled, true)
  drop()
  await click(button('compareOverlay'))
  assert.equal(all('dialog img').length, 2)
  await click(button('compareExit'))
  await click(button('compareDemoCollage'))
  assert.equal(query('dialog section[role="dialog"] h2').textContent, language.t('compareDemoPreview'))
  assert.equal(urls.size, 4)
  assert.equal(button('sheetSave'), undefined)
  drop()
  await escape()
  assert.equal(urls.size, 3)
  await click(button('compareDemoExit'))
  assert.equal(urls.size, 0)
  assert.equal(query('dialog'), null)
  assert.equal(query('[data-device-row] input').checked, false)
  assert.equal(store.overviewTarget.key, 'saved')
  assert.equal(store.mirrorTarget.key, 'saved')
  assert.deepEqual(calls, [])
  assert.deepEqual(installed, [])
  drop()
  assert.equal(installed[0][0], target.key)
})

test('sample decode errors never offer a live retry, closing and reopening starts fresh', async t => {
  const { calls, urls, trigger, query, button, click, escape } = await openDemo(t)
  await act(async () => query('dialog img').dispatchEvent(new window.Event('error')))
  assert.ok(query('dialog [role="alert"]'))
  assert.equal(button('plusRetry'), undefined)
  await escape()
  assert.equal(urls.size, 0)
  await click(trigger)
  assert.equal(query('[data-zoom]').dataset.zoom, '1')
  assert.equal(urls.size, 3)
  await escape()
  assert.equal(urls.size, 0)
  assert.deepEqual(calls, [])
})

test('a pending preview is cancelled on exit and cannot leak a late URL', async t => {
  let finish, pending
  const { query, button, click, escape, urls } = await openDemo(t, {
    './comparisonSheet': { renderSheet: async (_items, _missing, signal) => {
      pending = signal
      return new Promise(resolve => { finish = resolve })
    } },
  })
  await click(button('compareDemoCollage'))
  await escape()
  assert.equal(pending.aborted, true)
  await escape()
  await act(async () => finish(new Blob(['late'])))
  assert.equal(query('dialog'), null)
  assert.equal(urls.size, 0)
})

test('leaving the device panel discards pending samples and releases the drop guard', async t => {
  let finish
  const { query, store, installed, target, urls } = await openDemo(t, {
    './orderSamples': { orderSamples: () => new Promise(resolve => { finish = resolve }) },
  })
  assert.ok(query('dialog [role="status"]'))
  await act(async () => runInAction(() => { store.panel = 'overview' }))
  await act(async () => finish([]))
  await act(async () => runInAction(() => { store.panel = 'devices' }))
  assert.equal(query('dialog'), null)
  assert.equal(urls.size, 0)
  drop()
  assert.equal(installed[0][0], target.key)
})
