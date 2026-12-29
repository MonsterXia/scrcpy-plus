const assert = require('node:assert/strict')
const { test } = require('node:test')
const vm = require('node:vm')
const path = require('node:path')
const { build } = require('esbuild')

// Keep the production client and coordinate/event logic; substitute only the
// Electron bridge, DOM canvas and JPEG decoder, which need external runtimes.
const bundle = build({
  entryPoints: [
    path.resolve(
      __dirname,
      '../src/renderer/screencast/lib/ScreencastClient.ts',
    ),
  ],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  write: false,
  plugins: [
    {
      name: 'device-boundaries',
      setup(build) {
        build.onLoad({ filter: /screencast[/\\]store\.ts$/ }, () => ({
          contents: 'export default globalThis.testStore',
          loader: 'js',
        }))
        build.onLoad({ filter: /screencast[/\\]lib[/\\]util\.ts$/ }, () => ({
          contents:
            'export async function loadImage() { return globalThis.testImage }',
          loader: 'js',
        }))
      },
    },
  ],
})

async function fixture({ scale = 1, width = 1084, height = 2412 } = {}) {
  const calls = []
  const listeners = {}
  let deliver
  const canvas = {
    width: 300,
    height: 150,
    getContext: () => ({ clearRect() {}, drawImage() {} }),
    getBoundingClientRect: () => ({ x: 50, y: 31, width: 271, height: 603 }),
    addEventListener: (name, fn) => {
      listeners[name] = fn
    },
    focus() {},
  }
  const context = vm.createContext({
    module: { exports: {} },
    exports: {},
    Blob,
    AbortController,
    Uint8Array,
    URL: { createObjectURL: () => 'blob:frame', revokeObjectURL() {} },
    setTimeout: () => 0,
    clearTimeout() {},
    document: { createElement: () => canvas },
    testStore: { scale },
    testImage: { naturalWidth: 542, naturalHeight: 1206 },
    main: {
      createCaptureSession: async () => 'coordinate-session',
      stopCaptureScreen: async () => {},
      startCaptureScreen: async () => {},
      getDisplaySize: async () => ({ width, height }),
      on: (channel, listener) => {
        assert.equal(channel, 'captureScreen')
        deliver = listener
        return () => { deliver = undefined }
      },
      touchDown: (key, x, y, size) => {
        assert.ok(size.width > x && size.height > y)
        calls.push(['down', key, x, y])
      },
      touchMove: (...args) => calls.push(['move', ...args]),
      touchUp: (key, x, y, size) => {
        if (size === 'cancel') calls.push(['cancel', key, x, y])
        else {
          assert.ok(size.width > x && size.height > y)
          calls.push(['up', key, x, y])
        }
      },
    },
  })
  vm.runInContext((await bundle).outputFiles[0].text, context)
  const client = new context.module.exports.default('device')
  // Coordinate tests deliver frames only after the async capture start settles.
  await new Promise((resolve) => setImmediate(resolve))
  return {
    calls,
    listeners,
    canvas,
    context,
    client,
    draw: async () => {
      deliver('coordinate-session', client.getCaptureStats().generation, new Uint8Array())
      await new Promise(resolve => setImmediate(resolve))
    },
    pointer: (type, x = 185.5, y = 332.5) =>
      listeners[type]({ type, clientX: x, clientY: y }),
  }
}

test('maps a half-resolution device frame to full touch coordinates', async () => {
  const f = await fixture()
  await f.draw()
  f.pointer('pointerdown')
  f.pointer('pointermove', 253.25, 483.25)
  f.pointer('pointerup', 253.25, 483.25)
  assert.deepEqual(f.calls, [
    ['down', 'device', 542, 1206],
    ['move', 'device', 813, 1809],
    ['up', 'device', 813, 1809],
  ])
})

test('uses actual display size when the requested scale differs from the stream scale', async () => {
  const f = await fixture({ scale: 0.5 })
  f.context.testImage = { naturalWidth: 271, naturalHeight: 603 }
  await f.draw()
  f.pointer('pointerdown')
  assert.deepEqual(f.calls, [['down', 'device', 542, 1206]])
})

test('keeps full-resolution capture coordinates unchanged', async () => {
  const f = await fixture()
  f.context.testImage = { naturalWidth: 1084, naturalHeight: 2412 }
  await f.draw()
  f.pointer('pointerdown')
  assert.deepEqual(f.calls, [['down', 'device', 542, 1206]])
})

test('changing the requested scale does not remap the frame still on screen', async () => {
  const f = await fixture()
  f.context.testImage = { naturalWidth: 1084, naturalHeight: 2412 }
  await f.draw()
  f.context.testStore.scale = 0.5
  f.pointer('pointerdown', 117.75, 181.75)
  assert.deepEqual(f.calls, [['down', 'device', 271, 603]])
})

test('refreshes touch dimensions when a landscape frame arrives', async () => {
  const f = await fixture()
  await f.draw()
  f.context.main.getDisplaySize = async () => ({ width: 2412, height: 1084 })
  f.context.testImage = { naturalWidth: 1206, naturalHeight: 542 }
  f.canvas.getBoundingClientRect = () => ({
    x: 50,
    y: 31,
    width: 603,
    height: 271,
  })
  await f.draw()
  f.pointer('pointerdown', 502.25, 234.25)
  assert.deepEqual(f.calls, [['down', 'device', 1809, 813]])
})

test('clamps a released pointer to the last valid device pixel', async () => {
  const f = await fixture()
  await f.draw()
  f.pointer('pointerdown', 50, 31)
  f.pointer('pointerleave', 900, 900)
  assert.deepEqual(f.calls, [
    ['down', 'device', 0, 0],
    ['up', 'device', 1083, 2411],
  ])
})

test('Harmony crop maps drags to the physical grid and cancels when the frame or selection changes', async () => {
  const f = await fixture({ width: 300, height: 600 })
  f.canvas.dataset = {}
  f.canvas.getBoundingClientRect = () => ({ x: 10, y: 20, width: 200, height: 200 })
  f.context.testImage = { naturalWidth: 100, naturalHeight: 200 }
  await f.draw()
  assert.equal(f.canvas.dataset.cropDisplay, '300x600')
  const crop = '100,200,20,60,60,30'
  f.canvas.dataset.crop = crop
  f.pointer('pointerdown', 110, 69)
  f.pointer('pointerup', 110, 120)
  f.pointer('pointerdown', 110, 120)
  f.pointer('pointermove', 40, 10)
  f.pointer('pointerup', 230, 210)
  assert.deepEqual(f.calls.splice(0), [
    ['down', 'device', 150, 225], ['move', 'device', 87, 180],
    ['move', 'device', 239, 269], ['up', 'device', 239, 269],
  ])
  for (const change of ['reset', 'edit', 'frame']) {
    f.canvas.dataset.crop = crop
    f.pointer('pointerdown', 110, 120)
    if (change === 'reset') delete f.canvas.dataset.crop
    if (change === 'edit') f.canvas.dataset.cropEditing = ''
    if (change === 'frame') {
      f.context.testImage = { naturalWidth: 50, naturalHeight: 100 }
      await f.draw()
      assert.equal(f.calls.at(-1)[0], 'cancel')
    }
    f.pointer('pointermove', 210, 180)
    f.pointer('pointerup', 210, 180)
    delete f.canvas.dataset.cropEditing
    assert.deepEqual(f.calls.splice(0), [['down', 'device', 150, 225], ['cancel', 'device', 150, 225]])
  }
})

test('a changed frame stops crop input before a slow, rejected or invalid display query', async () => {
  const f = await fixture({ width: 300, height: 600 })
  f.canvas.dataset = {}
  f.canvas.getBoundingClientRect = () => ({ x: 0, y: 0, width: 200, height: 200 })
  f.context.testImage = { naturalWidth: 100, naturalHeight: 200 }
  await f.draw()
  f.canvas.dataset.crop = '100,200,20,60,60,30'
  f.pointer('pointerdown', 100, 100)
  const pending = Promise.withResolvers()
  const errors = []
  f.context.console = { error: error => errors.push(error.message) }
  f.context.main.getDisplaySize = () => pending.promise
  f.context.testImage = { naturalWidth: 200, naturalHeight: 100 }
  await f.draw()
  assert.equal(f.canvas.dataset.cropDisplay, '')
  assert.equal(f.canvas.dataset.crop, '')
  assert.deepEqual(f.calls.splice(0), [['down', 'device', 150, 225], ['cancel', 'device', 150, 225]])
  delete f.canvas.dataset.crop // the observer has restored the last image
  const blocked = () => {
    f.pointer('pointerdown', 100, 100)
    f.pointer('pointermove', 105, 105)
    f.pointer('pointerup', 105, 105)
    assert.deepEqual(f.calls, [])
    assert.equal(f.client.reportFrame(), undefined)
  }
  blocked()
  pending.reject(new Error('display offline'))
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(errors, ['display offline'])
  blocked()
  f.context.main.getDisplaySize = async () => ({ width: 0, height: 300 })
  await f.draw()
  blocked()
  f.context.main.getDisplaySize = async () => ({ width: 600, height: 300 })
  await f.draw()
  assert.equal(f.canvas.dataset.cropDisplay, '600x300')
  assert.equal(f.client.reportFrame(), f.canvas)
  f.pointer('pointerdown', 100, 100)
  assert.deepEqual(f.calls, [['down', 'device', 300, 150]])
})

test('a Harmony touch resolution change retires a crop even when the stream dimensions match', async () => {
  const f = await fixture({ width: 300, height: 600 })
  f.canvas.dataset = {}
  f.context.testImage = { naturalWidth: 100, naturalHeight: 200 }
  await f.draw()
  f.canvas.dataset.crop = '100,200,20,60,60,30'
  await f.client.start()
  f.context.main.getDisplaySize = async () => ({ width: 200, height: 400 })
  await f.draw()
  assert.equal(f.canvas.dataset.cropDisplay, '200x400')
  assert.equal(f.canvas.dataset.crop, '')
  f.pointer('pointerdown')
  f.pointer('pointerup')
  assert.deepEqual(f.calls, [])
})

test('only the painted Harmony frame can start a drag in a mixed-orientation pane', async () => {
  const f = await fixture({ width: 1080, height: 2160 })
  f.canvas.getBoundingClientRect = () => ({ x: 10, y: 20, width: 200, height: 200 })
  for (const portrait of [true, false]) {
    f.context.testImage = portrait
      ? { naturalWidth: 270, naturalHeight: 540 } : { naturalWidth: 540, naturalHeight: 270 }
    f.context.main.getDisplaySize = async () => portrait
      ? { width: 1080, height: 2160 } : { width: 2160, height: 1080 }
    await f.draw()
    for (const [x, y] of portrait ? [[59, 120], [160, 120]] : [[110, 69], [110, 170]]) {
      f.pointer('pointerdown', x, y)
      f.pointer('pointermove', 110, 120)
      f.pointer('pointerup', 110, 120)
    }
    assert.deepEqual(f.calls, [])
    f.pointer('pointerdown', 110, 120)
    f.pointer('pointerup', 200, 210)
    const [width, height] = portrait ? [1080, 2160] : [2160, 1080]
    const [x, y] = portrait ? [1079, 2052] : [2052, 1079]
    assert.deepEqual(f.calls.splice(0), [
      ['down', 'device', width / 2, height / 2],
      ['move', 'device', x, y],
      ['up', 'device', x, y],
    ])
  }
})

test('a fast drag delivers its final move before release and a cancelled drag releases only once', async () => {
  const f = await fixture()
  await f.draw()
  f.pointer('pointerdown')
  f.pointer('pointerup', 253.25, 483.25)
  f.pointer('pointerdown')
  f.canvas.getBoundingClientRect = () => ({ width: 0, height: 0 })
  f.pointer('pointercancel')
  f.pointer('pointerleave')
  assert.deepEqual(f.calls, [
    ['down', 'device', 542, 1206],
    ['move', 'device', 813, 1809],
    ['up', 'device', 813, 1809],
    ['down', 'device', 542, 1206],
    ['cancel', 'device', 542, 1206],
  ])
})

test('does not send touches before a frame and display size are available', async () => {
  const f = await fixture()
  f.pointer('pointerdown')
  f.pointer('pointermove')
  f.pointer('pointerup')
  f.pointer('pointerleave')
  assert.deepEqual(f.calls, [])
})

test('a scale restart drops an old drag and blocks new touches until a frame is painted', async () => {
  const f = await fixture()
  await f.draw()
  f.pointer('pointerdown')
  f.context.testStore.scale = 0.5
  await f.client.start()
  f.pointer('pointermove')
  f.pointer('pointerup')
  f.pointer('pointerdown')
  f.pointer('pointerup')
  f.context.main.getDisplaySize = async () => ({ width: 542, height: 1206 })
  await f.draw()
  f.pointer('pointermove')
  f.pointer('pointerup')
  assert.deepEqual(f.calls, [['down', 'device', 542, 1206]])
  f.pointer('pointerdown')
  f.pointer('pointerup')
  assert.deepEqual(f.calls.slice(1), [['down', 'device', 271, 603], ['up', 'device', 271, 603]])
})

test('only the owning pointer can move or release a gesture, even on lost capture', async () => {
  const f = await fixture()
  await f.draw()
  const pointer = (type, id) => f.listeners[type]({
    type, pointerId: id, isPrimary: id === 1, button: 0,
    clientX: id === 1 ? 100 : 240, clientY: id === 1 ? 180 : 400,
  })
  pointer('pointerdown', 2)
  pointer('pointerdown', 1)
  for (const type of ['pointerdown', 'pointermove', 'pointercancel', 'pointerleave', 'pointerup', 'lostpointercapture']) {
    pointer(type, 2)
  }
  f.listeners.lostpointercapture({ type: 'lostpointercapture', pointerId: 1, clientX: 0, clientY: 0 })
  pointer('pointerup', 1)
  assert.deepEqual(f.calls, [['down', 'device', 200, 596], ['cancel', 'device', 200, 596]])
})

test('does not send touches when device dimensions are invalid', async () => {
  const f = await fixture({ width: 0, height: 0 })
  await f.draw()
  f.pointer('pointerdown')
  assert.deepEqual(f.calls, [])
})
