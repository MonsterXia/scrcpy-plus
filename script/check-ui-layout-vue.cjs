// SPDX-License-Identifier: MIT
// Optional consumer check. Set NODE_PATH to a separate Vue 3 installation.
const assert = require('node:assert/strict')
const { JSDOM } = require('jsdom')
const { window } = new JSDOM('<div id="root"></div>')
Object.assign(global, { window, document: window.document, SVGElement: window.SVGElement,
  HTMLElement: window.HTMLElement, Element: window.Element })

const { createApp, h, ref, nextTick } = require('vue')
const { buildSync } = require('esbuild')
const Module = require('node:module')

function loadEsmConsumer() {
  const filename = require.resolve('@scrcpy-plus/ui-split-pane/vue')
  const bundle = buildSync({ entryPoints: [filename], bundle: true, write: false,
    platform: 'node', format: 'cjs', external: ['vue'], define: { module: 'undefined' } })
  const wrapper = new Module(filename)
  wrapper.paths = require.resolve.paths('vue')
  wrapper._compile(bundle.outputFiles[0].text, filename)
  return wrapper.exports
}

async function exercise({ default: Split, UiSplitPaneItem: Item }) {
  const direction = ref('horizontal')
  const visible = ref(true)
  const app = createApp({
    setup: () => () => h(Split, { direction: direction.value }, () => [
      h(Item, { weight: 30 }, () => h('b', 'one')),
      h(Item, { weight: 70, visible: visible.value }, () => h('b', 'two')),
    ]),
  })
  app.mount('#root')
  try {
    await nextTick()
    const pane = document.querySelector('.ui-split-pane')
    const bars = () => pane.querySelectorAll('.ui-split-pane-resizer').length
    const first = pane.querySelector('b').parentElement
    assert.equal(bars(), 1)
    assert.equal(first.style.width, '120px')
    direction.value = 'vertical'
    await nextTick()
    assert.equal(first.style.height, '90px')
    visible.value = false
    await nextTick()
    assert.equal(bars(), 0)
    visible.value = true
    await nextTick()
    assert.equal(bars(), 1)
  } finally {
    app.unmount()
  }
  assert.equal(document.querySelector('#root').childElementCount, 0)
}
async function main() {
  Object.defineProperties(HTMLElement.prototype, {
    clientWidth: { get: () => 400 }, clientHeight: { get: () => 300 },
  })
  await exercise(require('../vendor/packages/ui-split-pane/cjs/split-pane/vue.js'))
  await exercise(loadEsmConsumer())
  console.log('Vue', require('vue/package.json').version, 'CJS and ESM mount, weights, direction, visibility, unmount passed')
}
main().catch(error => { console.error(error); process.exitCode = 1 })
