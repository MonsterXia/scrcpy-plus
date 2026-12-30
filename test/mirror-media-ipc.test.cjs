// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { test } = require('node:test')
const { EventEmitter } = require('node:events')
const { pathToFileURL } = require('node:url')
const { resolve } = require('node:path')
const { mkdtemp, writeFile, rm } = require('node:fs/promises')
const os = require('node:os')
const load = require('./helpers/load-automation.cjs')

const url = pathToFileURL(resolve('renderer/index.html')).href
const source = ({ sender }) => {
  const { target, backend } = sender
  if (!target) throw Error('Not a mirror document')
  return { target, backend, guiSignal: sender.gui.signal, connected: () => sender.target === target && sender.backend === backend }
}
const { mirrorMediaSource } = load('src/main/window/mirrorMedia.ts', {
  './nativeMirror': { nativeMirrors: { reportSource: source } },
  './screencast': { reportSource: source, isCaptureDocument: doc => doc.target?.platform === 'harmony' },
})

async function fixture(t) {
  const folder = await mkdtemp(resolve(os.tmpdir(), 'mirror-drop-'))
  t.after(() => rm(folder, { recursive: true, force: true }))
  const file = resolve(folder, 'Image.JpG')
  await writeFile(file, 'fixture')
  const live = new Map(), handlers = new Map(), leases = [], commands = []
  const controls = {}
  function document(key, platform) {
    const confirm = Promise.withResolvers()
    const page = !platform ? '' : platform === 'harmony' ? '?page=screencast' : '?page=native-mirror'
    const frame = { url: url + page, send(channel, id, update) {
      if (channel === 'deviceFileBatch' && update.stage === 'confirm') confirm.resolve(update.batch)
    } }
    const doc = Object.assign(new EventEmitter(), { mainFrame: frame, gui: new AbortController(), isDestroyed: () => false })
    if (key) {
      doc.target = { key, name: 'Twins', platform, connectionId: key, state: 'ready', transport: 'usb' }
      doc.target.mirrorHeading = { name: key === 'b' ? '#2 · Twins' : 'Twins' }
      if (platform === 'android') {
        doc.target.androidAttachment = 22
        doc.backend = { fileGeneration: 31 }
      } else doc.target.connectionGeneration = 41
      live.set(key, { ...doc.target })
    }
    const event = { sender: doc, senderFrame: frame }
    return { doc, event, plan: confirm.promise, call: (name, ...args) => handlers.get(name)(event, ...args) }
  }
  const main = document()
  const { initDeviceFiles } = load('src/main/lib/devices/deviceFiles.ts', {
    electron: { ipcMain: { handle: (name, handler) => handlers.set(name, handler) } },
    'share/common/util': { isDev: () => false },
    'share/main/lib/util': { getUserDataPath: file => resolve(folder, file), resolve },
    './deviceFileTransport': { withDeviceFileConnection: (target, signal, run) => {
      leases.push(target)
      return run({ generation: controls.generation ?? target.connectionGeneration, signal,
        backend: () => ({
          signal, shell: async command => {
            commands.push(command)
            if (command.startsWith('cd ')) return 'END'
            if (command.includes('mkdir ')) controls.onStage?.()
            return 'SCRCPY_FILES:ok'
          },
          send: async () => { controls.sent = true },
        }) })
    } },
  })
  t.after(initDeviceFiles(main.doc, key => live.get(key), undefined, mirrorMediaSource))
  return { main, live, file, controls, leases, commands, document }
}

test('only native media from the current top-level mirror can acquire a queue', async t => {
  const { main, document, file, leases } = await fixture(t)
  const a = document('a', 'android')
  const run = (view, paths = [file]) => view.call('runMirrorMedia', 'id', paths)
  for (const files of [[], [file, 'relative.jpg'], [file + '.apk'], [file + '.hap'], [file + '.txt'], [{ path: file }]]) {
    assert.equal((await run(a, files)).error, 'invalid')
  }
  assert.equal((await run(main)).error, 'invalid')
  assert.equal((await run(document('i', 'ios'))).error, 'unavailable')
  const other = document('other', 'android')
  other.doc.target.transport = 'network'
  assert.equal((await run(other)).error, 'unavailable')
  a.event.senderFrame = { ...a.doc.mainFrame }
  assert.equal((await run(a)).error, 'invalid')
  a.event.senderFrame = a.doc.mainFrame
  a.doc.mainFrame.url = url
  assert.equal((await run(a)).error, 'unavailable')
  assert.deepEqual(leases, [])
})

for (const platform of ['android', 'harmony']) {
  test(platform + ' pins a queue to its own document and refuses replacement after preview', async t => {
    const { document, main, file, leases, commands, live } = await fixture(t)
    const a = document('a', platform), b = document('b', platform)
    const result = b.call('runMirrorMedia', 'id', [file], { key: 'a', path: '/elsewhere' })
    const preview = await b.plan
    assert.equal(preview.deviceKey, 'b')
    assert.equal(preview.deviceLabel, '#2 · Twins')
    assert.equal(preview.path, platform === 'android' ? '/sdcard/Download' : '/data/local/tmp')
    assert.equal(leases[0].connectionGeneration, platform === 'android' ? 31 : 41)
    const busy = await main.call('runDeviceFiles', 'b', { op: 'list', path: '/' }, 'other', live.get('b').connectionGeneration)
    assert.equal(busy.error, 'busy')
    for (const other of [main, a]) {
      other.call('confirmMirrorMedia', 'id')
      other.call('cancelMirrorMedia', 'id')
    }
    main.call('confirmDeviceFileBatch', 'id')
    main.call('cancelDeviceFiles', 'id')
    await new Promise(resolve => setImmediate(resolve))
    if (platform === 'android') b.doc.backend = { fileGeneration: 31 }
    else live.get('b').connectionGeneration++
    b.call('confirmMirrorMedia', 'id')
    assert.deepEqual(await result, { status: 'error', error: 'unavailable' })
    assert.equal(commands.length, 1)
    assert.equal(leases.length, 1)
  })

  test(platform + ' releases the file queue when automation retains a closed GUI, never on a layout change', async t => {
    const { document, file, main, live, commands } = await fixture(t)
    const a = document('a', platform)
    const pending = a.call('runMirrorMedia', 'id', [file])
    await a.plan
    a.doc.emit('hide')
    const list = () => main.call('runDeviceFiles', 'a', { op: 'list', path: '/' }, 'list', live.get('a').connectionGeneration)
    assert.equal((await list()).error, 'busy')
    a.doc.gui.abort()
    assert.equal((await pending).status, 'cancelled')
    assert.equal((await a.call('runMirrorMedia', 'stale', [file])).error, 'unavailable')
    assert.equal(commands.length, 1)
    assert.equal((await list()).status, 'listed')
  })

  test(platform + ' releases the queue when its document navigates, exits or closes', async t => {
    const { document, file } = await fixture(t)
    for (const event of ['did-start-navigation', 'render-process-gone', 'destroyed']) {
      const a = document('a', platform)
      const result = a.call('runMirrorMedia', 'id', [file])
      await a.plan
      a.doc.emit(event, { isMainFrame: true, isSameDocument: false })
      assert.equal((await result).status, 'cancelled')
      assert.equal(a.doc.listenerCount(event), 0)
    }
  })
}

test('refuse a different Android lease or attachment even when its device key is unchanged', async t => {
  const { document, file, live, leases, controls, commands } = await fixture(t)
  const a = document('a', 'android')
  const start = () => a.call('runMirrorMedia', 'id', [file])
  live.get('a').androidAttachment++
  assert.equal((await start()).error, 'unavailable')
  assert.equal(leases.length, 0)
  live.get('a').androidAttachment--
  controls.generation = 32
  assert.equal((await start()).error, 'unavailable')
  assert.equal(commands.length, 0)
  controls.generation = 31
  controls.onStage = () => { live.get('a').androidAttachment++ }
  const result = start()
  await a.plan
  a.call('confirmMirrorMedia', 'id')
  assert.equal((await result).batch.items[0].error, 'unavailable')
  assert.equal(controls.sent, undefined)
})
