const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const { createRequire } = require('node:module')
const { readFileSync } = require('node:fs')
const fs = require('node:fs/promises')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { Duplex, Readable } = require('node:stream')
const { test } = require('node:test')
const { runInNewContext } = require('node:vm')
const { transformSync } = require('esbuild')
const load = require('./helpers/load-automation.cjs')

const key = 'fixture-target'
const originalPort = 8710
const newPort = 9001
const jpeg = Buffer.from([0xff, 0xd8, 0x55, 0xff, 0xd9])
const limit = 32 * 1024 * 1024
const snapshot = /^snapshot_display -i 0 -f (\/data\/local\/tmp\/scrcpy-plus-[a-f0-9-]+\.jpeg)$/

function fixtureContext(controller = new AbortController(), deviceKey = key) {
  return {
    clientId: 'test', deadline: Date.now() + 30_000, signal: controller.signal, deviceKey,
  }
}

async function fixture(options = {}) {
  const calls = [], staged = [], removed = [], reads = [], warnings = []
  let port = originalPort
  let owner = '121'
  const tracker = Object.assign(new EventEmitter(), { end() {} })
  const replacement = () => changeServer(originalPort)
  const remove = (device = key) => tracker.emit('remove', device)
  const handlers = new Map()
  const protocol = load('src/common/automation/protocol.ts')
  const scoped = (value = fixtureContext()) => ({
    ...value,
    shell: (command) => shell(port, value.deviceKey, command),
    host: (args) => receive(port, value.deviceKey, args, value),
  })
  async function shell(at, device, command, transport = {}) {
    if (command.startsWith('rm -f ')) {
      calls.push({ phase: 'cleanup', port: at, device, command, signal: transport.signal, timeoutMs: transport.timeoutMs })
      if (options.cleanupError) throw new Error('cleanup failed')
      return options.cleanupOutput || ''
    }
    assert.match(command, snapshot)
    if (options.beforeDispatch) await options.beforeDispatch(transport)
    transport.onDispatch?.()
    calls.push({ phase: 'capture', port: at, device, command, signal: transport.signal })
    if (options.afterDispatch) await options.afterDispatch(changeServer, transport, { replacement, remove })
    return options.captureOutput || ''
  }
  async function receive(at, device, args, request) {
    calls.push({ phase: 'receive', port: at, device, args, request })
    if (options.receive) return options.receive(request, { replacement, remove })
    return 'file transfer finish'
  }
  const base = load('src/main/lib/hdc/base.ts', {
    'share/main/lib/util': { handleEvent() {} },
    'share/common/log': () => ({ debug() {} }),
  })
  function createClient(endpoint) {
    return {
      options: endpoint,
      async listTargets() { return [] },
      async trackTargets() { return tracker },
      getTarget(device) {
        return { recvFile: (remote, dest) => receive(endpoint.port, device, ['file', 'recv', remote, dest]) }
      },
    }
  }
  const imports = {
    'node:process': { env: {} },
    '@scrcpy-plus/hdc-client': { createClient },
    electron: { app: { on() {} } },
    'share/main/lib/util': {
      handleEvent: (name, handler) => handlers.set(name, handler),
      resolveResources: () => 'fixture-hdc',
    },
    'share/common/log': () => ({ info() {}, warn: (...args) => warnings.push(args), error() {} }),
    'share/main/lib/window': {},
    '../../common/automation/protocol': protocol,
    './store': { getSettingsStore: () => ({ get: () => '' }) },
    './hdc/base': base,
    './hdc/serverPort': { detectServerPort: async report => { report(owner); return port } },
    './hdc/hilog': { init() {}, invalidateHilog() {} },
    './hdc/finiteShell': {
      runFiniteShell: (device, command, endpoint) => shell(endpoint.port, device, command, endpoint),
    },
    './hdc/hostCommand': {
      runHostCommand(endpoint, device, args, request) {
        assert.equal(endpoint.host, '127.0.0.1')
        assert.equal(endpoint.bin, 'fixture-hdc')
        return receive(endpoint.port, device, args, request)
      },
    },
    'fs-extra': {
      async mkdtemp(prefix) {
        assert.ok(prefix.endsWith('scrcpy-plus-snapshot-'))
        const directory = join(prefix, String(staged.length))
        staged.push(directory)
        if (options.afterStaging) await options.afterStaging()
        return directory
      },
      async stat() { return { size: options.size ?? jpeg.length } },
      async readFile() { reads.push({}); return options.bytes || jpeg },
      createReadStream(path, config) {
        reads.push({ path, ...config })
        return Readable.from([options.bytes || jpeg])
      },
      async remove(directory) {
        removed.push(directory)
        if (options.localCleanupError) throw new Error('local cleanup failed')
      },
    },
  }
  const file = join(__dirname, '../src/main/lib/hdc.ts')
  const { code } = transformSync(readFileSync(file, 'utf8'), { loader: 'ts', format: 'cjs' })
  const module = { exports: {} }
  const requireSource = createRequire(file)
  runInNewContext(code, {
    module, exports: module.exports, Buffer, crypto, AbortSignal, AbortController, setTimeout() {},
    require(id) {
      if (Object.hasOwn(imports, id)) return imports[id]
      if (id.startsWith('./hdc/')) return { init() {} }
      return requireSource(id)
    },
  }, { filename: file })
  const hdc = module.exports
  await hdc.init()

  async function changeServer(selectedPort = newPort) {
    port = selectedPort
    owner = String(Number(owner) + 1)
    await hdc.getHarmonyTargets()
    assert.equal(hdc.automationHostEndpoint().port, selectedPort)
  }

  return {
    calls, staged, removed, reads, warnings, scoped, protocol, capture: hdc.captureDeviceJpeg,
    screencap: handlers.get('screencap'),
    generation: () => base.bindHdcRoute(key).generation,
    automation: load('src/main/automation/adapters/harmonyTools.ts', {
      '../../../common/automation/protocol': protocol,
    }).createDeviceToolHandlers({
      discover: async () => ({ targets: [{ key, platform: 'harmony', state: 'ready' }], errors: [] }),
      bindRoute: target => base.bindHdcRoute(target.key),
      snapshot: hdc.captureDeviceJpeg,
    })['screen.snapshot'],
  }
}

test('scroll capture rejects a stale generation and a switch during download', async () => {
  const f = await fixture({ afterDispatch: changeServer => changeServer() })
  const generation = f.generation()
  await assert.rejects(f.screencap(key, generation + 1), /lifetime changed/)
  assert.equal(f.calls.length, 0)
  await assert.rejects(f.screencap(key, generation), /changed/)
  assert.deepEqual(f.removed, f.staged)
})

for (const desktop of [true, false]) {
  test('pins capture, download and cleanup to one endpoint for ' + (desktop ? 'desktop' : 'automation'), async () => {
    const f = await fixture({ afterDispatch: changeServer => changeServer() })
    const result = desktop ? await f.screencap(key) : await f.capture(key, f.scoped())
    assert.deepEqual(result, desktop ? jpeg.toString('base64') : jpeg)
    assert.deepEqual(f.calls.map(({ phase, port, device }) => [phase, port, device]), [
      ['capture', originalPort, key], ['receive', originalPort, key], ['cleanup', originalPort, key],
    ])
    const remote = f.calls[0].command.match(snapshot)[1]
    assert.deepEqual(Array.from(f.calls[1].args), ['file', 'recv', remote, join(f.staged[0], 'capture.jpeg')])
    assert.equal(f.calls[2].command, 'rm -f ' + remote)
    assert.deepEqual(f.removed, f.staged)
  })
}

test('an observed replacement on the same HDC address blocks download and remote cleanup', async () => {
  const f = await fixture({ afterDispatch: async (_changeServer, transport, { replacement }) => {
    await replacement()
    assert.match(transport.signal.reason.message, /HDC endpoint changed/)
  } })
  await assert.rejects(f.screencap(key), /HDC endpoint changed/)
  assert.deepEqual(f.calls.map(({ phase }) => phase), ['capture'])
  assert.deepEqual(f.removed, f.staged)
  assert.match(f.warnings.at(-1)[0], /remote staging retained/)
})

test('removing the snapshot target during transfer cancels its transport and withholds the image and cleanup', async () => {
  const f = await fixture({ receive(request, { remove }) {
    remove('other-target')
    assert.equal(request.signal.aborted, false)
    remove()
    assert.match(request.signal.reason.message, /HDC device lifetime changed/)
    return 'file transfer finish'
  } })
  await assert.rejects(f.capture(key, f.scoped()), /HDC device lifetime changed/)
  assert.deepEqual(f.calls.map(({ phase }) => phase), ['capture', 'receive'])
  assert.deepEqual(f.reads, [])
  assert.deepEqual(f.removed, f.staged)
})

test('concurrent desktop and automation calls own distinct staging and cleanup', async () => {
  const f = await fixture()
  assert.deepEqual(await Promise.all([f.screencap(key), f.capture(key, f.scoped())]), [jpeg.toString('base64'), jpeg])
  const paths = f.calls.filter(call => call.phase === 'capture').map(call => call.command.match(snapshot)[1])
  assert.equal(new Set(paths).size, 2)
  assert.deepEqual(f.calls.filter(call => call.phase === 'cleanup').map(call => call.command).sort(),
    paths.map(remote => 'rm -f ' + remote).sort())
  assert.equal(new Set(f.staged).size, 2)
  assert.deepEqual([...f.removed].sort(), [...f.staged].sort())
})

test('mismatched, cancelled and expired requests do not stage or send work', async () => {
  const f = await fixture()
  const controller = new AbortController()
  controller.abort()
  await assert.rejects(f.capture(key, f.scoped(fixtureContext(undefined, 'other'))), /context mismatch/i)
  await assert.rejects(f.capture(key, f.scoped(fixtureContext(controller))), { code: 'CANCELLED' })
  await assert.rejects(f.capture(key, f.scoped({ ...fixtureContext(), deadline: 0 })), { code: 'TIMEOUT' })
  assert.deepEqual(f.staged, [])
  assert.deepEqual(f.calls, [])
})

test('cancellation during staging removes local storage without sending any remote command', async () => {
  const controller = new AbortController()
  const f = await fixture({ afterStaging: () => controller.abort() })
  await assert.rejects(f.automation({ device: key }, fixtureContext(controller)), {
    code: 'CANCELLED', outcome: 'not-started',
  })
  assert.deepEqual(f.calls, [])
  assert.equal(f.removed.length, 1)
  assert.deepEqual(f.removed, f.staged)
})

test('failure before the capture command is dispatched does not attempt remote cleanup', async () => {
  const error = Object.assign(new Error('readiness timed out'), { code: 'HDC_COMMAND_TIMEOUT' })
  const f = await fixture({ beforeDispatch() { throw error } })
  await assert.rejects(f.automation({ device: key }, fixtureContext()), { code: 'TIMEOUT' })
  assert.deepEqual(f.calls, [])
  assert.deepEqual(f.removed, f.staged)
})

test('cancellation after dispatch skips download and cleans once with an independent deadline', async () => {
  const controller = new AbortController()
  const f = await fixture({
    async afterDispatch(changeServer) {
      await changeServer()
      controller.abort()
      throw new Error('transport interrupted')
    },
    cleanupError: true,
  })
  await assert.rejects(f.automation({ device: key }, fixtureContext(controller)), {
    code: 'CANCELLED', outcome: 'not-started',
  })
  assert.deepEqual(f.calls.map(({ phase, port }) => [phase, port]), [
    ['capture', originalPort], ['cleanup', originalPort],
  ])
  assert.equal(f.calls[0].signal.reason, controller.signal.reason)
  assert.equal(f.calls[1].signal.aborted, false)
  assert.equal(f.calls[1].timeoutMs, 5000)
  assert.deepEqual(f.removed, f.staged)
})

test('a missing capture acknowledgement preserves the primary failure after cleanup', async () => {
  const error = new Error('capture response lost')
  const f = await fixture({ afterDispatch() { throw error }, cleanupError: true, localCleanupError: true })
  await assert.rejects(f.capture(key, f.scoped()), failure => failure === error)
  assert.deepEqual(f.calls.map(({ phase }) => phase), ['capture', 'cleanup'])
  assert.deepEqual(f.removed, f.staged)
})

test('download cancellation closes the transaction without reading the file', async () => {
  const controller = new AbortController()
  const f = await fixture({
    receive(request) {
      assert.equal(request.signal.aborted, false)
      controller.abort()
      assert.equal(request.signal.reason, controller.signal.reason)
      return 'file transfer finish'
    },
  })
  await assert.rejects(f.automation({ device: key }, fixtureContext(controller)), { code: 'CANCELLED' })
  assert.deepEqual(f.calls.map(({ phase }) => phase), ['capture', 'receive', 'cleanup'])
  assert.deepEqual(f.reads, [])
  assert.deepEqual(f.removed, f.staged)
})

test('an unconfirmed wrapper stop remains unknown and retains both snapshot staging paths', async () => {
  const controller = new AbortController()
  const f = await fixture({
    receive() {
      controller.abort()
      throw new f.protocol.UnconfirmedProcessCleanup('HDC wrapper cleanup was not confirmed')
    },
  })
  await assert.rejects(f.automation({ device: key }, fixtureContext(controller)), {
    code: 'OUTCOME_UNKNOWN', outcome: 'unknown', retryable: false,
  })
  assert.deepEqual(f.calls.map(({ phase }) => phase), ['capture', 'receive'])
  assert.deepEqual(f.reads, [])
  assert.equal(f.staged.length, 1)
  assert.deepEqual(f.removed, [])
  assert.match(f.warnings[0][0], /staging retained/)
})

test('HTTP deadline agrees with a later unconfirmed snapshot result and retained staging', { timeout: 5000 }, async t => {
  const releaseCleanup = Promise.withResolvers()
  const dispatched = Promise.withResolvers()
  const f = await fixture({
    async receive(request) {
      request.reportSnapshotTransfer(true)
      await new Promise(resolve => request.signal.addEventListener('abort', resolve, { once: true }))
      await releaseCleanup.promise
      throw new f.protocol.UnconfirmedProcessCleanup('HDC wrapper cleanup was not confirmed')
    },
  })
  const { createAutomationService } = load('src/main/automation/service.ts', {
    '../../common/automation/protocol': f.protocol,
  })
  const service = createAutomationService({ instanceId: 'snapshot-fixture', version: 'test' })
  service.register('screen.snapshot', f.automation)
  const profilePath = await fs.mkdtemp(join(tmpdir(), 'plus-snapshot-http-'))
  t.after(() => fs.rm(profilePath, { recursive: true, force: true }))
  const { startAutomationServer } = load('src/main/automation/server.ts')
  const server = await startAutomationServer({
    profilePath,
    async dispatch(request, context) {
      const result = await service.dispatch(request, context)
      dispatched.resolve(result)
      return result
    },
  })
  t.after(() => server.close())
  const discovery = JSON.parse(await fs.readFile(join(profilePath, 'automation', 'discovery.json'), 'utf8'))
  let wire
  try {
    const response = await fetch(server.endpoint + '/v1/call', {
      method: 'POST',
      headers: {
        'content-type': 'application/json', authorization: `Bearer ${discovery.token}`,
        'x-scrcpy-instance': discovery.instanceId,
      },
      body: JSON.stringify({
        apiVersion: 1, requestId: 'snapshot', clientId: 'fixture', operation: 'screen.snapshot',
        params: { device: key }, timeoutMs: 100,
      }),
    })
    wire = await response.json()
  } finally {
    releaseCleanup.resolve()
  }
  const result = await dispatched.promise
  for (const reply of [wire, result]) {
    assert.equal(reply.ok, false)
    const { code, outcome, retryable } = reply.error
    assert.deepEqual({ code, outcome, retryable }, { code: 'OUTCOME_UNKNOWN', outcome: 'unknown', retryable: false })
  }
  assert.deepEqual(f.calls.map(({ phase }) => phase), ['capture', 'receive'])
  assert.equal(f.staged.length, 1)
  assert.deepEqual(f.removed, [])
  assert.deepEqual(f.reads, [])
})

test('cleanup failures preserve a valid JPEG and the snapshot artifact', async () => {
  const f = await fixture({ cleanupOutput: '[Fail] cleanup denied', localCleanupError: true })
  const result = await f.automation({ device: key }, fixtureContext())
  assert.equal(result.artifact.mimeType, 'image/jpeg')
  assert.deepEqual(result.bytes, jpeg)
  assert.equal(f.warnings.length, 2)
  assert.deepEqual(f.calls.map(({ phase }) => phase), ['capture', 'receive', 'cleanup'])
})

test('oversized and invalid JPEGs fail and still discard staging', async () => {
  const large = await fixture({ size: limit + 1 })
  await assert.rejects(large.screencap(key), /32 MiB/)
  assert.deepEqual(large.reads, [])
  assert.deepEqual(large.removed, large.staged)

  const invalid = await fixture({ bytes: Buffer.of(255, 216, 1) })
  await assert.rejects(invalid.screencap(key), /incomplete JPEG/)
  assert.equal(invalid.reads[0].end, limit)
  assert.deepEqual(invalid.removed, invalid.staged)

  const grew = await fixture({ bytes: Buffer.alloc(limit + 1) })
  await assert.rejects(grew.screencap(key), /32 MiB/)
  assert.deepEqual(grew.removed, grew.staged)
})

test('a device failure response skips download and still discards staging', async () => {
  const f = await fixture({ captureOutput: '[Fail] screenshot error' })
  await assert.rejects(f.screencap(key), /capture failed/i)
  assert.deepEqual(f.calls.map(({ phase }) => phase), ['capture', 'cleanup'])
  assert.deepEqual(f.removed, f.staged)
})

test('the real finite-shell dispatch hook excludes readiness and handles cancellation before send', async () => {
  const command = 'snapshot_display -i 0 -f /data/local/tmp/scrcpy-plus-test.jpeg'
  function frame(bytes) {
    const prefix = Buffer.alloc(4)
    prefix.writeUInt32BE(bytes.length)
    return Buffer.concat([prefix, bytes])
  }
  const greeting = Buffer.alloc(16)
  greeting.write('OHOS HDC')
  for (const cancelBeforeSend of [false, true]) {
    const controller = new AbortController()
    const seen = []
    let exchanges = 0
    class Socket extends Duplex {
      connect() {
        const exchange = ++exchanges
        queueMicrotask(() => {
          if (cancelBeforeSend && exchange === 2) {
            controller.abort()
            return
          }
          this.emit('connect')
          this.push(frame(greeting))
        })
        return this
      }

      setNoDelay() {}
      _read() {}

      _write(bytes, _encoding, done) {
        const message = bytes.subarray(4).toString()
        done()
        if (!message.startsWith('shell ')) return
        seen.push(message)
        this.push(frame(Buffer.from('ok')))
        this.push(null)
      }
    }
    const { runFiniteShell } = load('src/main/lib/hdc/finiteShell.ts', {
      'node:net': { Socket, isIP: require('node:net').isIP },
    })
    const capture = runFiniteShell(key, command, {
      host: '127.0.0.1', port: originalPort, timeoutMs: 500, signal: controller.signal,
      onDispatch: () => seen.push('dispatch'),
    })
    if (cancelBeforeSend) {
      await assert.rejects(capture, { code: 'HDC_COMMAND_ABORTED' })
      assert.deepEqual(seen, ['shell echo ready\n'])
    } else {
      assert.equal(await capture, 'ok')
      assert.deepEqual(seen, ['shell echo ready\n', 'dispatch', 'shell ' + command])
    }
  }
})
