const assert = require('node:assert/strict')
const { test } = require('node:test')
const { UiDriver } = require('@scrcpy-plus/hdc-client')

// Exercise the package entry and real command envelope. Only the RPC peer is controlled.
function fixture() {
  const driver = new UiDriver({})
  const requests = []
  driver.getConnection = async () => ({
    sendMessage(message, timeout) {
      const reply = Promise.withResolvers()
      requests.push({ message, timeout, ...reply })
      return reply.promise
    },
  })
  async function request(index, api, args, timeout) {
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(requests.length, index + 1)
    const rpc = requests[index]
    assert.deepEqual(rpc.message, {
      module: 'com.ohos.devicetest.hypiumApiHelper',
      method: 'Captures',
      params: { api, args },
    })
    assert.equal(rpc.timeout, timeout)
    return rpc
  }
  return { driver, request }
}

test('start retains fractional scale, removes out-of-range scale in place and uses the RPC session id', async () => {
  for (const scale of [undefined, 0, -0.5, 0.25, 1, 2]) {
    const { driver, request } = fixture()
    const frames = []
    const options = scale === undefined ? undefined : { scale, extension: 'test' }
    const start = driver.startCaptureScreen(frame => frames.push(frame), options)
    const expected = options ? { extension: 'test' } : {}
    if (scale === 0.25) expected.scale = scale
    const rpc = await request(0, 'startCaptureScreen', { options: expected }, 10000)
    if (options) assert.equal(rpc.message.params.args.options, options)
    const frame = Buffer.from([0xff, 0xd8])
    driver.emit('message', 71, frame)
    rpc.resolve({ sessionId: 71, result: 72 })
    assert.equal(await start, undefined)
    driver.emit('message', 72, frame)
    driver.emit('message', 71, frame)
    assert.equal(frames.length, 1)
    assert.equal(frames[0], frame)
  }
})

test('first acknowledged start owns the listener and a failed stop preserves it until a successful stop', async () => {
  const { driver, request } = fixture()
  const frames = []
  const first = driver.startCaptureScreen(() => assert.fail('late start took ownership'))
  const a = await request(0, 'startCaptureScreen', { options: {} }, 10000)
  const second = driver.startCaptureScreen(frame => frames.push(frame))
  const b = await request(1, 'startCaptureScreen', { options: {} }, 10000)
  b.resolve({ sessionId: 22 })
  await second
  a.resolve({ sessionId: 11 })
  await assert.rejects(first, { message: 'Capture screen is already started' })
  const stop = driver.stopCaptureScreen()
  const failed = await request(2, 'stopCaptureScreen', {}, 3000)
  const failure = new Error('unconfirmed')
  failed.reject(failure)
  await assert.rejects(stop, error => error === failure)
  driver.emit('message', 11, Buffer.from('wrong'))
  driver.emit('message', 22, Buffer.from('live'))
  const retry = driver.stopCaptureScreen()
  const ok = await request(3, 'stopCaptureScreen', {}, 3000)
  driver.emit('message', 22, Buffer.from('pending'))
  ok.resolve({ sessionId: 33 })
  assert.equal(await retry, undefined)
  driver.emit('message', 22, Buffer.from('stale'))
  assert.deepEqual(frames.map(frame => frame.toString()), ['live', 'pending'])
})

test('start failure permits retry, confirmed reset detaches only the capture listener, idle stop still sends', async () => {
  const { driver, request } = fixture()
  let otherFrames = 0
  driver.on('message', () => otherFrames++)
  const start = driver.startCaptureScreen(() => assert.fail('failed start subscribed'))
  const rpc = await request(0, 'startCaptureScreen', { options: {} }, 10000)
  const failure = new Error('offline')
  rpc.reject(failure)
  await assert.rejects(start, error => error === failure)
  const retry = driver.startCaptureScreen(() => assert.fail('stale capture listener'))
  const ok = await request(1, 'startCaptureScreen', { options: {} }, 10000)
  ok.resolve({ sessionId: 3 })
  await retry
  driver.clearStoppedCapture()
  driver.emit('message', 3, Buffer.alloc(0))
  assert.equal(otherFrames, 1)
  const stop = driver.stopCaptureScreen()
  const idle = await request(2, 'stopCaptureScreen', {}, 3000)
  idle.resolve({ sessionId: 4 })
  await stop
})

test('a late stop acknowledgement preserves the replacement session listener', async () => {
  const { driver, request } = fixture()
  const first = driver.startCaptureScreen(() => assert.fail('retired capture received a frame'))
  const initial = await request(0, 'startCaptureScreen', { options: {} }, 10000)
  initial.resolve({ sessionId: 1 })
  await first
  const stopA = driver.stopCaptureScreen()
  const a = await request(1, 'stopCaptureScreen', {}, 3000)
  const stopB = driver.stopCaptureScreen()
  const b = await request(2, 'stopCaptureScreen', {}, 3000)
  a.resolve({ sessionId: 2 })
  await stopA
  const frames = []
  const next = driver.startCaptureScreen(frame => frames.push(frame.toString()))
  const replacement = await request(3, 'startCaptureScreen', { options: {} }, 10000)
  replacement.resolve({ sessionId: 4 })
  await next
  b.resolve({ sessionId: 3 })
  await stopB
  driver.emit('message', 1, Buffer.from('retired'))
  driver.emit('message', 4, Buffer.from('replacement'))
  assert.deepEqual(frames, ['replacement'])
})
