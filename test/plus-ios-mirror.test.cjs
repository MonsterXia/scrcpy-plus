const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const load = require('./helpers/load-ios.cjs')
const png = fs.readFileSync(require('node:path').join(__dirname, 'fixtures/ios-screen.png'))
function fixture(t, options = {}) {
  assert.ok(fs.existsSync('src/main/lib/devices/ios.ts'), 'iOS backend is implemented')
  const calls = [], frames = [], states = []
  let rotation = 0
  const real = load('src/main/lib/devices/ios-wda.ts', { './ios-usbmux': {} })
  class WdaClient extends real.WdaClient {
    request(...args) { return options.serial ? super.request(...args) : this.exchange(...args) }
    async exchange(method, path, body, signal, timeout, onDispatch) {
      calls.push({ method, path, body, timeout })
      signal?.throwIfAborted()
      await options.beforeDispatch?.(path)
      signal?.throwIfAborted()
      onDispatch?.()
      if (onDispatch) options.sent?.(path)
      if (path === '/status') { if(options.failStatus) throw Error('Offline'); return { sessionId: options.statusSession ?? (options.busy ? 'someone-else' : null), value: { ready: true, ...(options.legacy ? {} : {scrcpyPlusProtocolVersion:1,scrcpyPlusRunnerId:options.runnerId || "runner-0001"}) } } }
      if (method === 'DELETE' && options.failDelete) throw Error('WDA HTTP 404')
      if (path === '/session') { if(options.loseSession) {options.statusSession='unacknowledged-session';throw Error('response lost')} if(options.busyRace) return {value:{scrcpyPlusSessionBusy:true}}; return { value: { sessionId: 'our-session' } } }
      if (path.endsWith('/wda/screen')) return { value: { screenSize: options.screenSize ?? { width: 390, height: 844 }, scale: 3 } }
      if (path.endsWith('/rotation')) await options.onRotation?.()
      if (path.endsWith('/rotation') && options.readDelay) await new Promise(r => setTimeout(r, options.readDelay))
      if (path.endsWith('/rotation')) return { value: { x: 0, y: 0, z: rotation } }
      if (path.endsWith('/source?format=json')) return { value: options.source }
      if (path.endsWith('/screenshot')) { if(options.failRead) { options.failRead--; throw Error('read ECONNRESET') } return { value: (options.screenshot?.(rotation) ?? png).toString('base64') } }
      if (path.includes('/actions') && options.failInput) throw Error('Lost input acknowledgement')
      if (path.includes('/actions')) await options.onAction?.()
      return { value: null }
    }
  }
  const { IosMirror } = load('src/main/lib/devices/ios.ts', { './ios-wda': { ...real, WdaClient }, './ios-usbmux': {}, ...(options.video ? {'./ios-video': {IosVideo: options.video}} : {}) })
  const mirror = new IosMirror({ key: 'ios:01234567', connectionId: '01234567', platform: 'ios', transport: 'usb', model: options.model })
  t.after(() => mirror.close())
  return { mirror, calls, frames, states, rotate: n => { rotation = n }, start: () => mirror.start(f => { frames.push(f); options.onFrame?.(f) }, s => states.push(s)) }
}
test('iOS starts with PNG, maps normalized tap to points and only deletes its own WDA session', async t => {
  const f = fixture(t); await f.start()
  assert.equal(f.frames[0].format, 'png')
  assert.deepEqual(JSON.parse(JSON.stringify(f.calls.find(c => c.path.endsWith('/appium/settings'))?.body)), { settings: { screenshotQuality: 0 } })
  await f.mirror.input({ type: 'touch', action: 'down', x: .5, y: .25 }, { width: 390, height: 844, rotation: 0 })
  assert.equal(f.calls.filter(c => c.path.includes('/actions')).length, 0)
  await f.mirror.input({ type: 'touch', action: 'up', x: .5, y: .25 }, { width: 390, height: 844, rotation: 0 })
  const action = f.calls.find(c => c.path.includes('/actions'))
  assert.equal(action.path, '/session/our-session/mobilerun/actions?scale=1')
  assert.deepEqual(JSON.parse(JSON.stringify(action.body)), [
    { type: 'pointerDown', x: 195, y: 211 }, { type: 'pause', duration: 50 }, { type: 'pointerUp' },
  ])
  await f.mirror.close()
  assert.deepEqual(f.calls.filter(c => c.method === 'DELETE').map(c => c.path), ['/session/our-session'])
})
test('the bundled WDA keyboard endpoint receives desktop and automation text and editing keys once', async t => {
  const f = fixture(t)
  await f.start()
  f.calls.length = 0
  await f.mirror.input({ type: 'text', text: '窗口' })
  await f.mirror.perform({ type: 'text', text: 'A🚀' })
  for (const key of ['backspace', 'enter', 'tab']) await f.mirror.perform({ type: 'key', key })
  assert.deepEqual(f.calls.map(c => [c.method, c.path, Array.from(c.body.value)]),
    ['窗口', 'A🚀', '\b', '\n', '\t'].map(text => ['POST', '/session/our-session/wda/keys', [...text]]))
})

test('paste checks focus at WDA dispatch and never retries an unconfirmed multiline write', async t => {
  let current = true, sent = 0, accepted = 0
  const options = {
    serial: true,
    beforeDispatch(path) { if (path.endsWith('/wda/keys')) current = false },
    sent(path) {
      if (path.endsWith('/wda/keys')) { sent++; throw Error('Lost input acknowledgement') }
    },
  }
  const f = fixture(t, options)
  await f.start()
  const input = { type: 'text', paste: true, text: 'Clipboard\n粘贴🚀' }
  const paste = () => f.mirror.input(input, undefined, () => accepted++, () => current)
  await paste()
  assert.equal(sent, 0)
  assert.equal(current, false)
  current = true
  delete options.beforeDispatch
  await assert.rejects(paste(), { code: 'OUTCOME_UNKNOWN' })
  assert.equal(sent, 1)
  assert.equal(accepted, 0)
  assert.deepEqual(Array.from(f.calls.findLast(c => c.path.endsWith('/wda/keys')).body.value), [...input.text])
})

function orientedPng(rotation) {
  if (rotation % 180 === 0) return png
  const rotated = Buffer.from(png)
  rotated.writeUInt32BE(png.readUInt32BE(20), 16)
  rotated.writeUInt32BE(png.readUInt32BE(16), 20)
  return rotated
}

for (const rotation of [0, 90, 180, 270]) test('XCTest lands on the displayed point and preserves swipe direction at ' + rotation + ' degrees', async t => {
  const f = fixture(t, { screenshot: orientedPng })
  f.rotate(rotation)
  await f.start()
  const [width, height] = rotation % 180 ? [844, 390] : [390, 844]
  const display = { width: width * 2, height: height * 2, rotation }
  // XCTest uses the portrait digitizer even when the visible canvas is landscape.
  const landing = ({ x, y }) => {
    assert.ok(x >= 0 && x < 390 && y >= 0 && y < 844)
    if (rotation === 90) return [width - y, x]
    if (rotation === 270) return [y, height - x]
    if (rotation === 180) return [width - x, height - y]
    return [x, y]
  }
  const path = () => Array.from(f.calls.findLast(c => c.path.includes('/actions')).body)
    .filter(a => a.type === 'pointerDown' || a.type === 'pointerMove').map(landing)
  const start = [width / 4, height / 2], end = [width * .75, height / 2]
  await f.mirror.perform({ type: 'tap', x: width / 2, y: height }, display)
  assert.deepEqual(path(), [start])
  await f.mirror.perform({ type: 'swipe', x: width / 2, y: height, toX: width * 1.5, toY: height, durationMs: 240 }, display)
  assert.deepEqual(path(), [start, end])
  await f.mirror.input({ type: 'scroll', x: .25, y: .5, dx: 1, dy: 0 }, display)
  assert.deepEqual(path(), [start, end])
  await f.mirror.input({ type: 'touch', action: 'down', x: .25, y: .5 }, display)
  await f.mirror.input({ type: 'touch', action: 'up', x: .75, y: .5 }, display)
  assert.deepEqual(path(), [start, [width / 2, height / 2], end])
  await f.mirror.perform({ type: 'tap', x: 0, y: 0 }, display)
  assert.ok(path()[0].every(n => n >= 0 && n <= 1))
})

test('desktop swipe with no intermediate mouse event reaches XCTest with a sampled path', async t => {
  const f = fixture(t); await f.start()
  await f.mirror.input({ type: 'touch', action: 'down', x: .8, y: .5 }, { width: 390, height: 844, rotation: 0 })
  await f.mirror.input({ type: 'touch', action: 'up', x: .2, y: .5 })
  const moves = f.calls.find(c => c.path.includes('/actions')).body.filter(a => a.type === 'pointerMove')
  assert.deepEqual(Array.from(moves, a => a.x), [195, 78])
  assert.ok(moves[0].duration + moves[1].duration >= 120)
})

test('a compressed multi-point swipe still allows time for XCTest to recognize it', async t => {
  const f = fixture(t); await f.start()
  await f.mirror.input({ type: 'touch', action: 'down', x: .8, y: .5 }, { width: 390, height: 844, rotation: 0 })
  await f.mirror.input({ type: 'touch', action: 'move', x: .65, y: .5 })
  await f.mirror.input({ type: 'touch', action: 'move', x: .4, y: .5 })
  await f.mirror.input({ type: 'touch', action: 'up', x: .2, y: .5 })
  const moves = f.calls.find(c => c.path.includes('/actions')).body.filter(action => action.type === 'pointerMove')
  assert.deepEqual(Array.from(moves, action => action.x), [253.5, 156, 78])
  assert.ok(moves.reduce((total, action) => total + action.duration, 0) >= 120)
})

test('PNG mode refreshes after an acknowledged desktop gesture without waiting for the next poll', async t => {
  const f = fixture(t); await f.start()
  await f.mirror.input({ type: 'touch', action: 'down', x: .8, y: .5 }, { width: 390, height: 844, rotation: 0 })
  await f.mirror.input({ type: 'touch', action: 'up', x: .2, y: .5 })
  const deadline = Date.now() + 400
  while (f.frames.length < 2 && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 10))
  assert.equal(f.frames.length, 2)
  assert.ok(f.calls.findLastIndex(call => call.path.endsWith('/screenshot')) > f.calls.findIndex(call => call.path.includes('/actions')))
})
test('iOS refuses to replace another WDA session', async t => {
  const f = fixture(t, { busy: true })
  await assert.rejects(f.start(), /already in use/)
  assert.equal(f.calls.some(c => c.method === 'POST' || c.method === 'DELETE'), false)
})
test('a transient screenshot read failure recovers without recreating the session or replaying writes', async t => {
  const options={}, f=fixture(t,options); await f.start(); options.failRead=1
  const deadline=Date.now()+4500
  while(f.frames.length<2 && Date.now()<deadline) await new Promise(r=>setTimeout(r,50))
  assert.ok(f.frames.length>=2,'preview resumes after transient read failure')
  assert.equal(f.states.at(-1),'connected')
  assert.equal(f.calls.filter(c=>c.path==='/session').length,1)
  assert.equal(f.calls.filter(c=>c.method==='POST').length,2)
})
test('rotation during a PNG poll discards the mixed frame without disconnecting the WDA session', async t => {
  let rotate = false
  const f = fixture(t, { screenshot: angle => {
    if (rotate) { rotate = false; f.rotate(90) }
    return orientedPng(angle)
  } })
  await f.start()
  rotate = true
  const deadline = Date.now() + 4000
  while (f.frames.length < 2 && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 20))
  assert.equal(f.frames[1]?.rotation, 90)
  assert.equal(f.states.includes('disconnected'), false)
  assert.equal(f.states.includes('error'), false)
  assert.equal(f.calls.filter(c => c.path === '/session').length, 1)
  assert.equal(f.calls.filter(c => c.method === 'DELETE').length, 0)
})

test('a second rotation while leaving ReplayKit presents the settled PNG without an error state', async t => {
  let transition = false
  const f = fixture(t, {
    video: class { async start() {} async close() {} },
    screenshot: angle => {
      if (transition) { transition = false; f.rotate(270) }
      return orientedPng(angle)
    },
  })
  await f.start()
  await f.mirror.setVideo(true)
  f.rotate(90)
  transition = true
  await f.mirror.setVideo(false)
  assert.deepEqual(f.frames.map(frame => frame.rotation), [0, 270])
  assert.equal(f.states.at(-1), 'screenshot')
  assert.equal(f.states.includes('error'), false)
  assert.equal(f.calls.filter(c => c.path === '/session').length, 1)
})

test('an old-orientation bitmap cannot finish a pre-rotation press, even after returning to portrait', async t => {
  let mismatched = false
  const f = fixture(t, { screenshot: () => {
    if (!mismatched) return png
    mismatched = false
    return orientedPng(90)
  } })
  await f.start()
  const display = { width: 390, height: 844, rotation: 0 }
  await f.mirror.input({ type: 'touch', action: 'down', x: .5, y: .5 }, display)
  mismatched = true
  await f.mirror.setVideo(false)
  let acknowledged = false
  await f.mirror.input({ type: 'touch', action: 'up', x: .5, y: .5 }, display, () => { acknowledged = true })
  assert.equal(acknowledged, false, 'a discarded release cannot confirm a report action')
  assert.equal(f.calls.some(c => c.path.includes('/actions')), false)
  assert.equal(f.frames.length, 2)
  assert.equal(f.states.includes('error'), false)
})

for (const evidence of ['rotation', 'PNG size']) for (const kind of ['release', 'wheel', 'tap', 'text', 'key']) test(
  `a changed ${evidence} cancels a queued ${kind} before USB dispatch and leaves input usable`, async t => {
    const { DeviceInputQueue } = load('src/main/automation/input.ts')
    const queue = new DeviceInputQueue(), key = 'ios:01234567'
    const display = { width: 390, height: 844, rotation: 0 }
    const context = { signal: new AbortController().signal, deadline: Date.now() + 5000 }
    const sent = [], nextTurn = () => new Promise(resolve => setImmediate(resolve))
    const options = { serial: true, screenshot: orientedPng, sent: path => sent.push(path) }
    const f = fixture(t, options)
    await f.start()
    const touch = action => queue.gui(key, action, () => f.mirror.input({ type: 'touch', action, x: .2, y: .7 }, display))
    if (kind === 'release') await touch('down')
    const commands = { tap: { type: 'tap', x: 50, y: 600 }, text: { type: 'text', text: 'A' }, key: { type: 'key', key: 'enter' } }
    const automatic = action => queue.automatic(key, context, ctx => f.mirror.perform(action, display, ctx.signal))
    const point = !['text', 'key'].includes(kind)
    let reads = 0, result
    const queueInput = () => {
      const input = kind === 'release' ? touch('up') : kind === 'wheel'
        ? queue.gui(key, undefined, () => f.mirror.input({ type: 'scroll', x: .2, y: .7, dx: 0, dy: .3 }, display))
        : automatic(commands[kind])
      result = input.catch(error => error)
      return nextTurn()
    }
    if (evidence === 'rotation') options.onRotation = async () => {
      // A pointer checks 0° between the two capture reads. Keyboard writes
      // need no geometry round trip.
      if (++reads === (point ? 1 : 2)) await queueInput()
      if (reads === (point ? 3 : 2)) f.rotate(90)
    }
    options.beforeDispatch = async path => {
      if (/actions|keys/.test(path)) return nextTurn()
      if (evidence !== 'PNG size') return
      // This time the bitmap is the first evidence. The real session queue
      // places the write after the PNG and before the final rotation read.
      if (!result && path.endsWith(point ? '/wda/screen' : '/screenshot')) await queueInput()
      if (path.endsWith('/screenshot')) f.rotate(90)
    }
    await f.mirror.setVideo(false)
    assert.deepEqual(f.frames.map(frame => frame.rotation), [0, 90])
    assert.ok(result)
    const outcome = await result
    assert.deepEqual(sent, [])
    if (commands[kind]) {
      assert.equal(outcome.code, 'UNAVAILABLE')
      assert.equal(outcome.outcome, 'not-started')
    } else assert.equal(outcome, undefined)
    await automatic(commands.text)
    assert.deepEqual(sent, ['/session/our-session/wda/keys'])
  })

test('a mixed PNG during release validation does not quarantine the next GUI gesture', async t => {
  const { DeviceInputQueue } = load('src/main/automation/input.ts')
  const queue = new DeviceInputQueue(), sent = []
  const options = { serial: true, screenshot: orientedPng, sent: path => sent.push(path) }
  const f = fixture(t, options)
  await f.start()
  const touch = (action, rotation) => queue.gui('ios:01234567', action, () => f.mirror.input(
    { type: 'touch', action, x: .3, y: .5 },
    rotation ? { width: 844, height: 390, rotation } : { width: 390, height: 844, rotation }))
  await touch('down', 0)
  let release
  options.beforeDispatch = async path => {
    if (!path.endsWith('/screenshot')) return
    delete options.beforeDispatch
    release = touch('up', 0).catch(error => error)
    await new Promise(resolve => setImmediate(resolve))
    f.rotate(90)
  }
  await f.mirror.setVideo(false)
  assert.ok(release)
  assert.equal(await release, undefined)
  assert.deepEqual(sent, [])
  await touch('down', 90)
  await touch('up', 90)
  assert.deepEqual(sent, ['/session/our-session/mobilerun/actions?scale=1'])
})

for (const when of ['release', 'old display']) test(`GUI remains usable if ${when} is first to detect a turn`, async t => {
  const { NativeInputFlow } = load('src/renderer/native-mirror/NativeInputFlow.ts')
  const { DeviceInputQueue } = load('src/main/automation/input.ts')
  const queue = new DeviceInputQueue(), sent = [], errors = []
  const options = { serial: true, screenshot: orientedPng, sent: path => sent.push(path) }
  const f = fixture(t, options)
  await f.start()
  const flow = new NativeInputFlow(input => queue.gui('phone', input.action === 'cancel' ? 'up' : input.action,
    () => f.mirror.input(input, input.display)), error => errors.push(error.code))
  t.after(() => flow.dispose())
  const touch = (action, rotation) => flow.send({ type: 'touch', action, x: .3, y: .5,
    display: rotation ? { width: 844, height: 390, rotation } : { width: 390, height: 844, rotation } })
  const drain = () => new Promise(resolve => setImmediate(resolve))
  if (when === 'release') {
    assert.equal(touch('down', 0), true)
    await drain()
    let reads = 0
    options.onRotation = async () => {
      if (++reads === 1) { assert.equal(touch('up', 0), true); await drain() }
      if (reads === 2) f.rotate(90)
    }
  } else f.rotate(90)
  await f.mirror.setVideo(false)
  if (when === 'old display') { touch('down', 0); touch('up', 0) }
  await drain()
  assert.deepEqual(errors, [])
  assert.deepEqual(sent, [])
  assert.equal(touch('down', 90), true)
  assert.equal(touch('up', 90), true)
  await drain()
  await queue.automatic('phone', { signal: new AbortController().signal, deadline: Date.now() + 3000 },
    () => f.mirror.perform({ type: 'text', text: 'new' }))
  assert.deepEqual(sent, ['/session/our-session/mobilerun/actions?scale=1', '/session/our-session/wda/keys'])
})

for (const change of ['rotation', 'screen size']) test(`the first changed ${change} read blocks text before the screenshot has arrived`, async t => {
  const sent = []
  const options = { serial: true, screenshot: orientedPng, sent: path => sent.push(path) }
  const f = fixture(t, options)
  await f.start()
  let text
  options.beforeDispatch = async path => {
    if (path.endsWith('/keys')) return new Promise(resolve => setImmediate(resolve))
    if (text || !path.endsWith(change === 'rotation' ? '/rotation' : '/wda/screen')) return
    text = f.mirror.perform({ type: 'text', text: 'old' }).catch(error => error)
    await new Promise(resolve => setImmediate(resolve))
    if (change === 'rotation') f.rotate(90)
    else options.screenSize = { width: 780, height: 1688 }
  }
  await f.mirror.setVideo(false)
  assert.deepEqual(sent, [])
  assert.equal((await text).code, 'UNAVAILABLE')
  assert.equal(f.frames.at(-1).rotation, change === 'rotation' ? 90 : 0)
  await f.mirror.perform({ type: 'text', text: 'new' })
  assert.equal(sent.length, 1)
})

test('input during PNG resampling is discarded even if the phone turns back', async t => {
  const mixed = Promise.withResolvers(), sent = []
  const options = { serial: true, sent: path => sent.push(path) }
  const f = fixture(t, options)
  await f.start()
  options.screenshot = () => {
    delete options.screenshot
    mixed.resolve()
    return orientedPng(90)
  }
  const sampling = f.mirror.setVideo(false)
  await mixed.promise
  await new Promise(resolve => setImmediate(resolve))
  const text = { type: 'text', text: 'A' }
  const blocked = await f.mirror.perform(text).catch(error => error)
  await f.mirror.input(text)
  await sampling
  assert.deepEqual(sent, [])
  assert.equal(blocked.code, 'UNAVAILABLE')
  await f.mirror.perform(text)
  assert.deepEqual(sent, ['/session/our-session/wda/keys'])
})

test('persistent bitmap mismatch fails after bounded sampling and never publishes an invalid frame', async t => {
  const f = fixture(t, { screenshot: () => orientedPng(90) })
  await assert.rejects(f.start(), /screen changed during capture/)
  const shots = f.calls.filter(c => c.path.endsWith('/screenshot')).length
  assert.equal(shots, 3)
  assert.equal(f.frames.length, 0)
  assert.equal(f.calls.filter(c => c.path === '/session').length, 1)
})

test('back-to-back rotations present only the stable orientation even when both bitmaps are landscape', async t => {
  const turns = [90, 270]
  const f = fixture(t, { screenshot(angle) {
    if (turns.length) f.rotate(turns.shift())
    return orientedPng(angle)
  } })
  await f.start()
  assert.deepEqual(f.frames.map(frame => frame.rotation), [270])
  assert.deepEqual(f.states, ['connected'])
  assert.equal(f.calls.filter(c => c.path.endsWith('/screenshot')).length, 3)
})

test('a USB failure during rotation sampling is surfaced immediately', async t => {
  const options = { screenshot() {
    options.failRead = 1
    return orientedPng(90)
  } }
  const f = fixture(t, options)
  await assert.rejects(f.start(), /ECONNRESET/)
  assert.equal(f.calls.filter(c => c.path.endsWith('/screenshot')).length, 2)
  assert.equal(f.frames.length, 0)
  assert.equal(f.calls.filter(c => c.method === 'POST').length, 2)
})

test('a one-shot workspace snapshot rejects a mixed orientation without silently changing the observation', async t => {
  const f = fixture(t, { screenshot: () => orientedPng(90) })
  await assert.rejects(f.mirror.workspaceSnapshot('screenshot', new AbortController().signal), /screen changed/)
  assert.equal(f.calls.filter(c => c.path.endsWith('/screenshot')).length, 1)
})

test('closing during a rotation resample cancels the delay without reporting a late error', async t => {
  const mixed = Promise.withResolvers()
  let drift = false
  const f = fixture(t, { screenshot: () => {
    if (!drift) return png
    mixed.resolve()
    return orientedPng(90)
  } })
  await f.start()
  drift = true
  const switching = assert.rejects(f.mirror.setVideo(false))
  await mixed.promise
  await new Promise(resolve => setImmediate(resolve))
  await f.mirror.close()
  await switching
  assert.equal(f.calls.filter(c => c.path.endsWith('/screenshot')).length, 2)
  assert.deepEqual(f.states, ['connected'])
  assert.equal(f.frames.length, 1)
})
test('cleanup accepts an old WDA session that is confirmed gone after a runner restart', async t => {
  const options={},f=fixture(t,options);await f.start();options.failDelete=true
  await f.mirror.close()
  assert.equal(f.calls.filter(c=>c.method==='DELETE').length,1)
  assert.equal(f.calls.at(-1).path,'/status')
})
test('failed cleanup retains ownership when status is unreachable or the same session remains', async t => {
  const options={},f=fixture(t,options);await f.start();options.failDelete=true;options.statusSession='our-session'
  await assert.rejects(f.mirror.close())
  options.failStatus=true;await assert.rejects(f.mirror.close())
  options.failStatus=false;options.failDelete=false;await f.mirror.close()
})
test('rotation between press and release cancels the GUI gesture locally', async t => {
  const f = fixture(t); await f.start()
  await f.mirror.input({ type: 'touch', action: 'down', x: .5, y: .5 }, { width: 390, height: 844, rotation: 0 })
  f.rotate(180)
  await f.mirror.input({ type: 'touch', action: 'up', x: .5, y: .5 }, { width: 390, height: 844, rotation: 0 })
  await assert.rejects(f.mirror.perform({ type: 'text', text: 'stale' }), { code: 'UNAVAILABLE', outcome: 'not-started' })
  assert.equal(f.calls.some(c => c.path.includes('/actions')), false)
})

test('consecutive rotations before ReplayKit starts retain the same screenshot session and retry with fresh geometry', async t => {
  const captures = []
  const video = class {
    constructor(_client, _session, geometry) { captures.push(geometry.rotation) }
    async start() {}
    async close() {}
  }
  const f = fixture(t, { video, screenshot: orientedPng })
  await f.start()
  for (const rotation of [90, 180]) {
    f.rotate(rotation)
    await assert.rejects(f.mirror.setVideo(true), /display changed/)
    assert.equal(f.states.at(-1), 'video-error')
    assert.deepEqual(captures, [])
    assert.equal(f.frames.at(-1).rotation, rotation)
  }
  await f.mirror.setVideo(true)
  assert.deepEqual(captures, [180])
  assert.equal(f.calls.filter(call => call.path === '/session').length, 1)
})

test('closing during ReplayKit geometry validation does not reanimate the screenshot or start video', async t => {
  const options = { video: class { constructor() { assert.fail('video must remain inactive') } } }
  const f = fixture(t, options)
  await f.start()
  const rotationRead = Promise.withResolvers(), finishRotation = Promise.withResolvers()
  options.onRotation = () => { rotationRead.resolve(); return finishRotation.promise }
  const video = assert.rejects(f.mirror.setVideo(true), /session closed/)
  await rotationRead.promise
  const closing = f.mirror.close()
  finishRotation.resolve()
  await Promise.all([video, closing])
  assert.deepEqual(f.states, ['connected'])
})

test('iPhone decode failure retires an unsent release even if PNG fallback keeps the same orientation', async t => {
  const waiting = Promise.withResolvers(), resume = Promise.withResolvers(), sent = []
  const video = class { async start() {} async close() {} }
  const f = fixture(t, {
    video, model: 'iPhone14,5', sent: path => sent.push(path),
    async beforeDispatch(path) {
      if (path.includes('/actions')) { waiting.resolve(); await resume.promise }
    },
  })
  await f.start(); await f.mirror.setVideo(true)
  const revision = f.mirror.inputRevision
  const touch = action => f.mirror.input({ type: 'touch', action, x: .2, y: .5 }, { width: 390, height: 844, rotation: 0 })
  await touch('down')
  const release = touch('up')
  await waiting.promise
  f.mirror.videoDecodeFailed()
  resume.resolve()
  await release
  assert.deepEqual(sent, [])
  assert.equal(f.mirror.inputRevision, undefined)
  await f.mirror.setVideo(false)
  assert.ok(f.mirror.inputRevision && f.mirror.inputRevision !== revision)
  await touch('down'); await touch('up')
  assert.equal(sent.length, 1)
})

test('live iPhone video checks orientation before touch without another screen hierarchy read', async t => {
  const video = class { async start() {} async close() {} }
  const f = fixture(t, { model: 'iPhone14,5', video }); await f.start(); await f.mirror.setVideo(true)
  const display = { width: 390, height: 844, rotation: 0 }
  f.calls.length = 0
  await f.mirror.input({ type: 'touch', action: 'down', x: .8, y: .5 }, display)
  await f.mirror.input({ type: 'touch', action: 'up', x: .2, y: .5 })
  assert.deepEqual(f.calls.map(call => call.path.split('/our-session')[1]), ['/rotation', '/mobilerun/actions?scale=1'])

  f.calls.length = 0
  await f.mirror.input({ type: 'touch', action: 'down', x: .8, y: .5 }, display)
  f.rotate(180)
  await f.mirror.input({ type: 'touch', action: 'up', x: .2, y: .5 })
  assert.deepEqual(f.calls.map(call => call.path.split('/our-session')[1]), ['/rotation'])
  f.rotate(0)
  const deadline = Date.now() + 3000
  while (!f.mirror.inputRevision && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 10))
  await f.mirror.perform({ type: 'text', text: 'new' })
  assert.equal(f.calls.at(-1).path, '/session/our-session/wda/keys')
})

test('live iPhone wheel and automation input check current logical dimensions and map video pixels', async t => {
  const video = class { async start() {} async close() {} }
  const options = { model: 'iPhone14,5', video }
  const f = fixture(t, options); await f.start(); await f.mirror.setVideo(true)
  const display = { width: 780, height: 1688, rotation: 0 }
  const wheel = { type: 'scroll', x: .75, y: .5, dx: -1, dy: 0 }
  const tap = { type: 'tap', x: 390, y: 844 }

  f.calls.length = 0
  await f.mirror.input(wheel, display)
  await f.mirror.perform(tap, display)
  const calls = JSON.parse(JSON.stringify(f.calls.filter(call => call.path.includes('/actions')).map(call => call.body)))
  assert.deepEqual(calls, [
    [{ type: 'pointerDown', x: 292.5, y: 422 }, { type: 'pointerMove', x: 97.5, y: 422, duration: 250 }, { type: 'pointerUp' }],
    [{ type: 'pointerDown', x: 195, y: 422 }, { type: 'pause', duration: 50 }, { type: 'pointerUp' }],
  ])

  options.screenSize = { width: 360, height: 780 }
  f.calls.length = 0
  await f.mirror.input(wheel, display)
  await assert.rejects(f.mirror.perform(tap, display), { code: 'UNAVAILABLE', outcome: 'not-started' })
  assert.deepEqual(f.calls.map(call => call.path.split('/our-session')[1]), ['/wda/screen', '/rotation'])
})

test('PNG mode refreshes after wheel input without waiting for the next poll', async t => {
  const f = fixture(t, { model: 'iPhone14,5' }); await f.start()
  const display = { width: 390, height: 844, rotation: 0 }
  f.calls.length = 0
  await f.mirror.input({ type: 'scroll', x: .8, y: .5, dx: -1, dy: 0 }, display)
  assert.deepEqual(f.calls.map(call => call.path.split('/our-session')[1]), [
    '/wda/screen', '/rotation', '/mobilerun/actions?scale=1',
  ])
  const deadline = Date.now() + 400
  while (f.frames.length < 2 && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 10))
  assert.equal(f.frames.length, 2)
  assert.ok(f.calls.findLastIndex(call => call.path.endsWith('/screenshot')) > f.calls.findIndex(call => call.path.includes('/actions')))
})

test('wheel input acknowledged during rotation fallback refreshes the PNG before the next poll', async t => {
  let entered, acknowledge
  const writing = new Promise(resolve => { entered = resolve })
  const response = new Promise(resolve => { acknowledge = resolve })
  const options = {
    model: 'iPhone14,5',
    video: class { async start() {} async close() {} },
    onAction: () => { entered(); return response },
  }
  const f = fixture(t, options); await f.start(); await f.mirror.setVideo(true)
  options.onFrame = () => acknowledge()
  const wheel = f.mirror.input({ type: 'scroll', x: .75, y: .5, dx: -1, dy: 0 }, { width: 390, height: 844, rotation: 0 })
  await writing
  f.rotate(180)
  await wheel
  const deadline = Date.now() + 400
  while (f.frames.length < 3 && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 10))
  assert.equal(f.frames.length, 3)
})

test('iPhone video polling uses the cheap orientation read and remeasures after rotation', async t => {
  const video = class { async start() {} async close() {} }
  const f = fixture(t, { model: 'iPhone14,5', video }); await f.start(); await f.mirror.setVideo(true)
  f.calls.length = 0
  const deadline = Date.now() + 2500
  while (!f.calls.length && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 10))
  assert.equal(f.calls[0]?.path, '/session/our-session/rotation')
  f.rotate(180)
  while (f.states.at(-1) !== 'screenshot' && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 10))
  assert.equal(f.states.at(-1), 'screenshot')
  assert.ok(f.calls.some(call => call.path.endsWith('/wda/screen')))
  assert.equal(f.frames.at(-1).rotation, 180)
})

test('touch release rechecks full geometry when video falls back during the orientation read', async t => {
  const options = { model: 'iPhone14,5', video: class { async start() {} async close() {} } }
  const f = fixture(t, options); await f.start(); await f.mirror.setVideo(true)
  const display = { width: 390, height: 844, rotation: 0 }
  f.calls.length = 0
  await f.mirror.input({ type: 'touch', action: 'down', x: .8, y: .5 }, display)
  let resume
  const reading = new Promise(entered => {
    options.onRotation = () => {
      delete options.onRotation
      return new Promise(resolve => { resume = resolve; entered() })
    }
  })
  const release = f.mirror.input({ type: 'touch', action: 'up', x: .2, y: .5 })
  await reading
  const fallback = f.mirror.setVideo(false)
  resume()
  await Promise.all([release, fallback])
  assert.equal(f.states.at(-1), 'screenshot')
  assert.ok(f.calls.findIndex(call => call.path.includes('/actions')) > f.calls.findLastIndex(call => call.path.endsWith('/wda/screen')))
})
test('cancelled GUI gesture and aborted automation never commit a tap', async t => {
  const f = fixture(t); await f.start()
  await f.mirror.input({ type: 'touch', action: 'down', x: .5, y: .5 }, { width: 390, height: 844, rotation: 0 })
  await f.mirror.input({ type: 'touch', action: 'cancel', x: .5, y: .5 }, { width: 390, height: 844, rotation: 0 })
  const controller = new AbortController(); controller.abort()
  await assert.rejects(f.mirror.perform({ type: 'tap', x: 1, y: 1 }, { width: 390, height: 844, rotation: 0 }, controller.signal))
  assert.equal(f.calls.some(c => c.path.includes('/actions')), false)
})
test('uncertain WDA input blocks subsequent writes and is never retried', async t => {
  const f = fixture(t, { failInput: true }); await f.start()
  for(let i=0;i<2;i++) await assert.rejects(f.mirror.perform({ type: 'tap', x: 1, y: 1 }, { width: 390, height: 844, rotation: 0 }))
  assert.equal(f.calls.filter(c => c.path.includes('/actions')).length, 1)
})

test('GUI requires display metadata and discards a mismatched frame aspect ratio without sending', async t => {
  const f = fixture(t); await f.start()
  await assert.rejects(f.mirror.input({ type:'touch',action:'down',x:.5,y:.5 }), /display/)
  await f.mirror.input({ type:'scroll',x:.5,y:.5,dx:0,dy:.1 }, {width:844,height:390,rotation:0})
  await assert.rejects(f.mirror.perform({ type: 'tap', x: 5, y: 5 }, { width: 844, height: 390, rotation: 0 }),
    { code: 'UNAVAILABLE', outcome: 'not-started' })
  assert.equal(f.calls.some(c=>c.path.includes('/actions')),false)
})

test('geometry roundtrip latency is not added to a quick click hold duration', async t => {
  const options = {}, f = fixture(t, options); await f.start()
  const display = {width:390,height:844,rotation:0}
  await f.mirror.input({type:'touch',action:'down',x:.5,y:.5},display)
  options.readDelay=100
  await f.mirror.input({type:'touch',action:'up',x:.5,y:.5},display)
  assert.equal(f.calls.find(c=>c.path.includes('/actions')).body[1].duration,50)
})

test('maximum duration swipe has transport overhead budget beyond its gesture duration',async t=>{
  const f=fixture(t);await f.start()
  await f.mirror.perform({type:'swipe',x:10,y:10,toX:100,toY:100,durationMs:10000},{width:390,height:844,rotation:0})
  assert.ok(f.calls.find(c=>c.path.includes('/actions')).timeout>10000)
})

test('failed video startup cleans capture and resumes PNG preview',async t=>{
  let closed=0
  const f=fixture(t,{video:class {async start(){throw Error('broadcast timeout')}async close(){closed++}}})
  await f.start()
  await assert.rejects(f.mirror.setVideo(true),/broadcast timeout/)
  assert.equal(closed,1);assert.equal(f.frames.length,2);assert.equal(f.states.at(-1),'video-error')
})
test('closing while video starts waits for owned resource cleanup and emits no late frame',async t=>{
  let release, entered, closed=0
  const started=new Promise(r=>entered=r), work=new Promise(r=>release=r)
  const f=fixture(t,{video:class {async start(){entered();await work}async close(){closed++}}})
  await f.start()
  const opening=f.mirror.setVideo(true);const rejected=assert.rejects(opening,/closed/)
  await started;const closing=f.mirror.close();release();await rejected;await closing
  assert.ok(closed>=1);assert.equal(f.frames.length,1)
  assert.equal(f.calls.filter(c=>c.method==='DELETE').length,1)
})

test('video stop requested during startup waits then returns to PNG',async t=>{
  let release,entered,closed=0
  const started=new Promise(r=>entered=r), work=new Promise(r=>release=r)
  const f=fixture(t,{video:class {async start(){entered();await work}async close(){closed++}}})
  await f.start();const opening=f.mirror.setVideo(true);await started
  const stopping=f.mirror.setVideo(false);const observed=stopping.catch(error=>error)
  release();await opening;const result=await observed
  assert.equal(result,undefined);assert.equal(closed,1);assert.equal(f.states.at(-1),'screenshot')
})

test('polling disconnect cancels a GUI gesture before its delayed write',async()=>{
const {DeviceInputQueue}=load('src/main/automation/input.ts')
const queue=new DeviceInputQueue(),key='ios:01234567'
let hold=false,held=false,release,disconnected,writeAfterDisconnect=false,isDisconnected=false
const disconnectedEvent=new Promise(r=>disconnected=r)
class WdaClient {async request(method,path){
 if(path==='/status')return {value:{ready:true,scrcpyPlusProtocolVersion:1,scrcpyPlusRunnerId:'runner-0001'}}
 if(path==='/session')return {value:{sessionId:'ours'}}
 if(path.endsWith('/wda/screen')){
  if(hold&&!held){held=true;await new Promise(r=>release=r)}
  else if(hold&&held)throw Error('read ECONNRESET')
  return {value:{screenSize:{width:390,height:844}}}
 }
 if(path.endsWith('/rotation'))return {value:{z:0}}
 if(path.endsWith('/screenshot'))return {value:png.toString('base64')}
 if(path.includes('/actions'))writeAfterDisconnect=isDisconnected
 return {value:null}
}}
const real=load('src/main/lib/devices/ios-wda.ts',{'./ios-usbmux':{}})
const {IosMirror}=load('src/main/lib/devices/ios.ts',{'./ios-wda':{...real,WdaClient},'./ios-usbmux':{}})
 const m=new IosMirror({key,connectionId:'01234567',transport:'usb',platform:'ios'})
 await m.start(()=>{},state=>{if(state==='disconnected'){isDisconnected=true;queue.discard(key);disconnected()}})
 const display={width:390,height:844,rotation:0}
 await queue.gui(key,'down',()=>m.input({type:'touch',action:'down',x:.5,y:.5},display))
 hold=true
 const up=queue.gui(key,'up',()=>m.input({type:'touch',action:'up',x:.5,y:.5},display))
 const rejected=assert.rejects(up)
 await disconnectedEvent
 release();await rejected
 assert.equal(writeAfterDisconnect,false)
 await m.close()

})

test('legacy Runner is rejected before session allocation',async t=>{
 const f=fixture(t,{legacy:true});await assert.rejects(f.start(),/Update/)
 assert.equal(f.calls.some(c=>c.method==='POST'),false)
})
test('an atomic busy response never deletes the competing session',async t=>{
 const f=fixture(t,{busyRace:true});await assert.rejects(f.start(),/ownership changed/);await f.mirror.close()
 assert.equal(f.calls.some(c=>c.method==='DELETE'),false)
 assert.equal(f.calls.find(c=>c.path==='/session').body.scrcpyPlusRunnerId,'runner-0001')
})
test('lost session allocation retains cleanup ownership until a new ready Runner is confirmed',async t=>{
 const options={loseSession:true},f=fixture(t,options);await assert.rejects(f.start(),/response lost/)
 await assert.rejects(f.mirror.close(),e=>e.code==='IOS_WDA_ALLOCATION_UNKNOWN')
 options.failStatus=true;await assert.rejects(f.mirror.close(),e=>e.code==='IOS_WDA_ALLOCATION_UNKNOWN')
 options.failStatus=false;options.runnerId='runner-0002';options.legacy=true
 await assert.rejects(f.mirror.close(),e=>e.code==='IOS_WDA_ALLOCATION_UNKNOWN')
 options.legacy=false;await f.mirror.close()
 assert.equal(f.calls.some(c=>c.method==='DELETE'),false)
})

test('video fallback failure cancels pending GUI writes too',async()=>{
const {DeviceInputQueue}=load('src/main/automation/input.ts')
const queue=new DeviceInputQueue(),key='ios:01234567'
let hold=false,held=false,release,errored,writeAfterError=false,isError=false,videoFailed
const errorEvent=new Promise(r=>errored=r)
class WdaClient {async request(method,path){
 if(path==='/status')return {value:{ready:true,scrcpyPlusProtocolVersion:1,scrcpyPlusRunnerId:'runner-0001'}}
 if(path==='/session')return {value:{sessionId:'ours'}}
 if(path.endsWith('/wda/screen')){
  if(hold&&!held){held=true;await new Promise(r=>release=r)}
  else if(hold&&held)throw Error('read ECONNRESET')
  return {value:{screenSize:{width:390,height:844}}}
 }
 if(path.endsWith('/rotation'))return {value:{z:0}}
 if(path.endsWith('/screenshot'))return {value:png.toString('base64')}
 if(path.includes('/actions'))writeAfterError=isError
 return {value:null}
}}
class IosVideo {constructor(client,session,geometry,frame,failed){videoFailed=failed}async start(){}async close(){}}
const real=load('src/main/lib/devices/ios-wda.ts',{'./ios-usbmux':{}})
const {IosMirror}=load('src/main/lib/devices/ios.ts',{'./ios-wda':{...real,WdaClient},'./ios-usbmux':{},'./ios-video':{IosVideo}})
 const m=new IosMirror({key,connectionId:'01234567',transport:'usb',platform:'ios'})
 await m.start(()=>{},state=>{if(state==='error'){isError=true;queue.discard(key);errored()}})
 await m.setVideo(true)
 const display={width:390,height:844,rotation:0}
 await queue.gui(key,'down',()=>m.input({type:'touch',action:'down',x:.5,y:.5},display))
 hold=true
 const up=queue.gui(key,'up',()=>m.input({type:'touch',action:'up',x:.5,y:.5},display))
 await new Promise(setImmediate)
 const rejected=assert.rejects(up)
 videoFailed();await errorEvent
 release();await rejected
 assert.equal(writeAfterError,false)
 await m.close()

})

for (const failure of ['stop', 'screenshot']) test(`manual video disable reports ${failure} failure and cancels GUI input`,async t=>{
 let failStop=false
 class IosVideo {async start(){}async close(){if(failStop)throw Error('stop failed')}}
 const options={video:IosVideo},f=fixture(t,options)
 await f.start();await f.mirror.setVideo(true)
 await f.mirror.input({type:'touch',action:'down',x:.5,y:.5},{width:390,height:844,rotation:0})
 if(failure==='stop')failStop=true;else options.failRead=1
 await assert.rejects(f.mirror.setVideo(false))
 assert.equal(f.states.at(-1),'error')
 await assert.rejects(f.mirror.input({type:'touch',action:'up',x:.5,y:.5}))
 assert.equal(f.calls.some(c=>c.path.includes('/actions')),false)
 failStop=false
})


test('a headless layout and a mirror capture use the owned WDA session and screen-point bounds', async t => {
  const node = { type: 'Button', name: 'OK', label: 'Okay', rect: { x: 12, y: 24, width: 30, height: 40 } }
  const options = { source: { type: 'Application', children: [node] } }
  const f = fixture(t, options)
  const signal = new AbortController().signal
  const result = await f.mirror.workspaceSnapshot('layout', signal)
  assert.ok(Buffer.from(result.png, 'base64').equals(png))
  assert.equal(result.screenWidth, 390)
  assert.equal(result.screenHeight, 844)
  assert.deepEqual(JSON.parse(JSON.stringify(result.elements[1])), { type: 'Button', depth: 1, name: 'OK', label: 'Okay', rect: node.rect })
  assert.equal(f.frames.length, 0)
  assert.equal(f.calls.filter(call => call.path.endsWith('/screenshot')).length, 1)
  assert.ok(f.calls.some(call => call.path === '/session/our-session/source?format=json'))
  const mirror = fixture(t)
  await mirror.start()
  await mirror.mirror.workspaceSnapshot('screenshot', signal)
  assert.equal(mirror.calls.filter(call => call.path === '/session').length, 1)
  assert.equal(mirror.calls.some(call => call.path.includes('/source')), false)
})
test('the iOS desktop inspector rejects a moving screen even if the rotation stays unchanged', async t => {
  let reads = 0
  const f = fixture(t, { source: { type: 'Application' }, screenshot: () =>
    ++reads === 2 ? Buffer.concat([png, Buffer.from([1])]) : png })
  const signal = new AbortController().signal
  await assert.rejects(f.mirror.workspaceSnapshot('layout', signal, true), /screen changed/)
  assert.equal(reads, 2)
  const stable = await f.mirror.workspaceSnapshot('layout', signal, true)
  assert.equal(stable.elements[0].type, 'Application')
  assert.equal(reads, 4)
})

test('a headless capture refuses foreign WDA sessions and never deletes them', async t => {
  const f = fixture(t, { busy: true })
  await assert.rejects(f.mirror.workspaceSnapshot('layout', new AbortController().signal), /already in use/)
  await f.mirror.close()
  assert.deepEqual(f.calls.map(call => call.path), ['/status'])
})

for (const rotation of [90, 180]) test('ReplayKit startup rejects a preview rotation of ' + rotation + ' degrees', async t => {
  const configured = Promise.withResolvers(), firstPaint = Promise.withResolvers()
  const stops = []
  const video = class {
    constructor(_client, _session, geometry) { this.geometry = geometry }
    async start() { configured.resolve(); await firstPaint.promise }
    async close() { stops.push(this.geometry.rotation); firstPaint.resolve() }
  }
  const f = fixture(t, { video, model: 'iPhone14,5', screenshot(angle) {
    if (angle % 180 === 0) return png
    const changed = Buffer.from(png)
    changed.writeUInt32BE(png.readUInt32BE(20), 16)
    changed.writeUInt32BE(png.readUInt32BE(16), 20)
    return changed
  } })
  await f.start()
  const transition = assert.rejects(f.mirror.setVideo(true), { code: 'IOS_VIDEO_GEOMETRY_CHANGED' })
  await configured.promise
  f.rotate(rotation)
  if (rotation === 180) firstPaint.resolve() // Changes before the next preview also require validation.
  await transition
  assert.deepEqual(stops, [0])
  assert.equal(f.states.includes('video'), false)
  assert.equal(f.states.at(-1), 'video-error')
  assert.equal(f.frames.at(-1).rotation, rotation)
  await f.mirror.setVideo(true)
  assert.equal(f.states.at(-1), 'video')
})
