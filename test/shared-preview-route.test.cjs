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
    'share/renderer/video/store': store,
    'licia/getUrlParam': key => win.location.searchParams.get(key),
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
