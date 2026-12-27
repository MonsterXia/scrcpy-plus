// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { spawnSync } = require('node:child_process')
const fs = require('node:fs')
const { createRequire } = require('node:module')
const os = require('node:os')
const path = require('node:path')
const { test } = require('node:test')
const vm = require('node:vm')
const { JSDOM } = require('jsdom')

const packageDir = path.resolve(process.env.UTILITIES_TEST_PACKAGE || path.join(__dirname, '../vendor/packages/utilities'))
const load = name => require(path.join(packageDir, `${name}.js`))

function realm(globals = {}, overrides = {}, commonJS = {}) {
    const context = vm.createContext(globals)
    const cache = new Map()
    function local(name) {
        if (Object.hasOwn(overrides, name)) return overrides[name]
        assert.match(name, /^\.[/][\w$]+$/, `unexpected host import: ${name}`)
        const filename = path.join(packageDir, name + '.js')
        if (!cache.has(filename)) {
            const mod = { exports: {}, filename, ...commonJS.module }
            cache.set(filename, mod)
            const wrap = vm.runInContext(`(function (exports, require, module) {\n${fs.readFileSync(filename, 'utf8')}\n})`, context, { filename })
            wrap(mod.exports, local, mod)
        }
        return cache.get(filename).exports
    }
    return Object.assign(local, commonJS.require)
}

function fixtures(t) {
    const root = fs.realpathSync(os.tmpdir())
    const dir = fs.mkdtempSync(path.join(root, 'utilities-platform-'))
    t.after(() => {
        assert.equal(path.dirname(dir), root)
        fs.rmSync(dir, { recursive: true, force: true })
    })
    return { dir, file: (name, source) => {
        const filename = path.join(dir, name)
        fs.writeFileSync(filename, source)
        return filename
    } }
}

test('deep imports retain CommonJS function shape and environment memberships', () => {
    for (const [name, arity] of Object.entries({
        isNative: 1, kill: 1, lazyImport: 2, lazyRequire: 1, cacheRequire: 0,
        delRequireCache: 1, open: 1, openFile: 0,
    })) {
        assert.equal(typeof load(name), 'function')
        assert.equal(load(name).name, 'exports')
        assert.equal(load(name).length, arity)
    }
    const both = ['isNative', 'uncaught']
    const node = ['cgroup', 'fs', 'kill', 'lazyImport', 'lazyRequire', 'cacheRequire', 'delRequireCache', 'open']
    for (const [env, members] of [['node', node], ['browser', ['openFile']]]) {
        const other = env === 'node' ? ['openFile'] : node
        const index = fs.readFileSync(path.join(packageDir, `${env}.js`), 'utf8')
        const types = fs.readFileSync(path.join(packageDir, `${env}.d.ts`), 'utf8')
        for (const name of [...members, ...both, ...other]) {
            const expected = !other.includes(name)
            assert.equal(index.includes(`exports.${name} = require('./${name}');`), expected, `${env}/${name} JS`)
            assert.equal(types.includes(`export import ${name} = require('./${name}');`), expected, `${env}/${name} types`)
        }
    }
})

test('cgroup v1 and v2 preserve units, sentinels, paths and memoized host detection', () => {
    const data = {
        'cpuacct/cpuacct.usage': '1850\n', 'cpu/cpu.cfs_quota_us': '-1\n', 'cpu/cpu.cfs_period_us': '50000',
        'cpuset/cpuset.effective_cpus': '0-2,5,7-8\n', 'memory/memory.limit_in_bytes': '8388608',
        'memory/memory.usage_in_bytes': '1024', 'cpu.stat': 'user_usec 100\n usage_usec 120 \n', 'cpu.max': 'max 50000\n',
        'cpuset.cpus.effective': '3,7-9', 'memory.max': 'max', 'memory.current': '16384',
    }
    const root = '/sys/fs/cgroup/'
    let v2 = false
    let probes = 0
    const native = {
        existsSync(file) { assert.equal(file, root + 'cgroup.controllers'); probes++; return v2 },
        readFileSync(file, encoding) {
            assert.ok(file.startsWith(root)); assert.equal(encoding, 'utf8')
            const key = file.slice(root.length)
            if (!Object.hasOwn(data, key)) throw new Error(`missing ${key}`)
            return data[key]
        },
    }
    const old = realm({}, { fs: native })('./cgroup')
    assert.equal(old.version(), 1)
    v2 = true
    assert.equal(old.version(), 1)
    assert.equal(old.cpu.stat().usage, 2)
    assert.equal(old.cpu.max(), Infinity)
    data['cpu/cpu.cfs_quota_us'] = '75000'
    assert.equal(old.cpu.max(), 1.5)
    assert.deepEqual([...old.cpuset.cpus().effective], [0, 1, 2, 5, 7, 8])
    assert.equal(old.memory.max(), 8388608)
    assert.equal(old.memory.current(), 1024)
    const current = realm({}, { fs: native })('./cgroup')
    assert.equal(current.version(), 2)
    assert.equal(current.cpu.stat().usage, 120)
    assert.equal(current.cpu.max(), Infinity)
    data['cpu.max'] = '25000 50000\n'
    assert.equal(current.cpu.max(), 0.5)
    assert.deepEqual([...current.cpuset.cpus().effective], [3, 7, 8, 9])
    assert.equal(current.memory.max(), Infinity)
    data['memory.max'] = 'max\n'
    assert.equal(current.memory.max(), Infinity)
    data['cpuset.cpus.effective'] = '\n'
    assert.deepEqual([...current.cpuset.cpus().effective], [])
    assert.equal(current.memory.current(), 16384)
    delete data['memory.current']
    assert.throws(() => current.memory.current(), /missing memory.current/)
    assert.equal(probes, 2)
})

test('fs wraps callback methods rather than exporting fs.promises', async t => {
    const api = load('fs')
    const { dir, file } = fixtures(t)
    const filename = file('payload.txt', 'x')
    assert.notEqual(api.readFile, fs.promises.readFile)
    assert.equal(api.readFileSync, undefined)
    assert.equal(await api.exists(filename), true)
    await api.writeFile(filename, Buffer.from('abc'))
    assert.equal(await api.readFile(filename, 'utf8'), 'abc')
    assert.deepEqual(await api.readFile(filename), Buffer.from('abc'))
    assert.deepEqual(await api.readdir(dir), ['payload.txt'])
    const fd = await api.open(filename, 'r')
    try {
        const payload = Buffer.alloc(3)
        assert.equal(await api.read(fd, payload, 0, 3, 0), 3)
        assert.equal(payload.toString(), 'abc')
    } finally { await api.close(fd) }
    await api.unlink(filename)
    assert.equal(await api.exists(filename), false)
    await assert.rejects(api.readFile(filename), { code: 'ENOENT' })
})

test('isNative handles native functions and host constructor representations', () => {
    const isNative = load('isNative')
    assert.equal(isNative(Object.prototype.hasOwnProperty), true)
    assert.equal(isNative(Math.min.bind(null)), true)
    assert.equal(isNative(function userDefined() {}), false)
    assert.equal(isNative({ [Symbol.toStringTag]: 'WidgetConstructor' }), true)
    assert.equal(isNative('[object WidgetConstructor]'), false)
    assert.equal(isNative(null), false)
})

test('kill and open use exact Windows/POSIX commands and only stubbed host operations', () => {
    for (const windows of [true, false]) {
        const calls = []
        const child = { unref() { assert.equal(this, child); calls.push(['unref']) } }
        const process = { kill(...args) { calls.push(['kill', ...args]); throw new Error('gone') } }
        const cp = {
            spawn(...args) { calls.push(['spawn', ...args]); return child },
            spawnSync(cmd, args, options) {
                calls.push(['spawnSync', cmd, [...args], options.stdio]); throw new Error('unavailable')
            },
        }
        const local = realm({ process }, { './isWindows': windows, child_process: cp })
        assert.equal(local('./kill')(42), undefined)
        const target = 'fixture target & literal'
        assert.equal(local('./open')(target), child)
        calls[1][2] = [...calls[1][2]]
        assert.deepEqual(calls, [
            windows ? ['spawnSync', 'taskkill', ['/pid', 42, '/T', '/F'], 'ignore'] : ['kill', 42, 'SIGKILL'],
            windows ? ['spawn', 'cmd', ['/c', 'start', '""', '/b', target]] : ['spawn', 'open', [target]],
            ['unref'],
        ])
    }
})

test('lazyRequire defers local fixtures, shares truthy results and retries falsy ones', t => {
    const { file } = fixtures(t)
    const local = createRequire(file('caller.cjs', ''))
    const filename = file('data.cjs', 'module.exports = { fixture: true }')
    t.after(() => { delete local.cache[filename] })
    const calls = []
    const api = load('lazyRequire')(id => {
        calls.push(id)
        return id === 'zero' ? 0 : local(id)
    })
    const first = api('./data.cjs')
    const second = api('./data.cjs')
    assert.notEqual(first, second)
    assert.equal(local.cache[filename], undefined)
    assert.equal(first(), second())
    assert.equal(first().fixture, true)
    assert.equal(api('zero')(), 0)
    assert.equal(api('zero')(), 0)
    assert.equal(api('toString')(), Object.prototype.toString)
    assert.deepEqual(calls, ['./data.cjs', 'zero', 'zero'])
})

test('lazyImport handles deferred/inferred local paths, cached .js, and proxy traps', t => {
    const { dir, file } = fixtures(t)
    const filename = file('fixture.js', 'module.exports = { data: 3 }')
    const inferred = file('caller.cjs', `module.exports = require(${JSON.stringify(path.join(packageDir, 'lazyImport.js'))})(require)('./fixture')`)
    const local = createRequire(inferred)
    t.after(() => { delete local.cache[filename]; delete local.cache[inferred] })
    const proxy = local(inferred)
    assert.equal(local.cache[filename], undefined)
    assert.throws(() => Object.getOwnPropertyDescriptor(proxy, 'data'), TypeError)
    assert.equal('data' in proxy, true)
    assert.equal(proxy.data, 3)
    proxy.extra = 6
    const object = local('./fixture.js')
    assert.deepEqual(Object.keys(proxy), ['data', 'extra'])
    assert.equal(Object.prototype.toString.call(proxy), '[object Object]')
    assert.equal(Object.getOwnPropertyDescriptor(object, 'valueOf').enumerable, false)
    assert.equal(load('lazyImport')(local, dir)('./fixture'), object)
    assert.equal(load('lazyImport')(local, dir)('./fixture.js'), object)

    let tries = 0
    function Example(value) { return this.value = value }
    const callable = load('lazyImport')(() => {
        if (++tries === 1) throw new Error('retry')
        return Example
    })('deferred')
    assert.throws(() => callable.call({ value: 0 }, 2), /retry/)
    assert.equal(callable.call({ value: 0 }, 2), 2)
    const instance = new callable(4)
    assert.ok(instance instanceof Example)
    assert.equal(instance.value, 4)
    assert.equal(tries, 2)
    const numeric = load('lazyImport')(() => 17)('number')
    assert.equal(+numeric, 17)
    assert.equal(String(numeric), '17')
    const array = load('lazyImport')(() => [2, 3])('array')
    assert.equal(array.length, 2)
    assert.equal(Object.getOwnPropertyDescriptor(array, 'length').configurable, true)
})

test('lazyImport constructs the export without Reflect.construct and ignores the proxy newTarget', () => {
    for (const reflect of [Reflect, {}, undefined]) {
        class Fixture {
            static bind() { assert.fail('the export bind method was used') }
            constructor(...args) {
                this.args = args
                this.target = new.target
            }
        }
        Object.defineProperty(Fixture, 'name', { get() { assert.fail('the export name was read') } })
        function AnotherTarget() {}
        let imports = 0
        const lazyImport = realm({ Reflect: reflect }, { path })('./lazyImport')
        const deferred = lazyImport(id => {
            assert.equal(id, 'fixture')
            imports++
            return Fixture
        })('fixture')
        assert.equal(imports, 0)
        const direct = new deferred('direct', 1)
        const indirect = Reflect.construct(deferred, ['indirect', 2], AnotherTarget)
        assert.equal(imports, 1)
        assert.deepEqual(direct.args, ['direct', 1])
        assert.deepEqual(indirect.args, ['indirect', 2])
        for (const instance of [direct, indirect]) {
            assert.equal(Object.getPrototypeOf(instance), Fixture.prototype)
            assert.equal(instance.target, Fixture)
        }
    }
})

test('delRequireCache finds the caller and clears circular local descendants', t => {
    const { file } = fixtures(t)
    const a = file('a.cjs', 'exports.b = require("./b.cjs")')
    const b = file('b.cjs', 'exports.a = require("./a.cjs")')
    const driver = file('driver.cjs', `const remove = require(${JSON.stringify(path.join(packageDir, 'delRequireCache.js'))}); module.exports = id => remove(id)`)
    t.after(() => { for (const id of [a, b, driver]) delete require.cache[id] })
    const original = require(a)
    const remove = require(driver)
    assert.equal(original.b.a, original)
    assert.equal(remove('./missing.cjs'), undefined)
    assert.equal(remove('node:fs'), undefined)
    assert.equal(remove('./a.cjs'), undefined)
    assert.equal(require.cache[a], undefined)
    assert.equal(require.cache[b], undefined)
    assert.notEqual(require(a), original)
})

test('delRequireCache skips native descendants and invalidates only root path-cache keys', () => {
    const root = { filename: '/fixture/root.js', id: '/fixture/root.js' }
    const child = { filename: '/fixture/child.js', id: '/fixture/child.js', children: [root] }
    const binary = { filename: '/fixture/native.node', id: '/fixture/native.node', children: [] }
    root.children = [child, binary]
    const cache = { [root.id]: root, [child.id]: child, [binary.id]: binary }
    const pathCache = { [`${root.id}\0parent`]: root.id, [`${child.id}\0parent`]: child.id, unrelated: root.id }
    const local = realm({}, { path: path.posix }, {
        require: { cache, resolve: id => id },
        module: { constructor: { _pathCache: pathCache } },
    })
    local('./delRequireCache')(root.id)
    assert.deepEqual(Object.keys(cache), [binary.id])
    assert.deepEqual(Object.keys(pathCache), [`${child.id}\0parent`, 'unrelated'])
})

test('cacheRequire enables hooks only in a test child and persists code and compile cache', t => {
    const { dir, file } = fixtures(t)
    const cache = path.join(dir, 'cache')
    const sample = file('sample.js', `module.exports = {
        value: require('./dependency.js'), resolved: require.resolve('./dependency.js'),
        lookupPaths: Array.isArray(require.resolve.paths('./dependency.js')),
        main: require.main === process.mainModule, extensions: typeof require.extensions['.js'] === 'function',
        self: require.cache[__filename] === module,
    }`)
    const dependency = file('dependency.js', 'module.exports = 42')
    const script = file('driver.cjs', `
        const enable = require(${JSON.stringify(path.join(packageDir, 'cacheRequire.js'))})
        const options = { dir: ${JSON.stringify(cache)}, code: true }
        enable(options)
        const probe = {}; enable(probe)
        console.log(JSON.stringify([options, probe, require('./sample.js')]))
    `)
    for (let i = 0; i < 2; i++) {
        const result = spawnSync(process.execPath, [script], { cwd: dir, encoding: 'utf8', timeout: 8000 })
        assert.equal(result.status, 0, result.error?.message || result.stderr)
        assert.deepEqual(JSON.parse(result.stdout), [
            { dir: cache, code: true, requirePath: true, compileCache: true }, {},
            { value: 42, resolved: dependency, lookupPaths: true, main: true, extensions: true, self: true },
        ])
        const map = JSON.parse(fs.readFileSync(path.join(cache, 'compile-cache.MAP'), 'utf8'))
        assert.ok(map[sample][1] > map[sample][0])
        assert.ok(fs.statSync(path.join(cache, 'compile-cache')).size > 0)
        assert.ok(fs.existsSync(path.join(cache, 'require-file.json')))
    }
})

test('cacheRequire refreshes stale bytecode even when the wrapped source length is unchanged', t => {
    const { dir, file } = fixtures(t)
    const driver = file('driver.cjs', `
        const enable = require(${JSON.stringify(path.join(packageDir, 'cacheRequire.js'))})
        enable({ dir: './cache', requirePath: false })
        console.log(require('./value.js'))
    `)
    let previous
    for (const value of [42, 43, 777, 777]) {
        file('value.js', 'module.exports = ' + value)
        const result = spawnSync(process.execPath, [driver], { cwd: dir, encoding: 'utf8', timeout: 8000 })
        assert.equal(result.status, 0, result.error?.message || result.stderr)
        assert.equal(result.stdout.trim(), String(value))
        const bytes = fs.readFileSync(path.join(dir, 'cache', 'compile-cache'))
        if (previous) assert.equal(previous.bytes.equals(bytes), value === previous.value)
        previous = { value, bytes }
    }
})

test('openFile appends a hidden input, removes it on change and resolves the same FileList', async () => {
    const dom = new JSDOM('<!doctype html><body></body>')
    const { window } = dom
    const { document } = window
    const clicks = []
    window.HTMLInputElement.prototype.click = function () {
        assert.equal(this.parentNode, document.body)
        clicks.push(this)
    }
    try {
        const openFile = realm({ document })('./openFile')
        for (const options of [undefined, { accept: 'text/plain', multiple: true }]) {
            const promise = openFile(options)
            const input = clicks.at(-1)
            assert.equal(input.type, 'file')
            assert.equal(input.style.position, 'fixed')
            assert.equal(input.style.visibility, 'hidden')
            assert.equal(input.accept, options?.accept || '')
            assert.equal(input.multiple, !!options?.multiple)
            const files = input.files
            input.dispatchEvent(new window.Event('change'))
            assert.equal(input.isConnected, false)
            assert.equal(await promise, files)
        }
        assert.equal(clicks.length, 2)
        const cancelled = openFile()
        const input = clicks.at(-1)
        input.dispatchEvent(new window.Event('cancel'))
        assert.equal(input.isConnected, false)
        assert.deepEqual(Array.from(await cancelled), [])
    } finally { window.close() }
})

test('uncaught registers once and gates the forwarding of host errors/rejections', () => {
    for (const browser of [false, true]) {
        const callbacks = new Map()
        const register = (event, listener) => { assert.ok(!callbacks.has(event)); callbacks.set(event, listener) }
        const local = realm(browser ? { window: { addEventListener: register } } : { process: { on: register } }, { './isBrowser': browser })
        const api = local('./uncaught')
        assert.equal(local('./uncaught'), api)
        assert.deepEqual([...callbacks.keys()], browser ? ['error', 'unhandledrejection'] : ['uncaughtException', 'unhandledRejection'])
        const error = new Error('original')
        const reason = { rejected: true }
        const emitError = e => callbacks.get(browser ? 'error' : 'uncaughtException')(browser ? { error: e, message: 'ignored' } : e)
        const seen = []
        function listen(value) { assert.equal(this, api); seen.push(value) }
        api.addListener(listen)
        emitError(error)
        assert.deepEqual(seen, [])
        api.start()
        emitError(error)
        callbacks.get(browser ? 'unhandledrejection' : 'unhandledRejection')(browser ? { reason } : reason)
        assert.deepEqual(seen, [error, reason])
        if (browser) {
            callbacks.get('error')({ message: 'worker', filename: 'worker.js', lineno: 7, colno: 4 })
            assert.equal(seen.pop().stack, 'Error: worker \n at worker.js:7:4')
            callbacks.get('error')({})
        }
        api.rmListener(listen)
        emitError(error)
        api.addListener(listen)
        api.stop()
        emitError(error)
        api.start()
        api.rmAllListeners()
        emitError(error)
        assert.deepEqual(seen, [error, reason])
        assert.equal(callbacks.size, 2)
    }
})
