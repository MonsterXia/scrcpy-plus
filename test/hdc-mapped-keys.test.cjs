// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { test } = require('node:test')
const { screencastMain } = require('./helpers/screencast-main.cjs')
const load = require('./helpers/load-automation.cjs')

const key = 'synthetic-target'
const display = { width: 1080, height: 2400, rotation: 0, geometryEpoch: 1 }
const point = { x: .25, y: .75 }
const signal = new AbortController().signal
const check = () => {}
const target = { key, name: 'Phone', platform: 'harmony', state: 'ready', connectionGeneration: 1 }

// Exercise the production IPC, capture ownership, GUI queue, UITest dispatch
// callbacks and process parser. The shared focus policy is tested separately.
async function setup({ gui = true, painted = true, running = true, mappedKeys } = {}) {
  const state = { name: 'example.app', uid: '20001', pid: 42, start: '501', size: display, mapped: false }
  const commands = [], touches = [], phases = []
  const h = screencastMain(async (_method, api, args) => {
    if (api === 'getDisplaySize') return { result: state.size }
    if (api.startsWith('touch')) {
      touches.push([api, args.x, args.y])
      await state.touch?.(api)
    }
    return { sessionId: 'session' }
  }, {
    mappedKeys: mappedKeys ?? { handleMappedKeys: (_event, request, resolve) => resolve(request.display), isMappedTouch: () => state.mapped },
    inputShell: async () => assert.fail('no keyboard command should be written'),
    async routeShell(device, command, cancel) {
      assert.equal(device, key)
      commands.push(command)
      const { name, pid, uid, start } = state
      if (command.startsWith('aa dump ')) {
        await state.read?.(cancel)
        if (state.missions && command.startsWith('aa dump -a;')) return 'AbilityRecord ID #3\nSCRCPY_TOP_EXIT:0'
        const record = 'AppRunningRecord ID #5\n  process name [' + name + ']\n  pid #' + pid + ' uid #' + uid + '\n  state #FOREGROUND'
        return (state.dump ?? record) + '\nSCRCPY_TOP_EXIT:' + (state.exit ?? '0')
      }
      await state.readProcess?.(cancel)
      if (!command.startsWith('cat /proc/' + pid + '/stat ')) return 'No such process'
      const stat = pid + ' (app) S ' + '0 '.repeat(18) + start + ' 123 456\n'
      const status = 'Pid:\t' + pid + '\nUid:\t' + Array(4).fill(uid).join('\t') + '\nVmRSS:\t 123 kB\n'
      return state.denied ? 'Permission denied' : [stat, status, name + '\n', stat, 'END'].join('\n#\n')
    },
  })
  const queue = h.inputQueue()
  h.inputGate((device, phase, operation) => {
    phases.push(phase)
    return queue.gui(device, phase, operation)
  })
  h.driver.connection = { end() {} }
  h.show(target, gui)
  await h.start()
  if (painted) h.driver.emit('message', 'session', Buffer.from([1]))
  if (running) await h.invoke('reportScreencastState', [1, 'running'])
  const bind = (screen = display, win, frame) => h.invoke('screencastMappedKeys', [{ display: screen }], win, frame)
  return { h, state, touches, phases, queue, commands, bind }
}

test('Harmony maps only a running GUI document with a received frame and the original control channel', async () => {
  for (const options of [{ running: false }, { painted: false }, { gui: false }]) {
    const { h, bind } = await setup(options)
    await assert.rejects(bind(), /live capture/)
    await h.stop()
  }
  const { h, bind, commands } = await setup()
  await assert.rejects(bind(display, h.current(), {}), /document/)
  for (const change of [{ geometryEpoch: 2 }, { geometryEpoch: undefined }, { rotation: 90 }, { width: 0 }])
    await assert.rejects(bind({ ...display, ...change }), /capture/)
  const original = h.driver.connection
  for (const channel of [null, {}]) {
    h.driver.connection = channel
    await assert.rejects(bind(), /live capture/)
  }
  assert.deepEqual(commands, [])
  h.driver.connection = original
  await h.stop()
})

test('Harmony uses the physical display, holds one GUI slot and releases the exact point once', async () => {
  const { h, bind, state, touches, phases, queue } = await setup()
  const map = await bind()
  assert.deepEqual({ ...await map.foreground(signal) }, { name: 'example.app', id: 'example.app/42/20001/501' })
  let dispatches = 0
  await map.down(point, signal, () => dispatches++)
  assert.equal(dispatches, 1)
  assert.deepEqual(touches, [['touchDown', 270, 1800]])
  assert.equal(queue.busy(key), true)
  await assert.rejects(queue.automatic(key, { signal, deadline: Date.now() + 1000 }, async () => {}), /GUI gesture/)
  await assert.rejects(map.down(point, signal, check))
  await assert.rejects(h.trustedInput(h.current(), key, () => assert.fail()), /GUI gesture/)
  for (const mapped of [true, false]) {
    state.mapped = mapped
    await assert.rejects(h.invoke('screencastKey', [1]), /mapped touch/)
    await assert.rejects(h.invoke('screencastInput', [h.session(), { type: 'keys', keys: [2054] }]), /mapped touch/)
    for (const channel of ['touchDown', 'touchMove', 'touchUp'])
      await assert.rejects(h.invoke(channel, [key, 5, 6]), /mapped touch/)
  }
  await Promise.all([map.release(false, check), map.release(true, check)])
  assert.equal(queue.busy(key), false)
  await map.down({ x: 1, y: 0 }, signal, check)
  await map.release(false, check)
  assert.deepEqual(touches, [['touchDown', 270, 1800], ['touchUp', 270, 1800], ['touchDown', 1079, 0], ['touchUp', 1079, 0]])
  assert.deepEqual(phases.filter(Boolean), ['down', 'up', 'down', 'up'])
  await h.stop()
})

test('Harmony refuses ambiguous foreground records, incomplete replies, unreadable process identity and stale geometry', async () => {
  const { h, bind, state, touches } = await setup()
  const map = await bind()
  const valid = { ...state }
  const foreground = 'process name [example.app]\npid #42\nstate #FOREGROUND'
  for (const change of [
    { dump: foreground + '\n' + foreground }, { dump: 'process name [example.app]\nstate #FOREGROUND' },
    { dump: 'process name [com.ohos.system]\npid #42\nstate #FOREGROUND' },
    { exit: '1' }, { denied: true }, { size: { width: 540, height: 1200 } },
  ]) {
    Object.assign(state, change)
    await assert.rejects(map.foreground(signal))
    for (const prop of Object.keys(change)) state[prop] = valid[prop]
  }
  await assert.rejects(map.down(point, signal, check))
  assert.deepEqual(touches, [])
  await h.stop()
})

test('Harmony rechecks application, PID, UID, start time and rotation in the GUI queue before dispatch', async () => {
  const { h, bind, state, touches, queue } = await setup()
  const map = await bind()
  await map.foreground(signal)
  const original = { ...state }
  for (const change of [{ name: 'other.app' }, { pid: 43 }, { uid: '20002' }, { start: '502' }, { size: { width: 2400, height: 1080 } }]) {
    const hold = Promise.withResolvers()
    const busy = queue.gui(key, undefined, () => hold.promise)
    const down = map.down(point, signal, check)
    await new Promise(resolve => setImmediate(resolve))
    Object.assign(state, change)
    hold.resolve()
    await busy
    await assert.rejects(down, /before dispatch/)
    await map.release(true, check)
    assert.equal(queue.busy(key), false)
    Object.assign(state, original)
  }
  await assert.rejects(map.down(point, signal, () => { throw Error('lost focus') }), /before dispatch/)
  assert.deepEqual(touches, [])
  await map.down(point, signal, check)
  await map.release(false, check)
  await h.stop()
})

test('Harmony keeps release authority after a foreground change or a lost down acknowledgement', async () => {
  for (const failed of [false, true]) {
    const { h, bind, state, touches, queue } = await setup()
    const map = await bind()
    await map.foreground(signal)
    state.touch = api => {
      if (api !== 'touchDown') return
      if (failed) throw Error('acknowledgement lost')
      // The original process remains alive in the background.
      state.dump = 'process name [other.app]\npid #52\nstate #FOREGROUND'
    }
    await assert.rejects(map.down(point, signal, check), failed ? /release could not be confirmed/ : /application changed/)
    await map.release(true, () => assert.fail('cleanup must not require the departed application'))
    assert.deepEqual(touches, [['touchDown', 270, 1800], ['touchUp', 270, 1800]])
    assert.equal(queue.busy(key), false)
    if (failed) await assert.rejects(queue.gui(key, undefined, async () => {}), /uncertain/)
    await h.stop()
  }
})

test('Harmony keyup interrupts a pending post-dispatch check without losing the live contact', async () => {
  const { h, bind, state, touches, queue } = await setup()
  const map = await bind()
  await map.foreground(signal)
  const started = Promise.withResolvers()
  const delayed = Promise.withResolvers()
  const lifted = new AbortController()
  state.touch = api => {
    if (api === 'touchDown') state.readProcess = signal => { started.resolve(signal); return delayed.promise }
  }
  const down = map.down(point, signal, check, lifted.signal)
  const read = await started.promise
  lifted.abort()
  assert.equal(read.aborted, true)
  await down
  await map.release(false, check)
  assert.deepEqual(touches, [['touchDown', 270, 1800], ['touchUp', 270, 1800]])
  assert.equal(queue.busy(key), false)
  delayed.resolve()
  await h.stop()
})

test('Harmony revalidates the original UITest socket and HDC route at the actual dispatch callback', async () => {
  for (const changed of ['socket', 'service']) {
    const { h, bind, queue, touches } = await setup()
    const map = await bind()
    await map.foreground(signal)
    const channel = h.driver.connection
    const press = h.driver.touchDown.bind(h.driver)
    h.driver.retireControl = () => {}
    h.driver.touchDown = (...args) => {
      if (changed === 'socket') h.driver.connection = {}
      else h.setEndpoint({ host: '127.0.0.1', port: 8710 })
      return press(...args)
    }
    await assert.rejects(map.down(point, signal, check), /before dispatch/)
    await map.release(true, check)
    assert.equal(queue.busy(key), false)
    assert.deepEqual(touches, [])
    h.driver.connection = channel
    await h.stop()
  }
})

test('Harmony rejects a switch while procfs still sees a live process and cancels a stalled read before dispatch', async () => {
  const { h, bind, state, queue, touches } = await setup()
  const map = await bind()
  await map.foreground(signal)
  state.readProcess = () => { state.name = 'other.app' }
  await assert.rejects(map.down(point, signal, check), /before dispatch/)
  state.name = 'example.app'
  const started = Promise.withResolvers(), delayed = Promise.withResolvers()
  state.readProcess = () => { started.resolve(); return delayed.promise }
  const abort = new AbortController()
  const pressing = map.down(point, abort.signal, check)
  await started.promise
  abort.abort()
  await assert.rejects(pressing, /before dispatch/)
  await map.release(true, check)
  assert.equal(queue.busy(key), false)
  delayed.resolve()
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(touches, [])
  await h.stop()
})

test('Harmony skips a missions-only dump during subsequent foreground checks on the same capture', async () => {
  const { h, bind, state, commands } = await setup()
  state.missions = true
  const map = await bind()
  await map.foreground(signal)
  await map.down(point, signal, check)
  await map.release(false, check)
  assert.equal(commands.filter(command => command.startsWith('aa dump -a;')).length, 1)
  assert.equal(commands.filter(command => command.startsWith('aa dump -r;')).length, 4)
  await h.stop()
})

test('Harmony leaves an older mouse release available while a mapping attempts to take over', async () => {
  const { h, bind, state, queue, touches } = await setup()
  const map = await bind()
  await map.foreground(signal)
  await h.invoke('touchDown', [key, 15, 27])
  state.mapped = true
  await assert.rejects(map.down(point, signal, check))
  await map.release(true, check)
  assert.equal(queue.busy(key), true)
  await h.invoke('touchUp', [key, 15, 27])
  assert.equal(queue.busy(key), false)
  assert.deepEqual(touches, [['touchDown', 15, 27], ['touchUp', 15, 27]])
  await h.stop()
})

test('Harmony mapped IPC uses the original document and cleans up on blur through the shared key handler', async () => {
  let owner
  const mappedKeys = load('src/main/window/mappedKeys.ts', {
    'share/main/lib/window': { mirrorOwner: sender => sender === owner.webContents ? owner : undefined },
    './mergedMirrors': {},
  })
  const { h, touches, queue } = await setup({ mappedKeys })
  owner = h.current()
  owner.isVisible = owner.isFocused = owner.webContents.isFocused = () => true
  owner.isMinimized = () => false
  const request = args => h.invoke('screencastMappedKeys', [args])
  const enabled = await request({ action: 'enable', app: 'example.app', display, bindings: [{ ...point, code: 'KeyA' }] })
  assert.equal(enabled.status, 'enabled')
  const press = { action: 'down', id: enabled.id, code: 'KeyA' }
  assert.equal((await request(press)).status, 'pressed')
  assert.equal((await request(press)).status, 'busy')
  await assert.rejects(h.invoke('touchDown', [key, 17, 22]), /mapped touch/)
  owner.webContents.emit('blur')
  await new Promise(resolve => setImmediate(resolve))
  assert.equal((await request(press)).status, 'stopped')
  assert.equal(queue.busy(key), false)
  assert.deepEqual(touches, [['touchDown', 270, 1800], ['touchUp', 270, 1800]])
  // Releasing on blur is cleanup, not the user's first completed gesture.
  const progress = () => h.listSessions()[0].firstMirror.phase
  assert.equal(progress(), 'painted')
  const next = await request({ action: 'enable', app: 'example.app', display, bindings: [{ ...point, code: 'KeyA' }] })
  assert.equal(next.status, 'enabled')
  assert.equal((await request({ ...press, id: next.id })).status, 'pressed')
  assert.equal(progress(), 'painted')
  assert.equal((await request({ ...press, id: next.id, action: 'up' })).status, 'released')
  assert.equal(progress(), 'operated')
  await request({ id: next.id, action: 'stop' })
  await h.stop()
})

test('Harmony capture retirement releases mapped input once without transferring it to another window or generation', async () => {
  for (const retire of ['restart', 'navigation', 'remove']) {
    const { h, bind, touches } = await setup()
    const map = await bind()
    await map.foreground(signal)
    await map.down(point, signal, check)
    const original = h.current()
    const id = h.session()
    h.addDriver('another', async (_method, api) => {
      assert.equal(api.startsWith('touch'), false)
      return { sessionId: 'session' }
    })
    h.show({ ...target, key: 'another' })
    await h.start('another')
    if (retire === 'restart') await h.startSession(id, .5, 2, original)
    else if (retire === 'navigation') original.webContents.emit('did-start-navigation', { isMainFrame: true })
    else {
      // A live ScopedCaptureUiDriver defers retirement until the lease drops
      // holdControl. The seeded transport has no pool reference counter.
      h.driver.retireControl = () => {}
      h.trackerEvent('remove', key)
    }
    assert.equal(map.current(), false)
    await map.release(true, check)
    await h.shutdown()
    assert.deepEqual(touches, [['touchDown', 270, 1800], ['touchUp', 270, 1800]])
  }
})

test('Harmony never reopens or borrows a replacement UITest socket for an old release', async () => {
  const { h, bind, touches } = await setup()
  const map = await bind()
  await map.foreground(signal)
  await map.down(point, signal, check)
  const channel = h.driver.connection
  for (const stale of [null, {}]) {
    h.driver.connection = stale
    assert.equal(map.current(), false)
    await assert.rejects(map.release(true, check), /release could not be confirmed/)
    assert.deepEqual(touches, [['touchDown', 270, 1800]])
  }
  h.driver.connection = channel
  await h.stop()
})

test('Harmony cleanup on a retired HDC port cannot release a same-key gesture on the new server', async () => {
  const { h, bind, queue, touches } = await setup()
  const map = await bind()
  await map.foreground(signal)
  await map.down(point, signal, check)
  h.driver.retireControl = () => {}
  h.changeServer(8711)
  // Window destruction discards the old GUI slot synchronously. Old capture
  // cleanup may still be queued when the new server reserves this device key.
  queue.discard(key)
  const replacement = queue.gui(key, 'down', async () => {})
  await Promise.all([replacement, map.release(true, check)])
  assert.deepEqual(touches, [['touchDown', 270, 1800], ['touchUp', 270, 1800]])
  assert.equal(queue.busy(key), true)
  await queue.gui(key, 'up', async () => {})
})

test('Harmony maps a settled video promotion only after a new binding, leaving JPEG cleanup on its original channel', async () => {
  const { h, bind, touches } = await setup()
  const map = await bind()
  await map.foreground(signal)
  await map.down(point, signal, check)
  h.driver.nativeVideo = {
    async start(_scale, receive) {
      receive({ data: Buffer.from([8]), config: false, keyFrame: true, timestamp: 1 })
      return true
    },
    async stop() {},
  }
  assert.equal(await h.invoke('retryCaptureVideo', [h.session(), 1, 1]), true)
  assert.equal(map.current(), false)
  await assert.rejects(bind(), /active capture/)
  await h.invoke('finishCaptureVideo', [h.session(), 1, 1, true])
  await map.release(true, check)
  assert.deepEqual(touches, [['touchDown', 270, 1800], ['touchUp', 270, 1800]])
  assert.equal(map.current(), false)
  const replacement = await bind()
  assert.equal((await replacement.foreground(signal)).name, 'example.app')
  await h.stop()
})
