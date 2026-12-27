// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const root = require('@scrcpy-plus/hdc-client')
const { Client, Hdc } = root
const { getLastPid } = require('@scrcpy-plus/hdc-client/dist/hdc/util')

test('root and deep entries agree and the two client constructors retain their defaults', t => {
  assert.equal(root.default, Hdc)
  for (const [name, deep] of [['Hdc', 'Hdc'], ['Client', 'hdc/Client'], ['UiDriver', 'hdc/UiDriver']]) {
    assert.equal(root[name], require('@scrcpy-plus/hdc-client/dist/' + deep).default)
  }
  const prev = process.env.OHOS_HDC_SERVER_PORT
  t.after(() => {
    if (prev === undefined) delete process.env.OHOS_HDC_SERVER_PORT
    else process.env.OHOS_HDC_SERVER_PORT = prev
  })
  delete process.env.OHOS_HDC_SERVER_PORT
  assert.deepEqual(new Client().options, { host: '127.0.0.1', port: 5037, bin: 'hdc' })
  assert.equal(new Client({ port: undefined }).options.port, 8710)
  assert.equal(Hdc.createClient().options.port, 8710)
  process.env.OHOS_HDC_SERVER_PORT = '2111suffix'
  assert.deepEqual(Hdc.createClient({ bin: 'my-hdc', host: 'localhost', port: 0 }).options,
    { bin: 'my-hdc', host: 'localhost', port: 2111 })
  assert.equal(Hdc.createClient({ port: 2444 }).options.port, 2444)
  process.env.OHOS_HDC_SERVER_PORT = 'invalid'
  assert.equal(Hdc.createClient().options.port, 8710)
  assert.equal(Hdc.createClient({ port: 0 }).options.port, 0)
})

test('target selection validates synchronously and keeps each opaque key on a fresh target', () => {
  const client = Hdc.createClient()
  for (const key of ['', ' \t\f\v\r\n']) assert.throws(() => client.getTarget(key), /connectKey is required/)
  for (const key of ['device:5555', '\u00a0', ' a ']) {
    const target = client.getTarget(key)
    assert.equal(target.client, client)
    assert.equal(target.connectKey, key)
    assert.notEqual(target, client.getTarget(key))
  }
})

test('concurrent host queries get separate channels without a target key', async () => {
  const client = new Client()
  const writes = []
  const signals = []
  let count = 0
  client.connection = async (key, signal) => {
    assert.equal(key, undefined)
    if (signal) signals.push(signal)
    const id = ++count
    return {
      async send(bytes) { writes.push([id, bytes.toString()]) },
      async readValue() { return Buffer.from(id === 1 ? 'Empty' : '[Empty]') },
    }
  }
  const values = await Promise.all([client.listTargets(), client.listForwards(), client.listReverses()])
  assert.deepEqual(values, [[], [], []])
  assert.deepEqual(writes, [[1, 'list targets'], [2, 'fport ls'], [3, 'fport ls']])
  assert.equal(signals.length, 1)
  assert.ok(signals[0] instanceof AbortSignal)
})

test('server shutdown reads the native PID file at call time and tolerates an exited process', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'hdcClient-pid-'))
  t.after(() => fs.rm(dir, { recursive: true, force: true }))
  const tempLocation = t.mock.method(os, 'tmpdir', () => dir)
  const signal = t.mock.method(process, 'kill', () => { throw new Error('already exited') })
  const client = Hdc.createClient()
  const file = path.join(dir, '.HDCServer.pid')
  assert.equal(await getLastPid(), 0)
  await client.kill()
  await fs.writeFile(file, 'unavailable')
  assert.ok(Number.isNaN(await getLastPid()))
  await client.kill()
  assert.equal(signal.mock.callCount(), 0)
  await fs.writeFile(file, ' 19876\n')
  assert.equal(await getLastPid(), 19876)
  await client.kill()
  assert.deepEqual(signal.mock.calls.map(c => c.arguments), [[19876, 'SIGKILL']])
  for (const invalid of ['0', '-2', '1.5', '2147483648']) {
    await fs.writeFile(file, invalid)
    await client.kill()
  }
  assert.equal(signal.mock.callCount(), 1)
  tempLocation.mock.mockImplementation(() => file)
  assert.equal(await getLastPid(), 0)
  await client.kill()
  assert.equal(signal.mock.callCount(), 1)
})
