// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { test } = require('node:test')
const vm = require('node:vm')
const { JSDOM } = require('jsdom')
const ts = require('typescript')

const vendor = path.resolve(__dirname, '../vendor/packages/utilities')
const output = path.resolve(process.env.UTILITIES_TEST_PACKAGE || vendor)
const universal = ['css', 'detectBrowser', 'html', 'isMobile', 'selector', 'Delegator']
const browserOnly = ['emulateTouch', 'evalCss', 'morphDom', 'scrollTo', 'trigger', 'MediaQuery', 'MutationObserver']
const names = ['container', ...universal, ...browserOnly]

function realm(globals = {}, dependencies = {}) {
  const context = vm.createContext(globals)
  const cache = new Map()
  return function load(name) {
    if (Object.hasOwn(dependencies, name)) return dependencies[name]
    if (cache.has(name)) return cache.get(name).exports
    const filename = path.join(output, `${name}.js`)
    const module = { exports: {} }
    cache.set(name, module)
    const run = vm.runInContext(`(function (module, exports, require) {\n${fs.readFileSync(filename, 'utf8')}\n})`, context, { filename })
    run(module, module.exports, dependency => {
      if (Object.hasOwn(dependencies, dependency)) return dependencies[dependency]
      assert.match(dependency, /^\.\/[\w$]+$/)
      return load(dependency.slice(2))
    })
    return module.exports
  }
}

async function withDom(run, dependencies) {
  const dom = new JSDOM('<!doctype html><head></head><body></body>')
  const { window } = dom
  const { document } = window
  try { return await run(realm({ window, document }, dependencies), window, document) }
  finally { window.close() }
}

const normalize = value => JSON.parse(JSON.stringify(value))

test('both indexes and public CommonJS declarations retain their entry points and types', () => {
  for (const index of ['browser', 'node']) {
    for (const ext of ['js', 'd.ts']) {
      const text = fs.readFileSync(path.join(output, `${index}.${ext}`), 'utf8')
      for (const name of names) assert.equal(text.includes(`require('./${name}');`),
        universal.includes(name) || (index === 'node' ? name === 'container' : browserOnly.includes(name)), `${index}:${name}`)
    }
  }
  const containerSource = ['ts', 'js'].map(ext => path.join(vendor, 'src', `container.${ext}`)).find(file => fs.existsSync(file))
  assert.match(fs.readFileSync(containerSource, 'utf8'), /^ \* test: manual$/m)
  const options = { module: ts.ModuleKind.Node16, target: ts.ScriptTarget.ES2022, strict: true, noEmit: true, types: [], skipLibCheck: true }
  const host = ts.createCompilerHost(options)
  const getSourceFile = host.getSourceFile
  const entry = ts.sys.resolvePath(path.join(output, 'virtual-dom-consumer.cts'))
  const source = `
    import browser = require('./browser');
    import node = require('./node');
    import DOMObserver = require('./MutationObserver');
    import MediaQuery = require('./MediaQuery');
    import Delegator = require('./Delegator');
    import selector = require('./selector');
    const query: MediaQuery = new browser.MediaQuery('screen');
    query.setQuery('print');
    query.on('match', () => query.isMatch());
    const observer: DOMObserver = new browser.MutationObserver(() => {});
    const host: typeof globalThis.MutationObserver = browser.MutationObserver;
    observer.observe(document.body, { childList: true });
    const delegated: Delegator = new node.Delegator({}, 'target').access('a');
    const tokens: selector.IToken[][] = node.selector.parse('p');
    const same: string = selector.stringify(tokens);
    const cpu: Promise<number> = node.container.cpuLoad(50);
    const memory: number = node.container.memLoad();
    const sheet: object = node.css.parse('p {}');
    const compiled: string = node.css.stringify(sheet, { indent: '\\t' });
    const tree: any[] = node.html.parse('<p></p>');
    const compiledHtml: string = node.html.stringify(tree);
    const mobile: boolean = node.isMobile();
    const version: number = node.detectBrowser().version;
    const style: HTMLStyleElement = browser.evalCss('');
    const root: Node = browser.morphDom(document.body, '<body></body>');
    browser.trigger(document, 'x'); browser.trigger('x', {});
    browser.scrollTo(document.body, { easing: 'linear' });
    browser.emulateTouch(document.body);
    // @ts-expect-error The public signature still requires an element.
    browser.emulateTouch();
    // @ts-expect-error The public signature still requires options.
    browser.scrollTo(0);
  `
  host.getSourceFile = (file, ...args) => ts.sys.resolvePath(file) === entry
    ? ts.createSourceFile(file, source, args[0]) : getSourceFile(file, ...args)
  const diagnostics = ts.getPreEmitDiagnostics(ts.createProgram([entry], options, host))
  assert.deepEqual(diagnostics.map(d => ts.flattenDiagnosticMessageText(d.messageText, '\n')), [])
})

test('container samples quota, CPU times and memory, and caches CPU count', async () => {
  const stat = [100, 150, 175, 200, 300]
  const times = [1, 1.1, 1.15, 2, 2.1]
  const periods = []
  let cpus = [0]
  let cpuTick = 0
  const load = realm({}, {
    cgroup: { cpu: { stat: () => ({ usage: stat.shift() }), max: () => 0.5 },
      cpuset: { cpus: () => ({ effective: cpus }) }, memory: { current: () => 64, max: () => 256 } },
    os: { cpus: () => { cpuTick++; return [{ times: { user: cpuTick, sys: 0, nice: 0, irq: 0, idle: cpuTick * 3 } }] }, totalmem: () => 512 },
    perfNow: () => times.shift(), sleep: delay => { periods.push(delay); return Promise.resolve() },
  })
  const container = load('container')
  assert.deepEqual(Object.keys(container), ['cpuNum', 'cpuUsage', 'cpuLoad', 'memUsage', 'memLoad'])
  assert.equal(container.cpuNum(), 1)
  cpus = [0, 1]
  assert.equal(container.cpuNum(), 1)
  cpus = [0]
  assert.equal(await container.cpuUsage(), 0.5)
  assert.equal(await container.cpuUsage(), 0.5)
  assert.equal(await container.cpuLoad(20), 2)
  assert.deepEqual(periods, [50, 0, 20, 20])
  assert.equal(container.memUsage(), 64)
  assert.equal(container.memLoad(), 0.25)
})

test('container sampling settles when cgroup counters disappear and tolerates a retired CPU', async () => {
  const unavailable = new Error('cgroup counter disappeared')
  let samples = 0
  const load = realm({}, {
    cgroup: {
      cpu: { stat() { if (++samples === 2) throw unavailable; return { usage: samples } }, max: () => Infinity },
      cpuset: { cpus: () => ({ effective: [0, 1] }) },
    },
    os: { cpus: () => [{ times: { user: 1, sys: 0, nice: 0, irq: 0, idle: 0 } }] },
    sleep: () => Promise.resolve(), perfNow: () => samples + 1,
  })
  const container = load('container')
  await assert.rejects(container.cpuUsage(10), error => error === unavailable)
  assert.ok(Number.isFinite(await container.cpuLoad(10)))
})

test('legacy CSS, selector and HTML parsers keep emitted fields, formatting and errors', () => {
  const load = realm()
  const css = load('css')
  const options = {}
  const sheet = css.parse('/* old */ @import "a.css"; @supports (display: grid) { li { color: red; } }')
  assert.deepEqual(normalize(sheet), { type: 'stylesheet', rules: [
    { type: 'import', import: '"a.css"' },
    { type: 'supports', supports: '(display: grid)', rules: [
      { type: 'rule', selector: 'li', declarations: [{ type: 'declaration', property: 'color', value: 'red' }] },
    ] },
  ] })
  assert.equal(css.stringify(sheet, options), '@import "a.css";\n\n@supports (display: grid) {\n  li {\n    color: red;\n  }\n}')
  assert.equal(options.indent, '  ')
  assert.throws(() => css.parse('li { color red }'), /property missing ':'/)
  const selector = load('selector')
  const groups = selector.parse('a.foo > [name="x"], #id,')
  assert.deepEqual(normalize(groups), [[{ type: 'tag', value: 'a' }, { type: 'class', value: 'foo' },
    { type: 'combinator', value: '>' }, { type: 'attribute', value: 'name="x"' }], [{ type: 'id', value: 'id' }], []])
  assert.equal(selector.stringify(groups), 'a.foo > [name="x"], #id, ')
  const html = load('html')
  const text = '<!doctype html><!--top--><i title="&quot;x">a<!--b--><b></b></i>'
  assert.deepEqual(normalize(html.parse(text)), ['<!doctype html>', '<!--top-->',
    { tag: 'i', attrs: { title: '"x' }, content: ['a', '<!--b-->', { tag: 'b', attrs: {} }] }])
  assert.equal(html.stringify(html.parse(text)), text)
})

test('UA detection retains token order and distinguishes live default from memoized mobile result', () => {
  const globals = { window: {}, document: { nodeType: 9 }, navigator: { userAgent: 'Chrome/123.2 Edge/90.1' } }
  const load = realm(globals)
  const detect = load('detectBrowser')
  const mobile = load('isMobile')
  assert.deepEqual(normalize(detect()), { name: 'edge', version: 90 })
  assert.equal(mobile(), false)
  globals.navigator.userAgent = 'Android 9.0 Mobile Chrome/120.2'
  assert.deepEqual(normalize(detect('')), { name: 'android', version: 9 })
  assert.equal(mobile(), false)
  assert.equal(mobile(globals.navigator.userAgent), true)
  assert.equal(mobile.cache.undefined, false)
  assert.deepEqual(normalize(detect('Opera/7.2 Version/12.9')), { name: 'opera', version: 12 })
  assert.deepEqual(normalize(detect('Trident/7.0')), { version: 11, name: 'ie' })
  assert.deepEqual(normalize(realm()('detectBrowser')()), { name: 'unknown', version: -1 })
})

test('Delegator retains prototype, captured method/receiver, and paired accessor descriptors', () => {
  const Delegator = realm()('Delegator')
  const target = { total: 2, method(a, b) { return this.total + a + b } }
  const host = { parent: { target } }
  const delegator = new Delegator(host, 'parent.target')
  assert.ok(delegator instanceof Delegator)
  assert.equal(delegator.constructor, Delegator)
  assert.equal(delegator.method('combine', 'method').access('value', 'total'), delegator)
  target.method = () => 100
  host.value = 5
  assert.equal(target.total, 5)
  assert.equal(host.value, 5)
  assert.equal(host.combine.call(null, 1, 2), 8)
  assert.equal(Object.getOwnPropertyDescriptor(host, 'value').configurable, true)
  assert.equal(Object.getOwnPropertyDescriptor(host, 'value').enumerable, false)
})

test('trigger and emulateTouch attach once, bubble and preserve the event payload and options cleanup', () => withDom((load, window, document) => {
  const child = document.body.appendChild(document.createElement('button'))
  const trigger = load('trigger')
  const options = { bubbles: true, cancelable: false, data: { x: 1 } }
  let captured
  document.addEventListener('ready-test', event => { captured = event })
  assert.equal(trigger(child, 'ready-test', options), undefined)
  assert.equal(captured.target, child)
  assert.equal(captured.cancelable, false)
  assert.equal(captured.data, options.data)
  assert.deepEqual(Object.keys(options), ['data'])
  trigger('ready-test')
  assert.equal(captured.target, document)
  assert.equal(captured.cancelable, true)
  const emulate = load('emulateTouch')
  assert.equal(emulate.length, 0)
  emulate()
  emulate()
  const touches = []
  child.addEventListener('touchstart', event => touches.push(event))
  child.addEventListener('touchmove', event => touches.push(event))
  child.addEventListener('touchend', event => touches.push(event))
  trigger(child, 'mousedown', { which: 2 })
  for (const event of ['mousedown', 'mousemove', 'mouseup']) trigger(child, event, { which: 1, clientX: 12, altKey: true })
  assert.deepEqual(touches.map(event => event.type), ['touchstart', 'touchmove', 'touchend'])
  assert.equal(touches[0].changedTouches.item(0).target, child)
  assert.equal(touches[0].changedTouches.item(0).identifier, 1)
  assert.equal(touches[0].changedTouches.item(0).clientX, 12)
  assert.equal(touches[0].changedTouches.item(1), null)
  assert.equal(touches[0].altKey, true)
  assert.notEqual(touches[0].touches, touches[0].targetTouches)
  assert.equal(touches[2].touches.length, 0)
  assert.equal(touches[2].changedTouches.length, 1)
  const native = realm({}, { root: { ontouchstart: undefined } })('emulateTouch')
  native(child)
  assert.equal(child._isEmulated, undefined)
}, { root: {} }))

test('evalCss mounts and returns the style; morphDom preserves compatible identity and mounts replacements', () => withDom((load, window, document) => {
  const style = load('evalCss')('p { color: red; }')
  assert.equal(style, document.head.lastElementChild)
  assert.equal(style.type, 'text/css')
  assert.equal(style.textContent, 'p { color: red; }')
  style.remove()
  assert.equal(document.head.childElementCount, 0)
  const morph = load('morphDom')
  document.body.innerHTML = '<div old="x"><i>x</i><span>before</span><!--old--></div>'
  const initial = document.body.firstChild
  const span = initial.querySelector('span')
  const comment = initial.lastChild
  assert.equal(morph(initial, '<div fresh="x"><span>after</span><!--new--><p>end</p></div>'), initial)
  assert.equal(initial.firstChild, span)
  assert.equal(initial.childNodes[1], comment)
  assert.equal(initial.outerHTML, '<div fresh="x"><span>after</span><!--new--><p>end</p></div>')
  const replacement = morph(initial, '<section><span>new</span></section>')
  assert.equal(replacement, document.body.firstChild)
  assert.equal(replacement.firstChild, span)
  assert.equal(initial.parentNode, null)
  const text = document.createTextNode('x')
  assert.equal(morph(replacement, text), text)
  assert.equal(document.body.firstChild, text)
}))

test('scrollTo configures Tween, forwards updates and calls the callback with its options as receiver', () => {
  const calls = []
  const listeners = {}
  const window = { pageYOffset: 12, scroll(...args) { assert.equal(this, window); calls.push(['scroll', ...args]) } }
  const Tween = class {
    constructor(target) { calls.push(['start', target.y]) }
    on(event, fn) { listeners[event] = fn; return this }
    to(target, duration, easing) { calls.push(['to', target.y, duration, easing]); return this }
    play() { calls.push(['play']); listeners.update({ y: 29 }); listeners.end() }
  }
  const scrollTo = realm({ window }, { Tween, $offset(target) { assert.equal(target, '#anchor'); return { top: 35 } } })('scrollTo')
  const options = { tolerance: 5, callback() { assert.equal(this, options); calls.push(['end']) } }
  assert.equal(scrollTo('#anchor', options), undefined)
  assert.deepEqual(calls, [['start', 12], ['to', 30, 800, 'outQuart'], ['play'], ['scroll', 0, 29], ['end']])
  assert.equal(options.duration, 800)
  assert.equal(options.easing, 'outQuart')
})

test('MediaQuery removes the same old observer and reads the current match before emitting', () => {
  const queries = []
  const window = { matchMedia(text) {
    assert.equal(this, window)
    const listeners = new Set()
    const query = { text, matches: false, listeners,
      addListener(fn) { listeners.add(fn) }, removeListener(fn) { assert.ok(listeners.delete(fn)) } }
    queries.push(query)
    return query
  } }
  const load = realm({ window })
  const MediaQuery = load('MediaQuery')
  const observer = new MediaQuery('old')
  assert.ok(observer instanceof load('Emitter'))
  assert.equal(observer.constructor, MediaQuery)
  const calls = []
  for (const event of ['match', 'unmatch']) observer.on(event, function (...args) { calls.push([event, this, args.length]) })
  observer.setQuery('new')
  assert.equal(queries[0].listeners.size, 0)
  assert.equal(queries[1].listeners.size, 1)
  queries[1].matches = true
  const [dispatch] = queries[1].listeners
  dispatch({ matches: false })
  assert.equal(observer.isMatch(), true)
  queries[1].matches = false
  dispatch({ matches: true })
  assert.deepEqual(calls, [['match', observer, 0], ['unmatch', observer, 0]])
})

test('MutationObserver exports the host constructor or the prefixed constructor by identity and has a no-op fallback', () => withDom(async (load, window, document) => {
  const HostObserver = load('MutationObserver')
  assert.equal(HostObserver, window.MutationObserver)
  assert.equal(HostObserver.prototype, window.MutationObserver.prototype)
  const seen = []
  const observer = new HostObserver(records => seen.push(...records))
  observer.observe(document.body, { childList: true })
  document.body.appendChild(document.createElement('div'))
  await Promise.resolve()
  observer.disconnect()
  document.body.appendChild(document.createElement('div'))
  await Promise.resolve()
  assert.equal(seen.length, 1)
  const WebKitMutationObserver = function Webkit() {}
  const MozMutationObserver = function Moz() {}
  assert.equal(realm({ window: { WebKitMutationObserver, MozMutationObserver } })('MutationObserver'), WebKitMutationObserver)
  assert.equal(realm({ window: { MozMutationObserver } })('MutationObserver'), MozMutationObserver)
  const fallback = realm({ window: {} })('MutationObserver')
  const noop = new fallback(() => assert.fail('unexpected observation'))
  assert.equal(noop.constructor, fallback)
  assert.equal(noop.observe(document.body), undefined)
  assert.equal(noop.disconnect(), undefined)
  assert.equal(noop.takeRecords(), undefined)
}))

const chromePath = process.env.UTILITIES_TEST_CHROME

test('retained upstream DOM and universal fixtures in real Chrome', { skip: !chromePath, timeout: 30_000 }, async t => {
  const { buildSync } = require('esbuild')
  const { chromium } = require('playwright-core')
  const browserNames = [...universal, ...browserOnly]
  const deep = name => `require(${JSON.stringify(path.join(output, `${name}.js`))})`
  const bundle = buildSync({
    stdin: { resolveDir: __dirname, contents: `globalThis.liciaFixtures = {
      expect: require('chai').expect,
      util: { ${[...browserNames, '$', 'each', 'toEl', 'stripIndent'].map(name => `${name}: ${deep(name)}`).join(', ')} }
    };` },
    bundle: true, write: false, platform: 'browser', format: 'iife',
  }).outputFiles[0].text
  const fixtures = browserNames.map(name => [name, fs.readFileSync(path.join(vendor, 'test', `${name}.js`), 'utf8')])
  const browser = await chromium.launch({ executablePath: chromePath, headless: true })
  try {
    const page = await browser.newPage()
    await page.setContent('<!doctype html><html><head></head><body></body></html>')
    await page.addScriptTag({ content: bundle })
    const runFixtures = async fixtures => {
      const { expect, util } = globalThis.liciaFixtures
      const $ = util.$
      // Upstream uses jQuery for selections and a computed style read.
      function jQuery(selector) {
        const selected = $(selector)
        selected.css = name => getComputedStyle(selected[0]).getPropertyValue(name)
        return selected
      }
      async function run(fn) {
        if (!fn.length) return fn()
        return new Promise((resolve, reject) => {
          const timer = setTimeout(() => reject(new Error('upstream callback timed out')), 4000)
          fn(error => { clearTimeout(timer); if (error) reject(error); else resolve() })
        })
      }
      let count = 0
      for (const [name, source] of fixtures) {
        const before = [], after = [], cases = []
        const body = /\bit\s*\(/.test(source) ? source : `it('basic', function() {\n${source}\n});`
        try {
          new Function(name, 'expect', 'util', '$', 'jQuery', 'before', 'after', 'it', body)(
            util[name], expect, util, $, jQuery, fn => before.push(fn), fn => after.push(fn), (label, fn) => cases.push([label, fn]),
          )
          if (!cases.length) throw new Error('no test case registered')
          for (const fn of before) await run(fn)
          for (const [label, fn] of cases) {
            try { await run(fn); count++ } catch (error) { throw new Error(`${label}: ${error.message}`) }
          }
        } catch (error) { throw new Error(`${name}: ${error.message}`) }
        finally { for (const fn of after) await run(fn) }
      }
      return count
    }
    const count = await page.evaluate(runFixtures, fixtures)
    const empty = [[fixtures[0][0], '/* it( is mentioned, but no case is registered. */']]
    await assert.rejects(page.evaluate(runFixtures, empty), /no test case registered/)
    t.diagnostic(`${count} upstream cases in ${browser.version()}; container manual test excluded`)
    assert.ok(count >= browserNames.length)
  } finally { await browser.close() }
})
