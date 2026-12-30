// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { test } = require('node:test')
const { setup, load, React } = require('./helpers/workspace-renderer.cjs')
const createRoot = setup()
const { act } = React

async function fixture(t, platform = 'android', options = {}) {
  const listeners = new Map(), runs = [], starts = [], stops = [], installs = [], inputs = []
  const work = Promise.withResolvers()
  const target = { key: platform + ':one', name: 'Phone', platform, transport: 'usb', connectionGeneration: 5 }
  const main = {
    on(name, handler) { listeners.set(name, handler); return () => listeners.delete(name) },
    async nativeMirrorInfo() { return { id: 'mirror', target, state: 'running', ...options } },
    async nativeMirrorOpen() {},
    async nativeMirrorInput(input) { inputs.push(input) },
    async automationFrameState() {},
    runMirrorMedia(...args) { runs.push(args); return work.promise },
    async confirmMirrorMedia(...args) { starts.push(args) },
    async cancelMirrorMedia(id) { stops.push(id) },
  }
  const mock = {
    'common/util': { t: (key, values) => key + (values ? JSON.stringify(values) : '') },
    'share/renderer/lib/util': { notify() {}, isFileDrop: () => true },
    'share/renderer/lib/contextMenu': () => {},
    '../lib/util': { installDroppedApks: files => installs.push(files[0].name) },
    './util': { installDroppedBundles: (_, files) => installs.push(files[0].name) },
    './Toolbar': () => null,
    './IosSetup': () => null,
    './AndroidQuality': { presetLabel: () => '' },
    '../screencast/lib/H264Decoder': class {},
    '../screencast/components/MirrorCrop': () => null,
    './store': { open() {}, session: { target }, captureState: 'ready', ...options },
    './components/Toolbar': () => null,
    './components/Screencast': () => React.createElement('canvas'),
  }
  const app = platform === 'harmony' ? 'screencast' : 'native-mirror'
  const App = load('src/renderer/' + app + '/App.tsx', mock, {
    main, preload: { setTitle() {} }, MutationObserver: window.MutationObserver, AbortController, TextEncoder,
  }).default
  const host = document.body.appendChild(document.createElement('div'))
  host.id = 'app'
  const root = createRoot(host)
  await act(async () => root.render(React.createElement(App)))
  t.after(async () => { await act(async () => root.unmount()); host.remove() })
  const button = name => host.querySelector(`[data-media-upload="${name}"]`)
  const batch = {
    deviceKey: target.key, deviceLabel: target.name, direction: 'upload',
    path: platform === 'harmony' ? '/data/local/tmp' : '/sdcard/Download',
    items: [{ name: 'photo.JPG', local: '/local/photo.JPG', status: 'queued' }],
  }
  const drop = (...names) => act(async () => {
    const event = new window.Event('drop', { bubbles: true, cancelable: true })
    event.dataTransfer = { types: ['Files'], files: names.map(item => typeof item === 'string' ? { name: item } : item) }
    ;(host.querySelector('canvas') ?? host).dispatchEvent(event)
    assert.equal(event.defaultPrevented, true)
  })
  const update = (event, id = runs[0][0]) =>
    act(async () => listeners.get('deviceFileBatch')(id, event))
  return { host, button, batch, drop, update, work, runs, starts, stops, installs, inputs, listeners }
}

for (const platform of ['android', 'harmony']) test(platform + ' claims mixed drops before package handlers and waits for confirmation', async t => {
  const f = await fixture(t, platform)
  const pkg = platform === 'android' ? '<app>.APK' : '<app>.HAP'
  const editor = f.host.querySelector('textarea')
  editor?.focus()
  await f.drop('photo.JPG', pkg)
  assert.deepEqual(f.installs, [])
  assert.equal(f.runs.length, 1)
  const [id] = f.runs[0]
  assert.deepEqual(f.runs[0], [id], 'no path, file or device identity crosses from the renderer')
  assert.ok(f.host.querySelector('[data-media-stage="preparing"]'))
  await f.update({ stage: 'confirm', batch: f.batch }, 'other-request')
  assert.equal(f.button('confirm'), null)
  await f.update({ stage: 'confirm', batch: f.batch })
  assert.ok(f.host.textContent.includes('Phone · ' + f.batch.deviceKey + ' · ' + f.batch.path))
  assert.ok(f.host.textContent.includes('mirrorMediaPackagesExcluded'))
  assert.ok(f.host.textContent.includes(pkg))
  assert.equal(f.host.querySelectorAll('[data-file-status]').length, 1)
  assert.equal(document.activeElement === f.button('cancel'), true)
  await f.drop(pkg)
  await f.drop('second.mp4')
  assert.deepEqual(f.installs, [])
  assert.equal(f.runs.length, 1)
  assert.deepEqual(f.starts, [])
  await act(async () => f.button('confirm').click())
  assert.deepEqual(f.starts, [[id]])
  const item = f.batch.items[0]
  await f.update({ stage: 'progress', index: 0, item: { ...item, status: 'committing' } })
  assert.equal(f.button('cancel').textContent, 'fileQueueStopAfter')
  assert.match(f.host.textContent, /fileQueueProgress/)
  await act(async () => f.button('cancel').click())
  assert.deepEqual(f.stops, [id])
  assert.equal(f.button('cancel').disabled, true)
  await act(async () => f.work.resolve({ status: 'batch', batch: { ...f.batch, items: [{ ...item, status: 'done' }] } }))
  assert.match(f.host.textContent, /fileQueueSummary.*"done":1/)
  await act(async () => f.button('close').click())
  assert.deepEqual(f.inputs, [])
  if (editor) assert.equal(document.activeElement === editor, true)
  await f.drop(pkg)
  assert.deepEqual(f.installs, [pkg], 'a separate package drop still reaches its original handler')
})

test('conflict-only preview disables transfer, survives thumbnail mode and cancels with Escape', async t => {
  const f = await fixture(t)
  await f.drop('photo.JPG')
  f.batch.items[0].status = 'skipped'
  f.batch.items[0].error = 'exists'
  await f.update({ stage: 'confirm', batch: f.batch })
  assert.match(f.host.textContent, /deviceFilesExists/)
  assert.equal(f.button('confirm').disabled, true)
  await act(async () => { f.host.inert = true; f.host.setAttribute('inert', '') })
  assert.equal(f.host.querySelector('dialog'), null)
  await act(async () => { f.host.inert = false; f.host.removeAttribute('inert') })
  assert.equal(f.button('confirm').disabled, true)
  await act(async () => document.activeElement.dispatchEvent(new window.KeyboardEvent('keydown', {
    key: 'Escape', bubbles: true, cancelable: true,
  })))
  assert.deepEqual(f.starts, [])
  assert.deepEqual(f.stops, [f.runs[0][0]])
  await act(async () => f.work.resolve({ status: 'cancelled' }))
  assert.equal(f.host.querySelector('dialog'), null)
  assert.deepEqual(f.inputs, [])
})

for (const [platform, options, reason] of [
  ['ios', {}, 'mirrorMediaIos'],
  ['android', { temporaryAndroid: { transport: 'network' } }, 'mirrorMediaTemporary'],
  ['android', { state: 'waiting' }, 'targetNotConnected'],
  ['harmony', { captureState: 'loading' }, 'targetNotConnected'],
]) test(platform + ' explains ' + reason + ' without requesting files', async t => {
  const f = await fixture(t, platform, options)
  await f.drop('clip.mp4', 'app.apk')
  assert.ok(f.host.querySelector('dialog [role="alert"]').textContent.includes(reason))
  assert.deepEqual(f.runs, [])
  assert.deepEqual(f.installs, [])
})

for (const [platform, pkg, type] of [
  ['android', 'app.apk', 'image/x-example'],
  ['harmony', 'app.hap', 'video/x-example'],
]) test(platform + ' never passes media to installation even when only the MIME type is known', async t => {
  const f = await fixture(t, platform)
  await f.drop({ name: 'other.example', type }, pkg)
  assert.match(f.host.textContent, /mirrorMediaUnsupported/)
  assert.match(f.host.textContent, /mirrorMediaPackagesExcluded/)
  assert.equal(f.button('confirm'), null)
  assert.deepEqual(f.runs, [])
  await act(async () => f.button('close').click())
  assert.deepEqual(f.installs, [])
})

for (const platform of ['android', 'harmony']) {
  test(platform + ' refuses ambiguous companions without relying on a MIME hint', async t => {
    const f = await fixture(t, platform)
    const pkg = platform === 'android' ? 'app.apk' : 'app.hap'
    for (const [name, type] of [['IMG_1234.CR3', ''], ['clip.rmvb', ''], ['clip.m2v', 'application/octet-stream'],
      ['image.qoi', ''], ['unidentified', ''], ['unknown.txt', 'application/octet-stream']]) {
      await f.drop(pkg, { name, type })
      assert.match(f.host.textContent, /mirrorMediaPackagesExcluded/)
      assert.ok(f.host.textContent.includes(name))
      assert.equal(f.button('confirm'), null)
      await act(async () => f.button('close').click())
    }
    assert.deepEqual(f.runs, [])
    assert.deepEqual(f.installs, [])
    await f.drop(pkg, { name: 'note.txt', type: 'text/plain' })
    assert.deepEqual(f.installs, [pkg])
  })

  for (const media of ['photo.JFIF', 'movie.wmv', 'picture.svg']) {
    test(platform + ' excludes the package when dropped with ' + media, async t => {
      const f = await fixture(t, platform)
      await f.drop(platform === 'android' ? 'app.apk' : 'app.hap', media)
      assert.equal(f.runs.length, 1)
      assert.match(f.host.textContent, /mirrorMediaPackagesExcluded/)
      assert.deepEqual(f.installs, [])
    })
  }
}

test('no-write errors name the destination and do not offer a transfer', async t => {
  const f = await fixture(t, 'harmony')
  await f.drop('movie.webm')
  await act(async () => f.work.resolve({ status: 'error', error: 'directoryPermission' }))
  assert.match(f.host.textContent, /mirrorMediaNoWrite.*\/data\/local\/tmp/)
  assert.equal(f.button('confirm'), null)
})
