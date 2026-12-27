// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { test } = require('node:test')
const vm = require('node:vm')

const packageDir = path.resolve(process.env.UTILITIES_TEST_PACKAGE || path.join(__dirname, '../vendor/packages/utilities'))
const randomModules = ['randomId', 'randomItem', 'sample', 'seedRandom', 'shuffle']

function loadInHost(globals = {}, modules = new Map()) {
  const context = vm.createContext(globals)
  return function load(name) {
    if (modules.has(name)) return modules.get(name)
    const filename = path.join(packageDir, name + '.js')
    const run = vm.compileFunction(fs.readFileSync(filename, 'utf8'), ['module', 'exports', 'require'], {
      filename,
      parsingContext: context,
    })
    const module = { exports: {} }
    run(module, module.exports, dependency => {
      assert.match(dependency, /^\.\/[\w$]+$/)
      return load(dependency.slice(2))
    })
    modules.set(name, module.exports)
    return module.exports
  }
}

function withRandom(draws) {
  const math = Object.create(Math)
  math.random = () => {
    assert.ok(draws.length, 'unexpected draw')
    return draws.shift()
  }
  return loadInHost({ Math: math })
}

test('generated runtime and type indexes keep the platform exports', () => {
  for (const name of randomModules) {
    assert.equal(typeof require(path.join(packageDir, name + '.js')), 'function', name)
  }
  for (const [index, names] of [['node', randomModules], ['browser', [...randomModules, 'workerize']]]) {
    for (const extension of ['js', 'd.ts']) {
      const contents = fs.readFileSync(path.join(packageDir, index + '.' + extension), 'utf8')
      for (const name of [...randomModules, 'workerize', 'wx']) {
        assert.equal(contents.includes("require('./" + name + "');"), names.includes(name), index + '.' + extension + ': ' + name)
      }
    }
  }
})

test('randomId maps bytes in reverse order and retains the default alphabet', () => {
  const requests = []
  const randomId = loadInHost({}, new Map([['randomBytes', size => {
    requests.push(size)
    return Uint8Array.from([0, 63, 64, 255].slice(0, size))
  }]]))('randomId')
  assert.equal(randomId.length, 0)
  assert.equal(randomId(4), 'zMzM')
  assert.equal(randomId(4, 'abc'), 'abaa')
  assert.equal(randomId(2, ''), 'undefinedundefined')
  assert.equal(randomId(0), '')
  assert.deepEqual(requests, [4, 4, 2, 0])
  assert.equal(require(path.join(packageDir, 'randomId.js'))().length, 21)
})

test('randomItem reaches both endpoints and keeps empty and sparse arrays readable', () => {
  const draws = [0, 0.999, 0.5, 0.5]
  const randomItem = withRandom(draws)('randomItem')
  const sparse = ['first', 'middle', 'last']
  delete sparse[1]
  assert.equal(randomItem(['first', 'middle', 'last']), 'first')
  assert.equal(randomItem(['first', 'middle', 'last']), 'last')
  assert.equal(randomItem([]), undefined)
  assert.equal(randomItem(sparse), undefined)
  assert.deepEqual(draws, [])
})

test('sample clamps counts, selects without replacement and leaves callers intact', () => {
  const draws = [0.99, 0, 0.99, 0.99, 0.99, 0.99, 0, 0]
  const sample = withRandom(draws)('sample')
  const input = Object.freeze(['a', 'b', 'c', 'd'])
  assert.deepEqual(Array.from(sample(input, 2.5)), ['d', 'b'])
  assert.deepEqual(Array.from(sample(input, -2)), [])
  assert.deepEqual(Array.from(sample(input, NaN)), [])
  const collection = Object.assign(Object.create({ inherited: 0 }), { a: 'a', b: 'b', c: 'c' })
  assert.deepEqual(Array.from(sample(collection, 20)), ['c', 'a', 'b'])
  assert.equal(sample('abcd', 2), 'ab')
  assert.deepEqual(draws, [])
})

test('shuffle makes a full sample including duplicate values without mutating the input', () => {
  const draws = [0.99, 0.99, 0.99, 0.99]
  const shuffle = withRandom(draws)('shuffle')
  const input = Object.freeze(['a', 'b', 'a', 'c'])
  assert.deepEqual(Array.from(shuffle(input)), ['c', 'a', 'b', 'a'])
  assert.deepEqual(Array.from(shuffle([])), [])
  assert.deepEqual(draws, [])
})

test('seedRandom preserves repeatable independent sequences, defaults and signed rounding', () => {
  const seedRandom = require(path.join(packageDir, 'seedRandom.js'))
  assert.equal(seedRandom.length, 1)
  const first = seedRandom(19920719, 0, 100, false)
  const second = seedRandom(19920719, 0, 100, false)
  assert.deepEqual([first(), first(), second(), first(), second()], [7, 68, 7, 77, 68])
  const defaults = seedRandom(123)
  assert.deepEqual([defaults(), defaults()], [0.11539780521262002, 0.5263074417009602])
  const descending = seedRandom(-100, 10, -5, false)
  assert.deepEqual([descending(), descending(), descending()], [21, 23, 10])
  assert.equal(seedRandom(0, 3, 3)(), 3)
})

test('workerize round-trips concurrent calls and error messages without Object.create', { timeout: 5000 }, async () => {
  const blobs = new Map()
  let currentWorker
  const globals = {
    Blob,
    Promise,
    URL: {
      createObjectURL(blob) {
        const url = 'blob:fixture/' + blobs.size
        blobs.set(url, blob)
        return url
      },
    },
    Worker: class {
      terminate() { this.terminated = true }
      constructor(url) {
        currentWorker = this
        this.ready = blobs.get(url).text().then(source => {
          const worker = { setTimeout, postMessage: data => {
            const message = structuredClone(data)
            queueMicrotask(() => this.onmessage({ data: message }))
          } }
          vm.runInNewContext(source, worker, { filename: 'synthetic-worker.js' })
          return worker
        })
      }
      postMessage(data) {
        const message = structuredClone(data)
        this.ready.then(worker => worker.onmessage({ data: message }))
      }
    },
  }
  globals.global = globals

  const host = vm.createContext(globals)
  vm.runInContext('delete Object.create', host)
  const workerize = loadInHost(host)('workerize')
  // Only this self-contained synthetic function is serialized and executed.
  const run = workerize(function fixture(mode, value) {
    if (mode === 'reason') return Promise.reject(value)
    if (mode === 'uncloneable') return Promise.resolve(() => {})
    if (mode === 'forever') return new Promise(() => {})
    if (mode === 'throw') throw new Error('sync failure')
    if (mode === 'reject') return Promise.reject(new Error('async failure'))
    if (mode === 'empty error') throw new Error('')
    if (mode === 'slow') return new Promise(resolve => setTimeout(() => resolve(value), 20))
    return { value, receiver: this === fixture }
  })

  const order = []
  const slow = run('slow', 17).then(value => { order.push('slow'); return value })
  const fast = run('fast', { count: 3 }).then(value => { order.push('fast'); return value })
  assert.deepEqual(await Promise.all([slow, fast]), [17, { value: { count: 3 }, receiver: true }])
  assert.deepEqual(order, ['fast', 'slow'])
  await assert.rejects(run('throw'), { name: 'Error', message: 'sync failure' })
  await assert.rejects(run('reject'), { name: 'Error', message: 'async failure' })
  await assert.rejects(run('empty error'), { name: 'Error', message: '' })
  await assert.rejects(run('fast', () => {}), { name: 'DataCloneError' })
  assert.deepEqual(await run('fast', 9), { value: 9, receiver: true })
  await assert.rejects(run('reason', 'busy'), { message: 'busy' })
  await assert.rejects(run('reason', null), { message: 'null' })
  await assert.rejects(run('uncloneable'), { name: 'Error' })
  const pending = [run('forever'), run('forever')]
  currentWorker.onerror({ message: 'Worker stopped' })
  for (const call of pending) await assert.rejects(call, { message: 'Worker stopped' })
  await assert.rejects(run('again'), { message: 'Worker stopped' })
  assert.equal(currentWorker.terminated, true)
})

test('wx wraps only eligible own keys and forwards callbacks with the host receiver', async () => {
  const delivered = { data: 'saved' }
  const failure = { errMsg: 'fixture failure' }
  const wx = Object.assign(Object.create({ inherited() {} }), {
    getStorage(options) {
      assert.equal(this, wx)
      assert.equal(options.key, 'key')
      options.success(delivered)
      return { abort() {} }
    },
    rejected(options) { options.fail(failure) },
    throws() { throw new Error('fixture exception') },
    offChange(options) { options.success('eligible') },
    onChange() {},
    getStorageSync() {},
    createSelectorQuery() {},
    stopRecord() {},
    arrayBufferToBase64() {},
    version: 1,
  })
  Object.defineProperty(wx, 'hidden', { value() {} })

  const wrapped = loadInHost({ wx })('wx')
  assert.deepEqual(Object.keys(wrapped).sort(), ['getStorage', 'offChange', 'rejected', 'throws', 'version'])
  wx.addedLater = () => {}
  assert.equal(wrapped.addedLater, undefined)
  const oldSuccess = () => assert.fail('replaced success callback ran')
  const oldFail = () => assert.fail('replaced failure callback ran')
  const options = { key: 'key', success: oldSuccess, fail: oldFail }
  assert.equal(await wrapped.getStorage(options), delivered)
  assert.notEqual(options.success, oldSuccess)
  assert.notEqual(options.fail, oldFail)
  assert.equal(await wrapped.offChange({}), 'eligible')
  await assert.rejects(wrapped.rejected({}), error => error === failure)
  await assert.rejects(wrapped.throws({}), { message: 'fixture exception' })
  await assert.rejects(wrapped.version({}), { name: 'TypeError' })
  await assert.rejects(wrapped.getStorage(), { name: 'TypeError' })
})
