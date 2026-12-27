// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { test } = require('node:test')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const { createRequire, isBuiltin } = require('node:module')
const { runInNewContext } = require('node:vm')
const { buildSync } = require('esbuild')
const prefix = process.env.UTILITIES_TEST_PACKAGE
const locate = name => require.resolve(prefix ? join(prefix, name + '.js') : `@scrcpy-plus/utilities/${name}`)
const load = name => require(locate(name))

function browser(name, setup, expression) {
  const { text } = buildSync({
    entryPoints: [locate(name)], write: false, bundle: true, format: 'iife', platform: 'browser', globalName: 'entry',
  }).outputFiles[0]
  return runInNewContext(`${setup}\n${text}\n${expression}`, {}, {
    contextCodeGeneration: { strings: false, wasm: false },
  })
}

test('UUID sets version and variant on the native generator bytes', t => {
  const crypto = require('node:crypto')
  const bytes = Buffer.from(Array.from({ length: 16 }, (_, index) => index + 240))
  const mock = t.mock.method(crypto, 'randomBytes', () => bytes)
  assert.equal(load('randomBytes')(16), bytes)
  assert.equal(load('uuid')(), 'f0f1f2f3-f4f5-46f7-b8f9-fafbfcfdfeff')
  assert.equal(bytes[6], 0x46)
  assert.equal(bytes[8], 0xb8)
  assert.deepEqual(mock.mock.calls.map(call => call.arguments), [[16], [16]])
})

test('browser randomness prefers window crypto, then msCrypto, then integer fallback', () => {
  const fake = `var document = { nodeType: 9 }; var captured;
    var provider = { getRandomValues(bytes) { if (this !== provider) throw Error('receiver'); captured = bytes; bytes[1] = 241; } };`
  const expr = 'var result = entry(3); result === captured && result[1] === 241 && result.length === 3;'
  assert.equal(browser('randomBytes', fake + 'var window = { crypto: provider, msCrypto: {} };', expr), true)
  assert.equal(browser('randomBytes', fake + 'var window = { msCrypto: provider };', expr), true)
  assert.equal(browser('randomBytes', 'var window = {}; var document = {nodeType: 9}; Math.random = () => 0.5;', 'entry(2).join()'), '128,128')
  assert.equal(browser('random', 'Math.random = () => 0.5;', 'entry(4)'), 2)
  assert.equal(browser('random', 'Math.random = () => 0.5;', 'entry(0.1, 2.1)'), 1.105)
})

test('older Node CommonJS loads crypto through the local module wrapper', () => {
  const entry = locate('randomBytes')
  const localRequire = createRequire(entry)
  const native = { randomBytes: size => ({ size, source: 'native' }) }
  const owner = { exports: {}, require: id => id === 'crypto' ? native : localRequire(id) }
  const legacyProcess = { [Symbol.toStringTag]: 'process' }
  const factory = runInNewContext(`(function (require, module, exports, process) {
${readFileSync(entry, 'utf8')}
})`)
  factory(owner.require, owner, owner.exports, legacyProcess)
  assert.deepEqual(owner.exports(4), { size: 4, source: 'native' })
})

test('Vite CommonJS bundles can use the native crypto provider', async () => {
  const { build } = await import('vite')
  for (const name of ['randomBytes', 'uuid']) {
    const [result] = await build({
      configFile: false,
      logLevel: 'silent',
      build: {
        write: false,
        minify: false,
        lib: { entry: locate(name), formats: ['cjs'], fileName: 'probe' },
        commonjsOptions: { include: [/node_modules/, /vendor[\\/]packages/] },
        rollupOptions: { external: isBuiltin },
      },
    })
    const code = result.output.find(item => item.type === 'chunk').code
    const legacy = { [Symbol.toStringTag]: 'process' }
    for (const host of [process, legacy, { ...legacy, mainModule: { require } }]) {
      const module = { exports: {} }
      runInNewContext(code, { require, module, exports: module.exports, process: host }, {
        contextCodeGeneration: { strings: host === legacy, wasm: false },
      })
      if (name === 'randomBytes') assert.equal(Buffer.isBuffer(module.exports(3)), true)
      else assert.match(module.exports(), /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/)
    }
  }
})

test('port selection checks in order, appends the ephemeral fallback and releases the socket', async () => {
  const file = locate('getPort')
  const localRequire = createRequire(file)
  const calls = []
  const fakeNet = { createServer() {
    return {
      unref() {}, on(event, callback) { this.fail = callback },
      listen({ port, host }, open) {
        calls.push(['listen', port, host])
        if (port) this.fail(new Error('occupied'))
        else open()
      },
      address() { return { port: 27500 } },
      close(done) { calls.push(['close']); done() },
    }
  } }
  const module = { exports: {} }
  const hydrate = runInNewContext(`(function (require, module, exports) {\n${readFileSync(file, 'utf8')}\n})`)
  hydrate(id => id === 'net' ? fakeNet : localRequire(id), module, module.exports)
  const preferred = [11000, 11001]
  assert.equal(await module.exports(preferred, '127.0.0.1'), 27500)
  assert.deepEqual(preferred, [11000, 11001, 0])
  assert.deepEqual(calls, [['listen', 11000, '127.0.0.1'], ['listen', 11001, '127.0.0.1'], ['listen', 0, '127.0.0.1'], ['close']])
  assert.throws(() => module.exports(Object.freeze([11000])), { name: 'TypeError' })
})

test('UCS-2 preserves lone surrogates and splits large native encoder calls', () => {
  const ucs2 = load('ucs2')
  const text = '\ud800\ud800\udc00\udfff\udbff\udfff!'
  assert.deepEqual(ucs2.decode(text), [0xd800, 0x10000, 0xdfff, 0x10ffff, 33])
  assert.equal(ucs2.encode(ucs2.decode(text)), text)
  assert.equal(ucs2.encode(Array(70001).fill(0x1f600)), '😀'.repeat(70001))
  assert.throws(() => ucs2.encode([0x110000]), RangeError)
})

test('UTF-8 retains binary strings, error categories, and single-unit recovery', () => {
  const utf8 = load('utf8')
  assert.equal(utf8.encode('字\ud800😀'), '\xe5\xad\x97\xed\xa0\x80\xf0\x9f\x98\x80')
  assert.equal(utf8.decode('\xe5\xad\x97\xf0\x9f\x98\x80'), '字😀')
  assert.equal(utf8.decode('\xc0\x81'), '\x01') // Historical overlong two-byte sequence.
  assert.throws(() => utf8.decode('\xe0\xa0'), /Invalid byte index/)
  assert.throws(() => utf8.decode('\xe0\xa0A'), /Invalid continuation byte/)
  assert.throws(() => utf8.decode('\xff'), /Invalid UTF-8 detected/)
  assert.equal(utf8.decode('\xe0\xa0\xc2\xa2', true), '\xe0\xa0¢')
  assert.equal(utf8.decode('\xf4\x90\x80\x80', true), '\xf4\x90\x80\x80')
})

test('some short-circuits over sparse, inherited and own items, types stays a value export', () => {
  const some = load('some')
  const list = Object.assign(Object.create({ 1: 'found' }), { length: 5 })
  const ctx = { calls: [] }
  assert.equal(some(list, function (value, index, input) {
    assert.equal(input, list)
    this.calls.push(index)
    return value === 'found'
  }, ctx), true)
  assert.deepEqual(ctx.calls, [0, 1])
  assert.equal(some(Object.assign(Object.create({ inherited: 1 }), { own: 0 })), false)
  assert.deepEqual(load('types'), {})
})
