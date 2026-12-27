const assert = require('node:assert/strict')
const { test } = require('node:test')
const { once } = require('node:events')
const { createServer } = require('node:net')
const { Client } = require('@scrcpy-plus/hdc-client')
const { frame, load, outcome, KEY, READY } = require('./helpers/overview-fixture.cjs')

const bundle = 'com.example.fixture'
const clearLog = 'shell hilog -r'
const followLog = 'shell hilog -v wrap -v epoch'

async function fixture(t, pause) {
  const reached = Promise.withResolvers()
  const resume = Promise.withResolvers()
  const commands = []
  const connections = []
  const live = new Set()
  const greeting = Buffer.alloc(16)
  greeting.write('OHOS HDC')
  const hello = frame(greeting)
  const server = createServer(socket => {
    live.add(socket)
    socket.on('error', () => {})
    const closed = new Promise(resolve => socket.once('close', () => {
      live.delete(socket)
      resolve()
    }))
    const index = connections.push({ closed })
    if (index === 2 && pause === 'stream-handshake') {
      reached.resolve()
      void resume.promise.then(() => socket.write(hello))
    } else {
      socket.write(hello)
    }

    let data = Buffer.alloc(0)
    let handshaken = false
    socket.on('data', chunk => {
      data = Buffer.concat([data, chunk])
      while (data.length >= 4 && data.length >= data.readUInt32BE(0) + 4) {
        const end = data.readUInt32BE(0) + 4
        const text = data.subarray(4, end).toString()
        data = data.subarray(end)
        if (!handshaken) {
          handshaken = true
          assert.equal(text.slice(12).replace(/\0.*$/s, ''), KEY)
          continue
        }

        commands.push(text)
        if (text === READY) {
          if (index === 1 && pause === 'readiness') {
            reached.resolve()
            void resume.promise.then(() => socket.end(frame('ready\n')))
          } else socket.end(frame('ready\n'))
        } else if (text === clearLog) {
          socket.end(frame('Logs cleared.'))
        } else if (text === followLog) {
          // A real HiLog reader keeps this socket until its session is closed.
        } else if (text.startsWith('shell bm clean ')) {
          if (index === 2 && pause === 'shell-reply') reached.resolve()
          else socket.end(frame('clean bundle successfully.\nSCRCPY_APP_EXIT:0\n'))
        } else {
          assert.fail('Unexpected HDC frame ' + text)
        }
      }
    })
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(async () => {
    resume.resolve()
    for (const socket of live) socket.destroy()
    await new Promise(resolve => server.close(resolve))
  })

  const options = { host: '127.0.0.1', port: server.address().port }
  let current = new Client(options)
  const facade = {
    get options() { return current.options },
    getTarget: key => current.getTarget(key),
  }
  const handlers = new Map()
  const owner = { signal: new AbortController().signal, send() {} }
  const imports = {
    'share/main/lib/util': { handleEvent: (name, handler) => handlers.set(name, handler) },
    'share/main/lib/window': { sendAll() {}, sendTo() {} },
    './toolDocument': {
      registerHarmonyToolHandler: (name, handler) => handlers.set(name, (...args) => handler(owner, ...args)),
    },
    'share/common/log': () => ({ debug() {}, warn() {} }),
    './onlineBundleInfo': { getOnlineBundleInfo() { throw new Error('Online lookup forbidden') } },
    './processList': load('src/main/lib/hdc/processList.ts'),
    './bundleName': load('src/main/lib/hdc/bundleName.ts'),
  }
  const hdc = 'src/main/lib/hdc/'
  const base = imports['./base'] = load(hdc + 'base.ts', imports, pause === 'shell-reply' ? {
    AbortSignal: { any: AbortSignal.any, timeout: ms => AbortSignal.timeout(Math.min(100, ms)) },
  } : undefined)
  imports['./bundleList'] = load(hdc + 'bundleList.ts', imports)
  imports['./foregroundBundle'] = load(hdc + 'foregroundBundle.ts', imports)
  await base.init(facade)
  await load(hdc + 'bundle.ts', imports).init(facade)
  const retireHilog = load(hdc + 'hilogSessions.ts', imports).registerHilogSessions(facade)

  return {
    matchesHilog: retireHilog.matches, commands, connections, handlers, reached: reached.promise, resume: resume.resolve,
    scope: () => ({ connectionGeneration: base.bindHdcRoute(KEY).generation }),
    retire(replaceService = false) {
      if (replaceService) {
        current = new Client(options)
        base.invalidateHdcRoutes()
        retireHilog()
      } else {
        base.invalidateHdcTarget(KEY)
        retireHilog(KEY)
      }
    },
  }
}

test('a silent HDC shell reply expires, closes the socket and permits a later command', { timeout: 5000 }, async t => {
  const f = await fixture(t, 'shell-reply')
  const clean = () => f.handlers.get('cleanBundleData')(KEY, bundle, f.scope())
  const timedOut = assert.rejects(clean(), error => error.name === 'TimeoutError')
  await f.reached
  await timedOut
  await f.connections[1].closed
  await clean()
  assert.equal(f.commands.filter(cmd => cmd.startsWith('shell bm clean')).length, 2)
})

for (const [operation, flag, replaceService] of [
  ['cleanBundleData', 'd', false],
  ['cleanBundleCache', 'c', true],
]) {
  test(operation + ' fences an old device while the same key becomes ready', { timeout: 5000 }, async t => {
    const f = await fixture(t, 'readiness')
    const handler = f.handlers.get(operation)
    const result = outcome(handler(KEY, bundle, f.scope()))
    await f.reached
    f.retire(replaceService)
    f.resume()
    const { error } = await result
    const command = `shell bm clean -n ${bundle} -${flag}; printf '\\nSCRCPY_APP_EXIT:%s\\n' "$?"`
    assert.deepEqual(f.commands, [READY])
    assert.match(error?.message ?? '', /HDC (device lifetime|endpoint) changed/)
    await f.connections.at(-1).closed

    await handler(KEY, bundle, f.scope())
    assert.deepEqual(f.commands, [READY, READY, command])
  })
}

for (const [pause, expected] of [
  ['readiness', [READY]],
  ['stream-handshake', [READY]],
]) {
  test('HiLog fences a retired device while awaiting ' + pause, { timeout: 5000 }, async t => {
    const f = await fixture(t, pause)
    const open = f.handlers.get('openHilog')
    const result = outcome(open(KEY))
    await f.reached
    f.retire()
    const { error } = await result
    await f.connections.at(-1).closed
    f.resume()
    assert.deepEqual(f.commands, expected)
    assert.match(error?.message ?? '', /HDC (HiLog connection|device lifetime) changed/)

    const id = await open(KEY)
    const generation = f.scope().connectionGeneration
    assert.equal(f.matchesHilog(id, KEY, generation), true)
    assert.equal(f.matchesHilog(id, KEY, generation + 1), false)
    assert.equal(f.matchesHilog(id, 'other', generation), false)
    await f.handlers.get('closeHilog')(id)
    assert.equal(f.matchesHilog(id, KEY, generation), false)
    await f.connections.at(-1).closed
    assert.deepEqual(f.commands, [...expected, READY, followLog])
  })
}
