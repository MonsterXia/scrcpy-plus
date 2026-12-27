// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { execFile } = require('node:child_process')
const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const { test } = require('node:test')
const { promisify } = require('node:util')
const { observable, runInAction } = require('mobx')
const loadAutomation = require('./helpers/load-automation.cjs')
const { setup, load, React } = require('./helpers/workspace-renderer.cjs')

const exec = promisify(execFile)
const { listDeviceFiles, mutateDeviceFile } = loadAutomation('src/main/lib/devices/deviceFileOperations.ts')
const { listShellDirectory } = loadAutomation('src/main/automation/adapters/directoryListing.ts')
const backend = { shell: async command => (await exec('/bin/sh', ['-c', command])).stdout }
const unix = { skip: process.platform === 'win32' }

async function createDirectory(t) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'scrcpy-listing-'))
  t.after(() => fs.rm(directory, { recursive: true, force: true }))
  return directory
}

test('shell listings distinguish regular files, directories, symbolic links and special files', unix, async t => {
  const directory = await createDirectory(t)
  await fs.writeFile(path.join(directory, "O'Neil\nnotes"), 'fixture')
  await fs.mkdir(path.join(directory, 'subfolder'))
  await fs.symlink('subfolder', path.join(directory, 'folder-link'))
  await fs.symlink('missing', path.join(directory, 'dangling-link'))
  await exec('mkfifo', [path.join(directory, 'pipe')])

  const entries = await listDeviceFiles(backend, directory)
  assert.deepEqual(Object.fromEntries(entries.map(entry => [entry.name, entry.kind])), {
    "O'Neil\nnotes": 'file', subfolder: 'directory', 'folder-link': 'symlink', 'dangling-link': 'symlink', pipe: 'other',
  })
  assert.equal(entries.find(entry => entry.name === 'folder-link').isDirectory, true)
  assert.equal(entries.find(entry => entry.name === 'dangling-link').isDirectory, false)
  const automation = await listShellDirectory({ path: directory }, backend.shell)
  assert.deepEqual(automation.find(entry => entry.name === 'folder-link'), { name: 'folder-link', isDirectory: true })
  assert.deepEqual(automation.find(entry => entry.name === 'pipe'), { name: 'pipe', isDirectory: false })
})

test('shell listings report missing folders, regular files and denied access separately', unix, async t => {
  const directory = await createDirectory(t)
  const folder = path.join(directory, "missing O'Neil")
  const file = path.join(directory, 'file')
  await fs.writeFile(file, 'fixture')
  await assert.rejects(listDeviceFiles(backend, folder), { code: 'directoryMissing' })
  await assert.rejects(listDeviceFiles(backend, file), { code: 'notDirectory' })
  await assert.rejects(listDeviceFiles(backend, path.join(file, 'child')), { code: 'notDirectory' })

  if (process.getuid?.() !== 0) {
    const unreadable = path.join(directory, 'unreadable')
    await fs.mkdir(unreadable, 0o100)
    try {
      await assert.rejects(listDeviceFiles(backend, unreadable), { code: 'directoryPermission' })
      await fs.chmod(unreadable, 0o400)
      await assert.rejects(listDeviceFiles(backend, path.join(unreadable, 'child')), { code: 'directoryPermission' })
    } finally {
      await fs.chmod(unreadable, 0o700)
    }
  }
})

test('shell deletion refuses a directory containing only a hidden dangling link', unix, async t => {
  const directory = await createDirectory(t)
  const name = "folder O'Neil"
  const folder = path.join(directory, name)
  const child = path.join(folder, '.hidden')
  await fs.mkdir(folder)
  await fs.symlink('missing', child)
  const request = { op: 'delete', path: directory, name }

  await assert.rejects(mutateDeviceFile(backend, request), { code: 'notEmpty' })
  assert.equal(await fs.readlink(child), 'missing')
  await fs.unlink(child)
  await mutateDeviceFile(backend, request)
  assert.deepEqual(await fs.readdir(directory), [])
})

test('partial directory listings get a specific desktop error and preserve the automation error', async () => {
  const shell = async () => 'f\0file.txt\0LIMIT'
  await assert.rejects(listDeviceFiles({ shell }, '/sdcard'), { code: 'directoryIncomplete' })
  await assert.rejects(listShellDirectory({ path: '/sdcard' }, shell), { code: 'UNAVAILABLE' })
})

async function renderFileBrowser(t, store, entries = [], overrides = {}) {
  const createRoot = setup()
  const calls = []
  const DeviceFiles = load('src/renderer/main/components/files/DeviceFiles.tsx', {
    '../../store': store,
    'common/util': { t: key => key },
    '../workspace/DeviceSwitcher': { __esModule: true, default: () => null, deviceName: target => target.name },
    'share/renderer/lib/util': { notify() {} },
  }, { TextEncoder, main: {
    async runDeviceFiles(key, request) {
      calls.push([key, { ...request }])
      return { status: 'listed', entries }
    },
    async cancelDeviceFiles() {},
    async listDeviceFileRecoveries() { return [] },
    async dismissDeviceFileRecovery() {},
    on() { return () => {} },
    ...overrides,
  } }).default
  const host = document.body.appendChild(document.createElement('div'))
  const root = createRoot(host)
  const { act } = React
  t.after(async () => { await act(async () => root.unmount()); host.remove() })
  await act(async () => root.render(React.createElement(DeviceFiles)))
  return { host, calls }
}

test('the Files browser follows the ready workspace device selection', async t => {
  const harmony = { key: 'harmony:other', platform: 'harmony' }
  const android = { key: 'android:selected', platform: 'android', state: 'ready' }
  const store = observable({ ready: true, overviewTarget: android, toolDevice: harmony })
  const { calls, host } = await renderFileBrowser(t, store)

  assert.deepEqual(calls, [[android.key, { op: 'list', path: '/sdcard' }]])
  await React.act(async () => runInAction(() => { store.overviewTarget.state = 'unauthorized' }))
  assert.equal(host.querySelector('form'), null)
  assert.equal(calls.length, 1)
  await React.act(async () => runInAction(() => { store.overviewTarget = null }))
  assert.deepEqual(calls.at(-1), [harmony.key, { op: 'list', path: '/data/local/tmp' }])
})

test('the Files browser enables actions for the supported entry types', async t => {
  const target = { key: 'android:selected', platform: 'android', state: 'ready' }
  const store = observable({ ready: true, overviewTarget: target, toolDevice: target })
  const { host } = await renderFileBrowser(t, store, [
    { name: 'folder', isDirectory: true, kind: 'directory' },
    { name: 'regular', isDirectory: false, kind: 'file' },
    { name: 'link', isDirectory: true, kind: 'symlink' },
    { name: 'pipe', isDirectory: false, kind: 'other' },
  ])
  const buttons = ['deviceFilesDownload', 'deviceFilesRename', 'delete'].map(label =>
    [...host.querySelectorAll('button')].find(button => button.textContent === label))
  for (const [name, enabled] of [
    ['folder', [false, false, true]], ['regular', [true, true, true]],
    ['link', [false, false, true]], ['pipe', [false, false, false]],
  ]) {
    await React.act(async () => host.querySelector(`input[aria-label="${name}"]`).click())
    assert.deepEqual(buttons.map(button => !button.disabled), enabled, name)
  }
  assert.deepEqual([...host.querySelectorAll('li button')].map(button => button.textContent), ['folder', 'link'])
})

test('unsupported names are displayed without actionable controls', async t => {
  const target = { key: 'android:selected', platform: 'android', state: 'ready' }
  const store = observable({ ready: true, overviewTarget: target, toolDevice: target })
  const { host, calls } = await renderFileBrowser(t, store, [
    { name: 'line\nbreak', isDirectory: true, kind: 'directory' },
    { name: '\uFFFD.txt', isDirectory: false, kind: 'file' },
  ])
  for (const row of host.querySelectorAll('li')) {
    assert.equal(row.querySelector('input').disabled, true)
    assert.equal(row.querySelector('button'), null)
    assert.match(row.textContent, /deviceFilesUnsupportedName/)
  }
  assert.equal(calls.length, 1)
})

test('multiple regular files share a confirmation, progress and results while destructive actions stay single-file', async t => {
  const target = { key: 'android:one', name: 'Phone', platform: 'android', state: 'ready' }
  const store = observable({ panel: 'files', ready: true, overviewTarget: target, toolDevice: target })
  const entries = ['first', 'second'].map(name => ({ name, kind: 'file', isDirectory: false }))
  const events = new Map()
  const transfer = Promise.withResolvers()
  const confirmed = []
  const cancelled = []
  let queue
  const batch = {
    deviceKey: target.key, deviceLabel: 'Phone', path: '/sdcard', direction: 'download',
    items: entries.map(({ name }) => ({ name, local: '/local/' + name, status: 'queued' })),
  }
  const { host } = await renderFileBrowser(t, store, entries, {
    on(channel, fn) { events.set(channel, fn); return () => events.delete(channel) },
    async runDeviceFiles(key, request, id) {
      if (request.op === 'list') return { status: 'listed', entries }
      queue = { key, id, request }
      events.get('deviceFileBatch')(id, { stage: 'confirm', batch })
      return transfer.promise
    },
    async confirmDeviceFileBatch(id) { confirmed.push(id) },
    async cancelDeviceFiles(id) { cancelled.push(id) },
  })
  const click = element => React.act(async () => element.click())
  const button = key => [...host.querySelectorAll('button')].find(element => element.textContent === key)
  await click(host.querySelector('input[aria-label=first]'))
  await click(host.querySelector('input[aria-label=second]'))
  assert.equal(button('deviceFilesRename').disabled, true)
  assert.equal(button('delete').disabled, true)
  await click(button('deviceFilesDownload'))
  assert.equal(queue.request.op, 'batchDownload')
  assert.deepEqual(Array.from(queue.request.names), ['first', 'second'])
  assert.match(host.querySelector('dialog').textContent, /Phone.*android:one.*\/sdcard.*\/local\/first.*\/local\/second/)
  assert.deepEqual(confirmed, [])
  await click(button('fileQueueStart'))
  assert.deepEqual(confirmed, [queue.id])
  await React.act(async () => events.get('deviceFileBatch')(queue.id, {
    stage: 'progress', index: 0, item: { ...batch.items[0], status: 'committing' },
  }))
  await click(button('fileQueueStopAfter'))
  assert.deepEqual(cancelled, [queue.id])
  await React.act(async () => transfer.resolve({ status: 'batch', batch: { ...batch, items: [
    { ...batch.items[0], status: 'done' }, { ...batch.items[1], status: 'skipped', error: 'cancelled' },
  ] } }))
  assert.equal(host.querySelectorAll('[data-file-status=done]').length, 1)
  assert.match(host.querySelector('[data-file-status=skipped]').textContent, /fileQueueCancelled/)
  await click(button('fileQueueDismiss'))
  assert.equal(host.querySelectorAll('details').length, 0)
})

test('path-bearing errors remain recoverable after device changes and after leaving desktop Files', async t => {
  const createRoot = setup()
  const android = { key: 'android:source', name: 'Pixel', platform: 'android', state: 'ready' }
  const harmony = { key: 'harmony:source', name: 'Mate', platform: 'harmony', state: 'ready' }
  const ios = { key: 'ios:phone', name: 'iPhone', platform: 'ios', state: 'ready', transport: 'usb' }
  const store = observable({ ready: true, theme: 'light', panel: 'files', overviewTarget: android, toolDevice: android, targets: [android, harmony, ios] })
  const transfers = []
  const clipboard = []
  Object.defineProperty(window.navigator, 'clipboard', { value: { async writeText(text) { clipboard.push(text) } } })
  const mocks = {
    './store': store,
    '../../store': store,
    'common/util': { t: (key, values) => values?.path ? `${key} ${values.path}` : key },
    'share/renderer/lib/util': { notify() {} },
    '../lib/usePackageDrop': () => {},
  }
  for (const path of [
    'devices/Devices', 'overview/Overview', 'application/Application', 'process/Process', 'shell/Shell',
    'layout/Layout', 'webview/Webview', 'screenshot/Screenshot', 'deviceLogs/DeviceLogs', 'settings/SettingsContent',
    'ios/IosDeviceTools', 'ios/IosWdaTools', 'ios/IosWebTools',
  ]) mocks[`./components/${path}`] = () => null
  const App = load('src/renderer/main/App.tsx', mocks, { main: {
    async runDeviceFiles(key, request) {
      if (request.op === 'list') return { status: 'listed', entries: [] }
      return new Promise(resolve => transfers.push({ key, resolve }))
    },
    async selectAndroidTools() {},
    async cancelDeviceFiles() {},
    async listDeviceFileRecoveries() { return [] },
    async dismissDeviceFileRecovery() {},
    on() { return () => {} },
  } }).default
  const host = document.body.appendChild(document.createElement('div'))
  const root = createRoot(host)
  const { act } = React
  t.after(async () => { await act(async () => root.unmount()); host.remove() })
  await act(async () => root.render(React.createElement(App)))

  function select(target) {
    runInAction(() => {
      store.overviewTarget = target
      store.toolDevice = target?.platform === 'ios' || target?.state === 'offline' ? null : target
    })
  }

  const alert = () => host.querySelector('[role="alert"]')
  const button = (parent, label) => [...parent.querySelectorAll('button')].find(node => node.textContent === label)
  const recoveryPath = '/remote/Backup with spaces/<original>'
  await act(async () => button(host.querySelector('#panel-files'), 'deviceFilesUpload').click())
  await act(async () => select({ ...android, state: 'offline' }))
  assert.equal(host.querySelector('#panel-files form'), null)
  await act(async () => select(harmony))
  assert.equal(transfers[0].key, android.key)
  await act(async () => transfers[0].resolve({ status: 'error', error: 'publishRecovery', recoveryPath }))
  assert.match(alert()?.textContent, /Pixel.*deviceFilesPublishRecovery/)
  assert.ok(alert().textContent.includes(recoveryPath))

  await act(async () => button(host.querySelector('#panel-files'), 'deviceFilesUpload').click())
  await act(async () => select(ios))
  assert.equal(host.querySelector('#panel-files'), null)
  await act(async () => transfers[1].resolve({ status: 'error', error: 'permission' }))
  assert.equal(host.querySelectorAll('[role="alert"]').length, 1)
  assert.ok(alert().textContent.includes(recoveryPath))
  await act(async () => button(alert().parentElement, 'copy').click())
  assert.deepEqual(clipboard, [recoveryPath])
  await act(async () => button(alert().parentElement, 'close').click())
  assert.equal(alert(), null)

  await act(async () => select(harmony))
  await act(async () => button(host.querySelector('#panel-files'), 'deviceFilesUpload').click())
  await act(async () => select(ios))
  await act(async () => transfers[2].resolve({ status: 'error', error: 'publishRecovery', recoveryPath }))
  assert.match(alert()?.textContent, /Mate.*deviceFilesPublishRecovery/)
  assert.ok(alert().textContent.includes(recoveryPath))
})
