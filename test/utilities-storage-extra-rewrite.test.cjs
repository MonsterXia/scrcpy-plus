// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { test } = require('node:test')
const { JSDOM } = require('jsdom')

const packageDir = process.env.UTILITIES_TEST_PACKAGE && fs.realpathSync(path.resolve(process.env.UTILITIES_TEST_PACKAGE))
function modulePath(name) {
  if (!packageDir) return require.resolve(`@scrcpy-plus/utilities/${name}.js`)
  const file = require.resolve(path.join(packageDir, `${name}.js`))
  assert.equal(path.dirname(file), packageDir, `Expected ${name} from the selected build`)
  return file
}
const utilities = name => require(modulePath(name))

function withBrowser(window, document, run) {
  const browserModules = ['cookie', 'rmCookie', 'memStorage', 'safeStorage', 'LocalStore', 'SessionStore'].map(modulePath)
  const cached = browserModules.map(file => require.cache[file])
  const fixtures = { window, document }
  const originals = Object.getOwnPropertyDescriptors(globalThis)
  for (const file of browserModules) delete require.cache[file]
  for (const key of Object.keys(fixtures)) {
    Object.defineProperty(globalThis, key, { value: fixtures[key], configurable: true })
  }
  try {
    run()
  } finally {
    for (const key of Object.keys(fixtures)) {
      if (originals[key]) Object.defineProperty(globalThis, key, originals[key])
      else delete globalThis[key]
    }
    for (const [i, file] of browserModules.entries()) {
      if (cached[i]) require.cache[file] = cached[i]
      else delete require.cache[file]
    }
  }
}

function withPage(run) {
  const dom = new JSDOM('', { url: 'https://app.example.test/a/b/page' })
  try {
    withBrowser(dom.window, dom.window.document, () => run(dom.window))
  } finally {
    dom.window.close()
  }
}

function storageFixture(mode = 'ok') {
  const trace = []
  const values = new Map()
  return {
    trace, values,
    setItem(key, value) {
      trace.push(['set', key, value])
      if (mode === 'blocked') throw new Error('quota')
      values.set(key, value)
    },
    getItem(key) {
      trace.push(['get', key])
      return mode === 'wrong-read' ? 'different' : values.get(key) ?? null
    },
    removeItem(key) {
      trace.push(['remove', key])
      if (mode === 'remove-fails') throw new Error('remove failed')
      values.delete(key)
    },
  }
}

function scratch(t) {
  const root = fs.realpathSync(os.tmpdir())
  const dir = fs.mkdtempSync(path.join(root, 'utilities-blob-contract-'))
  t.after(() => {
    assert.equal(path.dirname(dir), root)
    fs.rmSync(dir, { recursive: true, force: true })
  })
  return dir
}

test('FileBlobStore writes byte ranges, merges overrides in order and keeps a busy lock', t => {
  const FileBlobStore = utilities('FileBlobStore')
  const Emitter = utilities('Emitter')
  const file = path.join(scratch(t), 'snapshot')
  const map = file + '.MAP'
  const lock = file + '.LOCK'
  const seed = new FileBlobStore(file, { old: Buffer.from([0, 255]), keep: Buffer.from('cat') })
  assert.ok(seed instanceof Emitter)
  assert.equal(FileBlobStore.name, 'FileBlobStore')
  assert.equal(typeof FileBlobStore.extend, 'function')
  seed.save()
  assert.equal(fs.existsSync(lock), false)

  const empty = Buffer.alloc(0)
  const store = new FileBlobStore(file, { added: Buffer.from('hi') })
  assert.deepEqual(store.get(['old', 'missing']), { old: Buffer.from([0, 255]), missing: undefined })
  const events = []
  store.on('change', function (key, value, previous) {
    assert.equal(this, store)
    assert.equal(store.get(key), value)
    assert.deepEqual(fs.readFileSync(file), Buffer.from([0, 255, 99, 97, 116]))
    events.push([key, value, previous])
  })
  store.set('old', empty)
  assert.deepEqual(events, [['old', empty, Buffer.from([0, 255])]])
  const seen = []
  store.each((value, key) => seen.push([key, value.toString()]))
  assert.deepEqual(seen, [['added', 'hi'], ['old', ''], ['keep', 'cat']])

  fs.writeFileSync(lock, 'owned by fixture')
  store.save()
  assert.equal(fs.readFileSync(lock, 'utf8'), 'owned by fixture')
  assert.deepEqual(fs.readFileSync(file), Buffer.from([0, 255, 99, 97, 116]))
  fs.unlinkSync(lock)
  store.remove(['keep', 'missing'])
  store.save()
  assert.equal(fs.readFileSync(file, 'utf8'), 'hi')
  assert.deepEqual(JSON.parse(fs.readFileSync(map, 'utf8')), { added: [0, 2], old: [2, 2] })
  const restored = new FileBlobStore(file)
  assert.deepEqual(restored.get('old'), empty)
  assert.equal(restored.get('keep'), undefined)
  restored.clear()
  restored.save()
  assert.equal(fs.statSync(file).size, 0)
  assert.equal(fs.readFileSync(map, 'utf8'), '{}')
  assert.equal(events.length, 1, 'removal and clearing do not emit change')
})

test('FileBlobStore ignores incomplete or unreadable pairs, and releases its lock on write failure', t => {
  const FileBlobStore = utilities('FileBlobStore')
  const file = path.join(scratch(t), 'snapshot')
  const map = file + '.MAP'
  const lock = file + '.LOCK'
  fs.writeFileSync(file, 'not a snapshot without a map')
  assert.equal(new FileBlobStore(file).get('x'), undefined)
  fs.writeFileSync(map, '{bad json')
  assert.deepEqual(new FileBlobStore(file, { fresh: Buffer.from('x') }).get('fresh'), Buffer.from('x'))
  assert.equal(new FileBlobStore(file).get('x'), undefined)
  fs.writeFileSync(map, '{"x":{"0":0,"1":2}}')
  assert.throws(() => new FileBlobStore(file).get('x'), TypeError)
  fs.unlinkSync(map)
  fs.mkdirSync(map)
  const store = new FileBlobStore(file, { x: Buffer.from('wrote bytes before map') })
  assert.throws(() => store.save(), error => Boolean(error.code && error.code !== 'EEXIST'))
  assert.equal(fs.readFileSync(file, 'utf8'), 'wrote bytes before map')
  assert.equal(fs.existsSync(lock), false)
})

test('native LocalStore / SessionStore use separate namespaces, defaults and save-after-change', () => {
  withPage(window => {
    const LocalStore = utilities('LocalStore')
    const SessionStore = utilities('SessionStore')
    const Store = utilities('Store')
    const { localStorage, sessionStorage } = window
    localStorage.setItem('prefs', '{"zero":0,"nil":null,"flag":false}')
    sessionStorage.setItem('prefs', '"not an object"')
    const local = new LocalStore('prefs', { zero: 1, nil: 2, flag: true, extra: 'default' })
    const session = new SessionStore('prefs', { extra: 'session default' })
    assert.ok(local instanceof Store && session instanceof Store)
    assert.equal(LocalStore.name, 'LocalStore')
    assert.equal(SessionStore.name, 'SessionStore')
    assert.deepEqual(local.get(['zero', 'nil', 'flag', 'extra']), { zero: 0, nil: null, flag: false, extra: 'default' })
    assert.equal(session.get('extra'), 'session default')
    let called = 0
    local.on('change', function (key, next, previous) {
      called++
      assert.equal(this, local)
      assert.deepEqual([key, next, previous, local.get(key)], ['zero', 3, 0, 3])
      assert.equal(JSON.parse(localStorage.getItem('prefs')).zero, 0)
    })
    local.set('zero', 3)
    assert.equal(JSON.parse(localStorage.getItem('prefs')).zero, 3)
    assert.equal(new LocalStore('prefs').get('zero'), 3)
    local.remove(['zero', 'nil'])
    local.clear()
    assert.equal(called, 1)
    assert.equal(localStorage.getItem('prefs'), null)
    assert.equal(sessionStorage.getItem('prefs'), '{"extra":"session default"}')
    sessionStorage.setItem('broken', '{')
    assert.equal(new SessionStore('broken', { restored: true }).get('restored'), true)
    sessionStorage.setItem('array', '["kept"]')
    assert.equal(new SessionStore('array', { 0: 'default', 1: 'new' }).get('0'), 'kept')
    assert.equal(sessionStorage.getItem('array'), '["kept","new"]')
  })
})

test('safeStorage probes in order, preserves accessor errors, and falls back on denied or broken I/O', () => {
  const localStorage = storageFixture()
  const sessionStorage = storageFixture('wrong-read')
  const window = { localStorage, sessionStorage }
  withBrowser(window, {}, () => {
    const safeStorage = utilities('safeStorage')
    const memStorage = utilities('memStorage')
    assert.equal(safeStorage(''), localStorage)
    const key = localStorage.trace[0][1]
    assert.match(key, /^test-localStorage-\d+$/)
    assert.deepEqual(localStorage.trace, [['get', key], ['set', key, key], ['get', key], ['remove', key]])
    assert.equal(localStorage.values.size, 0)
    assert.equal(safeStorage('session'), memStorage)
    assert.deepEqual(sessionStorage.trace.map(entry => entry[0]), ['get'])
    assert.equal(sessionStorage.values.size, 0)
    window.sessionStorage = storageFixture('remove-fails')
    assert.equal(safeStorage('session'), memStorage)
    assert.equal(window.sessionStorage.values.size, 1)
    window.localStorage = storageFixture('blocked')
    assert.equal(safeStorage('local'), memStorage)
    assert.equal(window.localStorage.trace.length, 2)
    const originalNow = Date.now
    try {
      Date.now = () => 100
      const storage = storageFixture()
      storage.values.set('test-localStorage-100', 'existing value')
      window.localStorage = storage
      assert.equal(safeStorage(), memStorage)
      assert.equal(storage.values.get('test-localStorage-100'), 'existing value')
    } finally { Date.now = originalNow }
    assert.equal(safeStorage('unknown'), memStorage)
    const blocked = new Error('storage accessor')
    Object.defineProperty(window, 'localStorage', { get() { throw blocked } })
    assert.throws(() => safeStorage(), error => error === blocked)
  })
})

test('both browser stores pin the shared in-memory fallback at module load', () => {
  const window = { localStorage: storageFixture('blocked'), sessionStorage: undefined }
  withBrowser(window, {}, () => {
    const LocalStore = utilities('LocalStore')
    const SessionStore = utilities('SessionStore')
    const memStorage = utilities('memStorage')
    const key = 'fallback-prefs'
    const local = new LocalStore(key, { count: 1 })
    local.set('count', 2)
    const session = new SessionStore(key, { count: 5, theme: 'fixture' })
    assert.equal(session.get('count'), 2)
    assert.deepEqual(JSON.parse(memStorage.getItem(key)), { count: 2, theme: 'fixture' })
    window.localStorage = storageFixture()
    assert.equal(new LocalStore(key).get('theme'), 'fixture')
    assert.deepEqual(window.localStorage.trace, [])
    session.clear()
    assert.equal(memStorage.getItem(key), null)
  })
})

test('memStorage cloaks API names, retains the legacy key order and does not stringify values', () => {
  withBrowser({}, {}, () => {
    const storage = utilities('memStorage')
    for (const [key, value] of [['length', 'secret'], ['setItem', 'method'], ['name', 'first'], ['2', 37], ['blank', '']]) {
      storage.setItem(key, value)
    }
    assert.equal(storage.length, 5)
    assert.equal(storage.getItem('length'), 'secret')
    assert.equal(storage.getItem('blank'), null)
    assert.equal(storage.getItem('2'), 37)
    assert.deepEqual(Array.from({ length: 5 }, (_, index) => storage.key(index)), ['2', 'name', 'blank', 'length', 'setItem'])
    assert.equal(storage.key(-1), null)
    assert.equal(storage.key(5), null)
    assert.deepEqual(JSON.parse(JSON.stringify(storage)), { '2': 37, name: 'first', blank: '' })
    storage.removeItem('setItem')
    assert.equal(typeof storage.setItem, 'function')
    storage.clear()
    assert.equal(storage.length, 0)
    storage.setItem('', 'stop marker')
    storage.setItem('later', 'still present')
    storage.setItem('getItem', 'cloaked')
    storage.clear()
    assert.equal(storage.getItem('later'), 'still present')
    assert.equal(storage.getItem('getItem'), null)
    assert.equal(storage.key(0), '')
    const borrowed = {}
    storage.setItem.call(borrowed, 'own', 'value')
    assert.equal(storage.getItem.call(borrowed, 'own'), 'value')
    assert.equal(storage.getItem('own'), null)
  })
})

test('cookie encodes keys and values, keeps get/set aliases and deletes scoped cookies', () => {
  withPage(window => {
    const cookie = utilities('cookie')
    const rmCookie = utilities('rmCookie')
    assert.equal(cookie.get, cookie.set)
    const options = { expires: 2, secure: true }
    assert.equal(cookie.set('k e+y', 'a=b;% 文', options), cookie)
    assert.equal(options.path, '/')
    assert.ok(options.expires instanceof Date)
    assert.match(window.document.cookie, /k%20e%2By=a%3Db%3B%25%20%E6%96%87/)
    window.document.cookie = 'recovered=%66%ZZ; path=/'
    assert.equal(cookie.get('recovered'), 'f%ZZ')
    assert.equal(cookie.get('missing'), undefined)
    assert.equal(cookie.set('k e+y', undefined), 'a=b;% 文')
    assert.deepEqual(cookie.get(), { 'k e+y': 'a=b;% 文', recovered: 'f%ZZ' })
    assert.equal(cookie.remove('k e+y', options), cookie)
    assert.equal(cookie.get('k e+y'), undefined)
    cookie.set('scoped', 'value', { domain: 'example.test', path: '/a/b/' })
    cookie.remove('scoped')
    assert.equal(cookie.get('scoped'), 'value')
    assert.equal(rmCookie('scoped'), undefined)
    assert.equal(cookie.get('scoped'), undefined)
  })
})

test('rmCookie tries root and nested domain/path pairs in order and stops on a falsy read', () => {
  const window = { location: { hostname: 'a.b', pathname: '/x//y' } }
  withBrowser(window, {}, () => {
    const cookie = utilities('cookie')
    const rmCookie = utilities('rmCookie')
    const attempts = []
    cookie.remove = (key, { domain, path } = {}) => { attempts.push([key, domain, path]) }
    cookie.get = () => attempts.length < 7 ? 'exists' : ''
    rmCookie('sample')
    assert.deepEqual(attempts, [
      ['sample', undefined, undefined], ['sample', 'b', '/'], ['sample', 'b', undefined],
      ['sample', 'b', '/x'], ['sample', undefined, '/x'],
      ['sample', 'b', '/x/'], ['sample', undefined, '/x/'],
    ])
  })
})

test('ReduceStore notifies a snapshot, including duplicates, while nested dispatch sees subscriptions mutate', () => {
  const ReduceStore = utilities('ReduceStore')
  const trace = []
  const store = new ReduceStore(function (state, action) {
    assert.equal(this, store)
    if (action.fail) throw action.fail
    return state + action.delta
  }, 0)
  assert.equal(ReduceStore.name, 'ReduceStore')
  assert.equal(typeof ReduceStore.extend, 'function')
  function duplicate() {
    assert.equal(this[1], duplicate)
    trace.push(['duplicate', store.getState()])
  }
  store.subscribe(() => {
    trace.push(['first', store.getState()])
    if (store.getState() === 1) {
      unsubscribe()
      unsubscribe()
      store.subscribe(() => trace.push(['new', store.getState()]))
      store.dispatch({ delta: 2 })
    }
  })
  const unsubscribe = store.subscribe(duplicate)
  store.subscribe(duplicate)
  const action = { delta: 1 }
  assert.equal(store.dispatch(action), action)
  assert.equal(store.getState(), 3)
  assert.deepEqual(trace, [['first', 1], ['first', 3], ['new', 3], ['duplicate', 3], ['duplicate', 3]])
  assert.throws(() => store.dispatch({ fail: new Error('reducer failed') }), /reducer failed/)
  assert.equal(store.getState(), 3)
  assert.equal(trace.length, 5)
})

test('State sets current before emitting, retains a live source array and reports transition errors', () => {
  const State = utilities('State')
  const Emitter = utilities('Emitter')
  const from = ['stopped']
  const events = { play: { from, to: 'playing' } }
  const state = new State('idle', events)
  assert.equal(State.name, 'State')
  assert.ok(state instanceof Emitter)
  const seen = []
  state.on('play', function (...args) {
    assert.equal(this, state)
    assert.ok(this.is('playing'))
    seen.push(args)
  })
  state.on('error', (error, name) => seen.push([error.message, name, state.current]))
  state.play('ignored')
  from.push('idle')
  events.play.to = 'changed after construction'
  assert.equal(state.play('src', 7), undefined)
  assert.deepEqual(seen, [['idle => playing error', 'play', 'idle'], ['src', 7]])
})

test('JsonTransformer retains root/reference overloads, callback receivers and path semantics', () => {
  const JsonTransformer = utilities('JsonTransformer')
  const data = { 'literal.key': 7, list: [1, , 3], price: { total: 9 } }
  const edit = new JsonTransformer(data)
  assert.equal(JsonTransformer.name, 'JsonTransformer')
  assert.equal(edit.get(null), data)
  assert.equal(edit.get('literal.key'), 7)
  assert.equal(edit.map('list', 'mapped', function (value, index, source) {
    assert.equal(this, edit)
    assert.equal(source, data.list)
    return value ?? index
  }), edit)
  assert.deepEqual(edit.get('mapped'), [1, 1, 3])
  assert.equal(edit.filter('mapped', value => value === 1), edit)
  assert.deepEqual(edit.get('mapped'), [1, 1])
  edit.compute(['price.total', 'absent'], 'summary', function (...args) {
    assert.equal(this, edit)
    assert.deepEqual(args, [9, undefined])
    return args[0] * 2
  }).remove(['price.total', 'literal.key']).set('explicit', undefined)
  assert.equal(edit.get(), data)
  assert.equal(edit.get('summary'), 18)
  assert.deepEqual(data.price, {})
  assert.equal(Object.hasOwn(data, 'literal.key'), false)
  assert.equal(Object.hasOwn(data, 'explicit'), true)
  edit.set('__proto__.storageExtra', true)
  assert.equal(Object.prototype.storageExtra, undefined)
  edit.compute(function (root) {
    assert.equal(root, data)
    assert.equal(this, edit)
    return root.mapped
  }).map(value => value + 1).filter(value => value > 1)
  assert.equal(edit.toString(), '[2,2]')
  assert.equal(edit.set('replacement'), edit)
  assert.equal(edit.toString(), '"replacement"')
})
