// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { spawn } = require('node:child_process')
const { setTimeout: delay } = require('node:timers/promises')
const load = require('./helpers/load-automation.cjs')
const { VirtualCamera } = load('src/main/automation/virtualCamera.ts')
const { cameraPath, connectCamera } = load('src/main/lib/cameraProcess.ts')
const start = { command: 'start', key: 'source', id: 'mirror' }
const pixels = Buffer.alloc(640 * 360 * 4, 26)

test('macOS uses only the companion in Applications and requires the signingID API', () => {
  const expected = '/Applications/Scrcpy Plus Camera.app/Contents/MacOS/CameraHost'
  assert.equal(cameraPath('darwin', 'arm64', '22.0.0'), expected)
  assert.equal(cameraPath('darwin', 'x64', '25.1.0'), expected)
  assert.equal(cameraPath('darwin', 'arm64', '21.6.0'), undefined)
  assert.equal(cameraPath('darwin', 'arm64', 'bad'), undefined)
  assert.equal(cameraPath('darwin', 'ia32', '22.1.1'), undefined)
  assert.equal(cameraPath('linux', 'arm64', '22.0.0'), undefined)
})

function fixture(t) {
  const log = []
  const output = { async write(frame) { log.push(frame[0]) }, async close() { log.push('closed') } }
  const source = {
    current: () => true, read: async () => pixels,
    indicate: value => log.push(value),
  }
  const options = {
    pin: ({ key, id }) => key === start.key && id === start.id ? source : undefined,
    availability: () => 'idle', publish: status => log.push(status.state),
    open: async () => output,
  }
  const camera = new VirtualCamera(options)
  t.after(() => camera.stop())
  return { source, options, camera, log, output }
}

test('no default or fallback source, no frame without native readiness and no persisted consent', async t => {
  const { options, camera, log } = fixture(t)
  await assert.rejects(camera.handle({ command: 'start' }))
  for (const id of ['other', 'expired']) assert.equal((await camera.handle({ ...start, id })).state, 'disconnected')
  options.availability = () => 'missing'
  assert.equal((await camera.handle(start)).state, 'missing')
  options.availability = () => 'idle'
  for (const reason of ['denied', 'busy', 'unsupported', 'missing', 'failed']) {
    options.open = async () => { throw Error(reason) }
    assert.equal((await camera.handle(start)).state, reason)
  }
  assert.ok(!log.includes(true) && !log.includes(26))
  assert.deepEqual(await camera.handle({ command: 'status' }), { state: 'idle' })
})

test('stop during startup closes even a late helper once without sharing or replacing the source', async t => {
  const { options, camera, log, output } = fixture(t)
  const gate = Promise.withResolvers()
  options.open = () => gate.promise
  const pending = camera.handle(start)
  const first = camera.stop(), second = camera.stop()
  assert.equal((await camera.handle({ ...start, key: 'other' })).state, 'stopping')
  gate.resolve(output)
  await Promise.all([first, second, pending])
  assert.deepEqual(log, ['starting', 'stopping', 'closed', false, 'idle'])
})

test('same IDs after a disconnect cannot revive an in-flight camera frame', async t => {
  const { source, camera, log } = fixture(t)
  const read = Promise.withResolvers()
  source.read = async () => { read.resolve(); await delay(2); return pixels }
  const pending = camera.handle(start)
  await read.promise
  source.current = () => false
  assert.equal((await pending).state, 'disconnected')
  source.current = () => true
  assert.deepEqual(log, ['starting', true, 'stopping', 'closed', false, 'disconnected'])
})

test('rotation blanks the source, one slow write blocks all reads and permission revocation ends it', async t => {
  const { source, camera, options, log, output } = fixture(t)
  let count = 0, revoke
  const busy = Promise.withResolvers(), finish = Promise.withResolvers()
  source.read = async () => ++count === 1 ? null : pixels
  options.open = async (_, fail) => { revoke = fail; return output }
  output.write = async frame => {
    if (!frame[0]) { assert.ok(frame.every(value => !value)); return }
    busy.resolve()
    await finish.promise
  }
  await camera.handle(start)
  await busy.promise
  await delay(100)
  assert.equal(count, 2)
  assert.equal((await camera.handle({ ...start, key: 'other' })).key, 'source')
  revoke('denied')
  await camera.stop()
  finish.resolve()
  assert.deepEqual(log, ['starting', true, 'stopping', 'closed', false, 'denied'])
})

test('cleanup failure and invalid frames are never reported as success', async t => {
  const { source, camera, output, log } = fixture(t)
  source.read = async () => new Uint8Array(5)
  assert.equal((await camera.handle(start)).state, 'failed')
  source.read = async () => pixels
  output.close = async () => { throw Error('no acknowledgement') }
  assert.equal((await camera.handle(start)).state, 'active')
  await camera.stop()
  assert.equal(log.at(-1), 'failed')
})

function helper(t, program) {
  const child = spawn(process.execPath, ['-e', program], { windowsHide: true })
  const controller = new AbortController()
  const failures = []
  t.after(() => controller.abort())
  return { controller, failures, child, connected: connectCamera(child, controller.signal, reason => failures.push(reason)) }
}

test('real child pipe checks frame length and byte fidelity, accepts only an acknowledged EOF', async t => {
  const { connected, controller, failures, child } = helper(t, `
    let size = 0
    process.stdin.on('data', data => {
      if (!data.every(b => b === 26)) process.exit(2)
      size += data.length
      if (size === 921600) process.stdout.write('A')
    })
    process.stdin.on('end', () => process.stdout.write(size === 921600 ? 'C' : 'E'))
    process.stdout.write('R')
  `)
  const out = await connected
  await assert.rejects(out.write(pixels.subarray(1)))
  const writing = out.write(pixels)
  await assert.rejects(out.write(pixels))
  await writing
  controller.abort()
  await out.close()
  assert.equal(child.exitCode, 0)
  assert.deepEqual(failures, [])
})

test('real pipe reports rejection, revocation, protocol errors and missing clear', async t => {
  for (const [code, expected] of [['D', 'denied'], ['M', 'missing'], ['B', 'busy'], ['U', 'unsupported'], ['?', 'failed']]) {
    await assert.rejects(helper(t, "process.stdout.write('" + code + "')").connected, { message: expected })
  }
  const { connected, failures } = helper(t, `
    process.stdin.once('data', () => process.stdout.write('D'))
    process.stdin.resume()
    process.stdout.write('R')
  `)
  const out = await connected
  await assert.rejects(out.write(pixels), /denied/)
  await out.close()
  assert.deepEqual(failures, ['denied'])
  const silent = await helper(t, "process.stdin.resume(); process.stdout.write('R')").connected
  await assert.rejects(silent.close(), /unconfirmed/)
})
