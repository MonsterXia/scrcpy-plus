// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { test } = require('node:test')
const { inspect } = require('node:util')
const { autorun, isObservable, makeObservable, observable, runInAction } = require('mobx')
const { setup, load } = require('./helpers/workspace-renderer.cjs')

setup()
const utilities = globals => load('src/share/renderer/lib/util.ts', {}, globals)

test('every window gets the platform class, only development binds F5 and F12', () => {
  const actions = []
  for (const development of [false, true]) {
    const platform = development ? 'mac' : 'windows'
    document.body.className = 'custom-titlebar'
    load('src/share/renderer/main.ts', {
      '../common/util': { getPlatform: () => platform, isDev: () => development },
    }, {
      window: { location: { reload: () => actions.push('reload') } },
      main: { toggleDevTools: () => actions.push('tools') },
    })
    assert.ok(document.body.classList.contains('custom-titlebar'))
    assert.ok(document.body.classList.contains('platform-' + platform))
    for (const keyCode of [116, 123]) {
      document.dispatchEvent(new window.KeyboardEvent('keydown', { keyCode }))
    }
    assert.deepEqual(actions, development ? ['reload', 'tools'] : [])
  }
})

test('Luna reuses one top-center host for messages and preserves per-message options', () => {
  const { notify } = utilities()
  const owner = document.createElement('section')
  document.body.append(owner)
  notify('one', { duration: 0, icon: 'success' })
  const host = document.querySelector('.luna-notification')
  assert.equal(host.parentElement, document.body)
  assert.equal(host.style.alignItems, 'center')
  assert.equal(host.style.justifyContent, 'flex-start')
  assert.ok(host.querySelector('.luna-notification-success'))
  Object.defineProperty(document, 'fullscreenElement', { configurable: true, value: owner })
  document.dispatchEvent(new window.Event('fullscreenchange'))
  notify('two', { duration: 0 })
  assert.equal(host.parentElement, owner)
  assert.equal(document.querySelectorAll('.luna-notification').length, 1)
  delete document.fullscreenElement
  document.dispatchEvent(new window.Event('fullscreenchange'))
  assert.equal(host.parentElement, document.body)
  assert.equal(host.textContent, 'onetwo')
})

test('memory writes snapshot observable values, wait for IPC and keep failures private', async () => {
  const pending = Promise.withResolvers()
  const writes = []
  const warnings = []
  const { setMemStore } = utilities({
    main: { setMemStore(...args) { writes.push(args); return pending.promise } },
    console: { warn: (...args) => warnings.push(args) },
  })
  const devices = observable([{ name: 'private-device' }])
  let done = false
  const saving = setMemStore('targets', devices).then(() => { done = true })
  runInAction(() => { devices[0].name = 'changed' })
  await Promise.resolve()
  assert.equal(done, false)
  assert.equal(isObservable(writes[0][1]), false)
  assert.equal(isObservable(writes[0][1][0]), false)
  assert.deepEqual(writes, [['targets', [{ name: 'private-device' }]]])
  pending.reject(Error('private-error'))
  await saving
  assert.equal(warnings.length, 1)
  assert.doesNotMatch(inspect(warnings, { depth: null }), /private/)

  const plain = { key: 'device' }
  await utilities({ main: { setMemStore: async (...args) => { writes.push(args) } } })
    .setMemStore('target', plain)
  assert.equal(writes[1][1], plain)
})

test('drag detection accepts Files alongside other types before the drop exposes file data', () => {
  const { isFileDrop } = utilities()
  assert.equal(isFileDrop({ dataTransfer: { types: ['text/html', 'Files'], files: [] } }), true)
  assert.equal(isFileDrop({ dataTransfer: { types: ['text/uri-list'] } }), false)
  assert.equal(isFileDrop({ dataTransfer: null }), false)
})

test('clipboard writes honor byte offsets, binary formats and the actual write result', async () => {
  const pending = Promise.withResolvers()
  let written
  const { copyData } = utilities({
    Blob,
    ClipboardItem: class { constructor(parts) { this.parts = parts } },
    navigator: { clipboard: { write([item]) { written = item.parts; return pending.promise } } },
  })
  const bytes = new Uint8Array([1, 2, 3, 4])
  for (const input of [
    bytes.subarray(1, 3), new DataView(bytes.buffer, 1, 2), Buffer.from(bytes).subarray(1, 3),
    bytes.buffer.slice(1, 3), [2, 3], 'AgM=', new Blob([bytes.subarray(1, 3)]),
  ]) {
    assert.equal(copyData(input, 'image/png'), pending.promise)
    const blob = written['image/png']
    assert.equal(blob.type, 'image/png')
    assert.deepEqual([...new Uint8Array(await blob.arrayBuffer())], [2, 3])
  }
  pending.reject(Error('Permission denied'))
  await assert.rejects(pending.promise, /Permission denied/)
})

test('window height shares the title bar lookup but remeasures after layout changes', async () => {
  let calls = 0
  const { getWindowHeight } = utilities({
    main: { isCustomTitlebar: async () => { calls++; return true } },
  })
  const height = window.innerHeight
  assert.deepEqual(await Promise.all([getWindowHeight(), getWindowHeight()]), [height, height])
  const bar = document.createElement('div')
  bar.className = 'cet-titlebar'
  document.body.append(bar)
  let measured = 28.25
  bar.getBoundingClientRect = () => ({ height: measured })
  assert.equal(await getWindowHeight(), height - 28)
  measured = 30.75
  assert.equal(await getWindowHeight(), height - 31)
  assert.equal(calls, 1)

  let attempts = 0
  const native = utilities({
    main: { isCustomTitlebar: async () => {
      if (++attempts === 1) throw Error('offline')
      return false
    } },
  })
  await assert.rejects(native.getWindowHeight(), /offline/)
  assert.equal(await native.getWindowHeight(), height)
  assert.equal(await native.getWindowHeight(), height)
  assert.equal(attempts, 2)
  bar.remove()
})

test('derived stores observe theme and language independently and ignore stale replies', async t => {
  const listeners = {}
  const warnings = []
  const themes = []
  const languages = []
  function read(queue) {
    const pending = Promise.withResolvers()
    queue.push(pending)
    return pending.promise
  }
  const { default: BaseStore } = load('src/share/renderer/store/BaseStore.ts', {}, {
    main: {
      on(channel, listener) { listeners[channel] = listener },
      getTheme: () => read(themes),
      getLanguage: () => read(languages),
    },
    console: { warn: (...args) => warnings.push(args) },
  })
  class WindowStore extends BaseStore {
    visible = true
    constructor() {
      super()
      makeObservable(this, { visible: observable })
    }
  }
  const store = new WindowStore()
  const states = []
  t.after(autorun(() => states.push([store.theme, store.language])))
  const theme = listeners.updateTheme()
  const language = listeners.updateLanguage('ignored payload')
  themes[1].resolve('dark')
  await theme
  languages[1].resolve('zh-CN')
  await language
  themes[0].resolve('light')
  languages[0].resolve('en-US')
  await Promise.resolve()
  assert.deepEqual(states, [['light', 'en-US'], ['dark', 'en-US'], ['dark', 'zh-CN']])

  const late = listeners.updateLanguage()
  const failed = listeners.updateLanguage()
  languages[3].reject(Error('offline'))
  await failed
  languages[2].resolve('en-US')
  await late
  assert.equal(store.language, 'zh-CN')
  assert.equal(warnings.length, 1)
  runInAction(() => { store.theme = 'light'; store.language = 'en-US' })
  assert.deepEqual(states.at(-1), ['light', 'en-US'])
})
