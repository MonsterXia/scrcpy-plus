const { test } = require('node:test')
const assert = require('node:assert/strict')
const { setup, load, React } = require('./helpers/workspace-renderer.cjs')
const createRoot = setup(), { act } = React
const settleComposition = () => new Promise(resolve => window.setTimeout(resolve, 20))
async function fixture(t, platform = 'android', transport, extraGlobals = {}, initialSession) {
  const listeners = new Map(), inputs = [], acks = [], decoded = [], outputs = [], fits = []
  const frameStates = [], decoderErrors = [], decoderResets = [], videos = [], opens = []
  const installs = [], notices = [], menus = []
  const main = {
    mirrorPin: async id => listeners.get('mirrorPinChanged')({ windowId: 8, pinned: id === 8 }),
    mirrorOpacity: async change => listeners.get('mirrorOpacityChanged')({ windowId: 8, percent: change?.percent ?? 100 }),
    mirrorFrame: async () => listeners.get('mirrorFrameChanged')({ windowId: 8, borderless: false }),
    beginMirrorApkBatch: async () => 'batch-1',
    installMirrorApk: async (_batch, file) => { installs.push(file) },
    endMirrorApkBatch: async () => {},
    automationFrameState: async state => frameStates.push(state),
    automationFrameResult: async () => {},
    on: (name, fn) => { listeners.set(name, fn); return () => listeners.delete(name) },
    nativeMirrorInfo: async () => ({ id: 'owned-session', target: { platform, transport, name: 'Phone' }, state: 'starting', ...initialSession }),
    nativeMirrorOpen: async (...args) => opens.push(args), nativeMirrorVideo: async (...args) => videos.push(args), nativeMirrorInput: async input => inputs.push(input),
    iosSetup: async () => ({ phase: 'ready', authenticated: true }),
    nativeMirrorAck: async sequence => acks.push(sequence),
    nativeMirrorFit: async (...args) => fits.push(args),
  }
  const App = load('src/renderer/native-mirror/App.tsx', {
    'common/androidQuality': load('src/common/androidQuality.ts'),
    'common/mirrorOpacity': load('src/common/mirrorOpacity.ts'),
    'common/util': { t: (key, args) => key + (args?.path || args?.name || '') },
    'share/renderer/lib/contextMenu': (_event, items, current) => menus.push({ items, current }),
    'share/renderer/lib/util': { isFileDrop: event => event.dataTransfer.types.includes('Files'), notify: message => notices.push(message) },
    'share/renderer/components/ToolbarIcon': load('src/share/renderer/components/ToolbarIcon.tsx').default,
    '@scrcpy-plus/ui-toolbar/react': {
      __esModule: true,
      default: ({ children }) => React.createElement('div', null, children),
      UiToolbarSpace: () => null,
    },
    '../screencast/lib/H264Decoder': class {
      constructor(output, error, reset) { outputs.push(output); decoderErrors.push(error); decoderResets.push(reset) }
      push(...args) { decoded.push(args) }
      destroy() {}
    },
  }, { main, preload: { setTitle() {}, getPathForFile: file => file.path }, TextEncoder, setInterval, clearInterval, ...extraGlobals }).default
  const host = document.body.appendChild(document.createElement('div')), root = createRoot(host)
  await act(async () => root.render(React.createElement(App)))
  t.after(async () => { await act(async () => root.unmount()); host.remove() })
  if (!initialSession) await act(async () => listeners.get('nativeMirrorState')({ id: 'owned-session', state: 'running' }))
  return { host, installs, notices, menus, listeners, inputs, acks, decoded, outputs, fits, frameStates, decoderErrors, decoderResets, videos, opens, main }
}
test('reset clears an unapplied Android preset even if the running preset is already default', async t => {
  const f = await fixture(t)
  f.main.resetMirrorPreference = async () => {}
  const choice = () => f.host.querySelector('select')
  await act(async () => {
    choice().value = 'detail'
    choice().dispatchEvent(new window.Event('change', { bubbles: true }))
  })
  assert.equal(choice().value, 'detail')
  await act(async () => f.host.querySelector('[data-reset-mirror-preference]').click())
  assert.equal(choice().value, 'default')
  assert.doesNotMatch(f.host.textContent, /androidQualityApply/)
})

test('an unsupported saved quality can be reset before the first Android frame', async t => {
  const f = await fixture(t)
  let resets = 0
  f.main.resetMirrorPreference = async () => { resets++ }
  await act(async () => f.listeners.get('nativeMirrorState')({ id: 'owned-session', state: 'error',
    quality: { requested: 'detail', failure: 'startup' } }))
  const alert = f.host.querySelector('[role="alert"]')
  assert.match(alert.textContent, /androidQualityFailed/)
  await act(async () => [...alert.querySelectorAll('button')].find(b => b.textContent === 'mirrorPreferenceReset').click())
  assert.equal(resets, 1)
  assert.deepEqual(f.inputs, [])
})

test('iPhone video failure offers screenshots and reset, warning on a failed preference write', async t => {
  const f = await fixture(t, 'ios', 'usb')
  let resets = 0
  f.main.resetMirrorPreference = async () => { resets++ }
  const update = preferenceStatus => act(async () => f.listeners.get('nativeMirrorState')({
    id: 'owned-session', state: 'running', videoMode: 'video-error', preferenceStatus,
  }))
  await update('temporary')
  assert.match(f.host.textContent, /plusIosVideoFailed/)
  assert.match(f.host.textContent, /mirrorPreferenceTemporary/)
  assert.ok(f.host.querySelector('option[value="screenshot"]'))
  await act(async () => f.host.querySelector('[data-reset-mirror-preference]').click())
  assert.equal(resets, 1)
  await update('failed')
  assert.match(f.host.textContent, /settingsSaveFailed/)
  assert.doesNotMatch(f.host.textContent, /mirrorPreferenceTemporary/)
})

async function audioFixture(t) {
  const reads = [], calls = [], closed = []
  const f = await fixture(t, 'android', 'usb', { AudioContext: class {
    createGain() { return { connect() {}, disconnect() {}, gain: { value: 1 } } }
    async resume() {}
    async close() { closed.push(this) }
  } })
  f.main.androidPlaybackPreferences = () => new Promise(resolve => reads.push(resolve))
  f.main.androidAudio = async enabled => {
    calls.push(enabled)
    f.listeners.get('androidAudioState')(enabled ? 'playing' : 'off')
  }
  const click = key => act(async () => [...f.host.querySelectorAll('button')].find(b => b.textContent === key).click())
  return { ...f, reads, calls, closed, click }
}
test('Android waits for local levels and never starts forwarding after cancellation or disconnect', async t => {
  const f = await audioFixture(t)
  const { reads, calls, closed, click } = f
  await click('androidSoundEnable')
  assert.deepEqual(calls, [])
  await click('androidSoundDisable')
  await click('androidSoundEnable')
  await act(async () => reads[0]({ volume: 20, muted: true }))
  assert.deepEqual(calls, [false])
  await act(async () => f.listeners.get('nativeMirrorState')({ id: 'owned-session', state: 'disconnected' }))
  await act(async () => reads[1]({ volume: 50, muted: false }))
  assert.deepEqual(calls, [false, false])
  assert.equal(closed.length, 2)
})

test('temporary playback never saves, and write failures leave local controls available', async t => {
  const { main, host, reads, calls, click } = await audioFixture(t)
  await click('androidSoundEnable')
  await act(async () => reads[0](null))
  assert.match(host.textContent, /androidSoundTemporary/)
  const volume = () => host.querySelector('input[aria-label="androidSoundVolume"]').value
  assert.equal(volume(), '100')
  await click('androidSoundMute')
  await click('androidSoundReset')
  assert.equal(reads.length, 1)
  await click('androidSoundDisable')
  await click('androidSoundEnable')
  await act(async () => reads[1]({ volume: 45, muted: true }))
  main.androidPlaybackPreferences = async () => { throw Error('read only') }
  await click('androidSoundUnmute')
  assert.match(host.textContent, /settingsSaveFailed/)
  main.androidPlaybackPreferences = async next => next === null && { volume: 100, muted: false }
  await click('androidSoundReset')
  assert.doesNotMatch(host.textContent, /settingsSaveFailed|androidSoundTemporary/)
  assert.equal(volume(), '100')
  assert.deepEqual(calls, [true, false, true])
})

for (const platform of ['android', 'ios']) test(platform + ' exposes the pin before the first frame', async t => {
  const f = await fixture(t, platform, 'usb', {}, { state: 'starting' })
  const pin = f.host.querySelector('button[aria-label="alwaysOnTop"]')
  assert.equal(pin.disabled, false)
  assert.equal(pin.getAttribute('aria-pressed'), 'false')
  await act(async () => pin.click())
  assert.equal(pin.getAttribute('aria-pressed'), 'true')
  assert.deepEqual(f.inputs, [])
})
test('Android USB waiting on initial load opens no backend and cancels only the retained session', async t => {
  const f = await fixture(t, 'android', 'usb', {}, { state: 'waiting' })
  const stops = []
  f.main.stopMirrorSession = async id => { stops.push(id) }
  assert.equal(f.opens.length, 0)
  assert.equal(f.listeners.has('automationFrameRequest'), false)
  assert.match(f.host.querySelector('[role=status]').textContent, /plusAndroidUsbWaiting/)
  assert.match(f.host.textContent, /plusAndroidUsbWaitHint/)
  assert.doesNotMatch(f.host.textContent, /retry|plusReconnectControl/)
  assert.equal(f.host.querySelector('canvas, textarea, #android-mirror-tools'), null)
  const drop = new window.Event('drop', { bubbles: true, cancelable: true })
  drop.dataTransfer = { files: [{ name: 'old.apk' }], types: ['Files'] }
  await act(async () => f.host.querySelector('main').dispatchEvent(drop))
  assert.ok(drop.defaultPrevented)
  assert.deepEqual(f.installs, [])
  await act(async () => f.host.querySelector('[data-action="cancel-usb-wait"]').click())
  assert.deepEqual(stops, ['owned-session'])
  assert.equal(f.opens.length, 0)
})

test('Android USB waiting retires old gestures, delayed frames, input errors and connection events', async t => {
  const f = await fixture(t, 'android', 'usb'), canvas = f.host.querySelector('canvas')
  const input = Promise.withResolvers()
  f.main.nativeMirrorInput = async message => { f.inputs.push(message); await input.promise }
  canvas.setPointerCapture = () => {}
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 200 })
  let draws = 0
  canvas.getContext = () => ({ drawImage() { draws++ } })
  const packet = { sessionId: 'owned-session', sequence: 1, timestamp: 0, data: new Uint8Array([1]), geometryEpoch: 5 }
  const frame = { displayWidth: 480, displayHeight: 800, timestamp: 1, close() {} }
  await act(async () => f.listeners.get('nativeMirrorFrame')(packet))
  await act(async () => f.outputs[0](frame))
  await act(async () => pointer(canvas, 'pointerdown', 50, 100))
  await act(async () => f.listeners.get('nativeMirrorState')({ id: 'owned-session', state: 'waiting' }))
  const presented = f.frameStates.length
  await act(async () => {
    input.reject(Error('old transport'))
    window.dispatchEvent(new window.Event('blur'))
    pointer(canvas, 'pointerup', 50, 100)
    for (const state of ['error', 'disconnected', 'starting', 'running'])
      f.listeners.get('nativeMirrorState')({ id: 'owned-session', state })
    f.listeners.get('nativeMirrorFrame')({ ...packet, sequence: 2 })
    f.outputs[0](frame)
  })
  assert.equal(f.listeners.has('automationFrameRequest'), false)
  assert.equal(f.frameStates.length, presented)
  assert.equal(draws, 1)
  assert.equal(f.decoded.length, 1)
  assert.deepEqual(f.inputs.map(input => input.action), ['down'])
  assert.equal(f.host.querySelector('canvas, textarea, #android-mirror-tools'), null)
  assert.ok(f.host.querySelector('[data-action="cancel-usb-wait"]'))
  assert.doesNotMatch(f.host.textContent, /plusNativeInputError|retry/)
  assert.equal(f.opens.length, 1)
})

test('Android USB waiting survives a delayed open rejection without offering a reconnect', async t => {
  const f = await fixture(t, 'android', 'usb', {}, { state: 'error' })
  const open = Promise.withResolvers()
  f.main.nativeMirrorOpen = () => open.promise
  await act(async () => f.host.querySelector('[role=alert] button').click())
  await act(async () => f.listeners.get('nativeMirrorState')({ id: 'owned-session', state: 'waiting' }))
  await act(async () => open.reject(Error('old open')))
  assert.ok(f.host.querySelector('[data-action="cancel-usb-wait"]'))
  assert.doesNotMatch(f.host.textContent, /plusConnectionFailed|retry/)
})

test('Android USB waiting cancels pending playback and a fresh document starts with input disabled', async t => {
  const old = await audioFixture(t)
  await old.click('androidSoundEnable')
  await act(async () => old.listeners.get('nativeMirrorState')({ id: 'owned-session', state: 'waiting' }))
  const next = await fixture(t, 'android', 'usb', {}, { state: 'starting' })
  await act(async () => old.reads[0]({ volume: 50, muted: false }))
  assert.deepEqual(old.calls, [false])
  assert.equal(old.closed.length, 1)
  assert.equal(old.listeners.has('androidRecordingState'), false)
  assert.equal(next.opens.length, 1)
  assert.equal(next.host.querySelector('textarea'), null)
  const home = next.host.querySelector('[aria-label=home]')
  assert.ok(home.disabled)
  await act(async () => home.click())
  assert.deepEqual(next.inputs, [])
  const canvas = next.host.querySelector('canvas')
  canvas.getContext = () => ({ drawImage() {} })
  await act(async () => next.listeners.get('nativeMirrorFrame')({
    sessionId: 'owned-session', sequence: 1, timestamp: 0, data: new Uint8Array([1]), geometryEpoch: 2,
  }))
  assert.ok(home.disabled)
  await act(async () => next.outputs[0]({ displayWidth: 480, displayHeight: 800, timestamp: 1, close() {} }))
  await act(async () => next.listeners.get('nativeMirrorState')({ id: 'owned-session', state: 'running' }))
  await act(async () => home.click())
  assert.deepEqual(next.inputs.map(message => [message.keyCode, message.display.geometryEpoch]), [[3, 2]])
})

test('an unconfirmed stop offers to retry the stop without opening another native backend', async t => {
  const f = await fixture(t, 'ios', 'usb')
  const stops = []
  f.main.stopMirrorSession = async id => { stops.push(id) }
  await act(async () => f.listeners.get('nativeMirrorState')({
    id: 'owned-session', state: 'error', cleanupOnly: true, connectionIssue: 'ios-wda',
  }))
  const notice = f.host.querySelector('[role="alert"]')
  assert.match(notice?.textContent || '', /plusStopFailed/)
  await act(async () => notice.querySelector('button').click())
  assert.deepEqual(stops, ['owned-session'])
  assert.equal(f.opens.length, 1)
})
test('decoded dimensions fit the window once and again on screen rotation', async t => {
  const f = await fixture(t), canvas = f.host.querySelector('canvas')
  canvas.getBoundingClientRect = () => ({ width: window.innerWidth - 16, height: window.innerHeight - 180 })
  canvas.getContext = () => ({ drawImage() {} })
  await act(async () => f.listeners.get('nativeMirrorFrame')({ sessionId: 'owned-session', sequence: 1, timestamp: 0, data: new Uint8Array([1]) }))
  let closed = 0
  for (const [displayWidth, displayHeight] of [[1080, 2340], [1080, 2340], [2340, 1080]]) {
    await act(async () => f.outputs[0]({ displayWidth, displayHeight, close() { closed++ } }))
  }
  assert.deepEqual(f.fits, [[1080, 2340, 180, 16], [2340, 1080, 180, 16]])
  assert.equal(closed, 3)
  assert.deepEqual(f.frameStates.filter(s=>s.state==='presented').map(s=>[s.metadata.width,s.metadata.height]),[[1080,2340],[2340,1080]])
})
test('Android performance requests count completed canvas draws and invalidate decode failures', async t => {
  const f = await fixture(t)
  const reports = []
  f.main.androidDraws = async (...args) => reports.push(args)
  f.host.querySelector('canvas').getContext = () => ({ drawImage() {} })
  const read = () => f.listeners.get('androidDrawRequest')('token')
  await act(async () => f.listeners.get('nativeMirrorFrame')({ sessionId: 'owned-session', sequence: 1, timestamp: 0, data: new Uint8Array([1]) }))
  read()
  await act(async () => f.outputs[0]({ displayWidth: 40, displayHeight: 80, timestamp: 1, close() {} }))
  read()
  read()
  await act(async () => f.decoderErrors[0](Error('test decode failure')))
  read()
  assert.deepEqual(reports, [['token', 0, 0], ['token', 1, 1], ['token', 1, 1], ['token', 0, 1]])
})

function pointer(canvas, type, x, y, pointerId = 1) {
  const event = new window.Event(type, { bubbles: true, cancelable: true })
  Object.assign(event, { clientX: x, clientY: y, screenX: x + 30, screenY: y + 40, pointerId, isPrimary: pointerId === 1, button: 0 })
  canvas.dispatchEvent(event)
}
test('opacity follows the current host, restores it and explains unsupported platforms', async t => {
  const f = await fixture(t)
  const control = () => f.host.querySelector('[data-mirror-opacity]')
  const requests = []
  f.main.mirrorOpacity = async change => {
    requests.push(change)
    f.listeners.get('mirrorOpacityChanged')({ windowId: 11, percent: change?.percent ?? 55 })
  }
  await act(async () => f.listeners.get('mergedMirrorLabel')({}))
  assert.equal(control().value, '55')
  const set = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set
  await act(async () => {
    set.call(control(), '40')
    control().dispatchEvent(new window.Event('input', { bubbles: true }))
  })
  assert.equal(control().getAttribute('aria-valuetext'), '40%')
  await act(async () => f.host.querySelector('[data-reset-opacity]').click())
  assert.deepEqual(Array.from(requests, r => r && [r.windowId, r.percent]), [undefined, [11, 40], [11, 100]])
  assert.equal(control().value, '100')
  await act(async () => f.listeners.get('mirrorOpacityChanged')({ windowId: 11, percent: null }))
  assert.equal(control(), null)
  assert.match(f.host.textContent, /mirrorOpacityUnsupported/)
  assert.deepEqual(f.inputs, [])
})

for (const platform of ['android', 'ios']) test(platform + ' borderless controls move and resize only the current window', async t => {
  const f = await fixture(t, platform, 'usb')
  const query = selector => document.querySelector(selector)
  const toggle = query('[aria-controls="' + platform + '-mirror-tools"]')
  const frame = f.listeners.get('mirrorFrameChanged')
  const calls = [], captured = []
  const openCount = f.opens.length
  let opacityReads = 0
  f.main.mirrorOpacity = async () => { opacityReads++ }
  f.main.mirrorFrame = async ({ action, windowId, x, y }) => {
    calls.push([action, windowId, x, y])
    if (action === 'enter' || action === 'exit') frame({ windowId, borderless: action === 'enter' })
  }
  await act(async () => toggle.click())
  await act(async () => query('[data-enter-borderless]').click())
  assert.equal(toggle.getAttribute('aria-expanded'), 'false')
  assert.equal(document.activeElement, toggle)
  assert.ok(query('html[data-mirror-borderless]'))
  const move = query('[data-move-mirror]')
  assert.equal(move.closest('[inert]'), null)
  assert.equal(move.getAttribute('aria-label'), 'mirrorFrameMove')
  move.setPointerCapture = id => captured.push(id)
  await act(async () => {
    pointer(move, 'pointerdown', 2, 3, 2)
    pointer(move, 'pointerdown', 5, 9)
    pointer(move, 'pointermove', 8, 12, 2)
    pointer(move, 'pointermove', 11, 13)
    pointer(move, 'pointerup', 11, 13)
    pointer(move, 'lostpointercapture', 11, 13)
    frame({ windowId: 12, borderless: true })
  })
  const resize = query('[data-resize-mirror]')
  resize.setPointerCapture = id => captured.push(id)
  await act(async () => {
    pointer(resize, 'pointerdown', 0, 2)
    pointer(resize, 'pointercancel', 1, 2)
    pointer(resize, 'pointermove', 3, 4)
    resize.dispatchEvent(new window.KeyboardEvent('keydown', { bubbles: true, key: 'ArrowLeft' }))
    resize.click()
  })
  assert.deepEqual(captured, [1, 1])
  await act(async () => toggle.click())
  assert.equal(toggle.getAttribute('aria-expanded'), 'true')
  await act(async () => toggle.dispatchEvent(new window.KeyboardEvent('keydown', { bubbles: true, key: 'Escape' })))
  assert.equal(toggle.getAttribute('aria-expanded'), 'false')
  await act(async () => query('[data-exit-borderless]').click())
  assert.equal(query('html[data-mirror-borderless]'), null)
  assert.equal(query('[data-exit-borderless]'), null)
  assert.ok(query('[data-enter-borderless]'))
  assert.equal(document.activeElement, toggle)
  assert.equal(opacityReads, 3)
  assert.deepEqual(calls, [
    ['enter', 8, undefined, undefined], ['move', 8, 35, 49], ['drag', 8, 41, 53], ['end', 8, undefined, undefined],
    ['resize', 12, 30, 42], ['end', 12, undefined, undefined], ['shrink', 12, undefined, undefined],
    ['grow', 12, undefined, undefined], ['exit', 12, undefined, undefined],
  ])
  assert.equal(f.opens.length, openCount)
  assert.deepEqual(f.inputs, [])
})

test('wireless Android keeps manual controls, blocks file drops and requires a fresh selection', async t => {
  const f = await fixture(t, 'android', 'network', {}, { state: 'running',
    temporaryAndroid: { transport: 'network', endpoint: '192.0.2.8:5555', attachment: 9 } })
  const panel = f.host.querySelector('#android-mirror-tools')
  assert.deepEqual([...panel.querySelectorAll('button[aria-label]')].map(b => b.getAttribute('aria-label')),
    ['back', 'home', 'volumeUp', 'volumeDown', 'alwaysOnTop'])
  assert.equal(panel.querySelector('select, [data-reset-mirror-preference]'), null)
  await act(async () => panel.querySelector('[aria-label=back]').click())
  assert.equal(f.inputs[0].keyCode, 4)
  const event = new window.Event('drop', { bubbles: true, cancelable: true })
  event.dataTransfer = { files: [{ name: 'example.apk', path: '/example.apk' }], types: ['Files'] }
  await act(async () => f.host.querySelector('canvas').dispatchEvent(event))
  assert.equal(event.defaultPrevented, true)
  assert.deepEqual(f.installs, [])
  await act(async () => f.listeners.get('nativeMirrorState')({ id: 'owned-session', state: 'disconnected' }))
  assert.match(f.host.textContent, /plusWirelessReselect/)
  assert.doesNotMatch(f.host.textContent, /retry|plusReconnectControl/)
  assert.deepEqual(f.frameStates, [])
  assert.equal(f.opens.length, 1)
})
test('Android mirror toolbar sends device keys only while connected', async t => {
  const f = await fixture(t, 'android', 'usb', {}, { state: 'starting' })
  const toggle = document.querySelector('[aria-controls="android-mirror-tools"]')
  const panel = f.host.querySelector('#android-mirror-tools')
  assert.equal(panel.hasAttribute('inert'), true)
  await act(async () => toggle.click())
  const buttons = Array.from(panel.querySelectorAll('button[aria-label]'))
  const report = buttons.pop()
  const rewind = buttons.pop()
  assert.equal(rewind.getAttribute('aria-label'), 'rewindStart')
  assert.equal(rewind.disabled, true)
  assert.equal(buttons.pop().getAttribute('aria-label'), 'reportStart')
  const pin = buttons.pop()
  assert.equal(pin.getAttribute('aria-label'), 'alwaysOnTop')
  assert.equal(pin.disabled, false)
  assert.equal(report.getAttribute('aria-label'), 'reportTitle')
  assert.equal(report.disabled, false)
  assert.deepEqual(buttons.map(b => b.getAttribute('aria-label')), ['back', 'home', 'volumeUp', 'volumeDown'])
  assert.ok(buttons.every(b => b.disabled))
  await act(async () => f.listeners.get('nativeMirrorState')({ id: 'owned-session', state: 'running' }))
  assert.equal(rewind.disabled, false)
  await act(async () => buttons.forEach(b => b.click()))
  assert.deepEqual(f.inputs.map(input => [input.type, input.keyCode]), [['key', 4], ['key', 3], ['key', 24], ['key', 25]])
  assert.equal(panel.querySelector('select').value, 'default')
  await act(async () => f.listeners.get('nativeMirrorState')({ id: 'owned-session', state: 'disconnected' }))
  assert.ok(buttons.every(b => b.disabled))
  assert.equal(rewind.disabled, true)
  assert.equal(pin.disabled, false)
  f.main.reportDetails = async () => ({ client: '1.2.3', disconnected: true })
  await act(async () => report.click())
  assert.match(document.querySelector('dialog pre').textContent, /reportDisconnected/)
  assert.equal(f.inputs.length, 4)
})

test('a delayed opt-in cannot start recording on the next connection', async t => {
  const pending = Promise.withResolvers()
  const calls = []
  let surfaces = 0
  const f = await fixture(t, 'android', 'usb', {
    OffscreenCanvas: class { constructor() { surfaces++ } },
  })
  f.main.setReportRewind = async enabled => {
    calls.push(enabled)
    if (enabled) return pending.promise
  }
  const button = f.host.querySelector('button[aria-label="rewindStart"]')
  await act(async () => button.click())
  assert.ok(button.disabled)
  for (const state of ['disconnected', 'running']) {
    await act(async () => f.listeners.get('nativeMirrorState')({ id: 'owned-session', state }))
  }
  await act(async () => pending.resolve('old'))
  assert.deepEqual(calls, [true, false])
  assert.equal(surfaces, 0)
  assert.equal(button.getAttribute('aria-pressed'), 'false')
  assert.equal(button.disabled, false)
})

for (const platform of ['android', 'ios']) test(`${platform} canvas forwards Tab and Shift+Tab focuses the tools button`, async t => {
  const f = await fixture(t, platform, 'usb')
  const canvas = f.host.querySelector('canvas')
  const toggle = document.querySelector(`[aria-controls="${platform}-mirror-tools"]`)
  assert.equal(canvas.getAttribute('aria-description'), 'mirrorToolbarShortcut')
  canvas.focus()
  const pressTab = shiftKey => {
    const event = new window.KeyboardEvent('keydown', { key: 'Tab', shiftKey, bubbles: true, cancelable: true })
    document.activeElement.dispatchEvent(event)
    return event.defaultPrevented
  }
  await act(async () => assert.equal(pressTab(false), true))
  assert.ok(document.activeElement === f.host.querySelector('textarea'))
  await act(async () => assert.equal(pressTab(true), true))
  assert.ok(document.activeElement === toggle)
  canvas.focus()
  assert.equal(document.activeElement, f.host.querySelector('textarea'))
  for (const state of ['starting', 'disconnected']) {
    await act(async () => f.listeners.get('nativeMirrorState')({ id: 'owned-session', state }))
    canvas.focus()
    await act(async () => assert.equal(pressTab(false), false))
    await act(async () => assert.equal(pressTab(true), true))
    assert.ok(document.activeElement === toggle)
  }
  assert.deepEqual(f.inputs.map(input => input.keyCode), [61])
})

for (const platform of ['android', 'ios']) test(`${platform} becoming ready transfers canvas focus but leaves the toolbar alone`, async t => {
  const f = await fixture(t, platform, 'usb', {}, { state: 'starting' })
  const state = value => act(async () => f.listeners.get('nativeMirrorState')({ id: 'owned-session', state: value }))
  const canvas = f.host.querySelector('canvas')
  canvas.focus()
  assert.equal(document.activeElement, canvas)
  await state('running')
  assert.ok(document.activeElement === f.host.querySelector('textarea'))
  await act(async () => {
    for (const key of ['a', 'ArrowLeft', 'Tab']) {
      document.activeElement.dispatchEvent(new window.KeyboardEvent('keydown', { bubbles: true, key }))
    }
  })
  assert.deepEqual(f.inputs.map(i => i.text ?? i.keyCode), platform === 'android' ? ['a', 21, 61] : ['a', 61])
  await state('disconnected')
  const toggle = document.querySelector(`[aria-controls="${platform}-mirror-tools"]`)
  await act(async () => toggle.focus())
  await state('running')
  assert.ok(document.activeElement === toggle)
})

function keyboard(f) {
  f.host.querySelector('canvas').focus()
  const area = f.host.querySelector('textarea')
  assert.ok(area && document.activeElement === area)
  return {
    area,
    key: (key, options = {}) => area.dispatchEvent(new window.KeyboardEvent('keydown', { bubbles: true, key, ...options })),
    compose: (type, data = '') => area.dispatchEvent(new window.CompositionEvent(type, { bubbles: true, data })),
    input(data, isComposing = false) {
      area.value = data
      area.dispatchEvent(new window.InputEvent('input', { bubbles: true, data, isComposing }))
    },
  }
}

function paste(area, text) {
  const event = new window.Event('paste', { bubbles: true, cancelable: true })
  event.clipboardData = { getData(type) { assert.equal(type, 'text/plain'); return text } }
  area.dispatchEvent(event)
  assert.ok(event.defaultPrevented)
}
const multiline = '电脑 A1\nsecond line 👋'
for (const platform of ['android', 'ios']) test(`${platform} keyboard and native menu paste once, validate plain text and leave no local value`, async t => {
  const f = await fixture(t, platform, 'usb')
  const { area, key, input } = keyboard(f)
  for (const options of [{ ctrlKey: true }, { metaKey: true }, null]) {
    await act(async () => {
      if (options) key('v', options)
      paste(area, multiline)
      input(multiline)
    })
  }
  assert.equal(area.value, '')
  assert.deepEqual(f.inputs.map(i => [i.type, i.paste, i.text]), Array(3).fill(['text', true, multiline]))
  assert.deepEqual(f.notices, platform === 'android' ? Array(3).fill('nativePasteAndroid') : [])
  f.notices.length = 0
  await act(async () => {
    for (const bad of ['', 'x\0y', '👋'.repeat(8193)]) paste(area, bad)
    paste(area, '👋'.repeat(8192))
  })
  assert.deepEqual(f.notices.slice(0, 3),
    ['nativePastePlainText', 'nativePastePlainText', 'nativePasteTooLong'])
  assert.equal(f.inputs.length, 4)
  assert.equal(f.inputs.at(-1).text.length, 16384)
})

test('context menu reads only on command and discards a late clipboard result after a focus or connection change', async t => {
  const f = await fixture(t)
  const other = await fixture(t, 'ios', 'usb')
  const reads = []
  Object.defineProperty(window.navigator, 'clipboard', { configurable: true, value: {
    readText() { const result = Promise.withResolvers(); reads.push(result); return result.promise },
  } })
  t.after(() => { delete window.navigator.clipboard })
  const open = () => {
    f.host.querySelector('canvas').dispatchEvent(new window.MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
    return f.menus.at(-1)
  }
  const abandoned = open()
  assert.equal(abandoned.items[0].label, 'nativePasteAndroidMenu')
  keyboard(other)
  assert.equal(abandoned.current(), false)
  await abandoned.items[0].click()
  assert.equal(reads.length, 0)
  const state = value => f.listeners.get('nativeMirrorState')({ id: 'owned-session', state: value })
  for (const interrupt of [
    () => { keyboard(other); keyboard(f) },
    () => { window.dispatchEvent(new window.Event('blur')); keyboard(f) },
    () => { state('disconnected'); state('running') },
  ]) {
    const pending = open().items[0].click()
    await act(async () => interrupt())
    reads.at(-1).resolve(multiline)
    await pending
    assert.equal(f.inputs.length + other.inputs.length, 0)
  }
  const denied = open().items[0].click()
  reads.at(-1).reject(Error('sensitive'))
  await denied
  assert.deepEqual(f.notices, ['nativePasteDenied'])
  const valid = open().items[0].click()
  reads.at(-1).resolve(multiline)
  await valid
  assert.equal(reads.length, 5)
  assert.deepEqual(f.inputs.map(i => i.text), [multiline])
  assert.equal(other.inputs.length, 0)
})

for (const format of ['png', 'h264']) test(`iPhone ${format} replacement at the same size expires a pending clipboard read`, async t => {
  const f = await fixture(t, 'ios', 'usb', {
    Blob, createImageBitmap: async () => ({ width: 390, height: 844, close() {} }),
  })
  const canvas = f.host.querySelector('canvas')
  canvas.getContext = () => ({ drawImage() {} })
  const frame = async geometryEpoch => {
    await act(async () => f.listeners.get('nativeMirrorFrame')({
      sessionId: 'owned-session', sequence: geometryEpoch, timestamp: geometryEpoch, geometryEpoch, format, data: Uint8Array.of(1),
    }))
    if (format === 'h264') await act(async () => f.outputs.at(-1)({ displayWidth: 390, displayHeight: 844, close() {} }))
  }
  const read = Promise.withResolvers()
  Object.defineProperty(window.navigator, 'clipboard', { configurable: true, value: { readText: () => read.promise } })
  t.after(() => { delete window.navigator.clipboard })
  await frame(1)
  canvas.dispatchEvent(new window.MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
  const pending = f.menus.at(-1).items[0].click()
  await frame(2)
  read.resolve(multiline)
  await pending
  assert.deepEqual(f.acks, [1, 2])
  assert.equal(f.inputs.length, 0)
  await act(async () => paste(keyboard(f).area, multiline))
  assert.deepEqual(f.inputs.map(i => i.display.geometryEpoch), [2])
})

test('iPhone blur drops queued pastes and cancels only pending writes in the main process', async t => {
  const f = await fixture(t, 'ios', 'usb')
  const { area } = keyboard(f)
  const gate = Promise.withResolvers()
  f.main.nativeMirrorInput = async input => {
    f.inputs.push(input)
    if (input.type === 'text') await gate.promise
  }
  await act(async () => {
    paste(area, 'first')
    paste(area, 'queued')
    area.blur()
    gate.resolve()
  })
  assert.deepEqual(f.inputs.map(input => input.text ?? input.type), ['first', 'cancelPaste'])
})

for (const platform of ['android', 'ios']) test(`${platform} commits each composition once on either side of the final input`, async t => {
  const f = await fixture(t, platform, 'usb')
  const { area, key, compose, input } = keyboard(f)
  const text = '投屏测试 A1'
  for (const before of [true, false]) {
    const count = f.inputs.length
    await act(async () => {
      key('t', { keyCode: 229 })
      compose('compositionstart')
      input('tou', true)
      key('Backspace')
      key('ArrowDown')
      key('Enter', { isComposing: true })
      if (before) input(text)
    })
    assert.equal(f.inputs.length, count)
    await act(async () => {
      compose('compositionend', text)
      if (!before) input(text)
      key('Enter', { keyCode: 229 })
      input(text)
      compose('compositionend', text)
      await settleComposition()
    })
    assert.equal(f.inputs.length, count + 1)
    assert.equal(f.inputs.at(-1).text, text)
    assert.equal(f.inputs.at(-1).composition, true)
    assert.equal(area.value, '')
  }
  await act(async () => {
    compose('compositionstart')
    input('qu', true)
    key('Escape')
    compose('compositionend')
    key('A')
    key('ArrowLeft')
  })
  assert.equal(area.value, '')
  assert.deepEqual(f.inputs.map(i => i.text ?? i.keyCode), [text, text, 'A', ...(platform === 'android' ? [21] : [])])
})

test('native IME discards candidates across panes, tools, window blur and rapid reconnect', async t => {
  const a = await fixture(t, 'android', 'usb')
  const b = await fixture(t, 'ios', 'usb')
  const state = value => a.listeners.get('nativeMirrorState')({ id: 'owned-session', state: value })
  for (const interrupt of [
    () => keyboard(b).compose('compositionend', 'old'),
    () => document.querySelector('[aria-controls="android-mirror-tools"]').click(),
    () => window.dispatchEvent(new window.Event('blur')),
    () => { state('disconnected'); state('running') },
  ]) {
    const editor = keyboard(a)
    await act(async () => {
      editor.compose('compositionstart')
      editor.input('old', true)
      interrupt()
    })
    assert.equal(editor.area.value, '')
    await act(async () => {
      editor.compose('compositionend', 'old')
      editor.input('old')
    })
    assert.equal(a.inputs.length + b.inputs.length, 0)
  }
  const next = keyboard(b)
  await act(async () => {
    next.compose('compositionstart')
    next.compose('compositionend', 'new')
    await settleComposition()
  })
  assert.deepEqual(b.inputs.map(i => i.text), ['new'])
})

for (const platform of ['android', 'ios']) test(`${platform} ignores Chromium's implicit composition end before blur or replacement`, async t => {
  const f = await fixture(t, platform, 'usb')
  const state = value => f.listeners.get('nativeMirrorState')({ id: 'owned-session', state: value })
  for (const interrupt of [
    () => window.dispatchEvent(new window.Event('blur')),
    () => document.querySelector(`[aria-controls="${platform}-mirror-tools"]`).focus(),
    () => { state('disconnected'); state('running') },
  ]) {
    const editor = keyboard(f)
    await act(async () => {
      editor.compose('compositionstart')
      editor.input('tou', true)
      editor.compose('compositionend', 'tou')
      editor.key('Alt')
      editor.key('Meta')
      interrupt()
      keyboard(f)
      await settleComposition()
    })
    assert.deepEqual(f.inputs, [])
  }
  const editor = keyboard(f)
  await act(async () => {
    for (const text of ['投', '屏']) {
      editor.compose('compositionstart')
      editor.compose('compositionend', text)
    }
    editor.key('A')
    editor.compose('compositionstart')
    editor.compose('compositionend', '测')
    paste(editor.area, '试')
    await settleComposition()
  })
  assert.deepEqual(f.inputs.map(i => i.text), ['投', '屏', 'A', '测', '试'])
})

for (const reset of ['decode failure', 'backpressure reset']) test('Android resumes automation capture on a new keyframe after same-stream ' + reset, async t => {
  const { EventEmitter } = require('node:events')
  const { AutomationController } = require('./helpers/load-automation.cjs')('src/main/automation/controller.ts')
  const f = await fixture(t, 'android', 'usb', { Uint8Array })
  const canvas = f.host.querySelector('canvas')
  canvas.getContext = () => ({ drawImage() {} })
  canvas.toBlob = done => {
    const png = Buffer.alloc(24)
    Buffer.from([137,80,78,71,13,10,26,10]).copy(png)
    png.write('IHDR', 12)
    png.writeUInt32BE(canvas.width, 16)
    png.writeUInt32BE(canvas.height, 20)
    done(new Blob([png]))
  }
  const target = { key: 'android:a', platform: 'android', name: 'Phone' }
  const ctx = () => ({ clientId: 'a', deadline: Date.now() + 2000, signal: new AbortController().signal })
  const handlers = new Map()
  const webContents = Object.assign(new EventEmitter(), {
    mainFrame: {}, isDestroyed: () => false, send: (channel, request) => f.listeners.get(channel)(request),
  })
  let paintedSequence = 0
  f.main.nativeMirrorAck = async (sequence, painted) => { if (painted === true) paintedSequence = sequence }
  const controller = new AutomationController({
    instanceId: 'test', ipc: { handle: (name, callback) => handlers.set(name, callback) },
    discover: async () => ({ targets: [target], errors: [] }),
    open: async () => controller.attach({ target, gui: false, hasPaintedDisplay: display => paintedSequence > 0 && display.geometryEpoch === 5,
      window: { webContents, isDestroyed: () => false }, close() {} }),
  })
  const { sessionId } = await controller.start(target.key, ctx())
  for (const channel of ['automationFrameState', 'automationFrameResult']) {
    f.main[channel] = async (...args) => handlers.get(channel)({ sender: webContents, senderFrame: webContents.mainFrame }, ...args)
  }
  const packet = sequence => act(async () => f.listeners.get('nativeMirrorFrame')({
    sessionId: 'owned-session', sequence, geometryEpoch: 5, data: new Uint8Array([1]),
    reset: sequence === 1, keyFrame: sequence !== 2,
  }))
  const paint = timestamp => act(async () => f.outputs[0]({ displayWidth: 480, displayHeight: 800, timestamp, close() {} }))
  await packet(1)
  assert.equal(paintedSequence, 0)
  await paint(1)
  assert.equal(paintedSequence, 1)
  assert.equal(controller.sessions.get(sessionId).state, 'running')
  const first = (await controller.capture(sessionId, {}, ctx())).frame
  assert.equal(first.geometryEpoch, 5)
  await packet(2)
  if (reset === 'backpressure reset') {
    await act(async () => f.decoderResets[0]())
    assert.doesNotMatch(f.host.textContent, /plusVideoRecovering/)
    assert.deepEqual(f.videos, [])
  } else await act(async () => f.decoderErrors[0](Error('synthetic decoder failure')))
  assert.equal(controller.sessions.get(sessionId).state, 'starting')
  await assert.rejects(controller.input(sessionId, { type: 'tap', x: 1, y: 1 }, first.frameId, ctx()), { code: 'UNAVAILABLE' })
  paintedSequence = 0
  await packet(3)
  await paint(3)
  assert.equal(paintedSequence, 3)
  assert.equal(controller.sessions.get(sessionId).state, 'running')
  const recovered = (await controller.capture(sessionId, {}, ctx())).frame
  assert.equal(recovered.sequence, 2)
  assert.equal(recovered.geometryEpoch, 5)
  assert.notEqual(recovered.generation, first.generation)
  await assert.rejects(controller.input(sessionId, { type: 'tap', x: 1, y: 1 }, first.frameId, ctx()), { code: 'INVALID_ARGUMENT' })
  assert.doesNotMatch(f.host.textContent, /plusVideoRecovering/)
  assert.equal(f.outputs.length, 1)
})

for (const state of ['disconnected', 'error', 'stopping']) test(`late native frames cannot revive a ${state} session`, async t => {
  const f = await fixture(t)
  f.host.querySelector('canvas').getContext = () => ({ drawImage() {} })
  const packet = { sessionId: 'owned-session', sequence: 1, geometryEpoch: 5, data: new Uint8Array([1]), reset: true }
  await act(async () => f.listeners.get('nativeMirrorFrame')(packet))
  await act(async () => f.listeners.get('nativeMirrorFrame')({ ...packet, sequence: 2 }))
  const paint = i => act(async () => f.outputs[i]({ displayWidth: 480, displayHeight: 800, close() {} }))
  await paint(0)
  assert.ok(!f.frameStates.some(report => report.state === 'presented'))
  await act(async () => f.listeners.get('nativeMirrorState')({ id: 'owned-session', state }))
  const count = f.frameStates.length
  await paint(1)
  await act(async () => f.listeners.get('nativeMirrorFrame')({ ...packet, sequence: 3 }))
  assert.equal(f.outputs.length, 2)
  assert.equal(f.frameStates.length, count)
})

test('native Android canvas maps content coordinates and ignores another pointer during a drag', async t => {
  const f = await fixture(t), canvas = f.host.querySelector('canvas')
  canvas.setPointerCapture = () => {}
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 200 })
  canvas.getContext = () => ({ drawImage() {} })
  const packet = { sessionId: 'owned-session', sequence: 1, timestamp: 0, data: new Uint8Array([1]), geometryEpoch: 5 }
  await act(async () => f.listeners.get('nativeMirrorFrame')(packet))
  await act(async () => f.outputs[0]({ displayWidth: 480, displayHeight: 800, close() {} }))
  await act(async () => pointer(canvas, 'pointerdown', 50, 100))
  assert.equal(f.inputs[0].action, 'down')
  assert.deepEqual({ ...f.inputs[0].display }, { width: 480, height: 800, rotation: 0, geometryEpoch: 5 })
  assert.ok(Math.abs(f.inputs[0].x - .5) < 1e-6)
  assert.ok(Math.abs(f.inputs[0].y - .5) < 1e-6)
  await act(async () => pointer(canvas, 'pointermove', 10, 10, 2))
  assert.equal(f.inputs.length, 1)
  await act(async () => pointer(canvas, 'pointerup', 150, 300))
  assert.deepEqual(f.inputs.slice(1).map(input => [input.action, input.x, input.y]), [['move', 1, 1], ['up', 1, 1]])
  await act(async () => f.listeners.get('nativeMirrorFrame')({ ...packet, sequence: 2, geometryEpoch: 6 }))
  const wheel = new window.Event('wheel', { bubbles: true, cancelable: true })
  Object.assign(wheel, { clientX: 50, clientY: 100, deltaX: 0, deltaY: 10 })
  await act(async () => canvas.dispatchEvent(wheel))
  assert.equal(wheel.defaultPrevented, true)
  assert.equal(f.inputs.at(-1).display.geometryEpoch, 5)
  await act(async () => f.outputs[1]({ displayWidth: 800, displayHeight: 480, close() {} }))
  await act(async () => canvas.dispatchEvent(wheel))
  assert.deepEqual({ ...f.inputs.at(-1).display }, { width: 800, height: 480, rotation: 0, geometryEpoch: 6 })
  await act(async () => pointer(canvas, 'pointerdown', 50, 100))
  await act(async () => pointer(canvas, 'pointercancel', 50, 100))
  assert.equal(f.inputs.at(-1).action, 'cancel')
  await act(async () => pointer(canvas, 'pointerdown', 50, 100))
  await act(async () => window.dispatchEvent(new window.Event('blur')))
  assert.equal(f.inputs.at(-1).action, 'cancel')
})
for (const platform of ['android', 'ios']) test(`${platform} crop maps full-frame inputs and cancels before a rotation or reset`, async t => {
  const f = await fixture(t, platform, 'usb')
  const canvas = f.host.querySelector('canvas')
  canvas.getContext = () => ({ drawImage() {} })
  canvas.getBoundingClientRect = () => ({ left: 10, top: 20, width: 200, height: 200 })
  canvas.setPointerCapture = () => {}
  const paint = async (rotation, width = 100) => {
    await act(async () => f.listeners.get('nativeMirrorFrame')({
      sessionId: 'owned-session', timestamp: 1, data: Uint8Array.of(1), geometryEpoch: 1, rotation,
    }))
    await act(async () => f.outputs.at(-1)({ displayWidth: width, displayHeight: 200, close() {} }))
    assert.equal(canvas.dataset.cropRotation, String(rotation))
  }
  await paint(0)
  const crop = '100,200,20,60,60,30'
  canvas.dataset.crop = crop
  const press = (type, x = 110, y = 120) => act(async () => pointer(canvas, type, x, y))
  const wheel = clientY => act(async () => canvas.dispatchEvent(new window.WheelEvent('wheel',
    { clientX: 110, clientY, bubbles: true, cancelable: true, deltaY: 30 })))
  const menu = clientY => act(async () => canvas.dispatchEvent(new window.MouseEvent('contextmenu',
    { clientX: 110, clientY, button: 2, bubbles: true, cancelable: true })))
  await press('pointerdown', 110, 69)
  await press('pointerup')
  await wheel(170)
  await menu(69)
  assert.equal(f.inputs.length + f.menus.length, 0)
  await menu(120)
  assert.equal(f.menus.length, 1)
  await wheel(120)
  await press('pointerdown')
  await paint(0)
  await press('pointermove', 211, 171)
  await press('pointerup', 211, 171)
  assert.deepEqual(f.inputs.splice(0).map(i => [i.action ?? i.type, i.x, i.y]), [
    ['scroll', .5, .375], ['down', .5, .375], ['move', .79, .445], ['up', .79, .445],
  ])
  for (const change of ['rotation', 'reset', 'editing', 'size']) {
    canvas.dataset.crop = crop
    await press('pointerdown')
    if (change === 'rotation' || change === 'size') {
      await paint(180, change === 'size' ? 101 : 100)
      assert.equal(f.inputs.at(-1).action, 'cancel')
      assert.equal(canvas.dataset.crop, '')
      await press('pointerdown')
      await wheel(120)
    } else if (change === 'reset') delete canvas.dataset.crop
    else canvas.dataset.cropEditing = ''
    await press('pointermove', 80, 140)
    await press('pointerup', 80, 140)
    delete canvas.dataset.cropEditing
    assert.deepEqual(f.inputs.splice(0).map(i => [i.action, i.x, i.y]), [
      ['down', .5, .375], ['cancel', .5, .375],
    ])
  }
})

for (const platform of ['android', 'ios']) test(`${platform} bars never focus the phone keyboard, open a paste menu, tap or scroll`, async t => {
  const f = await fixture(t, platform, 'usb')
  const canvas = f.host.querySelector('canvas')
  canvas.getContext = () => ({ drawImage() {} })
  canvas.getBoundingClientRect = () => ({ left: 10, top: 20, width: 200, height: 200 })
  const tool = document.querySelector(`[aria-controls="${platform}-mirror-tools"]`)
  let captures = 0
  canvas.setPointerCapture = () => { captures++ }
  for (const portrait of [true, false]) {
    const geometryEpoch = portrait ? 1 : 2
    await act(async () => f.listeners.get('nativeMirrorFrame')({
      sessionId: 'owned-session', timestamp: geometryEpoch, data: Uint8Array.of(1), geometryEpoch,
    }))
    await act(async () => f.outputs.at(-1)({
      displayWidth: portrait ? 480 : 960, displayHeight: portrait ? 960 : 480, close() {},
    }))
    await act(async () => tool.focus())
    for (const [clientX, clientY] of portrait ? [[59, 120], [160, 120]] : [[110, 69], [110, 170]]) {
      const event = { clientX, clientY, bubbles: true, cancelable: true }
      for (const button of [0, 2]) {
        const down = new window.MouseEvent('pointerdown', { ...event, button })
        Object.assign(down, { pointerId: 1, isPrimary: true })
        await act(async () => canvas.dispatchEvent(down))
        assert.equal(down.defaultPrevented, true, 'prevent the browser from focusing the canvas')
        await act(async () => pointer(canvas, 'pointerup', 110, 120))
      }
      await act(async () => canvas.dispatchEvent(new window.MouseEvent('contextmenu', { ...event, button: 2 })))
      await act(async () => canvas.dispatchEvent(new window.WheelEvent('wheel', { ...event, deltaY: 30 })))
      assert.equal(document.activeElement, tool)
      assert.equal(f.menus.length + f.inputs.length + captures, 0)
    }
  }
  await act(async () => canvas.dispatchEvent(new window.MouseEvent('contextmenu',
    { button: 2, clientX: 110, clientY: 120, cancelable: true, bubbles: true })))
  assert.equal(f.menus.length, 1)
})
test('only owned frames are decoded and acknowledged', async t => {
  const f = await fixture(t)
  const packet = { sessionId: 'other-session', sequence: 1, timestamp: 1, data: new Uint8Array([1]), keyFrame: true }
  await act(async () => f.listeners.get('nativeMirrorFrame')(packet))
  assert.equal(f.decoded.length, 0); assert.equal(f.acks.length, 0)
  await act(async () => f.listeners.get('nativeMirrorFrame')({ ...packet, sessionId: 'owned-session' }))
  assert.equal(f.decoded.length, 1); assert.deepEqual(f.acks, [1])
})
test('iOS screen exposes no Android controls or input form', async t => {
  const f = await fixture(t, 'ios')
  assert.equal(f.host.querySelector('form'), null)
  assert.equal(f.host.querySelector('canvas').tabIndex, -1)
  await act(async () => pointer(f.host.querySelector('canvas'), 'pointerdown', 50, 100))
  assert.equal(f.inputs.length, 0)
})

test('USB iOS accepts taps but pointer cancellation sends cancel rather than committing the gesture', async t => {
  const f = await fixture(t, 'ios', 'usb'), canvas = f.host.querySelector('canvas')
  canvas.setPointerCapture = () => {}
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 200 })
  await act(async () => pointer(canvas, 'pointerdown', 50, 100))
  assert.equal(f.inputs.length, 0)
  await act(async () => pointer(canvas, 'pointercancel', 50, 100))
  f.inputs.length = 0
  canvas.getContext = () => ({ drawImage() {} })
  await act(async () => f.listeners.get('nativeMirrorFrame')({ sessionId:'owned-session',sequence:1,timestamp:0,data:new Uint8Array([1]),rotation:0 }))
  await act(async () => f.outputs[0]({displayWidth:390,displayHeight:844,close(){}}))
  await act(async () => pointer(canvas, 'pointerdown', 50, 100))
  assert.equal(f.inputs[0]?.action, 'down')
  assert.deepEqual(JSON.parse(JSON.stringify(f.inputs[0].display)), {width:390,height:844,rotation:0})
  await act(async () => pointer(canvas, 'pointercancel', 50, 100))
  assert.equal(f.inputs[1].action, 'cancel')
})

test('USB iOS video decoder failure requests screenshot fallback', async t => {
  const f=await fixture(t,'ios','usb')
  await act(async()=>f.listeners.get('nativeMirrorFrame')({sessionId:'owned-session',sequence:1,timestamp:0,data:new Uint8Array([1])}))
  await act(async()=>f.decoderErrors[0](Error('unsupported video')))
  assert.deepEqual(f.videos, [[false, 'decode-error']])
})

test('iPhone recovery dialog closes when its mirror resumes without reopening the session', async t => {
  const f = await fixture(t, 'ios', 'usb', {}, { state: 'error', connectionIssue: 'ios-wda' })
  assert.match(f.host.querySelector('[role="dialog"]').textContent, /iosSetupReady/)

  await act(async () => f.listeners.get('nativeMirrorState')({ id: 'other-session', state: 'running' }))
  assert.ok(f.host.querySelector('[role="dialog"]'))

  await act(async () => f.listeners.get('nativeMirrorState')({ id: 'owned-session', state: 'running' }))
  assert.ok(!f.host.querySelector('[role="dialog"]'), 'recovery dialog should close when the mirror resumes')
  assert.equal(f.opens.length, 1)
})

test('resuming the mirror does not dismiss a recovery dialog with preparation in flight', async t => {
  const f = await fixture(t, 'ios', 'usb', {}, { state: 'error', connectionIssue: 'ios-wda' })
  let finishSetup
  const prepared = new Promise(resolve => { finishSetup = resolve })
  f.main.iosSetup = async action => action.action === 'prepare' ? prepared : { phase: 'ready', authenticated: true }
  const dialog = f.host.querySelector('[role="dialog"]')
  const prepare = [...dialog.querySelectorAll('button')].find(button => button.textContent === 'iosSetupPrepare')
  await act(async () => prepare.click())

  await act(async () => f.listeners.get('nativeMirrorState')({ id: 'owned-session', state: 'running' }))
  assert.ok(f.host.querySelector('[role="dialog"]'), 'active preparation must retain its completion handler')
  assert.equal(f.opens.length, 1)

  await act(async () => finishSetup({ phase: 'ready', authenticated: true }))
  assert.ok(!f.host.querySelector('[role="dialog"]'))
  assert.equal(f.opens.length, 2)
})

test('iPhone settings opened during mirroring stay open across video status updates', async t => {
  const f = await fixture(t, 'ios', 'usb')
  await act(async () => document.querySelector('[aria-controls="ios-mirror-tools"]').click())
  await act(async () => f.host.querySelector('#ios-mirror-tools [aria-label="iosSetupTitle"]').click())
  const dialog = f.host.querySelector('[role="dialog"]')
  assert.match(dialog.textContent, /iosSetupReady/)
  const account = [...dialog.querySelectorAll('details')].find(details => details.querySelector('summary').textContent === 'iosSetupManageAccount')
  assert.equal(account.open, false)
  assert.equal(account.previousElementSibling?.textContent, 'iosSetupSigningPurpose')

  await act(async () => f.listeners.get('nativeMirrorState')({ id: 'owned-session', state: 'running', videoMode: 'video' }))
  assert.ok(f.host.querySelector('[role="dialog"]'))
})

test('USB iOS always releases a GUI gesture when display metadata disappears mid-gesture', async t => {
  const f=await fixture(t,'ios','usb'),canvas=f.host.querySelector('canvas')
  canvas.setPointerCapture=()=>{};canvas.getBoundingClientRect=()=>({left:0,top:0,width:100,height:200});canvas.getContext=()=>({drawImage(){}})
  await act(async()=>f.listeners.get('nativeMirrorFrame')({sessionId:'owned-session',sequence:1,timestamp:0,data:new Uint8Array([1])}))
  await act(async()=>f.outputs[0]({displayWidth:390,displayHeight:844,close(){}}))
  await act(async()=>pointer(canvas,'pointerdown',50,100))
  await act(async()=>f.decoderErrors[0](Error('lost geometry')))
  await act(async()=>pointer(canvas,'pointerup',50,100))
  assert.deepEqual(f.inputs.map(i=>i.action),['down','up'])
})

test('automatic USB recovery clears failed GUI input and accepts a fresh gesture',async t=>{
  const f=await fixture(t,'ios','usb'),canvas=f.host.querySelector('canvas')
  canvas.setPointerCapture=()=>{};canvas.getBoundingClientRect=()=>({left:0,top:0,width:100,height:200});canvas.getContext=()=>({drawImage(){}})
  await act(async()=>f.listeners.get('nativeMirrorFrame')({sessionId:'owned-session',sequence:1,timestamp:0,data:new Uint8Array([1])}))
  await act(async()=>f.outputs[0]({displayWidth:390,displayHeight:844,close(){}}))
  const original=f.main.nativeMirrorInput;f.main.nativeMirrorInput=async()=>{throw Error('USB lost')}
  await act(async()=>pointer(canvas,'pointerdown',50,100))
  assert.match(f.host.textContent,/plusNativeInputError/)
  await act(async()=>f.listeners.get('nativeMirrorState')({id:'owned-session',state:'disconnected'}))
  assert.doesNotMatch(f.host.textContent,/plusNativeInputError/)
  f.main.nativeMirrorInput=original
  for(const state of ['starting','running']) await act(async()=>f.listeners.get('nativeMirrorState')({id:'owned-session',state}))
  await act(async()=>f.listeners.get('nativeMirrorFrame')({sessionId:'owned-session',sequence:2,timestamp:1,data:new Uint8Array([1])}))
  await act(async()=>f.outputs.at(-1)({displayWidth:390,displayHeight:844,close(){}}))
  await act(async()=>pointer(canvas,'pointerdown',50,100));await act(async()=>pointer(canvas,'pointerup',50,100))
  assert.deepEqual(f.inputs.map(i=>i.action),['down','up']);assert.doesNotMatch(f.host.textContent,/plusNativeInputError/)
})

test('manual reconnect must retain the running gesture until pointer-up', async t => {
  const f = await fixture(t, 'ios', 'usb'), canvas=f.host.querySelector('canvas')
  canvas.setPointerCapture=()=>{}; canvas.getBoundingClientRect=()=>({left:0,top:0,width:100,height:200}); canvas.getContext=()=>({drawImage(){}})
  await act(async()=>f.listeners.get('nativeMirrorState')({id:'owned-session',state:'error'}))
  let completeOpen
  f.main.nativeMirrorOpen=()=>new Promise(resolve=>{completeOpen=resolve})
  await act(async()=>Array.from(f.host.querySelectorAll('button')).find(b=>b.textContent==='retry').click())
  await act(async()=>f.listeners.get('nativeMirrorState')({id:'owned-session',state:'starting'}))
  await act(async()=>f.listeners.get('nativeMirrorState')({id:'owned-session',state:'running',videoMode:'video-starting'}))
  await act(async()=>f.listeners.get('nativeMirrorFrame')({sessionId:'owned-session',sequence:1,timestamp:0,data:new Uint8Array([1])}))
  await act(async()=>f.outputs[0]({displayWidth:390,displayHeight:844,close(){}}))
  await act(async()=>pointer(canvas,'pointerdown',50,100))
  await act(async()=>{completeOpen();await Promise.resolve()})
  await act(async()=>pointer(canvas,'pointerup',50,100))
  assert.deepEqual(f.inputs.map(i=>i.action), ['down','up'])
})

test('pending old PNG must not become a fresh frame after reconnect starts',async t=>{
  let decodeComplete
  const f=await fixture(t,'ios','usb',{ Blob, createImageBitmap:()=>new Promise(resolve=>{decodeComplete=resolve}) })
  const canvas=f.host.querySelector('canvas'),draws=[]
  canvas.getContext=()=>({drawImage(bitmap){draws.push(bitmap.tag)}})
  canvas.getBoundingClientRect=()=>({left:0,top:0,width:100,height:200})
  await act(async()=>f.listeners.get('nativeMirrorFrame')({sessionId:'owned-session',sequence:1,timestamp:1,format:'png',data:new Uint8Array([1]),rotation:0}))
  await act(async()=>f.listeners.get('nativeMirrorState')({id:'owned-session',state:'disconnected'}))
  await act(async()=>f.listeners.get('nativeMirrorState')({id:'owned-session',state:'starting'}))
  const resetCount=f.frameStates.length
  await act(async()=>{decodeComplete({tag:'previous-session-image',width:390,height:844,close(){}});await Promise.resolve()})
  const afterReset=f.frameStates.slice(resetCount)
  const results=[];f.main.automationFrameResult=async(id,result)=>results.push(result)
  await act(async()=>f.listeners.get('automationFrameRequest')({requestId:'r',method:'metadata'}))
  assert.equal(draws.length,0)
  assert.equal(afterReset.some(r=>r.state==='presented'),false)
})

test('USB iPhone mode picker sends explicit requests and reflects backend state', async t => {
  const f = await fixture(t, 'ios', 'usb', {}, { state: 'running', videoMode: 'video' })
  const picker = f.host.querySelector('#ios-mirror-tools select')
  const state = (videoMode, state = 'running') => act(async () => {
    f.listeners.get('nativeMirrorState')({ id: 'owned-session', state, videoMode })
  })
  const select = value => act(async () => {
    picker.value = value
    picker.dispatchEvent(new window.Event('change', { bubbles: true }))
  })
  assert.equal(picker.value, 'video')
  await select('screenshot')
  await state('screenshot')
  assert.equal(picker.value, 'screenshot')
  await select('video')
  await state('video-starting')
  assert.equal(picker.disabled, true)
  await state('video-error')
  assert.equal(picker.disabled, false)
  assert.equal(picker.selectedOptions[0].disabled, true)
  await select('screenshot')
  await state('screenshot')
  await state('video-error')
  await select('video')
  await state('video')
  assert.deepEqual(f.videos, [[false], [true], [false], [true]])
  await state('video', 'disconnected')
  assert.equal(picker.disabled, true)
})

test('dropping local files onto the Android canvas installs only APKs and reports per-file outcomes', async t => {
  const f = await fixture(t)
  f.main.installMirrorApk = async (batch, file) => {
    assert.equal(batch, 'batch-1')
    f.installs.push(file)
    if (file.endsWith('bad.apk')) throw new Error('INSTALL_FAILED_INVALID_APK')
  }
  const files = ['bad.apk', 'note.txt', '<update>.APK'].map(name => ({ name, path: '/local/' + name }))
  const fire = type => {
    const event = new window.Event(type, { bubbles: true, cancelable: true })
    Object.assign(event, { dataTransfer: { types: ['Files'], files } })
    f.host.querySelector('canvas').dispatchEvent(event)
    return event.defaultPrevented
  }
  assert.ok(fire('dragover'))
  await act(async () => assert.ok(fire('drop')))
  assert.deepEqual(f.installs, ['/local/bad.apk', '/local/<update>.APK'])
  assert.ok(f.notices.includes('apkInstallFailedbad.apk'))
  assert.ok(f.notices.includes('bundleInstalled&lt;update&gt;.APK'))
  await act(async () => f.listeners.get('nativeMirrorState')({ id: 'owned-session', state: 'disconnected' }))
  assert.ok(fire('drop'))
  assert.equal(f.installs.length, 2)
  assert.ok(f.notices.includes('apkDropNotConnected'))
})

for (const [result, expected] of [
  ['user-changed', 'apkUserChangedtwo.apk, three.apk'],
  ['connection-changed', 'apkMirrorChanged'],
  ['unconfirmed-after-disconnect', 'apkInstallUnconfirmedtwo.apk'],
  ['installed-before-disconnect', 'bundleInstalledtwo.apk'],
]) test('Android mirror stops and releases its dropped APK batch after ' + result, async t => {
  const f = await fixture(t)
  const calls = []
  f.main.beginMirrorApkBatch = async () => { calls.push('begin'); return 'batch-2' }
  f.main.endMirrorApkBatch = async batch => { calls.push(['end', batch]) }
  f.main.installMirrorApk = async (batch, file) => {
    calls.push([batch, file])
    if (file.endsWith('two.apk')) return result
  }
  const files = ['one.apk', 'two.apk', 'three.apk'].map(name => ({ name, path: '/local/' + name }))
  const event = new window.Event('drop', { bubbles: true, cancelable: true })
  Object.assign(event, { dataTransfer: { files } })
  await act(async () => { f.host.querySelector('canvas').dispatchEvent(event) })
  assert.deepEqual(calls, ['begin', ['batch-2', '/local/one.apk'], ['batch-2', '/local/two.apk'], ['end', 'batch-2']])
  assert.ok(f.notices.includes(expected))
  assert.equal(f.notices.includes('bundleInstalledtwo.apk'), result === 'installed-before-disconnect')
  assert.ok(!f.notices.includes('apkInstallFailedtwo.apk'))
  assert.ok(!f.notices.includes('bundleInstallingthree.apk'))
})

test('Android mirror does not start a file if reconnecting during batch selection', async t => {
  const f = await fixture(t)
  f.main.beginMirrorApkBatch = async () => 'connection-changed'
  const event = new window.Event('drop', { bubbles: true, cancelable: true })
  Object.assign(event, { dataTransfer: { files: [{ name: 'one.apk', path: '/local/one.apk' }] } })
  await act(async () => { f.host.querySelector('canvas').dispatchEvent(event) })
  assert.deepEqual(f.installs, [])
  assert.ok(f.notices.includes('apkMirrorChanged'))
})

test('iOS mirror ignores APK drops', async t => {
  const f = await fixture(t, 'ios', 'usb')
  const event = new window.Event('drop', { bubbles: true, cancelable: true })
  Object.assign(event, { dataTransfer: { files: [{ name: 'other.apk', path: '/local/other.apk' }] } })
  f.host.querySelector('canvas').dispatchEvent(event)
  assert.deepEqual(f.installs, [])
})
