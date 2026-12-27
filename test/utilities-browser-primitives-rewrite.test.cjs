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
const names = ['cssSupports', 'cssPriority', 'dpr', 'isDarkMode', 'isShadowRoot', 'isRetina', 'orientation', 'meta', 'loadCss', 'loadJs', 'prefetch']

function realm(globals = {}) {
  const context = vm.createContext(globals)
  const cache = new Map()
  return function load(name) {
    if (cache.has(name)) return cache.get(name).exports
    const filename = path.join(output, `${name}.js`)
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

function withDom(run) {
  const dom = new JSDOM('<!doctype html><body></body>', { url: 'https://example.test/' })
  const { window } = dom
  const { document } = window
  try { return run(realm({ window, document, ShadowRoot: window.ShadowRoot }), window, document) }
  finally { window.close() }
}

test('generated indexes and published declarations retain all eleven entry points', () => {
  for (const index of ['browser', 'node']) {
    for (const ext of ['js', 'd.ts']) {
      const source = fs.readFileSync(path.join(output, `${index}.${ext}`), 'utf8')
      for (const name of names) assert.equal(source.includes(`require('./${name}');`), index === 'browser' || name === 'cssPriority', name)
    }
  }
  const options = { module: ts.ModuleKind.Node16, target: ts.ScriptTarget.ES2022, types: [], noEmit: true, strict: true, skipLibCheck: true }
  const host = ts.createCompilerHost(options)
  const getSourceFile = host.getSourceFile
  const entry = ts.sys.resolvePath(path.join(output, 'virtual-browser-primitives-consumer.cts'))
  const source = `
    import utilities = require('./index');
    import node = require('./node');
    import dpr = require('./dpr');
    import orientation = require('./orientation');
    import meta = require('./meta');
    import remove = meta.remove;
    import cssPriority = require('./cssPriority');
    import compare = cssPriority.compare;
    const ratio: dpr.IDpr = utilities.dpr;
    const axis: orientation.IOrientation = utilities.orientation;
    ratio.on('change', () => ratio.get());
    axis.off('change', () => axis.get());
    const supported: boolean = utilities.cssSupports('display', 'flex');
    const dark: boolean = utilities.isDarkMode();
    const retina: boolean = utilities.isRetina;
    const root: unknown = {};
    if (utilities.isShadowRoot(root)) { const host: Element = root.host; }
    const priority: number[] = node.cssPriority('div', { inlineStyle: true });
    const rank: number = compare(priority, cssPriority('a'));
    const description: string = utilities.meta('description');
    const selected: {} = meta(['a']);
    const all: {} = meta();
    meta('a', 2);
    meta({ a: 'hello' });
    remove(['a']);
    const css: void = utilities.loadCss('/x.css');
    const js: void = utilities.loadJs('/x.js', ok => !!ok);
    const queued: Promise<void> = utilities.prefetch('/x');
  `
  host.getSourceFile = (filename, ...args) => ts.sys.resolvePath(filename) === entry
    ? ts.createSourceFile(filename, source, args[0]) : getSourceFile(filename, ...args)
  const diagnostics = ts.getPreEmitDiagnostics(ts.createProgram([entry], options, host))
  assert.deepEqual(diagnostics.map(d => ts.flattenDiagnosticMessageText(d.messageText, '\n')), [])
})

test('cssSupports uses property presence and the host declaration parser, caching by name and value', () => {
  const writes = []
  const style = Object.create({ backgroundColor: '' })
  Object.defineProperty(style, 'cssText', { set(value) { writes.push(value); this.length = value === 'display:flex' ? 1 : 0 } })
  const cssSupports = realm({ document: { createElement(tag) { assert.equal(tag, 'p'); return { style } } } })('cssSupports')
  assert.equal(cssSupports('background-color'), true)
  assert.equal(cssSupports('unknown'), false)
  assert.equal(cssSupports('display', 'flex'), true)
  assert.equal(cssSupports('display', 'flex'), true)
  assert.equal(cssSupports('display', 'invalid'), false)
  assert.deepEqual(writes, ['', 'display:flex', '', 'display:invalid'])
  assert.equal(cssSupports.cache['display flex'], true)
})

test('cssPriority counts the first selector group with the legacy pseudo rules', () => {
  const cssPriority = realm()('cssPriority')
  assert.equal(cssPriority.length, 1)
  assert.deepEqual(Array.from(cssPriority('a#id.x[foo]:hover:before, #other', { important: true, inlineStyle: true, position: 9 })), [1, 1, 1, 3, 2, 9])
  assert.deepEqual(Array.from(cssPriority('*:first-child::marker')), [0, 0, 0, 0, 1, 0])
  assert.equal(cssPriority.compare([0, 0, 1], [0, 0, 0, 99]), 1)
  assert.equal(cssPriority.compare([0, 0, 1], [0, 0, 1, 0]), 0)
})

test('dpr replaces and removes the old media listener before emitting; dark mode reads live matches', () => {
  const registrations = []
  const queries = []
  const window = {
    devicePixelRatio: 0,
    matchMedia(query) {
      assert.equal(this, window)
      const callbacks = new Set()
      const media = {
        query, callbacks, matches: true,
        addListener(callback) { callbacks.add(callback); registrations.push(['add', query]) },
        removeListener(callback) { assert.ok(callbacks.delete(callback)); registrations.push(['remove', query]) },
        notify() { for (const callback of [...callbacks]) callback() },
      }
      queries.push(media)
      return media
    },
  }
  const load = realm({ window })
  const ratio = load('dpr')
  assert.equal(ratio.get(), 1)
  let changes = 0
  function changed(value) {
    changes++
    assert.equal(this, ratio)
    assert.equal(value, 2.5)
    assert.equal(ratio.get(), 2.5)
    assert.deepEqual(registrations, [['add', '(resolution: 1dppx)'], ['remove', '(resolution: 1dppx)'], ['add', '(resolution: 2.5dppx)']])
  }
  ratio.on('change', changed)
  queries[0].notify()
  assert.equal(changes, 0)
  window.devicePixelRatio = 2.5
  queries[0].matches = false
  queries[0].notify()
  queries[0].notify()
  assert.equal(changes, 1)
  assert.equal(queries[0].callbacks.size, 0)
  assert.equal(queries[1].callbacks.size, 1)
  ratio.off('change', changed)
  window.devicePixelRatio = 3
  queries[1].matches = false
  queries[1].notify()
  assert.equal(changes, 1)
  assert.equal(queries[1].callbacks.size, 0)
  assert.equal(queries[2].query, '(resolution: 3dppx)')
  const isDarkMode = load('isDarkMode')
  assert.equal(queries[3].query, '(prefers-color-scheme: dark)')
  assert.equal(queries[3].callbacks.size, 1)
  assert.equal(isDarkMode(), true)
  queries[3].matches = false
  queries[3].notify()
  assert.equal(isDarkMode(), false)
})

test('isRetina snapshots a boolean or the missing matchMedia value and retains all resolution prefixes', () => {
  assert.equal(realm()('isRetina'), false)
  const document = { nodeType: 9 }
  assert.equal(realm({ document, window: { devicePixelRatio: 2 } })('isRetina'), true)
  assert.equal(realm({ document, window: { devicePixelRatio: 1 } })('isRetina'), undefined)
  const reads = []
  const window = { devicePixelRatio: 1.25, matchMedia(query) { reads.push(query); return { matches: false } } }
  const load = realm({ document, window })
  assert.equal(load('isRetina'), false)
  window.devicePixelRatio = 3
  assert.equal(load('isRetina'), false)
  assert.deepEqual(reads, ['(-webkit-min-device-pixel-ratio: 1.25), (min--moz-device-pixel-ratio: 1.25), (-o-min-device-pixel-ratio: 5/4), (min-resolution: 1.25dppx)'])
})

test('isShadowRoot uses the current host constructor without mistaking document fragments for roots', () => withDom((load, window, document) => {
  const root = document.createElement('article').attachShadow({ mode: 'closed' })
  const isShadowRoot = load('isShadowRoot')
  assert.equal(isShadowRoot(root), true)
  assert.equal(isShadowRoot(document.createDocumentFragment()), false)
  assert.equal(isShadowRoot(document.body), false)
  assert.equal(isShadowRoot(null), false)
  window.ShadowRoot = undefined
  assert.equal(isShadowRoot(root), false)
}))

test('orientation keeps the captured screen, falls back on dimensions and emits after 200 ms', () => {
  const events = []
  const timers = []
  const screen = { orientation: { type: 'landscape-secondary' } }
  const window = { screen, innerWidth: 90, innerHeight: 100, addEventListener(...args) { events.push(args) } }
  const load = realm({ window, setTimeout(...args) { timers.push(args) } })
  const orientation = load('orientation')
  assert.equal(orientation.get(), 'landscape')
  window.screen = { orientation: { type: 'portrait-primary' } }
  assert.equal(orientation.get(), 'landscape')
  screen.orientation = null
  assert.equal(orientation.get(), 'portrait')
  assert.equal(events.length, 1)
  const [name, dispatch, capture] = events[0]
  assert.deepEqual([name, capture], ['orientationchange', false])
  const calls = []
  orientation.on('change', function (value) { calls.push([this, value]) })
  dispatch()
  assert.deepEqual(calls, [])
  assert.equal(timers[0][1], 200)
  window.innerWidth = 120
  timers[0][0]()
  assert.deepEqual(calls, [[orientation, 'landscape']])
})

test('meta preserves duplicate and missing content semantics, writes and removes in document.head', () => withDom((load, window, document) => {
  document.head.innerHTML = '<meta name="a" content="first"><meta name="a" content="last"><meta name="empty" content=""><meta name="missing">'
  const meta = load('meta')
  const first = document.head.firstElementChild
  assert.equal(meta('a'), 'first')
  assert.equal(meta('empty'), '')
  assert.equal(meta('missing'), null)
  assert.equal(meta('unknown'), undefined)
  assert.deepEqual({ ...meta() }, { a: 'last' })
  assert.deepEqual({ ...meta(['a', 'empty']) }, { a: 'last' })
  assert.equal(meta('a', 'changed'), undefined)
  assert.equal(document.head.firstElementChild, first)
  assert.equal(meta('a'), 'changed')
  meta({ fresh: 3, other: 'x' })
  assert.equal(meta('fresh'), '3')
  meta.remove('a')
  assert.equal(meta('a'), 'last')
  meta.remove(['a', 'fresh', 'other', 'unknown'])
  assert.equal(meta('fresh'), undefined)
  assert.equal(meta('other'), undefined)
  const literalName = 'author "pen name"'
  meta(literalName, 'author')
  assert.equal(meta(literalName), 'author')
  meta.remove(literalName)
  assert.equal(meta(literalName), undefined)
}))

test('resource loaders attach real DOM nodes and keep load/error callback and readyState behavior', () => withDom((load, window, document) => {
  const calls = []
  const record = kind => function (ok) { calls.push([kind, ok]) }
  const loadCss = load('loadCss')
  const loadJs = load('loadJs')
  assert.equal(loadCss('/app.css', record('css')), undefined)
  const link = document.head.lastElementChild
  assert.deepEqual([link.rel, link.type, link.href], ['stylesheet', 'text/css', 'https://example.test/app.css'])
  link.dispatchEvent(new window.Event('load'))
  link.dispatchEvent(new window.Event('error'))
  loadCss('/no-callback.css')
  assert.doesNotThrow(() => document.head.lastElementChild.onerror())
  assert.equal(loadJs('/app.js', record('js')), undefined)
  const script = document.body.lastElementChild
  assert.equal(script.src, 'https://example.test/app.js')
  for (const state of [undefined, 'loading', 'loaded', 'complete']) {
    script.readyState = state
    script.dispatchEvent(new window.Event('load'))
  }
  script.dispatchEvent(new window.Event('error'))
  loadJs('/no-callback.js')
  assert.doesNotThrow(() => document.body.lastElementChild.onload())
  assert.throws(() => document.body.lastElementChild.onerror(), { name: 'TypeError' })
  assert.deepEqual(calls, [['css', true], ['css', false], ['js', true], ['js', false], ['js', true], ['js', true], ['js', false]])
}))

test('prefetch chooses one transport at import time and preserves its settlement values', async () => {
  const inserted = []
  const relList = { supports(value) { assert.equal(this, relList); return value === 'prefetch' } }
  const document = {
    createElement(name) { assert.equal(name, 'link'); return { relList } },
    head: { appendChild: link => inserted.push(link) },
  }
  const prefetch = realm({ document })('prefetch')
  const loaded = prefetch('/ok')
  const failed = prefetch('/error')
  assert.deepEqual(inserted.map(({ rel, href }) => [rel, href]), [['prefetch', '/ok'], ['prefetch', '/error']])
  const loadEvent = { type: 'load' }
  const errorEvent = { type: 'error' }
  inserted[0].onload(loadEvent)
  inserted[1].onerror(errorEvent)
  assert.equal(await loaded, loadEvent)
  await assert.rejects(failed, error => error === errorEvent)

  for (const relList of [undefined, {}, { supports: () => false }]) {
    const requests = []
    const xhr = realm({
      document: { createElement: () => ({ relList }) },
      XMLHttpRequest: class {
        open(...args) { assert.equal(this.withCredentials, true); this.args = args }
        send(...args) { assert.deepEqual(args, []); requests.push(this) }
      },
    })('prefetch')
    const ok = xhr('/ok')
    const notFound = xhr('/404')
    assert.deepEqual(requests.map(request => request.args), [['GET', '/ok', true], ['GET', '/404', true]])
    requests[0].status = 200
    requests[0].onload()
    requests[1].status = 404
    requests[1].onload()
    assert.equal(await ok, undefined)
    await notFound.then(() => assert.fail('404 resolved'), reason => assert.equal(reason, undefined))

    for (const eventType of ['error', 'abort', 'timeout']) {
      const request = xhr('/interrupted')
      const event = { type: eventType }
      const handler = requests.at(-1)['on' + eventType]
      assert.equal(typeof handler, 'function')
      handler(event)
      await assert.rejects(request, reason => reason === event)
    }
  }
})

test('CSS detection tolerates a getter-only cssText in old hosts', () => {
  const style = { get cssText() { return '' }, length: 0 }
  const supports = realm({ document: { createElement: () => ({ style }) } })('cssSupports')
  assert.equal(supports('display', 'grid'), false)
})

test('XHR prefetch tolerates a getter-only credentials property in old hosts', async () => {
  const calls = []
  const prefetch = realm({
    document: { createElement: () => ({}) },
    XMLHttpRequest: class {
      get withCredentials() { return false }
      get status() { return 200 }
      open(...args) { calls.push(args) }
      send() { this.onload() }
    },
  })('prefetch')
  assert.equal(await prefetch('/resource'), undefined)
  assert.deepEqual(calls, [['GET', '/resource', true]])
})

const chromePath = process.env.UTILITIES_TEST_CHROME

test('retained upstream fixtures in real Chrome', { skip: !chromePath, timeout: 30_000 }, async () => {
  const { buildSync } = require('esbuild')
  const { chromium } = require('playwright-core')
  const deep = name => `require(${JSON.stringify(path.join(output, `${name}.js`))})`
  const tablePath = path.resolve(__dirname, '../script/lib/utilities-test-cases.cjs')
  const bundle = buildSync({
    stdin: {
      resolveDir: __dirname,
      contents: `globalThis.liciaFixtures = {
        expect: require('chai').expect,
        table: require(${JSON.stringify(tablePath)}),
        util: { ${[...names, 'createUrl', '$'].map(name => `${name}: ${deep(name)}`).join(', ')} }
      };`,
    },
    bundle: true, write: false, platform: 'browser', format: 'iife',
  }).outputFiles[0].text
  const fixtures = names.map(name => [name, fs.readFileSync(path.join(vendor, 'test', `${name}.js`), 'utf8')])
  const browser = await chromium.launch({ executablePath: chromePath, headless: true })
  try {
    const page = await browser.newPage()
    await page.setContent('<!doctype html><html><head></head><body></body></html>')
    await page.addScriptTag({ content: bundle })
    const runFixtures = async fixtures => {
      const { expect, util, table } = globalThis.liciaFixtures
      const $ = util.$
      // The loadCss fixture uses jQuery only for selection and measuring width.
      function jQuery(selector) {
        const selected = $(selector)
        selected.width = () => selected[0].getBoundingClientRect().width
        return selected
      }
      async function run(fn) {
        if (!fn.length) return fn()
        await new Promise((resolve, reject) => {
          const timer = setTimeout(() => reject(new Error('upstream callback timed out')), 3500)
          fn(error => { clearTimeout(timer); if (error) reject(error); else resolve() })
        })
      }
      let count = 0
      for (const [name, original] of fixtures) {
        // The old loadJs fixture uses a property unsupported by the pinned Chai.
        const source = name === 'loadJs' ? original.replace('.to.be.an.function', ".to.be.a('function')") : original
        const before = []
        const after = []
        const cases = []
        const checks = table(util[name], expect)
        function tests(input, rows) {
          if (typeof input === 'function' && Array.isArray(rows)) checks.tests(input)(rows)
          else return checks.tests(input, rows)
        }
        const body = /\bit\s*\(/.test(source) ? source : `it('basic', function() {\n${source}\n});`
        try {
          new Function(name, 'expect', 'util', '$', 'jQuery', 'before', 'after', 'it', 'tests', body)(
            util[name], expect, util, $, jQuery, fn => before.push(fn), fn => after.push(fn), (_, fn) => cases.push(fn), tests,
          )
          if (!cases.length) throw new Error('no test case registered')
          for (const fn of before) await run(fn)
          for (const fn of cases) { await run(fn); count++ }
        } catch (error) {
          throw new Error(`${name}: ${error.message}`, { cause: error })
        } finally {
          for (const fn of after) await run(fn)
        }
      }
      // The old loadJs fixture only checks its export; also execute a script in Chrome.
      await run(done => {
        util.loadJs('data:text/javascript,globalThis.liciaScriptLoaded%3Dtrue', loaded => {
          done(loaded && globalThis.liciaScriptLoaded ? undefined : new Error('script did not execute'))
        })
      })
      return count
    }
    const count = await page.evaluate(runFixtures, fixtures)
    const empty = [[fixtures[0][0], '/* it( is mentioned, but no case is registered. */']]
    await assert.rejects(page.evaluate(runFixtures, empty), /no test case registered/)
    assert.equal(count, 16)
  } finally {
    await browser.close()
  }
})
