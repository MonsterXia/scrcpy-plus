// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { test } = require('node:test')
const vm = require('node:vm')
const { JSDOM } = require('jsdom')
const ts = require('typescript')

// Default to this checkout's generated files, not the parent node_modules.
const output = path.resolve(process.env.UTILITIES_TEST_PACKAGE || path.join(__dirname, '../vendor/packages/utilities'))
const names = ['fullscreen', 'ResizeSensor', 'prefix', 'Blob']

function browserModules(globals) {
  const context = vm.createContext(globals)
  const cache = new Map()
  return function load(name) {
    if (cache.has(name)) return cache.get(name).exports
    const filename = path.join(output, name + '.js')
    const module = { exports: {} }
    cache.set(name, module)
    const run = vm.runInContext(`(function (module, exports, require) {\n${fs.readFileSync(filename, 'utf8')}\n})`, context, { filename })
    run(module, module.exports, dependency => {
      assert.match(dependency, /^\.\/[\w$]+$/)
      return load(dependency.slice(2))
    })
    return module.exports
  }
}

test('capability modules are browser-only in both generated environment indexes', () => {
  for (const [index, included] of [['browser', true], ['node', false]]) {
    for (const extension of ['js', 'd.ts']) {
      const contents = fs.readFileSync(path.join(output, `${index}.${extension}`), 'utf8')
      for (const name of names) assert.equal(contents.includes(`require('./${name}');`), included, `${index}.${extension}: ${name}`)
    }
  }
})

test('published declarations support deep and aggregate imports and host Blob types', () => {
  const options = { module: ts.ModuleKind.Node16, target: ts.ScriptTarget.ES2022, strict: true, noEmit: true, types: [] }
  const host = ts.createCompilerHost(options)
  const getSourceFile = host.getSourceFile
  const entry = ts.sys.resolvePath(path.join(output, 'virtual-browser-capability-consumer.cts'))
  const source = `
    import fullscreen = require('./fullscreen');
    import ResizeSensor = require('./ResizeSensor');
    import prefix = require('./prefix');
    import dash = prefix.dash;
    import CompatBlob = require('./Blob');
    import browser = require('./browser');
    import aggregate = require('./index');
    const screen: fullscreen.IFullscreen = browser.fullscreen;
    const current: Element | null = screen.getEl();
    const toggled: void = screen.toggle(current ?? undefined);
    screen.on('change', () => screen.isActive());
    screen.once('error', () => screen.isEnabled());
    screen.request();
    screen.exit();
    const sensor: ResizeSensor = new browser.ResizeSensor(document.body);
    sensor.addListener(() => 1);
    sensor.rmAllListeners();
    sensor.destroy();
    const property: string = browser.prefix('color');
    const dashed: string = dash(property);
    const ctor: typeof globalThis.Blob = aggregate.Blob;
    const fromHost: typeof CompatBlob = globalThis.Blob;
    const blob: CompatBlob = new ctor(['a'], { type: 'text/plain' });
    const sliced: Blob = blob.slice(0);
  `
  host.getSourceFile = (filename, ...args) => ts.sys.resolvePath(filename) === entry
    ? ts.createSourceFile(filename, source, args[0]) : getSourceFile(filename, ...args)
  const program = ts.createProgram([entry], options, host)
  // Other, unrelated legacy declarations in the aggregate index are not part of this batch.
  const diagnostics = ts.getPreEmitDiagnostics(program).filter(diagnostic => !diagnostic.file ||
    [entry, ...names.map(name => ts.sys.resolvePath(path.join(output, name + '.d.ts')))]
      .includes(ts.sys.resolvePath(diagnostic.file.fileName)))
  assert.deepEqual(diagnostics.map(diagnostic => ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n')), [])
})

const fullscreenApis = [
  ['requestFullscreen', 'exitFullscreen', 'fullscreenElement', 'fullscreenEnabled', 'fullscreenchange', 'fullscreenerror'],
  ['webkitRequestFullscreen', 'webkitExitFullscreen', 'webkitFullscreenElement', 'webkitFullscreenEnabled', 'webkitfullscreenchange', 'webkitfullscreenerror'],
  ['mozRequestFullScreen', 'mozCancelFullScreen', 'mozFullScreenElement', 'mozFullScreenEnabled', 'mozfullscreenchange', 'mozfullscreenerror'],
  ['msRequestFullscreen', 'msExitFullscreen', 'msFullscreenElement', 'msFullscreenEnabled', 'MSFullscreenChange', 'MSFullscreenError'],
]

test('fullscreen probes inherited exit members in order, preserves receivers and forwards events', () => {
  for (const [index, [request, exit, element, enabled, change, error]] of fullscreenApis.entries()) {
    const calls = []
    const events = new Map()
    const record = kind => function () { calls.push([kind, this]); return 'ignored' }
    const doc = Object.create({ [exit]: record('exit') })
    Object.assign(doc, {
      nodeType: 9,
      documentElement: { [request]: record('request') },
      [element]: null,
      [enabled]: true,
      addEventListener(type, listener) { assert.equal(this, doc); events.set(type, listener) },
    })
    for (const later of fullscreenApis.slice(index + 1)) doc[later[1]] = record('wrong exit')
    const target = { [request]: record('request') }
    const screen = browserModules({ document: doc })('fullscreen')
    assert.deepEqual([...events.keys()], [change, error])
    assert.deepEqual([screen.request.length, screen.toggle.length], [0, 0])
    assert.equal(screen.getEl(), null)
    assert.equal(screen.isActive(), false)
    assert.equal(screen.isEnabled(), true)
    doc[enabled] = 'false'
    assert.equal(screen.isEnabled(), false)
    assert.equal(screen.request(), undefined)
    assert.equal(screen.toggle(target), undefined)
    doc[element] = target
    assert.equal(screen.getEl(), target)
    assert.equal(screen.isActive(), true)
    assert.equal(screen.toggle(target), undefined)
    assert.equal(screen.exit(), undefined)
    assert.deepEqual(calls, [['request', doc.documentElement], ['request', target], ['exit', doc], ['exit', doc]])
    for (const [domName, event] of [[change, 'change'], [error, 'error']]) {
      function listener(...args) { calls.push([event, this, args.length]) }
      screen.once(event, listener)
      events.get(domName)({ type: domName })
      events.get(domName)({ type: domName })
      assert.deepEqual(calls.pop(), [event, screen, 0])
      assert.equal(calls.length, 4)
    }
  }
})

test('fullscreen keeps the final vendor mapping when no exit API is available', () => {
  const events = []
  const document = { documentElement: {}, addEventListener: name => events.push(name) }
  const screen = browserModules({ document })('fullscreen')
  assert.deepEqual(events, ['MSFullscreenChange', 'MSFullscreenError'])
  assert.equal(screen.getEl(), undefined)
  assert.equal(screen.isActive(), false)
  assert.equal(screen.isEnabled(), false)
  assert.throws(() => screen.request(), { name: 'TypeError' })
  assert.throws(() => screen.exit(), { name: 'TypeError' })
})

test('fullscreen contains native Promise rejections while forwarding the DOM error event', async () => {
  const events = new Map()
  const doc = {
    documentElement: { requestFullscreen: () => Promise.reject(new Error('fullscreen denied')) },
    exitFullscreen: () => Promise.reject(new Error('fullscreen unavailable')),
    addEventListener: (name, listener) => events.set(name, listener),
  }
  const fullscreen = browserModules({ document: doc })('fullscreen')
  let errors = 0
  fullscreen.on('error', () => errors++)
  fullscreen.request()
  fullscreen.exit()
  events.get('fullscreenerror')()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(errors, 1)
})

test('notification permission supports Promise-only and legacy hosts without duplicate callbacks', async () => {
  const failure = new Error('permission request unavailable')
  let created = 0
  class Notification {
    static permission = 'default'
    static requestPermission() { return Promise.reject(failure) }
    constructor() { created++ }
    addEventListener() {}
  }
  const notify = browserModules({ document: { nodeType: 9 }, window: { Notification } })('notify')
  const notice = new notify.Notification('synthetic')
  const errors = []
  notice.on('error', error => errors.push(error))
  notice.show()
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(errors, [failure])
  Notification.requestPermission = () => Promise.resolve('granted')
  notice.show()
  await new Promise(resolve => setImmediate(resolve))
  Notification.requestPermission = callback => {
    callback('granted')
    return Promise.resolve('granted')
  }
  notice.show()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(created, 2)
})

function withDom(run) {
  const dom = new JSDOM('<!doctype html><body></body>')
  const { window } = dom
  const { document } = window
  const load = browserModules({ window, document, getComputedStyle: window.getComputedStyle.bind(window) })
  try { run({ load, window, document }) } finally { window.close() }
}

test('ResizeSensor uses the host observer with a single inherited emitter per element', () => withDom(({ load, window, document }) => {
  const target = document.createElement('main')
  const observed = []
  const unobserved = []
  const observers = []
  window.ResizeObserver = class {
    constructor(callback) { this.notify = callback; observers.push(this) }
    observe(element) { observed.push([this, element, element._resizeSensor]) }
    unobserve(element) { unobserved.push([this, element, element._resizeSensor]) }
  }
  const Sensor = load('ResizeSensor')
  const sensor = new Sensor(target)
  assert.ok(sensor instanceof Sensor)
  assert.ok(sensor instanceof load('SingleEmitter'))
  assert.equal(sensor.constructor, Sensor)
  assert.equal(target._resizeSensor, sensor)
  assert.equal(new Sensor(target), sensor)
  if (process.env.UTILITIES_TEST_FALLBACK === '1') {
    // UTILITY_TEST_FALLBACK intentionally selects scroll probes even if the host has an
    // observer. Keep the two output modes explicit rather than masking failure.
    assert.deepEqual(observers, [])
    assert.deepEqual(observed, [])
    assert.equal(target.firstElementChild.className, 'resize-sensor')
    sensor.destroy()
    assert.equal(target.childElementCount, 0)
    assert.equal(Object.hasOwn(target, '_resizeSensor'), false)
    return
  }
  assert.deepEqual(observed, [[observers[0], target, undefined]])
  assert.equal(target.childElementCount, 0)
  const calls = []
  sensor.addListener(function (...args) { calls.push([this, args.length]) })
  observers[0].notify(['not forwarded'])
  assert.deepEqual(calls, [[sensor, 0]])
  sensor.destroy()
  sensor.destroy()
  observers[0].notify([])
  assert.deepEqual(calls, [[sensor, 0]])
  assert.equal(Object.hasOwn(target, '_resizeSensor'), false)
  assert.deepEqual(unobserved, [[observers[0], target, undefined]])
  const fresh = new Sensor(target)
  assert.notEqual(fresh, sensor)
  sensor.destroy()
  assert.equal(new Sensor(target), fresh)
  fresh.destroy()
}))

test('ResizeSensor scroll fallback builds and resets both probes, and can be destroyed and recreated', () => withDom(({ load, window, document }) => {
  // jsdom's CSS parser drops the rule following an empty declaration. The
  // browser accepts those semicolons from Utilities's unchanged $css helper.
  const stylePrototype = window.CSSStyleDeclaration.prototype
  const cssText = Object.getOwnPropertyDescriptor(stylePrototype, 'cssText')
  Object.defineProperty(stylePrototype, 'cssText', {
    ...cssText, set(value) { cssText.set.call(this, value.replace(/^;+/, '').replace(/;\s*;+/g, ';')) },
  })
  const target = document.body.appendChild(document.createElement('main'))
  target.style.position = 'static'
  let width = 200
  let height = 100
  Object.defineProperties(target, {
    offsetWidth: { get: () => width }, offsetHeight: { get: () => height },
  })
  const Sensor = load('ResizeSensor')
  const sensor = new Sensor(target)
  assert.ok(sensor instanceof load('SingleEmitter'))
  assert.equal(new Sensor(target), sensor)
  assert.equal(target.style.position, 'relative')
  const probe = target.firstElementChild
  const [expand, shrink] = probe.children
  assert.equal(probe.className, 'resize-sensor')
  assert.equal(probe.dir, 'ltr')
  assert.equal(probe.style.visibility, 'hidden')
  assert.equal(expand.className, 'resize-sensor-expand')
  assert.equal(shrink.className, 'resize-sensor-shrink')
  assert.equal(shrink.firstElementChild.style.width, '200%')
  assert.equal(shrink.firstElementChild.style.height, '200%')
  const calls = []
  sensor.addListener(function (...args) { calls.push([this, args.length, expand.firstElementChild.style.width]) })
  function verifyReset() {
    assert.equal(expand.firstElementChild.style.width, `${width + 10}px`)
    assert.equal(expand.firstElementChild.style.height, `${height + 10}px`)
    for (const node of [expand, shrink]) assert.deepEqual([node.scrollLeft, node.scrollTop], [width + 10, height + 10])
  }
  verifyReset()
  width = 100
  expand.dispatchEvent(new window.Event('scroll'))
  verifyReset()
  height = 80
  shrink.dispatchEvent(new window.Event('scroll'))
  verifyReset()
  assert.deepEqual(calls, [[sensor, 0, '210px'], [sensor, 0, '110px']])
  sensor.destroy()
  sensor.destroy()
  assert.equal(target.childElementCount, 0)
  assert.equal(target.style.position, 'relative')
  assert.equal(Object.hasOwn(target, '_resizeSensor'), false)
  expand.dispatchEvent(new window.Event('scroll'))
  assert.equal(calls.length, 2)
  target.style.position = 'absolute'
  const fresh = new Sensor(target)
  assert.notEqual(fresh, sensor)
  assert.equal(target.style.position, 'absolute')
  sensor.destroy()
  assert.equal(new Sensor(target), fresh)
  fresh.destroy()
}))

test('prefix strips spelling variants and selects own properties with legacy priority and caching', () => {
  const style = Object.assign(Object.create({ transform: '', WebkitPerspective: '' }), {
    color: '', WebkitColor: '', WebkitTransform: '', MozTransform: '', msTransform: '', OTransform: '',
    MozPerspective: '', msZoom: '', OZoom: '', OOpacity: '', WebkitUserSelect: '',
  })
  const load = browserModules({ document: { createElement(tag) { assert.equal(tag, 'p'); return { style } } } })
  const prefix = load('prefix')
  for (const name of ['MozColor', 'msColor', 'OColor', 'WebkitColor', '-moz-color', '-ms-color', '-o-color', '-webkit-color', 'color']) {
    assert.equal(prefix(name), 'color')
  }
  assert.equal(prefix.dash('color'), 'color')
  assert.equal(prefix('transform'), 'WebkitTransform')
  assert.equal(prefix('perspective'), 'MozPerspective')
  assert.equal(prefix('zoom'), 'msZoom')
  assert.equal(prefix('opacity'), 'OOpacity')
  assert.equal(prefix('unknown-prop'), 'unknownProp')
  style.transform = ''
  assert.equal(prefix('transform'), 'WebkitTransform')
  assert.equal(prefix('-moz-transform'), 'transform')
  assert.equal(prefix('user-select'), 'WebkitUserSelect')
  assert.equal(prefix('WebkitUserSelect'), 'WebkitUserSelect')
  assert.equal(prefix.dash('user-select'), '-webkit-user-select')
  // These two uncached dash spellings use already-cached camel-case results;
  // the shared global RegExp retains its lastIndex between those dash probes.
  assert.equal(prefix.dash('WebkitUserSelect'), 'webkit-user-select')
  assert.equal(prefix.dash('user-select'), '-webkit-user-select')
})

test('Blob deep import retains the exact host constructor and prototype', () => withDom(({ load, window }) => {
  const CompatBlob = load('Blob')
  assert.equal(CompatBlob, window.Blob)
  assert.equal(CompatBlob.prototype, window.Blob.prototype)
  const blob = new CompatBlob(['abc'], { type: 'TEXT/PLAIN' })
  assert.ok(blob instanceof window.Blob)
  assert.equal(load('isBlob')(blob), true)
  assert.equal(blob.type, 'text/plain')
  assert.equal(blob.slice(1).size, 2)
  assert.equal(require(path.join(output, 'Blob.js')), globalThis.Blob)
}))

test('BlobBuilder aliases are tried in order; append and getBlob receive the original arguments', () => {
  const aliases = ['BlobBuilder', 'WebKitBlobBuilder', 'MSBlobBuilder', 'MozBlobBuilder']
  for (const [index, alias] of aliases.entries()) {
    const calls = []
    const result = { token: alias }
    const window = Object.fromEntries(aliases.slice(index + 1).map(name => [name, class { constructor() { assert.fail(name) } }]))
    window[alias] = class {
      append(part) { calls.push(['append', this, part]) }
      getBlob(...args) { calls.push(['getBlob', this, ...args]); return result }
    }
    const makeBlob = browserModules({ window, document: { nodeType: 9 } })('Blob')
    assert.equal(makeBlob.name, 'Blob')
    const part = new Uint8Array([9])
    assert.equal(new makeBlob([part, 'text'], { type: 'text/plain', endings: 'native' }), result)
    const instance = calls[0][1]
    assert.ok(instance instanceof window[alias])
    assert.deepEqual(calls.splice(0), [['append', instance, part], ['append', instance, 'text'], ['getBlob', instance, 'text/plain']])
    assert.equal(result instanceof makeBlob, false)
    assert.equal(makeBlob([], { type: '' }), result)
    assert.deepEqual(calls.splice(0).map(([method, , ...args]) => [method, ...args]), [['getBlob']])
    assert.equal(new makeBlob([], null), result)
    assert.deepEqual(calls.splice(0).map(([method, , ...args]) => [method, ...args]), [['getBlob']])
  }
  const noBuilder = browserModules({ window: {}, document: { nodeType: 9 } })('Blob')
  assert.throws(() => new noBuilder([]), { name: 'TypeError' })
})
