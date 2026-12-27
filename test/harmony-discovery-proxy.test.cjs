const assert = require('node:assert/strict')
const { test } = require('node:test')
const fs = require('node:fs')
const net = require('node:net')
const path = require('node:path')
const { EventEmitter, once } = require('node:events')
const { Hdc } = require('@scrcpy-plus/hdc-client')

function frame(value) {
  const body = Buffer.from(value)
  const size = Buffer.alloc(4)
  size.writeUInt32BE(body.length)
  return Buffer.concat([size, body])
}

// Local fixture only. Nothing is sent to a system HDC service.
async function fixture(t, options) {
  const commands = []
  const parameters = {
    'const.product.name': 'Phone', 'const.product.model': 'Model',
    'const.product.software.version': 'OS 5.0', 'const.ohos.apiversion': '15',
  }
  const server = net.createServer(socket => {
    socket.on('error', () => {})
    socket.write(frame('OHOS HDC'.padEnd(16, '\0')))
    let greeting = true
    let buffer = Buffer.alloc(0)
    socket.on('data', chunk => {
      buffer = Buffer.concat([buffer, chunk])
      while (buffer.length >= 4) {
        const size = buffer.readUInt32BE(0)
        if (buffer.length < 4 + size) return
        const body = buffer.subarray(4, 4 + size)
        buffer = buffer.subarray(4 + size)
        if (greeting) {
          greeting = false
          continue
        }
        const command = body.toString()
        commands.push(command)
        if (command === 'shell echo ready\n') socket.end(frame('ready'))
        else if (command === 'shell param get') {
          socket.end(frame(Object.entries(parameters).map(pair => pair.join(' = ')).join('\n')))
        } else if (command === 'list targets') socket.end(frame('phone\n'))
        else if (['shell SP_daemon -deviceinfo', 'shell uname -a', 'shell cat /proc/meminfo',
          'shell hidumper -s RenderService -a screen'].includes(command)) socket.end(frame('ok'))
        else socket.destroy()
      }
    })
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const savedProfile = process.env.SCRCPY_PLUS_PROFILE
  process.env.SCRCPY_PLUS_PROFILE = 'inherited-profile-must-be-ignored'
  const savedPort = process.env.OHOS_HDC_SERVER_PORT
  process.env.OHOS_HDC_SERVER_PORT = String(server.address().port)
  t.after(async () => {
    if (savedProfile === undefined) delete process.env.SCRCPY_PLUS_PROFILE
    else process.env.SCRCPY_PLUS_PROFILE = savedProfile
    if (savedPort === undefined) delete process.env.OHOS_HDC_SERVER_PORT
    else process.env.OHOS_HDC_SERVER_PORT = savedPort
    await new Promise(resolve => server.close(resolve))
  })
  const { runDiscoveryProbe } = await import('../script/lib/harmony-discovery-proxy.mjs')
  const report = {}
  let profile
  const run = (verify, duringClose = async () => {}) => runDiscoveryProbe(report, (directory, env) => {
    profile = directory
    assert.equal(env.SCRCPY_PLUS_PROFILE, directory)
    const port = Number(env.OHOS_HDC_SERVER_PORT)
    assert.notEqual(port, server.address().port)
    const settings = JSON.parse(fs.readFileSync(path.join(directory, 'data/settings.json')))
    assert.equal(settings.killHdcWhenExit, false)
    assert.equal(path.dirname(settings.hdcPath), directory)
    assert.equal(fs.statSync(settings.hdcPath).size, 0)
    const client = Hdc.createClient({ host: '127.0.0.1', port, bin: settings.hdcPath })
    const child = Object.assign(new EventEmitter(), { exitCode: null, signalCode: null })
    return {
      client,
      process() {
        if (child.exitCode !== null) throw new TypeError('Application handle disposed after close')
        return child
      },
      async close() {
        try { await duringClose(client) }
        finally {
          child.exitCode = 0
          child.emit('exit')
        }
      },
    }
  }, verify, 5000, options)
  return { run, report, commands, parameters, removed: () => !fs.existsSync(profile) }
}

test('discovery and independent metadata checks use the same isolated read-only server', async t => {
  const f = await fixture(t)
  await f.run(async ({ client }, proxy) => {
    assert.deepEqual(await client.listTargets(), ['phone'])
    assert.deepEqual(await proxy.parameters('phone'), { name: 'Phone', model: 'Model', software: 'OS 5.0', api: '15' })
    proxy.inject('enumeration')
    await assert.rejects(client.listTargets())
    proxy.inject('parameters')
    await assert.rejects(proxy.parameters('phone'), /Missing target parameter/)
    proxy.inject()
    assert.deepEqual(await client.listTargets(), ['phone'])
  })
  assert.equal(f.report.syntheticFault, true)
  assert.equal(f.report.blockedCommandCount, 0)
  assert.deepEqual(f.commands, ['list targets', 'shell echo ready\n', 'shell param get', 'shell echo ready\n', 'list targets'])
  assert.ok(f.removed())
})

test('missing or blank model is optional while the other independent parameter checks remain required', async t => {
  const f = await fixture(t)
  await f.run(async (_, proxy) => {
    delete f.parameters['const.product.model']
    assert.deepEqual(await proxy.parameters('phone'), { name: 'Phone', model: undefined, software: 'OS 5.0', api: '15' })
    for (const [key, value] of Object.entries(f.parameters)) {
      delete f.parameters[key]
      await assert.rejects(proxy.parameters('phone'), error => error.message.includes('Missing target parameter ' + key))
      f.parameters[key] = value
    }
    f.parameters['const.product.model'] = '  '
    assert.equal((await proxy.parameters('phone')).model, undefined)
  })
  assert.ok(f.removed())
})

test('a non-allowlisted command during shutdown never reaches the server and fails the probe', async t => {
  const f = await fixture(t)
  await assert.rejects(f.run(async () => {}, async client => {
    const channel = await client.connection('phone')
    const closed = once(channel.socket, 'close')
    await channel.send(Buffer.from('shell param set fixture 1'))
    await closed
  }), assert.AssertionError)
  assert.equal(f.report.blockedCommandCount, 1)
  assert.deepEqual(f.commands, [])
  assert.ok(f.removed())
})

test('overview routing isolates parameter faults from simultaneous discovery on the same endpoint', async t => {
  const f = await fixture(t, { overview: true })
  await f.run(async ({ client }, proxy) => {
    assert.ok(Number.isSafeInteger(proxy.overviewPort))
    const detail = Hdc.createClient({ host: '127.0.0.1', port: proxy.overviewPort, bin: client.options.bin })
    const fault = { command: 'shell param get', mode: 'error', hits: 0, closed: 0 }
    proxy.inject(fault)
    const [discovery, failure] = await Promise.all([client, detail].map(async client => {
      const channel = await client.getTarget('phone').shell('param get')
      return (await channel.readAll()).toString()
    }))
    assert.match(discovery, /const.product.name/)
    assert.match(failure, /^\[Fail\]/)
    assert.equal(fault.hits, 1)
    assert.deepEqual(proxy.overviewRequests, [fault.command])
    proxy.inject()
    assert.equal((await detail.getTarget('phone').getParameters())['const.product.name'], 'Phone')
    assert.equal(fault.closed, 1)
  })
  assert.equal(f.report.commands['shell param get'], 3)
  assert.equal(f.commands.filter(c => c === 'shell param get').length, 2)
  assert.ok(f.removed())
})

test('overview stalls close on cancellation, and unapproved requests fail without forwarding', async t => {
  const f = await fixture(t, { overview: true })
  await assert.rejects(f.run(async ({ client }, proxy) => {
    assert.ok(Number.isSafeInteger(proxy.overviewPort))
    const detail = Hdc.createClient({ host: '127.0.0.1', port: proxy.overviewPort, bin: client.options.bin })
    const fault = { command: 'shell uname -a', mode: 'stall', hits: 0, closed: 0 }
    proxy.inject(fault)
    const channel = await detail.getTarget('phone').shell('uname -a')
    const until = Date.now() + 1500
    while (!fault.hits && Date.now() < until) await new Promise(resolve => setTimeout(resolve, 10))
    assert.equal(fault.hits, 1)
    assert.equal(fault.closed, 0)
    channel.socket.destroy()
    const denied = await detail.connection('phone')
    const closed = once(denied.socket, 'close')
    await denied.send(Buffer.from('shell uname -a\nparam set private 1'))
    await closed
    assert.equal(fault.closed, 1)
  }), assert.AssertionError)
  assert.equal(f.report.blockedCommandCount, 1)
  assert.deepEqual(f.commands, ['shell echo ready\n'])
  assert.ok(!JSON.stringify(f.report).includes('private'))
  assert.ok(f.removed())
})

test('each of the five overview stages can fail once and then reach the same fixture on retry', async t => {
  const f = await fixture(t, { overview: true })
  const { overviewCommands } = await import('../script/lib/harmony-discovery-proxy.mjs')
  assert.equal(overviewCommands.length, 5)
  await f.run(async ({ client }, proxy) => {
    const detail = Hdc.createClient({ host: '127.0.0.1', port: proxy.overviewPort, bin: client.options.bin })
    for (const command of overviewCommands) {
      const read = async () => {
        const channel = await detail.getTarget('phone').shell(command.slice(6))
        return (await channel.readAll()).toString()
      }
      const fault = { command, mode: 'error', hits: 0, closed: 0 }
      proxy.inject(fault)
      assert.match(await read(), /^\[Fail\]/)
      proxy.inject()
      assert.match(await read(), /const.product.name|^ok$/)
      assert.equal(fault.hits, 1)
      assert.equal(fault.closed, 1)
    }
    assert.deepEqual(proxy.overviewRequests, overviewCommands.flatMap(command => [command, command]))
  })
  assert.deepEqual(f.commands.filter(command => command !== 'shell echo ready\n'), overviewCommands)
  assert.ok(f.removed())
})
