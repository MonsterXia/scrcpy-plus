const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { test } = require('node:test')
const vm = require('node:vm')
const { transformSync } = require('esbuild')

function execute(file, globals, dependencies) {
  const compiled = transformSync(fs.readFileSync(file, 'utf8'), {
    format: 'cjs',
    loader: file.endsWith('tsx') ? 'tsx' : 'ts',
    jsx: 'automatic',
    supported: { 'dynamic-import': false },
  })
  const module = { exports: {} }
  vm.runInNewContext(compiled.code, {
    ...globals, module, exports: module.exports,
    require(id) {
      if (Object.hasOwn(dependencies, id)) return dependencies[id]
      if (id.endsWith('/css') || /\.(s?css)$/.test(id)) return {}
      throw new Error('Unexpected route dependency ' + id)
    },
  }, { filename: file })
  return module.exports
}

test('the real video route accepts updates during language initialization and releases its listener', async () => {
  const initial = 'file:///example/Before.webm'
  const latest = 'file:///example/After%20%2B%20%E6%B1%89%25.webm'
  const win = new EventTarget()
  win.location = new URL('file:///index.html')
  win.location.search = new URLSearchParams({ page: 'video', videoUrl: initial })
  const events = new Map()
  const main = { on(name, callback) {
    events.set(name, callback)
    return () => events.delete(name)
  } }
  const globals = { main, URLSearchParams, URL, window: win, PRODUCT_NAME: 'Scrcpy Plus' }
  const store = execute(path.resolve('src/share/renderer/video/store.ts'), globals, {})
  let ready
  const language = new Promise(resolve => { ready = resolve })
  let rendered
  const render = new Promise(resolve => { rendered = resolve })
  const loads = []
  execute(path.resolve('src/renderer/main.tsx'), {
    ...globals, document: { getElementById: () => ({}) }, preload: { setTitle() {} },
  }, {
    mobx: { autorun: effect => effect() },
    react: { lazy: callback => callback },
    'react/jsx-runtime': { jsx: type => ({ type }) },
    'react-dom/client': { createRoot: () => ({
      render(element) { rendered(element.type().then(result => result.default)) },
    }) },
    'share/common/log': () => ({ info() {} }),
    'common/util': { t: key => key },
    './lib/language': { initLanguage: () => language },
    './lib/mergedPanes': { installMergedPanes: assert.fail },
    'share/renderer/video/store': store,
    '@scrcpy-plus/utilities/getUrlParam': key => win.location.searchParams.get(key),
    'share/renderer/main': {},
    'share/renderer/video/App.js': 'video player',
    './main/App.js': 'workspace',
  })
  assert.equal(store.getVideoUrl(), initial)
  const release = store.subscribeVideo(() => loads.push(store.getVideoUrl()))
  events.get('setVideoUrl')(latest)
  ready()
  assert.equal(await render, 'video player')
  assert.deepEqual(loads, [latest])
  assert.equal(store.videoTitle(store.getVideoUrl()), 'After + 汉%.webm')
  release()
  events.get('setVideoUrl')(initial)
  assert.deepEqual(loads, [latest])
  win.dispatchEvent(new Event('pagehide'))
  assert.equal(events.size, 0)
})

const windowCases = [
  ['', './main/App.js', 'Scrcpy Plus'],
  ['unknown', './main/App.js', 'Scrcpy Plus'],
  ['constructor', './main/App.js', 'Scrcpy Plus'],
  ['about', 'share/renderer/about/App.js', 'aboutApp'],
  ['process', 'share/renderer/process/App.js', 'processManager'],
  ['terminal', 'share/renderer/terminal/App.js', 'applicationLogs'],
  ['screencast', './screencast/App.js', 'screencast'],
  ['update', './update/App.js', 'softwareUpdate'],
  ['native-mirror', './native-mirror/App.js', ''],
  ['video', 'share/renderer/video/App.js', ''],
]
for (const [page, expectedModule, title] of windowCases) {
  test(`renderer window selects ${page || 'default'} and its title`, async () => {
    const { autorun, observable, runInAction } = require('mobx')
    const locale = observable.box('en-US')
    const { document } = new (require('jsdom').JSDOM)('<div id="app"></div>').window
    const mount = document.getElementById('app')
    const classes = document.body.classList
    let picks = 0
    let stops = 0
    let cameraStops = 0
    const events = new Map()
    const titles = []
    let finishLanguage
    const language = new Promise(resolve => { finishLanguage = resolve })
    const { promise: rendered, resolve: render } = Promise.withResolvers()
    execute(path.resolve('src/renderer/main.tsx'), {
      PRODUCT_NAME: 'Scrcpy Plus',
      document, main: {
        chooseTapPrimary() { picks++ }, stopMergedVideo() { stops++ },
        stopVirtualCamera() { cameraStops++ },
        on(name, listener) { events.set(name, listener) },
      },
      preload: { setTitle: value => titles.push(value) },
    }, {
      mobx: { autorun },
      react: { lazy: load => load },
      'react/jsx-runtime': { jsx: type => ({ type }) },
      'react-dom/client': { createRoot: element => {
        assert.equal(element, mount)
        return { render: view => render(view.type().then(module => module.default)) }
      } },
      'share/common/log': () => ({ info() {} }),
      'common/util': { t: key => locale.get() + '/' + key },
      './lib/language': { initLanguage: () => language },
      './lib/mergedPanes': { installMergedPanes() { assert.ok(['native-mirror', 'screencast'].includes(page)) } },
      'share/renderer/video/store': { startVideoSession() { assert.equal(page, 'video') } },
      '@scrcpy-plus/utilities/getUrlParam': () => page,
      'share/renderer/main': {},
      [expectedModule]: 'selected window',
    })
    assert.deepEqual(titles, [])
    finishLanguage()
    assert.equal(await rendered, 'selected window')
    assert.deepEqual([...classes], page === 'update' ? ['update-window'] : [])
    const translated = title !== '' && title !== 'Scrcpy Plus'
    assert.deepEqual(titles, [translated ? 'en-US/' + title : title])
    runInAction(() => locale.set('zh-CN'))
    assert.equal(titles.at(-1), translated ? 'zh-CN/' + title : title)
    const button = document.getElementById('merged-tap-primary')
    if (page === 'native-mirror' || page === 'screencast') {
      assert.equal(button.getAttribute('aria-label'), 'zh-CN/tapChoosePrimary')
      assert.equal(picks, 0)
      button.click()
      assert.equal(picks, 1)
      const stop = document.getElementById('merged-video-stop')
      assert.equal(stop.hidden, true)
      events.get('mergedVideoActive')(true)
      assert.equal(stop.hidden, false)
      assert.equal(stop.textContent, 'zh-CN/mergedVideoStop')
      stop.click()
      assert.equal(stops, 1)
      events.get('mergedVideoActive')(false)
      assert.equal(stop.hidden, true)
      const camera = document.getElementById('virtual-camera-stop')
      assert.equal(camera.hidden, true)
      events.get('virtualCameraActive')(true)
      assert.equal(camera.hidden, false)
      assert.equal(camera.textContent, 'zh-CN/cameraSharingStop')
      camera.click()
      assert.equal(cameraStops, 1)
      events.get('virtualCameraActive')(false)
      assert.equal(camera.hidden, true)
    } else {
      assert.equal(button, null)
      assert.equal(document.getElementById('merged-video-stop'), null)
    }
    document.defaultView.close()
  })
}
