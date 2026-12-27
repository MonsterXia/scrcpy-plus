// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { JSDOM } = require('jsdom')

test('stream option declarations preserve the type of a known key', () => {
  const ts = require('typescript')
  const input = require('node:path').join(
    __dirname,
    'fixtures/ui-stream/options.ts',
  )
  const program = ts.createProgram([input], {
    strict: true,
    noEmit: true,
    skipLibCheck: true,
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
  })
  const errors = ts
    .getPreEmitDiagnostics(program)
    .map((d) => ts.flattenDiagnosticMessageText(d.messageText, '\n'))
  assert.deepEqual(errors, [])
})

test('resizing reveals earlier samples, preserves decimal labels and draws discrete steps', (t) => {
  const dom = new JSDOM('<div id="chart"></div>')
  const win = dom.window
  global.window = win
  global.document = win.document
  t.after(() => {
    dom.window.close()
    delete global.window
    delete global.document
  })
  let now = 0,
    width = 300,
    tick,
    draw,
    resize
  t.mock.method(performance, 'now', () => now)
  t.mock.method(global, 'setInterval', (fn) => {
    tick = fn
    return 1
  })
  global.requestAnimationFrame = (fn) => {
    draw = fn
    return 1
  }
  global.cancelAnimationFrame = () => {}
  global.ResizeObserver = class {
    constructor(fn) {
      resize = fn
    }
    observe() {}
    disconnect() {}
  }
  t.after(() => {
    delete global.requestAnimationFrame
    delete global.cancelAnimationFrame
    delete global.ResizeObserver
  })
  const canvas = win.HTMLCanvasElement.prototype
  Object.defineProperty(canvas, 'clientWidth', { get: () => width })
  Object.defineProperty(canvas, 'clientHeight', { get: () => 46 })
  const labels = new Set()
  let cursor, sloped
  const ctx = {
    fillText(text) {
      labels.add(text)
    },
    setTransform() {},
    clearRect() {
      labels.clear()
      sloped = false
    },
    beginPath() {
      cursor = null
    },
    closePath() {},
    stroke() {},
    fill() {},
    moveTo(x, y) {
      cursor = [x, y]
    },
    lineTo(x, y) {
      if (cursor && cursor[0] !== x && cursor[1] !== y) sloped = true
      cursor = [x, y]
    },
  }
  canvas.getContext = () => ctx
  const Monitor = require('@scrcpy-plus/ui-performance-monitor')
  const host = win.document.getElementById('chart')
  let value = '12.0'
  const chart = new Monitor(host, {
    title: 'Memory',
    unit: 'GB',
    smooth: false,
    data: () => value,
  })
  chart.start()
  assert.equal(
    host.querySelector('.ui-performance-monitor-value').textContent,
    '12.0GB',
  )
  while (now < 70000) {
    now += 500
    value = now === 32000 ? '80.0' : '1.0'
    tick()
  }
  draw()
  assert(labels.has('2GB'), 'narrow view excludes the old spike from its scale')
  width = 650
  resize()
  assert(
    labels.has('80GB') && labels.has('40GB'),
    'wider view shows the retained spike',
  )
  assert.equal(sloped, false, 'unsmoothed samples form steps')
  chart.destroy()
})
