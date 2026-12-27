const assert = require('node:assert/strict')
const { once } = require('node:events')
const { mkdtemp, rm } = require('node:fs/promises')
const http2 = require('node:http2')
const os = require('node:os')
const path = require('node:path')
const { test } = require('node:test')
const { promisify } = require('node:util')
const executeShell = promisify(require('node:child_process').execFile)
const { libraries } = require('../vendor/native-video/manifest.json')
const load = require('./helpers/load-automation.cjs')
const { screencastMain } = require('./helpers/screencast-main.cjs')

const key = 'synthetic-target'
const originalBoot = '99c92112-d1e2-47d0-9a02-7284ca6c0001'
const changedBoot = '99c92112-d1e2-47d0-9a02-7284ca6c0002'
const processHeader = 'UID PID PPID C STIME TTY TIME CMD'
const socketHeader = 'Num RefCount Protocol Flags Type St Inode Path'
const remote = 'localabstract:scrcpy_grpc_socket'

const phone = { key, platform: 'harmony', name: 'Phone', transport: 'usb', connectionGeneration: 1, state: 'ready' }
const flush = () => new Promise(resolve => setImmediate(resolve))

// Exercise the window, device queue and driver without a device or a TCP server.
// As in the real driver pool, each USB lifetime owns a different control channel.
async function disconnectCapture(t, mode = 'jpeg', onStreamClose) {
  const state = { channel: {}, events: [], retired: false }
  const h = screencastMain(async (_group, api) => {
    if (state.retired) {
      state.events.push('old ' + api)
      if (mode === 'lost-reply') {
        state.channel = null
        throw Object.assign(new Error('socket closed'), { code: 'UITEST_TRANSPORT' })
      }
      throw new Error('device refused stop')
    }
    return { sessionId: 1 }
  })
  const old = h.driver
  old.controlRecovery = {}
  old.canRecoverJpeg = () => state.retired
  Object.defineProperty(old, 'controlConnectionIdentity', { get: () => state.channel })
  old.nativeVideo = {
    async recoverOrphans() {},
    async start() { return true },
    async stop(_check, bind) {
      if (!state.retired) return
      if (!state.streamClosed) {
        state.streamClosed = true
        state.events.push('close stream')
        await onStreamClose?.()
      }
      if (mode.endsWith('native-error')) throw new Error('unconfirmed process')
      bind().assertCurrent()
      state.events.push('native inventory')
    },
  }
  h.show(phone)
  const win = h.current()
  t.after(() => win.destroy())
  const id = await h.create()
  await h.invoke('startCaptureScreen', [id, 0.5, 1, mode.startsWith('native')])
  if (mode.startsWith('promotion')) assert.equal(await h.invoke('retryCaptureVideo', [id, 1, 1]), true)
  const lease = await h.trustedInput(win, key, async (_key, _signal, owned) => owned)
  state.retired = true
  if (mode !== 'lost-reply' && !mode.endsWith('refused')) state.channel = null
  h.trackerEvent('remove', key)
  h.reconcileConnection(key)
  await flush()
  assert.equal(lease.scope.active, false)
  assert.equal(await h.stopSession(id), 'obsolete')
  assert.equal(h.listSessions()[0].state, 'waiting')

  const reconnect = async () => {
    const current = h.addDriver(key, async (_group, api) => {
      state.events.push(api)
      if (api === 'stopCaptureScreen') await state.onStop?.()
      return { sessionId: 2 }
    })
    Object.defineProperty(current, 'controlConnectionIdentity', { value: {} })
    Object.defineProperty(current, 'controlUsers', { value: 1 })
    current.controlRecovery = {
      async verifyCaptureOwner(previous) {
        assert.equal(previous, old.controlRecovery)
        state.events.push('verify owner')
        if (state.foreign) throw new Error('ownership unconfirmed')
      },
    }
    current.nativeVideo = {
      async confirmSocketFree() { state.events.push('verify native'); return true },
      async stop() {},
    }
    const target = { ...phone, connectionGeneration: 2 }
    h.trackerEvent('add', key)
    h.reconcileConnection(key, target)
    h.reconcileConnection(key, target)
    return h.create()
  }
  return { h, win, old, lease, state, reconnect }
}

for (const mode of ['jpeg', 'lost-reply']) {
  test('USB retirement keeps the old JPEG lease until a verified stop is acknowledged: ' + mode, async t => {
    const { h, old, lease, state, reconnect } = await disconnectCapture(t, mode)
    assert.deepEqual(h.errors, [])
    assert.equal(lease.awaitingReconnect, true)
    assert.equal(old.retiredJpegOwner, old.controlRecovery)
    assert.deepEqual(state.events, mode === 'lost-reply' ? ['old stopCaptureScreen'] : [])
    const next = await reconnect()
    const sent = Promise.withResolvers()
    const reply = Promise.withResolvers()
    state.onStop = () => { sent.resolve(); return reply.promise }
    const starting = h.invoke('startCaptureScreen', [next, 0.5, 1, false])
    await sent.promise
    assert.deepEqual(state.events.slice(-3), ['verify native', 'verify owner', 'stopCaptureScreen'])
    assert.equal(lease.retiring.has(lease), true)
    reply.resolve()
    await starting
    assert.equal(state.events.at(-1), 'startCaptureScreen')
    assert.equal(lease.retiring.has(lease), false)
    assert.ok(!lease.awaitingReconnect)
    assert.equal(old.retiredJpegOwner, undefined)
    await h.stopSession(next)
    assert.deepEqual(h.errors, [])
  })
}

test('a different control owner cannot stop or inherit a pending USB capture', async t => {
  const { h, state, lease, reconnect } = await disconnectCapture(t)
  state.foreign = true
  const next = await reconnect()
  await assert.rejects(h.invoke('startCaptureScreen', [next, 0.5, 1, false]), /ownership unconfirmed/)
  assert.deepEqual(state.events, ['verify native', 'verify owner'])
  assert.equal(lease.retiring.has(lease), true)
  await assert.rejects(h.shutdown(), /cleanup unconfirmed/)
})

test('USB retirement closes the old native stream but defers HDC inventory until the replacement', async t => {
  const { h, state, lease, old, reconnect } = await disconnectCapture(t, 'native')
  assert.deepEqual(state.events, ['close stream'])
  assert.equal(lease.awaitingReconnect, true)
  assert.equal(old.retiredJpegOwner, undefined)
  assert.deepEqual(h.errors, [])
  const next = await reconnect()
  await h.invoke('startCaptureScreen', [next, 0.5, 1, false])
  assert.deepEqual(state.events.slice(-2), ['native inventory', 'startCaptureScreen'])
  assert.equal(lease.retiring.has(lease), false)
  await h.stopSession(next)
})

test('a GUI close during USB retirement still checks native cleanup after stream close', async t => {
  const finish = Promise.withResolvers()
  const { h, state, lease } = await disconnectCapture(t, 'native', () => finish.promise)
  assert.deepEqual(state.events, ['close stream'])
  h.close()
  finish.resolve()
  await flush()
  assert.deepEqual(state.events, ['close stream', 'native inventory'])
  assert.equal(lease.retiring.has(lease), false)
  assert.deepEqual(h.errors, [])
})

test('USB retirement during promotion requires native and JPEG confirmation before restart', async t => {
  const { h, state, lease, old, reconnect } = await disconnectCapture(t, 'promotion')
  assert.deepEqual(state.events, ['close stream'])
  assert.equal(lease.awaitingReconnect, true)
  assert.equal(old.retiredJpegOwner, undefined, 'native cleanup still outstanding')
  assert.deepEqual(h.errors, [])
  const next = await reconnect()
  await h.invoke('startCaptureScreen', [next, 0.5, 1, false])
  assert.deepEqual(state.events.slice(-5), [
    'native inventory', 'verify native', 'verify owner', 'stopCaptureScreen', 'startCaptureScreen',
  ])
  await h.stopSession(next)
})

for (const mode of ['refused', 'native-error', 'promotion-refused', 'promotion-native-error']) {
  test('a failed stop during USB retirement still reports a cleanup error: ' + mode, async t => {
    const { h, lease } = await disconnectCapture(t, mode)
    assert.equal(h.errors.length, 1)
    assert.match(h.errors[0][0], /device stop is unconfirmed/)
    assert.equal(lease.retiring.has(lease), true)
    assert.ok(!lease.awaitingReconnect)
  })
}

test('closing while waiting for USB reports an unconfirmed JPEG stop and shutdown still rejects', async t => {
  const { h, win, lease } = await disconnectCapture(t)
  assert.deepEqual(h.errors, [])
  await assert.rejects(h.closeCapture(win), /stop unconfirmed/)
  h.close()
  await flush()
  assert.equal(h.errors.length, 1)
  assert.match(h.errors[0][0], /device stop is unconfirmed/)
  await assert.rejects(h.shutdown(), /cleanup unconfirmed/)
  assert.equal(lease.retiring.has(lease), true)
})

async function fixture(t, warmup = false, boot = originalBoot) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'uitest-native-retirement-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const state = { boot, started: '812', pid: '731', starts: [], stops: [], commands: [], mutations: [] }
  const sockets = new Set()
  const server = http2.createServer()
  server.on('session', socket => {
    sockets.add(socket)
    socket.on('close', () => sockets.delete(socket))
    socket.on('error', () => {})
  })
  server.on('stream', (stream, headers) => {
    stream.on('error', () => {})
    stream.resume()
    stream.respond({ ':status': 200, 'content-type': 'application/grpc', 'grpc-status': '0' })
    if (headers[':path'] === '/ScrcpyService/onStart') {
      state.starts.push(stream.session)
      const data = Buffer.from([26, 14, 10, 4, 100, 97, 116, 97, 18, 6, 42, 4, 0, 0, 1, 101])
      const header = Buffer.alloc(5)
      header.writeUInt32BE(data.length, 1)
      stream.write(Buffer.concat([header, data]))
    } else {
      assert.equal(headers[':path'], '/ScrcpyService/onEnd')
      state.stops.push(stream.session)
      if (state.resourcesDisappear) {
        state.process = undefined
        if (!state.keepForward) state.forward = undefined
      }
      stream.end()
    }
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(async () => {
    for (const socket of sockets) socket.destroy()
    await new Promise(resolve => server.close(resolve))
  })
  const port = server.address().port
  const execFile = () => assert.fail('Unexpected unbounded HDC invocation')
  execFile[promisify.custom] = async (_bin, [serverFlag, address, targetFlag, target, ...args], options) => {
    assert.deepEqual([serverFlag, address, targetFlag, target], ['-s', '127.0.0.1:8710', '-t', key])
    assert.ok(options.timeout > 0 && options.timeout <= 10_000)
    assert.ok(options.maxBuffer > 0 && options.maxBuffer <= 1024 * 1024)
    state.commands.push(args)
    await state.onCommand?.(args, options.signal)
    const [kind, command] = args
    const respond = stdout => ({ stdout, stderr: '' })
    if (kind === 'fport' && command === 'ls') {
      if (state.forwardInventory !== undefined) return respond(state.forwardInventory)
      return respond(state.forward ? state.forward + '\n' : '[Empty]')
    }
    if (kind === 'fport') {
      state.mutations.push(args)
      if (command === 'rm') state.forward = undefined
      else state.forward = [key, command, remote, '[Forward]'].join(' ')
      return respond('OK')
    }
    assert.equal(kind, 'shell')
    if (command.startsWith('test -f ')) return respond('available')
    if (command.startsWith('test ! -e ')) return respond('removed')
    if (command.startsWith('if [ -e ')) return respond(state.fileRetained ? 'retained' : 'removed')
    if (command === 'cat /proc/sys/kernel/random/boot_id') {
      return state.boot ? respond(state.boot) : { stdout: '', stderr: 'Permission denied' }
    }
    if (command.startsWith('cat /proc/net/unix')) {
      const sockets = state.process || state.foreignSocket ? '\n00: 02 00 00010000 0001 01 123 @scrcpy_grpc_socket' : ''
      const marker = command.includes('&& echo ') ? '\n' + command.split('&& echo ')[1] : ''
      return respond(socketHeader + sockets + marker)
    }
    if (/^cat \/proc\/net\/tcp6? && echo CROSS_HOST_READ_COMPLETE$/.test(command)) {
      return respond('sl local_address rem_address st\nCROSS_HOST_READ_COMPLETE')
    }
    if (command.startsWith('sha256sum ')) return respond(warmup ? libraries[0].sha256 : '')
    if (command.startsWith('check_unix() {')) {
      state.mutations.push(args)
      throw new Error('fixture lost the cross-host stop acknowledgement')
    }
    if (command.startsWith('ps -ef')) {
      const row = state.process ? '\nshell ' + state.pid + ' 1 0 00:00 ? 00:00 ' + state.process : ''
      const marker = command.includes('&& echo ') ? '\n' + command.split('&& echo ')[1] : ''
      return respond(processHeader + row + marker)
    }
    if (command === `cat /proc/${state.pid}/stat`) {
      return respond(`${state.pid} (uitest) S ${'0 '.repeat(18)}${state.started} 0`)
    }
    state.mutations.push(args)
    if (command.startsWith('uitest start-daemon')) state.process = command
    if (command.startsWith('rm -f ')) state.fileRetained = false
    if (command.includes('echo stopped')) {
      const shell = process.platform === 'win32'
        ? path.join(process.env.ProgramFiles || 'C:/Program Files', 'Git/bin/bash.exe') : '/bin/sh'
      const script = `ps() { printf '%s\\n' "$TEST_PS"; }
cat() {
  case "$1" in
    "/proc/$TEST_PID/stat") printf '%s\\n' "$TEST_STAT" ;;
    /proc/net/unix) printf '%s\\n' "$TEST_SOCKETS" ;;
    *) return 1 ;;
  esac
}
kill() { printf '%s\\n' "WOULD_KILL:$*"; }
${command}`
      const { stdout } = await executeShell(shell, ['-c', script], {
        env: {
          ...process.env,
          TEST_PID: state.pid,
          TEST_PS: `${processHeader}\nshell ${state.pid} 1 0 00:00 ? 00:00 ${state.process}`,
          TEST_STAT: `${state.pid} (uitest) S ${'0 '.repeat(18)}${state.startedAtStop ?? state.started} 0`,
          TEST_SOCKETS: `${socketHeader}\n00: 02 00 00010000 0001 01 123 @scrcpy_grpc_socket` +
            (state.peerAtStop ? '\n00: 02 00 00000000 0001 03 124 @scrcpy_grpc_socket' : ''),
        },
        timeout: 5000,
      })
      assert.equal(stdout.trim(), `WOULD_KILL:-9 ${state.pid}\nstopped`)
      state.process = undefined
      if (state.loseStopReply) {
        state.loseStopReply()
        throw new Error('lost stop reply')
      }
      return respond('stopped')
    }
    if (command.includes('kill -9 ')) {
      state.process = undefined
    }
    return respond('')
  }
  const { NativeVideo } = load('src/main/lib/hdc/nativeVideo.ts', {
    'node:child_process': { execFile },
    '@scrcpy-plus/utilities/getPort': async () => port,
  })
  const h = screencastMain(undefined, {
    nativeVideoModule: {
      NativeVideo: class extends NativeVideo {
        constructor(options) { super({ ...options, cacheDir: directory, resourcesDir: undefined }) }
      },
    },
    transport: (_target, _group, method) => method === 'getDisplaySize'
      ? { result: { width: 100, height: 200 } } : { sessionId: 17 },
  })
  h.evictDriver()
  if (warmup) assert.equal(await h.prepareTarget(key, 0.5, () => true), true)
  h.show()
  const window = h.current()
  if (!warmup) await h.start()
  assert.equal(state.starts.length, warmup ? 0 : 1)
  return { h, window, state }
}

test('a surviving native capture can reopen after its HDC forward is lost on firmware without boot_id', async t => {
  const { h, window, state } = await fixture(t, false, '')
  state.forward = undefined
  const previousProcess = state.process
  const mutations = state.mutations.length
  h.loseTracker()

  await h.closeCapture(window)
  assert.equal(state.process, undefined)
  assert.equal(state.mutations.slice(mutations).filter(args => args[1].includes('kill -9')).length, 1)
  assert.equal(state.mutations.slice(mutations).some(args => args[0] === 'fport'), false)
  window.destroy()
  h.show()
  await h.start()
  assert.equal(state.starts.length, 2)
  assert.notEqual(state.process, previousProcess)
  await h.closeCapture(h.current())
})

test('empty inventories without boot_id cannot confirm retired capture ownership', async t => {
  const { h, window, state } = await fixture(t, false, '')
  const mutations = state.mutations.length
  state.process = undefined
  state.forward = undefined
  h.loseTracker()

  await assert.rejects(h.closeCapture(window), /Retired native process identity unconfirmed/)
  assert.equal(state.mutations.length, mutations)
  window.webContents.emit('did-navigate')
  const id = await h.create(key, window)
  await assert.rejects(h.startSession(id, 0.5, 1, window), /Retired native process identity unconfirmed/)
  assert.equal(state.starts.length, 1)
})

for (const replaceRoute of [false, true]) {
  test(`a guarded stop can confirm cleanup on retry only through the same current route (replaced=${replaceRoute})`, async t => {
    const { h, window, state } = await fixture(t, false, '')
    state.forward = undefined
    state.onCommand = args => {
      if (args[1]?.startsWith('ps -ef') && !state.process) {
        throw new Error('process inventory temporarily unavailable')
      }
    }
    h.loseTracker()

    await assert.rejects(h.closeCapture(window), /inventory temporarily unavailable/)
    const mutations = state.mutations.length
    assert.equal(state.process, undefined)
    state.onCommand = undefined
    if (replaceRoute) {
      h.loseTracker()
      await assert.rejects(h.closeCapture(window), /cleanup route changed/)
    } else await h.closeCapture(window)
    assert.equal(state.mutations.slice(mutations).some(args => args[1].includes('kill -9')), false)
    if (replaceRoute) assert.equal(state.mutations.length, mutations)
  })
}

test('failed removal after a guarded stop retains the retired lease until the library is removed', async t => {
  const { h, window, state } = await fixture(t, false, '')
  state.forward = undefined
  state.fileRetained = true
  state.onCommand = args => {
    if (args[1]?.includes('rm -f ')) throw new Error('native library removal failed')
  }
  h.loseTracker()

  await assert.rejects(h.closeCapture(window), /native library removal failed/)
  assert.equal(state.process, undefined)
  assert.equal(state.fileRetained, true)
  state.onCommand = undefined
  await h.closeCapture(window)
  assert.equal(state.fileRetained, false)
  assert.equal(state.mutations.filter(args => args[1].includes('kill -9')).length, 1)
})

test('a lost guarded stop reply can be reconciled on the positively identified route', async t => {
  const { h, window, state } = await fixture(t, false, '')
  state.forward = undefined
  state.fileRetained = true
  const replyLost = Promise.withResolvers()
  state.loseStopReply = replyLost.resolve
  h.loseTracker()

  await replyLost.promise
  assert.equal(state.process, undefined)
  await h.closeCapture(window)
  assert.equal(state.fileRetained, false)
  assert.equal(state.mutations.filter(args => args[1].includes('kill -9')).length, 1)
})

test('retired cleanup preserves native video forwarded through another local port', async t => {
  const { h, window, state } = await fixture(t)
  state.forward = state.forward.replace(/tcp:\d+/, 'tcp:4')
  const mutations = state.mutations.length
  h.loseTracker()

  await assert.rejects(h.closeCapture(window), /native forward is still present/)
  assert.ok(state.process)
  assert.equal(state.mutations.length, mutations)
})

for (const change of ['peer connected', 'PID recycled']) {
  test(`the retired shell guard cannot signal after ${change} at dispatch`, async t => {
    const { h, window, state } = await fixture(t)
    state.forward = undefined
    state.peerAtStop = change === 'peer connected'
    if (change === 'PID recycled') state.startedAtStop = '999'
    h.loseTracker()

    await assert.rejects(h.closeCapture(window), { code: 1, stdout: '' })
    assert.ok(state.process)
  })
}

for (const event of ['remove', 'trackerLost']) {
  test(`native ${event} closes the original stream and permits same-key capture after inventory confirms cleanup`, async t => {
    const { h, window, state } = await fixture(t)
    const mutations = state.mutations.length
    state.resourcesDisappear = true
    if (event === 'trackerLost') h.loseTracker()
    else { h.trackerEvent('remove', key); h.trackerEvent('add', key) }
    assert.deepEqual(await h.invoke('getDisplaySize', [key]), { width: 100, height: 200 })
    await h.closeCapture(window)
    assert.equal(state.stops.length, 1)
    assert.equal(state.stops[0], state.starts[0])
    assert.equal(state.mutations.length, mutations)
    assert.ok(state.commands.some(args => args[0] === 'fport' && args[1] === 'ls'))

    window.destroy()
    h.show()
    const reopened = h.current()
    assert.notEqual(reopened, window)
    await h.start()
    assert.equal(state.starts.length, 2)
    assert.notEqual(state.starts[0], state.starts[1])
    await h.closeCapture(reopened)
  })
}

test('a replacement boot cannot resolve the original native lease even when its tables are empty', async t => {
  const { h, window, state } = await fixture(t)
  const mutations = state.mutations.length
  state.resourcesDisappear = true
  state.boot = changedBoot
  h.loseTracker()
  assert.deepEqual(await h.invoke('getDisplaySize', [key]), { width: 100, height: 200 })
  await assert.rejects(h.closeCapture(window), /Native cleanup authority changed/)
  assert.equal(state.stops[0], state.starts[0])
  assert.equal(state.mutations.length, mutations)
  window.webContents.emit('did-navigate')
  const id = await h.create(key, window)
  await assert.rejects(h.startSession(id, 0.5, 1, window), /Native cleanup authority changed/)
  assert.equal(state.starts.length, 1)
})

test('a surviving original native forward keeps replacement-start blocked until a later exact inventory clears it', async t => {
  const { h, window, state } = await fixture(t)
  const mutations = state.mutations.length
  state.process = undefined
  state.foreignSocket = true
  h.trackerEvent('remove', key)
  h.trackerEvent('add', key)
  await assert.rejects(h.closeCapture(window), /Retired native forward is still present/)
  assert.equal(state.mutations.length, mutations)
  const unrelated = 'another-device ' + state.forward.split(' ')[1] + ' localabstract:other [Forward]'
  state.forward = unrelated
  await h.closeCapture(window)
  assert.equal(state.forward, unrelated)
  assert.equal(state.mutations.length, mutations)
})

test('a recycled PID with the original extension name cannot authorize retired cleanup', async t => {
  const { h, window, state } = await fixture(t)
  const mutations = state.mutations.length
  state.started = '999'
  h.loseTracker()
  await assert.rejects(h.closeCapture(window), /Retired native process identity changed/)
  assert.equal(state.mutations.length, mutations)
  assert.ok(state.process)
  assert.ok(state.forward)
})

test('a route change cancels retired inventory until a fresh guarded retry', async t => {
  const { h, window, state } = await fixture(t)
  const mutations = state.mutations.length
  state.resourcesDisappear = true
  state.keepForward = true
  const reading = Promise.withResolvers()
  const resume = Promise.withResolvers()
  state.onCommand = async (args, signal) => {
    if (args[1] !== 'ls') return
    state.onCommand = undefined
    reading.resolve(signal)
    await resume.promise
  }
  h.loseTracker()
  const signal = await reading.promise
  h.loseTracker()
  assert.equal(signal.aborted, true)
  resume.resolve()
  const { boot } = state
  state.boot = changedBoot
  await assert.rejects(h.closeCapture(window), /Native cleanup authority changed/)
  assert.equal(state.mutations.length, mutations)
  state.boot = boot
  state.forward = undefined
  await h.closeCapture(window)
  assert.equal(state.mutations.length, mutations)
})

test('a new boot discovered after exact forward lookup cannot confirm retirement', async t => {
  const { h, window, state } = await fixture(t)
  const mutations = state.mutations.length
  state.resourcesDisappear = true
  state.keepForward = true
  let listings = 0
  state.onCommand = (args) => {
    if (args[1] === 'ls' && ++listings === 1) state.boot = changedBoot
  }
  h.loseTracker()
  await assert.rejects(h.closeCapture(window), /Native cleanup authority changed/)
  assert.equal(state.mutations.length, mutations)
  assert.ok(state.forward)
})

test('retired cleanup cannot remove a same-boot replacement forward with the exact tuple', async t => {
  const { h, window, state } = await fixture(t)
  const originalForward = state.forward
  const mutations = state.mutations.length
  state.resourcesDisappear = true
  state.keepForward = true
  let listings = 0
  state.onCommand = args => {
    if (args[1] === 'ls' && ++listings === 2) state.foreignSocket = true
  }
  h.loseTracker()
  await assert.rejects(h.closeCapture(window), /Retired native forward is still present/)
  assert.equal(state.forward, originalForward)
  assert.equal(state.mutations.length, mutations)
  assert.equal(state.stops[0], state.starts[0])
})

for (const event of ['remove', 'trackerLost']) {
  test('retired native warmup permits JPEG capture without touching its old forward after ' + event, async t => {
    const { h, window, state } = await fixture(t, true)
    const mutations = state.mutations.length
    const originalForward = state.forward
    if (event === 'trackerLost') h.loseTracker()
    else { h.trackerEvent('remove', key); h.trackerEvent('add', key) }

    const id = await h.create(key, window)
    await h.startSession(id, 0.5, 1, window)
    const commandsBeforeRetry = state.commands.length
    assert.equal(await h.invoke('retryCaptureVideo', [id, 1, 1], window), false)
    assert.equal(state.commands.length, commandsBeforeRetry, 'JPEG input must not wait for native cleanup probes')
    assert.equal(state.starts.length, 0)
    assert.equal(state.forward, originalForward)
    assert.equal(state.mutations.length, mutations)
    assert.ok(state.process)
    await h.stopSession(id, window)

    state.process = undefined
    state.forward = undefined
    const next = await h.create(key, window)
    await h.startSession(next, 0.5, 1, window)
    assert.equal(state.starts.length, 1)
    await h.stopSession(next, window)
  })
}
