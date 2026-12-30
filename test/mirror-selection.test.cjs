const { test } = require('node:test')
const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const fixture = require('./helpers/native-mirror-window.cjs')
const load = require('./helpers/load-automation.cjs')
const { SelectionCopy } = load('src/main/window/selectionCopy.ts')
const shell = load('src/main/lib/devices/androidShell.ts')
const { decodeSelection } = load('src/main/lib/devices/androidSelection.ts', { 'share/main/lib/util': {} })
const reply = data => Buffer.from('SCRCPY_WORKSPACE_SELECTION ' + data + '\r\n')
const text = value => ({ status: 'text', value })
const encode = value => Buffer.from(value).toString('base64')
const selected = '小程序测试\n第二行 🌿'
const target = id => ({ key: 'android:' + id, connectionId: id, name: 'Same model', state: 'ready', platform: 'android', transport: 'usb' })

test('only the single helper reply is accepted, without changing Unicode, whitespace or line endings', () => {
  for (const value of [selected, ' \r\n ', 'abc\n', 'a'.repeat(65536)]) {
    const stdout = Buffer.concat([Buffer.from('debug banner\n'), reply('text ' + encode(value))])
    assert.deepEqual(decodeSelection(stdout), text(value))
  }
  for (const status of ['empty', 'unsupported', 'unavailable']) assert.deepEqual(decodeSelection(reply(status)), { status })
  for (const data of ['', 'text ', 'text !', 'text /w==', 'text YQ', 'text YQ== ', 'text ' + encode('a\0b'),
    'text ' + encode('a'.repeat(65537)), 'text YQ==\nSCRCPY_WORKSPACE_SELECTION text Yg==']) {
    assert.deepEqual(decodeSelection(reply(data)), { status: 'unavailable' })
  }
  assert.deepEqual(decodeSelection(Buffer.from('old clipboard contents')), { status: 'unavailable' })
  assert.deepEqual(decodeSelection(Buffer.from('SCRCPY_WORKSPACE_SELECTION text YQ==')), { status: 'unavailable' })
})

function host(win = new EventEmitter()) {
  return Object.assign(win, { isFocused: () => true, isDestroyed: () => false, isMinimized: () => false, isVisible: () => true })
}

async function mirror(t, options = {}) {
  const writes = [], reads = []
  const f = fixture({ clipboard: { async writeText(value) { writes.push(value) } }, ...options })
  t.after(() => f.nativeMirrors.dispose())
  for (const key of ['a', 'b']) {
    await f.nativeMirrors.start(target(key))
    const win = host(f.windows.at(-1))
    win.mirrorView.webContents.isFocused = () => true
    await f.invoke('nativeMirrorOpen', win)
    const backend = f.backends.at(-1)
    backend.canReadSelection = true
    backend.readSelection = async () => { reads.push(key); return text(key === 'a' ? selected : 'beta') }
  }
  const call = (win, action = 'copy') => f.invoke('nativeMirrorSelection', win, action)
  return { ...f, call, writes, reads }
}

test('same-name panes have separate one-shot selection ownership and only return status over IPC', async t => {
  const f = await mirror(t, { pinMergedTile: () => () => true })
  const [a, b] = f.windows
  const parent = host()
  for (const win of f.windows) { win.mirrorHost = parent; win.focusMirrorTile = async () => {} }
  a.mirrorView.webContents.isFocused = () => false
  assert.equal(await f.call(a), 'unavailable')
  assert.equal(await f.call(b), 'copied')
  b.mirrorView.webContents.isFocused = () => false
  a.mirrorView.webContents.isFocused = () => true
  assert.equal(await f.call(a), 'copied')
  assert.deepEqual(f.reads, ['b', 'a'])
  assert.deepEqual(f.writes, ['beta', selected])
  const sender = a.mirrorView.webContents
  await assert.rejects(f.handlers.get('nativeMirrorSelection')({ sender, senderFrame: {} }, 'copy'), /unavailable/)
  await assert.rejects(f.handlers.get('nativeMirrorSelection')({ sender: a.webContents, senderFrame: a.webContents.mainFrame }, 'copy'), /unavailable/)
  assert.equal(await f.call(a, { key: 'android:b' }), 'unsupported')
  assert.deepEqual(f.reads, ['b', 'a'])
  assert.ok(!JSON.stringify([f.nativeMirrors.list(), a.frames, b.frames, f.notifications]).includes('小程序'))
})

test('a standalone borderless presentation is usable but a missing merged tile remains unavailable', async t => {
  const f = await mirror(t, { pinMergedTile: () => undefined })
  const [win] = f.windows
  assert.equal(await f.call(win), 'copied')
  win.focusMirrorTile = async () => {}
  win.mirrorHost = win.presentation = host()
  assert.equal(await f.call(win), 'copied')
  const entered = Promise.withResolvers(), result = Promise.withResolvers()
  f.backends[0].readSelection = () => { entered.resolve(); return result.promise }
  const request = f.call(win)
  await entered.promise
  win.presentation = win.mirrorHost = undefined
  win.focusMirrorTile = undefined
  result.resolve(text('stale'))
  assert.equal(await request, 'cancelled')
  win.mirrorHost = host()
  win.focusMirrorTile = async () => {}
  assert.equal(await f.call(win), 'unavailable')
  assert.deepEqual(f.writes, [selected, selected])
})

for (const change of ['cancel', 'blur', 'host blur', 'hide', 'minimize', 'tile', 'document', 'host', 'disconnect', 'quality', 'stop', 'authorization']) {
  test('pending selection cannot survive ' + change, async t => {
    let same = true
    const f = await mirror(t, { pinMergedTile: () => () => same })
    const [a, b] = f.windows
    const parent = host(), pane = a.mirrorView.webContents
    a.mirrorHost = parent
    a.focusMirrorTile = async () => {}
    const entered = Promise.withResolvers(), result = Promise.withResolvers()
    f.backends[0].readSelection = signal => { entered.resolve(signal); return result.promise }
    const request = f.call(a)
    const signal = await entered.promise
    assert.equal(await f.call(a), 'busy')
    assert.equal(await f.call(b, 'cancel'), 'cancelled')
    assert.equal(signal.aborted, false)
    switch (change) {
      case 'cancel': await f.call(a, 'cancel'); break
      case 'blur': pane.emit('blur'); break
      case 'host blur': parent.emit('blur'); break
      case 'hide': case 'minimize': parent.emit(change); break
      case 'tile': same = false; break
      case 'document': pane.mainFrame = {}; break
      case 'host': a.mirrorHost = host(); break
      case 'disconnect': f.backends[0].state('disconnected'); break
      case 'quality': await f.invoke('androidQuality', a, 'smooth'); break
      case 'stop': await f.nativeMirrors.stop(f.nativeMirrors.list()[0].id); break
      case 'authorization': f.backends[0].canReadSelection = false; break
    }
    if (['cancel','blur','host blur','hide','minimize','disconnect','stop'].includes(change)) {
      assert.equal(signal.aborted, true)
      assert.equal(await request, 'cancelled')
    }
    result.resolve(text('stale'))
    assert.equal(await request, 'cancelled')
    assert.deepEqual(f.writes, [])
    assert.deepEqual(parent.eventNames(), [])
  })
}

test('read failures, empty or oversized selections and desktop write denial never expose text or trigger a retry', async t => {
  let attempts = 0
  const f = await mirror(t, { clipboard: { async writeText(value) { attempts++; throw Error(value) } } })
  const a = f.windows[0]
  assert.equal(await f.call(a), 'write-failed')
  f.backends[0].readSelection = async () => { throw Error('raw device text') }
  assert.equal(await f.call(a), 'unavailable')
  for (const status of ['empty', 'unsupported', 'unavailable']) {
    f.backends[0].readSelection = async () => ({ status })
    assert.equal(await f.call(a), status)
  }
  for (const invalid of ['', 'a\0b', '中'.repeat(22000)]) {
    f.backends[0].readSelection = async () => text(invalid)
    assert.equal(await f.call(a), 'unavailable')
  }
  assert.equal(attempts, 1)
})

test('timeout cancels a stalled request and a late response cannot replace a subsequent write', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] })
  const writes = [], copy = new SelectionCopy(), win = host()
  const later = Promise.withResolvers()
  let aborted = false
  const clipboard = { async writeText(value) { writes.push(value) } }
  const stalled = copy.copy(win, () => true, signal => {
    signal.addEventListener('abort', () => { aborted = true }); return later.promise
  }, clipboard)
  t.mock.timers.tick(10000)
  assert.equal(await stalled, 'timeout')
  assert.equal(aborted, true)
  assert.equal(await copy.copy(win, () => true, async () => text('next'), clipboard), 'copied')
  later.resolve(text('old'))
  await later.promise
  assert.deepEqual(writes, ['next'])
  assert.deepEqual(win.eventNames(), [])
})

test('the deadline is checked again even before a delayed timer can run', async t => {
  t.mock.timers.enable({ apis: ['Date'] })
  const win = host(), copy = new SelectionCopy()
  const result = await copy.copy(win, () => true, async () => {
    t.mock.timers.setTime(Date.now() + 11000)
    return text('late')
  }, { writeText() { throw Error('unexpected write') } })
  assert.equal(result, 'timeout')
})

test('the request removes only its own helper and closes its sync channel on success or abort', async () => {
  for (const mode of ['success', 'cancel', 'replace']) {
    const log = [], controller = new AbortController()
    let file, attached = true
    const adb = { async sync() {
      return {
        async write(request) {
          assert.equal(request.permission, 0o444)
          file = request.filename
          assert.match(file, /^\/data\/local\/tmp\/scrcpy-plus-selection-[0-9a-f-]+\.jar$/)
          log.push('upload')
          if (mode === 'cancel') controller.abort()
          if (mode === 'replace') attached = false
        },
        dispose() { log.push('close') },
      }
    } }
    const { readAndroidSelection } = load('src/main/lib/devices/androidSelection.ts', {
      'share/main/lib/util': { resolveResources: () => __filename },
      './androidShell': { ...shell, async readAndroidShellOutput(actual, command) {
        assert.equal(actual, adb)
        if (command === 'rm -f ' + file) { log.push('remove'); return Buffer.alloc(0) }
        assert.equal(command, 'CLASSPATH=' + file + ' app_process / com.genymobile.scrcpy.WorkspaceSelection')
        log.push('read')
        return reply('text ' + encode(selected))
      } },
    })
    const request = readAndroidSelection(adb, controller.signal, async () => { if (!attached) throw Error('replaced') })
    if (mode === 'success') assert.deepEqual(await request, text(selected))
    else await assert.rejects(request)
    assert.deepEqual(log, ['upload', 'close', ...(mode === 'replace' ? [] : mode === 'success' ? ['read','remove'] : ['remove'])])
  }
})

test('a slow OS confirmation is bounded without sending a second write from any pane', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] })
  const started = Promise.withResolvers(), written = Promise.withResolvers(), values = []
  const copy = (pane, value) => pane.copy(host(), () => true, async () => text(value), {
    async writeText(v) { values.push(v); started.resolve(); await written.promise },
  })
  const next = new SelectionCopy()
  const request = copy(new SelectionCopy(), 'first')
  await started.promise
  t.mock.timers.tick(10000)
  assert.equal(await request, 'write-failed')
  assert.equal(await copy(next, 'too early'), 'busy')
  written.resolve()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(await copy(next, 'second'), 'copied')
  assert.deepEqual(values, ['first', 'second'])
})

test('hidden hosts, iPhone and temporary Android connections do not request any text', async t => {
  const f = await mirror(t)
  const a = f.windows[0]
  a.isVisible = () => false
  assert.equal(await f.call(a), 'unavailable')
  const temporary = { ...target('temp'), transientIdentity: true, androidAttachment: 7 }
  for (const device of [
    { ...target('01234567'), platform: 'ios', key: 'ios:01234567' },
    { ...temporary, transport: 'network', key: 'android:wireless:192.0.2.10:37547', connectionId: '192.0.2.10:37547' },
    { ...temporary, transport: 'emulator', key: 'android:emulator:emulator-5554', connectionId: 'emulator-5554' },
  ]) {
    await f.nativeMirrors.start(device)
    const win = host(f.windows.at(-1))
    win.mirrorView.webContents.isFocused = () => true
    await f.invoke('nativeMirrorOpen', win)
    f.backends.at(-1).canReadSelection = true
    f.backends.at(-1).readSelection = async () => { f.reads.push(device.key); return text('unavailable') }
    assert.equal(await f.call(win), 'unsupported')
  }
  assert.deepEqual(f.reads, [])
  assert.deepEqual(f.writes, [])
})
