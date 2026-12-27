// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { test } = require('node:test')
const vm = require('node:vm')
const ts = require('typescript')

const output = path.resolve(process.env.UTILITIES_TEST_PACKAGE || path.join(__dirname, '../vendor/packages/utilities'))
const load = name => require(path.join(output, name + '.js'))

function browserModules(window, globals = {}) {
  const context = vm.createContext({ window, document: { nodeType: 9 }, ...globals })
  const modules = new Map()
  function requireLocal(name) {
    if (modules.has(name)) return modules.get(name).exports
    const filename = path.join(output, name + '.js')
    const module = { exports: {} }
    modules.set(name, module)
    const run = vm.runInContext('(function (module, exports, require) {\n' + fs.readFileSync(filename, 'utf8') + '\n})', context, { filename })
    run(module, module.exports, dependency => {
      assert.match(dependency, /^\.\/[\w$]+$/)
      return requireLocal(dependency.slice(2))
    })
    return module.exports
  }
  return requireLocal
}

test('CommonJS and declaration indexes preserve the environment of each module', () => {
  const shared = ['Color', 'hslToRgb', 'rgbToHsl', 'randomColor', 'Tween', 'easing', 'parseHtml']
  for (const [index, onlyHere, omitted] of [
    ['node', ['ansiColor'], ['theme', 'notify']],
    ['browser', ['theme', 'notify'], ['ansiColor']],
  ]) {
    for (const ext of ['js', 'd.ts']) {
      const source = fs.readFileSync(path.join(output, index + '.' + ext), 'utf8')
      for (const name of [...shared, ...onlyHere]) assert.ok(source.includes("require('./" + name + "')"), name)
      for (const name of omitted) assert.ok(!source.includes("require('./" + name + "')"), name)
    }
  }
  const node = load('node')
  for (const name of [...shared, 'ansiColor']) assert.equal(node[name], load(name))
})

test('public declarations support deep imports, namespaces, easing and Emitter inheritance', () => {
  const entry = path.join(output, 'colors-ui-consumer.cts')
  const source = [
    "import Color = require('./Color.js')",
    "import hslToRgb = require('./hslToRgb')",
    "import rgbToHsl = require('./rgbToHsl')",
    "import randomColor = require('./randomColor')",
    "import ansiColor = require('./ansiColor')",
    "import Tween = require('./Tween')",
    "import easing = require('./easing')",
    "import Emitter = require('./Emitter')",
    "import theme = require('./theme')",
    "import notify = require('./notify')",
    "import parseHtml = require('./parseHtml')",
    "import browser = require('./browser')",
    "import node = require('./node')",
    "const parsed: Color.IColor = Color.parse('#abc')",
    "const rgb: number[] = hslToRgb(rgbToHsl(parsed.val))",
    "const color: string = new Color(parsed).toRgb()",
    "const single: string = randomColor()",
    "const batch: string | string[] = randomColor({ seed: 1, count: 3 })",
    "const style: ansiColor.IFn = node.ansiColor.bgRedBright",
    "const tween: Tween = new Tween({ x: 0 }).to({ x: 1 }, 10, easing.inElastic).progress(0.5)",
    "const progress: number = tween.progress()",
    "const emitter: Emitter = tween",
    "const current: theme.ITheme = browser.theme",
    "const scheme: string = current.get()",
    "const notification: notify.Notification = new browser.notify.Notification('hello', { tag: 'example' })",
    "const notifications: Emitter = notification",
    "const show: void = notification.show()",
    "const parse: void = parseHtml('<a/>', { start(tag, attrs, unary) { if (unary) attrs[tag] = '' } })",
  ].join('\n')
  const options = { module: ts.ModuleKind.Node16, strict: true, noEmit: true, skipLibCheck: true, types: [] }
  const host = ts.createCompilerHost(options)
  const getSourceFile = host.getSourceFile
  host.getSourceFile = (file, ...args) => path.resolve(file) === entry
    ? ts.createSourceFile(file, source, args[0]) : getSourceFile(file, ...args)
  const program = ts.createProgram([entry], options, host)
  const diagnostics = ts.getPreEmitDiagnostics(program)
  assert.deepEqual(diagnostics.map(item => ts.flattenDiagnosticMessageText(item.messageText, '\n')), [])
})

test('Color keeps input models, formatting and the original Class shape', () => {
  const Color = load('Color')
  assert.deepEqual(Color.parse('#AaB'), { model: 'rgb', val: [170, 170, 187, 1] })
  assert.deepEqual(Color.parse('rgba(20%, 10%, 15%, 0)'), { model: 'rgb', val: [51, 26, 38, 0] })
  assert.deepEqual(Color.parse('rgb(-1, 260, +2)'), { model: 'rgb', val: [-1, 260, 2, 1] })
  assert.deepEqual(Color.parse('unknown'), { model: 'rgb', val: [0, 0, 0, 1] })
  assert.deepEqual(Color.parse('hsl(-30deg, 150%, -5%)'), { model: 'hsl', val: [330, 100, 0, NaN] })
  const opaque = new Color(new String('#aabbcc'))
  assert.ok(opaque instanceof load('Class').Base)
  assert.equal(opaque.toHex(), '#abc')
  assert.equal(opaque.toRgb(), 'rgb(170, 187, 204)')
  assert.equal(opaque.toHsl(), 'hsl(210, 25%, 73%)')
  const values = [210, 25, 73, 0.5]
  const color = new Color({ model: 'hsl', val: values })
  assert.equal(color.toRgb(), 'rgba(169, 186, 203, 0.5)')
  assert.equal(color.toHex(), '#a9bacb')
  assert.equal(color.toHsl(), 'hsla(210, 25%, 73%, 0.5)')
  assert.deepEqual(values, [210, '25%', '73%', 0.5])
  assert.equal(color.toHsl(), 'hsla(210, 25%%, 73%%, 0.5)')
  assert.equal(new Color({ model: 'hsl', val: Object.freeze([210, 25, 73, 0.5]) }).toHsl(), 'hsla(210, 25, 73, 0.5)')
})

test('HSL and RGB converters preserve rounding and truthy alpha without mutating input', () => {
  const toRgb = load('hslToRgb')
  const toHsl = load('rgbToHsl')
  assert.deepEqual(toRgb(Object.freeze([165, 59, 50, 0.8])), [52, 203, 165, 0.8])
  assert.deepEqual(toRgb([180, 0, 50, 0]), [128, 128, 128])
  assert.deepEqual(toRgb([360, 100, 50, 1]), [255, 0, 0, 1])
  assert.deepEqual(toHsl(Object.freeze([52, 203, 165, 0.8])), [165, 59, 50, 0.8])
  assert.deepEqual(toHsl([55, 55, 55, 0]), [0, 0, 22])
  assert.deepEqual(toHsl([230, 0, 100, 1]), [334, 100, 45, 1])
})

test('randomColor preserves seeded batches, format, defaults and custom generator order', () => {
  const randomColor = load('randomColor')
  assert.deepEqual(randomColor({ seed: 500, count: 3 }), ['#3c3925', '#5456ab', '#0a3503'])
  assert.deepEqual(randomColor({ seed: 500, count: 3, format: 'hsl' }),
    ['hsla(52, 23%, 19%)', 'hsla(239, 34%, 50%)', 'hsla(112, 90%, 11%)'])
  const options = { seed: 500 }
  assert.equal(randomColor(options), '#3c3925')
  assert.deepEqual(options, { seed: 500, count: 1, format: 'hex' })
  const calls = []
  const generator = (key, value) => () => { calls.push(key); return value }
  assert.deepEqual(randomColor({
    count: 2, format: 'rgb', hue: 0, lightness: 0, saturation: 0,
    randomH: generator('h', 120), randomL: generator('l', 0.5), randomS: generator('s', 1),
  }), ['rgba(0, 255, 0)', 'rgba(0, 255, 0)'])
  assert.deepEqual(calls, ['h', 'l', 's', 'h', 'l', 's'])
})

test('ANSI styles expose all escape pairs, including the historical black reset', () => {
  const ansi = load('ansiColor')
  const colors = ['black', 'red', 'green', 'yellow', 'blue', 'magenta', 'cyan', 'white']
  const styles = [
    ...colors.map((name, i) => [name, i ? 30 + i : 0, i ? 39 : 0]),
    ['gray', 90, 39], ['grey', 90, 39],
    ...[[40, 49, 'bg', ''], [90, 39, '', 'Bright'], [100, 49, 'bg', 'Bright']].flatMap(
      ([base, end, prefix, suffix]) => colors.map((color, i) => [
        prefix + (prefix ? color[0].toUpperCase() + color.slice(1) : color) + suffix, base + i, end,
      ]),
    ),
  ]
  assert.deepEqual(Object.keys(ansi), styles.map(([name]) => name))
  for (const [name, start, end] of styles) assert.equal(ansi[name]('x'), '\x1b[' + start + 'mx\x1b[' + end + 'm')
  assert.equal(ansi.red(ansi.blue('x')), '\x1b[31m\x1b[34mx\x1b[39m\x1b[39m')
})

test('easing exposes all curve directions, endpoint behavior and elastic parameters', () => {
  const easing = load('easing')
  const curves = ['Sine', 'Circ', 'Elastic', 'Back', 'Bounce', 'Quad', 'Cubic', 'Quart', 'Quint', 'Expo']
  const directions = ['in', 'out', 'inOut', 'outIn']
  assert.deepEqual(Object.keys(easing), ['linear', ...curves.flatMap(name => directions.map(direction => direction + name))])
  for (const fn of Object.values(easing)) {
    assert.ok(Math.abs(fn(0)) < 1e-12)
    assert.ok(Math.abs(fn(1) - 1) < 1e-12)
  }
  assert.equal(easing.inExpo(0.5), 1 / 64)
  assert.equal(easing.inOutQuad(0.3), 0.18)
  assert.equal(easing.outInQuad(0.3), 0.42)
  assert.equal(easing.inElastic(0.5, 500), 1 / 32)
  assert.equal(easing.inOutBounce(0.25), easing.inBounce(0.5) / 2)
})

test('Tween keeps target identity, Emitter chaining, pause/resume and completion order', () => {
  let now = 1000
  const frames = []
  class Clock extends Date {
    constructor() { super(now) }
    static now() { return now }
  }
  const window = {
    requestAnimationFrame(callback) { assert.equal(this, window); return frames.push(callback) },
    cancelAnimationFrame() {},
  }
  const browser = browserModules(window, { Date: Clock })
  const Tween = browser('Tween')
  const target = { x: 20 }
  const tween = new Tween(target)
  assert.ok(tween instanceof browser('Emitter'))
  assert.equal(tween.paused(), true)
  const events = []
  tween.on('update', function (value) {
    assert.equal(this, tween)
    assert.equal(value, target)
    events.push(['update', value.x, tween.paused()])
  }).on('end', value => {
    assert.equal(value, target)
    events.push(['end', value.x, tween.paused()])
  })
  assert.equal(tween.to({ x: 100 }, 80, 'inQuad').progress(0.25), tween)
  assert.equal(tween.progress(), 0.25)
  assert.equal(tween.play(), tween)
  assert.equal(tween.play(), undefined)
  const advance = ms => { now += ms; frames.shift()() }
  advance(15)
  assert.equal(tween.progress(), 0.5)
  assert.equal(tween.pause(), tween)
  assert.equal(tween.pause(), undefined)
  advance(10)
  assert.equal(frames.length, 0)
  tween.play()
  advance(40)
  assert.equal(frames.length, 0)
  assert.deepEqual(events, [['update', 25, true], ['update', 40, false], ['update', 100, false], ['end', 100, true]])
})

test('theme reads the live media query and emits change with the original receiver', () => {
  let change
  const queries = []
  const media = { matches: false, addListener(listener) { change = listener } }
  const window = { matchMedia(query) { assert.equal(this, window); queries.push(query); return media } }
  const theme = browserModules(window)('theme')
  const seen = []
  function listen(value) { assert.equal(this, theme); seen.push([value, theme.get()]) }
  assert.deepEqual(queries, ['(prefers-color-scheme: dark)'])
  assert.equal(theme.get(), 'light')
  assert.equal(theme.on('change', listen), theme)
  media.matches = true
  assert.equal(theme.get(), 'dark')
  change({ matches: false })
  media.matches = false
  change({ matches: true })
  theme.off('change', listen)
  change()
  assert.deepEqual(seen, [['dark', 'dark'], ['light', 'light']])
})

test('notifications use only the mock host and preserve permissions, listener identity and payload', () => {
  const shown = []
  const requests = []
  class NativeNotification {
    static permission = 'default'
    static requestPermission(callback) { assert.equal(this, NativeNotification); requests.push(callback) }
    constructor(title, options) { this.title = title; this.options = options; this.listeners = new Map(); shown.push(this) }
    addEventListener(event, listener, capture) { assert.equal(capture, false); this.listeners.set(event, listener) }
  }
  const window = { Notification: NativeNotification }
  const browser = browserModules(window)
  const notify = browser('notify')
  const options = { body: 'mock only' }
  const wrapper = new notify.Notification('title', options)
  assert.ok(wrapper instanceof browser('Emitter'))
  const events = []
  for (const type of ['show', 'close', 'click', 'error']) {
    wrapper.on(type, function (event) { assert.equal(this, wrapper); events.push(event) })
  }
  assert.equal(wrapper.show(), undefined)
  requests.shift()('default')
  assert.deepEqual(shown, [])
  wrapper.show()
  requests.shift()('denied')
  assert.equal(events.shift().message, 'Notification permission is denied')
  wrapper.show()
  requests.shift()('granted')
  assert.equal(shown[0].title, 'title')
  assert.equal(shown[0].options, options)
  assert.deepEqual([...shown[0].listeners.keys()], ['show', 'close', 'click', 'error'])
  for (const [type, listener] of shown[0].listeners) {
    const event = { type }
    assert.equal(listener, wrapper)
    listener.handleEvent(event)
    assert.equal(events.shift(), event)
  }
  NativeNotification.permission = 'granted'
  delete window.Notification
  assert.equal(notify('direct'), undefined)
  assert.equal(shown[1].title, 'direct')
  assert.deepEqual(Object.keys(shown[1].options), [])
  assert.equal(requests.length, 0)
  const unsupported = new (browserModules({})('notify').Notification)('title')
  unsupported.on('error', error => events.push(error))
  unsupported.show()
  assert.equal(events.shift().message, 'Notification is not supported')
})

test('parseHtml preserves callback order, raw text, attributes and malformed input', () => {
  const parse = load('parseHtml')
  const events = []
  const handlers = {
    start(...args) { assert.equal(this, handlers); events.push(['start', ...args]) },
    end(tag) { events.push(['end', tag]) },
    comment(text) { events.push(['comment', text]) },
    text(text) { events.push(['text', text]) },
  }
  assert.equal(parse('<!DOCTYPE html><DIV data-x="a>b" disabled><!--hi--><br/><SCRIPT>if(a<b) x++;</script><a><b></a></DIV>tail', handlers), undefined)
  assert.deepEqual(events, [
    ['text', '<!DOCTYPE html>'], ['start', 'div', { 'data-x': 'a>b', disabled: '' }, false],
    ['comment', 'hi'], ['start', 'br', {}, true], ['start', 'script', {}, false],
    ['text', 'if(a<b) x++;'], ['end', 'script'], ['start', 'a', {}, false], ['start', 'b', {}, false],
    ['end', 'b'], ['end', 'a'], ['end', 'div'], ['text', 'tail'],
  ])
  events.length = 0
  assert.throws(() => parse('<script>unfinished', handlers), { message: 'Parse Error: unfinished' })
  assert.deepEqual(events, [['start', 'script', {}, false], ['end', 'script']])
  events.length = 0
  assert.throws(() => parse('text < broken', handlers), { message: 'Parse Error: < broken' })
  assert.deepEqual(events, [['text', 'text '], ['text', '']])
})

test('parseHtml distinguishes quoted delimiters from slashes in bare values', () => {
  const parse = load('parseHtml')
  const events = []
  const handlers = {
    start(...args) { events.push(args) },
    end(name) { events.push(name) },
  }
  parse('<X @id="a>b" :flag a.b=\'\'/><b k=v/><i q="a\\"b" />', handlers)
  assert.deepEqual(events, [
    ['x', { '@id': 'a>b', ':flag': '', 'a.b': '' }, true],
    ['b', { k: 'v/' }, false],
    ['i', { q: 'a\\"b' }, true],
    'b',
  ])
  assert.throws(() => parse('<x k=>', handlers), { message: 'Parse Error: <x k=>' })
  assert.equal(events.length, 4)
  parse('<x path="dir\\" class="active" />', handlers)
  assert.deepEqual(events[4], ['x', { path: 'dir\\', class: 'active' }, true])
})
