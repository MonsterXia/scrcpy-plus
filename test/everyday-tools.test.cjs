const assert = require('node:assert/strict')
const { test } = require('node:test')
const { observable, runInAction } = require('mobx')
const { observer } = require('mobx-react-lite')
const { setup, load, React } = require('./helpers/workspace-renderer.cjs')
const createRoot = setup(),
  { act } = React
window.HTMLDialogElement.prototype.showModal = function () {
  this.setAttribute('open', '')
}
window.HTMLDialogElement.prototype.close = function () {
  this.removeAttribute('open')
}
async function mount(t, file, store, main, extra = {}) {
  const host = document.body.appendChild(document.createElement('div')),
    root = createRoot(host),
    notices = []
  const View = load(
    file,
    {
      '../../store': store,
      '@scrcpy-plus/ui-modal/react': ({ children, visible }) =>
        visible ? React.createElement('div', null, children) : null,
      'common/util': { t: (key) => key },
      'share/renderer/lib/util': {
        notify: (...v) => notices.push(v),
        copyData: () => {},
      },
      ...extra,
    },
    { main },
  ).default
  const overviewKey = () => ('overviewTarget' in store ? store.overviewTarget : store.toolDevice)?.key
  const BoundView = observer(() => React.createElement(View, {
    visible: true,
    onClose: () => {},
    deviceKey: overviewKey(),
    isCurrentDevice: key => overviewKey() === key,
  }))
  await act(async () => root.render(React.createElement(BoundView)))
  t.after(async () => {
    await act(async () => root.unmount())
    host.remove()
  })
  return { host, notices, unmount: () => act(async () => root.unmount()) }
}
test('remote uses keyboard buttons, keeps all key codes and consumes rejected inputs', async (t) => {
  const codes = [], devices = [],
    store = observable({ toolDevice: { key: 'other-device' }, overviewTarget: { key: 'device' } })
  const f = await mount(
    t,
    'src/renderer/main/components/overview/RemoteControllerModal.tsx',
    store,
    {
      inputKey: async (key, code) => {
        devices.push(key)
        codes.push(code)
        if (code === 18) throw Error('failed')
      },
    },
  )
  const buttons = [...f.host.querySelectorAll('[data-keycode]')]
  assert.equal(buttons.length, 11)
  for (const button of buttons) await act(async () => button.click())
  assert.deepEqual(
    codes.sort((a, b) => a - b),
    [-1, 1, 2, 16, 17, 18, 2012, 2013, 2014, 2015, 2016],
  )
  assert.deepEqual(devices, Array(11).fill('device'))
  assert.equal(f.notices.length, 1)
  await act(async () => runInAction(() => (store.overviewTarget = null)))
  assert.ok(buttons.every((button) => button.disabled))
})
async function screenshotFixture(t) {
  const reads = [],
    decodes = [],
    store = observable({ toolDevice: { key: 'A' } })
  const f = await mount(
    t,
    'src/renderer/main/components/screenshot/Screenshot.tsx',
    store,
    {
      screencap: (key) =>
        new Promise((resolve, reject) => reads.push({ key, resolve, reject })),
    },
    {
      '@scrcpy-plus/ui-toolbar/react': {
        __esModule: true,
        default: ({ children }) => React.createElement('div', null, children),
        UiToolbarButton: ({ children }) =>
          React.createElement('div', null, children),
        UiToolbarSeparator: () => null,
        UiToolbarSpace: () => null,
        UiToolbarText: () => null,
      },
      'share/renderer/components/ToolbarIcon': (props) =>
        React.createElement('button', {
          'data-action': props.icon === 'refresh' ? 'capture' : props.icon,
          disabled: props.disabled,
          onClick: props.onClick,
        }),
      '../../../components/ScreenshotEditor': ({ source }) => React.createElement('span', { 'data-editor': source }),
      '@scrcpy-plus/ui-image-viewer/react': (props) =>
        React.createElement('img', { 'data-viewer': true, src: props.image }),
      '@scrcpy-plus/utilities/loadImg': (url, callback) => decodes.push({ url, callback }),
    },
  )
  return { ...f, reads, decodes, store }
}
test('screenshot exposes pending state, consumes read failure and retries', async (t) => {
  const f = await screenshotFixture(t)
  assert.equal(f.host.querySelector('[aria-busy="true"]') !== null, true)
  await act(async () => f.reads[0].reject(Error('capture failed')))
  assert.ok(f.host.querySelector('[role="alert"]'))
  await act(async () => f.host.querySelector('[data-action="capture"]').click())
  assert.equal(f.reads.length, 2)
  await act(async () => f.reads[1].resolve('aGVsbG8='))
  await act(async () =>
    f.decodes[0].callback(null, { width: 360, height: 720 }),
  )
  assert.ok(f.host.querySelector('[data-viewer]'))
})
test('annotations are scoped to a single captured frame even when the next PNG has identical bytes', async t => {
  const f = await screenshotFixture(t)
  const ready = async index => {
    await act(async () => f.reads[index].resolve('aGVsbG8='))
    await act(async () => f.decodes[index].callback(null, { width: 360, height: 720 }))
    assert.equal(f.host.querySelector('[data-editor]'), null)
    await act(async () => f.host.querySelector('[data-action="annotate"]').click())
    assert.ok(f.host.querySelector('[data-editor]'))
  }
  await ready(0)
  await act(async () => f.host.querySelector('[data-action="capture"]').click())
  assert.equal(f.host.querySelector('[data-editor]'), null)
  await ready(1)
  await act(async () => runInAction(() => (f.store.toolDevice = { key: 'B' })))
  assert.equal(f.host.querySelector('[data-editor]'), null)
})
test('screenshot ignores old device capture and decode replies', async (t) => {
  const f = await screenshotFixture(t)
  await act(async () => runInAction(() => (f.store.toolDevice = { key: 'B' })))
  assert.deepEqual(f.reads.map(({ key }) => key), ['A', 'B'])
  await act(async () => f.reads[0].resolve('aGVsbG8='))
  assert.equal(f.decodes.length, 0)
  await act(async () => f.reads[1].resolve('aGVsbG8='))
  assert.equal(f.decodes.length, 1)
  await act(async () => runInAction(() => (f.store.toolDevice = { key: 'C' })))
  assert.equal(f.reads[2].key, 'C')
  await act(async () =>
    f.decodes[0].callback(null, { width: 360, height: 720 }),
  )
  assert.equal(f.host.querySelector('[data-viewer]'), null)
  await act(async () => f.reads[2].resolve('aGVsbG8='))
  await act(async () => f.decodes[1].callback(Error('bad image')))
  assert.ok(f.host.querySelector('[role="alert"]'))
})
test('screenshot clears pending state if the decoded image has invalid capture bytes', async (t) => {
  const f = await screenshotFixture(t)
  await act(async () => f.reads[0].resolve('abc'))
  await act(async () =>
    f.decodes[0].callback(null, { width: 360, height: 720 }),
  )
  assert.ok(f.host.querySelector('[role="alert"]'))
  assert.equal(f.host.querySelector('[data-action="capture"]').disabled, false)
})
test('remote allows a new device command while an old device input is pending', async (t) => {
  const calls = [],
    store = observable({ toolDevice: { key: 'A' } })
  const f = await mount(
    t,
    'src/renderer/main/components/overview/RemoteControllerModal.tsx',
    store,
    {
      inputKey: (key, code) =>
        new Promise((resolve, reject) =>
          calls.push({ key, code, resolve, reject }),
        ),
    },
  )
  await act(async () => f.host.querySelector('[data-keycode="1"]').click())
  await act(async () => runInAction(() => (store.toolDevice = { key: 'B' })))
  assert.equal(f.host.querySelector('[data-keycode="1"]').disabled, false)
  await act(async () => f.host.querySelector('[data-keycode="1"]').click())
  assert.equal(calls[1].key, 'B')
  await act(async () => calls[0].reject(Error('stale failure')))
  assert.deepEqual(f.notices, [])
  assert.equal(f.host.querySelector('[data-keycode="1"]').disabled, true)
  await act(async () => calls[1].resolve())
  assert.equal(f.host.querySelector('[data-keycode="1"]').disabled, false)
})
test('PNG conversion rejects image decoding failure instead of leaving copy pending', async () => {
  let image
  class TestImage {
    constructor() {
      image = this
    }
    set src(value) {
      this.source = value
    }
  }
  const { toPng } = load(
    'src/renderer/main/lib/util.ts',
    {},
    { Image: TestImage },
  )
  const pending = toPng('data:image/jpeg;base64,broken')
  assert.equal(typeof image.onerror, 'function')
  image.onerror(new Error('decode failed'))
  await assert.rejects(pending, { message: 'Image decode failed' })
})

test('PNG conversion paints each source at its own dimensions', async () => {
  const draws = []
  class TestImage {
    set src(source) {
      this.source = source
      this.width = source === 'portrait' ? 4 : 7
      this.height = source === 'portrait' ? 8 : 3
      queueMicrotask(() => this.onload())
    }
  }
  const browserDocument = {
    createElement(tag) {
      assert.equal(tag, 'canvas')
      return {
        getContext(kind) {
          assert.equal(kind, '2d')
          return {
            drawImage: (image, x, y) =>
              draws.push([image.source, this.width, this.height, x, y]),
          }
        },
        toDataURL(type = 'image/png') {
          assert.equal(type, 'image/png')
          return 'data:image/png;base64,' + this.width + 'x' + this.height
        },
      }
    },
  }
  const { toPng } = load('src/renderer/main/lib/util.ts', {}, {
    Image: TestImage, document: browserDocument,
  })
  assert.deepEqual(await Promise.all([toPng('portrait'), toPng('landscape')]), [
    'data:image/png;base64,4x8', 'data:image/png;base64,7x3',
  ])
  assert.deepEqual(draws, [['portrait', 4, 8, 0, 0], ['landscape', 7, 3, 0, 0]])
})

test('PNG conversion surfaces a missing 2D context', async () => {
  class TestImage {
    set src(_source) {
      this.onload()
    }
  }
  const { toPng } = load('src/renderer/main/lib/util.ts', {}, {
    Image: TestImage, document: { createElement: () => ({ getContext: () => null }) },
  })
  await assert.rejects(toPng('screenshot'), { message: 'No ctx' })
})

test('PNG conversion preserves synchronous image construction and source assignment errors', async () => {
  const error = new TypeError('image setup failed')
  for (const Image of [
    class { constructor() { throw error } },
    class { set src(_source) { throw error } },
  ]) {
    const { toPng } = load('src/renderer/main/lib/util.ts', {}, { Image })
    await assert.rejects(toPng('screenshot'), reason => reason === error)
  }
})
