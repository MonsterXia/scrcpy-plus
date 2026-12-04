const assert = require('node:assert/strict')
const { once } = require('node:events')
const { mkdtemp, rm } = require('node:fs/promises')
const http2 = require('node:http2')
const os = require('node:os')
const path = require('node:path')
const { test } = require('node:test')
const { promisify } = require('node:util')
const load = require('./helpers/load-automation.cjs')
const { screencastMain } = require('./helpers/screencast-main.cjs')

const key = 'synthetic-target'
const originalBoot = '99c92112-d1e2-47d0-9a02-7284ca6c0001'
const changedBoot = '99c92112-d1e2-47d0-9a02-7284ca6c0002'
const processHeader = 'UID PID PPID C STIME TTY TIME CMD'
const socketHeader = 'Num RefCount Protocol Flags Type St Inode Path'
const remote = 'localabstract:scrcpy_grpc_socket'

async function fixture(t) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'uitest-native-retirement-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const state = { boot: originalBoot, started: '812', pid: '731', starts: [], stops: [], commands: [], mutations: [] }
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
    if (command === 'cat /proc/sys/kernel/random/boot_id') return respond(state.boot)
    if (command.startsWith('cat /proc/net/unix')) {
      const sockets = state.process || state.foreignSocket ? '\n00: 02 00 00010000 0001 01 123 @scrcpy_grpc_socket' : ''
      const marker = command.includes('&& echo ') ? '\n' + command.split('&& echo ')[1] : ''
      return respond(socketHeader + sockets + marker)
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
    if (command.includes('kill -9 ')) {
      state.process = undefined
      if (command.includes('echo stopped')) return respond('stopped')
    }
    return respond('')
  }
  const { NativeVideo } = load('src/main/lib/hdc/nativeVideo.ts', {
    'node:child_process': { execFile },
    'licia/getPort': async () => port,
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
  h.show()
  const window = h.current()
  await h.start()
  assert.equal(state.starts.length, 1)
  return { h, window, state }
}

for (const event of ['remove', 'trackerLost']) {
  test(`native ${event} closes the original stream and permits same-key capture after inventory confirms cleanup`, async t => {
    const { h, window, state } = await fixture(t)
    const mutations = state.mutations.length
    state.resourcesDisappear = true
    state.keepForward = event === 'trackerLost'
    const previousForward = state.forward.split(' ')[1]
    if (event === 'trackerLost') h.loseTracker()
    else { h.trackerEvent('remove', key); h.trackerEvent('add', key) }
    assert.deepEqual(await h.invoke('getDisplaySize', [key]), { width: 100, height: 200 })
    await h.closeCapture(window)
    assert.equal(state.stops.length, 1)
    assert.equal(state.stops[0], state.starts[0])
    assert.deepEqual(state.mutations.slice(mutations), state.keepForward ? [['fport', 'rm', previousForward, remote]] : [])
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
  await assert.rejects(h.closeCapture(window), /Native socket is still occupied/)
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

test('a route change during retired inventory blocks the forward write until a fresh guarded retry', async t => {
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
  await h.closeCapture(window)
  assert.deepEqual(state.mutations.slice(mutations).map(args => args.slice(0, 2)), [['fport', 'rm']])
})

test('a new boot discovered after the exact forward lookup cannot receive the removal', async t => {
  const { h, window, state } = await fixture(t)
  const mutations = state.mutations.length
  state.resourcesDisappear = true
  state.keepForward = true
  let listings = 0
  state.onCommand = (args) => {
    if (args[1] === 'ls' && ++listings === 2) state.boot = changedBoot
  }
  h.loseTracker()
  await assert.rejects(h.closeCapture(window), /Native cleanup authority changed/)
  assert.equal(state.mutations.length, mutations)
  assert.ok(state.forward)
})
