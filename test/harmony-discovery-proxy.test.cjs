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
async function fixture(t) {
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
        else socket.destroy()
      }
    })
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const savedPort = process.env.OHOS_HDC_SERVER_PORT
  process.env.OHOS_HDC_SERVER_PORT = String(server.address().port)
  t.after(async () => {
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
  }, verify, 5000)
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
