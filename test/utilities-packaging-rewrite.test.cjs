// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const { test } = require('node:test')

const originalPackage = path.resolve(__dirname, '../vendor/packages/utilities')
const pkg = path.resolve(process.env.UTILITIES_TEST_PACKAGE || originalPackage)
const load = name => require(path.join(pkg, name + '.js'))
const names = 'unzip zip md5 sha1 rc4 dataView compressImg mime fileType morse'.split(' ')

function checkDigest(name, input) {
    return createHash(name).update(Array.isArray(input) ? Buffer.from(input) : input).digest('hex')
}

test('deep CommonJS exports and Node/browser entry selection', () => {
    const node = load('node')
    const browser = fs.readFileSync(path.join(pkg, 'browser.js'), 'utf8')
    for (const name of names) {
        assert.ok(load(name), name)
        if (name !== 'compressImg') assert.equal(node[name], load(name), name)
        assert.match(browser, new RegExp(`exports\\.${name} = require\\(['"]\\./${name}['"]\\)`))
    }
    assert.equal(Object.hasOwn(node, 'compressImg'), false)
    for (const [name, arity] of Object.entries({ unzip: 1, zip: 0, md5: 1, sha1: 1, compressImg: 3, mime: 1, fileType: 1 })) {
        assert.equal(load(name).length, arity, name)
    }
})

test('zip and unzip snapshot row widths, then read cells in column order', () => {
    const unzip = load('unzip')
    const zip = load('zip')
    const accesses = []
    const rows = [0, 1].map(row => new Proxy(row ? ['X'] : ['a', 'b'], {
        get(target, key, receiver) {
            if (key === 'length' || key === '0' || key === '1') accesses.push(`${row}:${key}`)
            return Reflect.get(target, key, receiver)
        }
    }))
    assert.deepEqual(unzip(rows), [['a', 'X'], ['b', undefined]])
    assert.deepEqual(accesses, ['0:length', '1:length', '0:0', '1:0', '0:1', '1:1'])
    assert.deepEqual(zip([, 'b'], ['X']), [[undefined, 'X'], ['b', undefined]])
    assert.deepEqual(unzip([[], []]), [])
    assert.deepEqual(unzip([]), [undefined])
    assert.deepEqual(zip(), [undefined])
    assert.throws(() => unzip(Array(1)), TypeError)
})

test('Node digests preserve string, plain number array and subview inputs', () => {
    const binary = Uint8Array.from({ length: 131 }, (_, i) => (i * 181) & 255).subarray(2, 129)
    for (const name of ['md5', 'sha1']) {
        const digest = load(name)
        for (const input of ['', 'licia', '中文 🐈 \0', '\ud800', [1, -1, 256, 511, 2], binary, Buffer.from(binary)]) {
            assert.equal(digest(input), checkDigest(name, input), `${name} ${typeof input}`)
        }
        assert.throws(() => digest(new String('x')), TypeError)
    }
})

test('legacy RC4 string/base64 contract, including an empty key', () => {
    const rc4 = load('rc4')
    for (const [key, text, base64] of [
        ['licia', 'Hello world', 'j9y2VpSfR3AdNN8='],
        ['licia', '中文', 'IwF33G04'],
        ['🔑', 'payload 🐈', 'cyVG8Ug3r+gN9nLa'],
        ['', 'Hello world', 't5pva2MuYHBaRFw='],
        ['key', '', ''],
    ]) {
        assert.equal(rc4.encrypt(key, text), base64)
        assert.equal(rc4.decrypt(key, base64), text)
    }
    assert.throws(() => rc4.decrypt('', '!!!'), RangeError)
    assert.throws(() => rc4.decrypt('', '!!!!'), /Invalid UTF-8/)
})

test('dataView uses subview-relative offsets, byte coercions and an unsigned receiver', () => {
    const data = load('dataView')
    const bytes = Uint8Array.of(0x7f, 0x80, 0x01, 0xaa, 0xbb, 0x7f)
    const view = bytes.subarray(1, 5)
    assert.equal(data.getInt8(view, 0), -128)
    assert.equal(data.getInt16(view, 0), -32767)
    assert.equal(data.getUint16(view, 0, true), 0x0180)
    assert.equal(data.getUint32(view, 0), 0x8001aabb)
    assert.equal(data.getInt32(view, 0, true), 0xbbaa0180 | 0)
    assert.equal(data.getInt32(view, 3), 0xbb000000 | 0)
    assert.equal(data.getInt32(view, 3, true), 0xbb)
    assert.equal(data.getInt8(view, -1), 0)
    assert.equal(data.setUint32(view, 2, 0x12345678, true), undefined)
    assert.deepEqual([...bytes], [0x7f, 0x80, 0x01, 0x78, 0x56, 0x7f])
    assert.equal(data.setInt16(view, 0, -2), undefined)
    assert.deepEqual([...view], [0xff, 0xfe, 0x78, 0x56])
    assert.equal(data.setUint16(view, 1, 0x1234, true), undefined)
    assert.deepEqual([...view], [0xff, 0x34, 0x12, 0x56])
    assert.equal(data.getUint32.call({ getInt32: () => -1 }, view, 0), 0xffffffff)
    const writes = []
    const receiver = { setInt32(...args) { writes.push([this, ...args]); return 'ignored' } }
    assert.equal(data.setUint32.call(receiver, view, 2, 1, true), undefined)
    assert.deepEqual(writes, [[receiver, view, 2, 1, true]])
})

test('MIME aliases and Morse tokens keep the original lookup semantics', () => {
    const mime = load('mime')
    assert.equal(mime('jpg'), 'image/jpeg')
    assert.equal(mime('image/jpeg'), 'jpeg')
    assert.equal(mime('image/tiff'), 'tif')
    assert.equal(mime('application/octet-stream'), 'bin')
    assert.equal(mime('MP4'), undefined)
    assert.equal(mime('.jpg'), undefined)
    assert.equal(mime('text/plain; charset=utf-8'), undefined)
    assert.equal(mime('toString'), Object.prototype.toString)
    const morse = load('morse')
    assert.equal(morse.encode('á Ñ()🦊?'), '.--.- ....... --.-- ? ? ? ? ..--..')
    assert.equal(morse.decode('.--.- ....... --.-- -.--.- ..--..'), 'Á Ñ()?')
    assert.equal(morse.decode(' .-  unknown -... '), ' A  B ')
    assert.equal(morse.decode(''), ' ')
    assert.equal(morse.encode(''), '')
})

test('fileType uses ordered magic bytes with offset and partial-input behavior', () => {
    const fileType = load('fileType')
    const cases = [
        ['jpg', 'image/jpeg', [0xff, 0xd8, 0xff]],
        ['png', 'image/png', [137, 80, 78, 71, 13, 10, 26, 10]],
        ['gif', 'image/gif', [71, 73, 70]],
        ['webp', 'image/webp', [0, 0, 0, 0, 0, 0, 0, 0, 87, 69, 66, 80]],
        ['bmp', 'image/bmp', [66, 77]],
        ['gz', 'application/gzip', [31, 139, 8]],
        ['zip', 'application/zip', [80, 75, 5, 8]],
        ['rar', 'application/x-rar-compressed', [82, 97, 114, 33, 26, 7, 1]],
        ['pdf', 'application/pdf', [37, 80, 68, 70]],
        ['exe', 'application/octet-stream', [77, 90]],
    ]
    for (const [ext, mime, magic] of cases) {
        const padded = Uint8Array.of(0, ...magic, 0)
        for (const input of [Buffer.from(magic), Uint8Array.from(magic).buffer, padded.subarray(1, -1)]) {
            assert.deepEqual(fileType(input), { ext, mime })
        }
        assert.equal(fileType(Uint8Array.from(magic.slice(0, -1))), undefined, ext)
    }
    const overlap = Uint8Array.of(0xff, 0xd8, 0xff, 0, 0, 0, 0, 0, 87, 69, 66, 80)
    assert.deepEqual(fileType(overlap), { ext: 'jpg', mime: 'image/jpeg' })
    assert.equal(fileType(Uint8Array.of(80, 75, 5, 5)), undefined)
    assert.equal(fileType(new ArrayBuffer(0)), undefined)
})

test('Chrome: browser digests, original browser cases, real canvas compression', { timeout: 35000 }, async t => {
    const executablePath = process.env.UTILITIES_TEST_CHROME || [
        path.join(process.env.ProgramFiles || 'C:/Program Files', 'Google/Chrome/Application/chrome.exe'),
        '/usr/bin/google-chrome', '/usr/bin/chromium',
        '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    ].find(file => fs.existsSync(file))
    if (!executablePath) return t.skip('No local Chrome; set UTILITIES_TEST_CHROME to its executable')
    const { chromium } = require('playwright-core')
    const browser = await chromium.launch({ executablePath, headless: true })
    try {
        const page = await browser.newPage()
        // Load the built deep imports as CommonJS, but with browser globals only.
        // In particular no Node process/Buffer/crypto require is injected.
        const sources = Object.fromEntries(fs.readdirSync(pkg).filter(file => file.endsWith('.js'))
            .map(file => [file.slice(0, -3), fs.readFileSync(path.join(pkg, file), 'utf8')]))
        await page.evaluate(sources => {
            const cache = new Map()
            window.loadUtilities = name => {
                if (!cache.has(name)) {
                    const module = { exports: {} }
                    cache.set(name, module)
                    new Function('require', 'module', 'exports', sources[name])(specifier => {
                        if (!specifier.startsWith('./')) throw new Error(`Unexpected browser require: ${specifier}`)
                        return window.loadUtilities(specifier.slice(2))
                    }, module, module.exports)
                }
                return cache.get(name).exports
            }
        }, sources)

        await t.test('pure JavaScript digests across block boundaries', async () => {
            const inputs = ['', 'abc', '中文 🐈 \0', ...[1, 55, 56, 63, 64, 65, 119, 120, 129].map(n =>
                Array.from({ length: n }, (_, i) => (i * 181) & 255))]
            const expected = ['md5', 'sha1'].map(name => [
                ...inputs.flatMap(input => Array.isArray(input) ? [checkDigest(name, input), checkDigest(name, input)] : [checkDigest(name, input)]),
                checkDigest(name, [255, 255, 1, 255, 2]), // old word packing, not Uint8Array coercion
                checkDigest(name, [0xed, 0xa0, 0x80]), // browser UTF-8 for a lone high surrogate
            ])
            const actual = await page.evaluate(inputs => {
                if (window.loadUtilities('isNode')) throw new Error('Expected browser digest implementation')
                return ['md5', 'sha1'].map(name => {
                    const hash = window.loadUtilities(name)
                    return [
                        ...inputs.flatMap(input => Array.isArray(input)
                            ? [hash(input), hash(Uint8Array.of(99, ...input, 88).subarray(1, -1))]
                            : [hash(input)]),
                        hash([1, -1, 256, 511, 2]), hash('\ud800'),
                    ]
                })
            }, inputs)
            assert.deepEqual(actual, expected)
        })

        await t.test('original browser-only assertions', async () => {
            const names = ['dataView', 'compressImg']
            const scripts = names.map(name => [name, fs.readFileSync(path.join(originalPackage, 'test', name + '.js'), 'utf8')])
            const executed = await page.evaluate(scripts => {
                const util = new Proxy({}, { get: (_, name) => window.loadUtilities(name) })
                const expect = value => ({ to: {
                    equal(expected) { if (!Object.is(value, expected)) throw new Error(`${value} !== ${expected}`) },
                    be: { a(type) { if (typeof value !== type) throw new Error(`Expected ${type}`) } },
                } })
                const executed = []
                for (const [name, script] of scripts) {
                    const it = (title, run) => { run(); executed.push(`${name}: ${title}`) }
                    new Function(name, 'util', 'expect', 'it', script)(util[name], util, expect, it)
                }
                return executed.length
            }, scripts)
            assert.equal(executed, 9)
        })

        await t.test('synthetic PNG sizing, defaults, serialization and URL lifecycle', async () => {
            const result = await page.evaluate(async () => {
                const compress = window.loadUtilities('compressImg')
                const create = URL.createObjectURL
                const revoke = URL.revokeObjectURL
                const proto = HTMLCanvasElement.prototype
                const toBlob = proto.toBlob
                const made = []
                const events = []
                const canvas = document.createElement('canvas')
                canvas.width = 12
                canvas.height = 8
                const ctx = canvas.getContext('2d')
                ctx.fillStyle = '#ff0000'
                ctx.fillRect(0, 0, 12, 8)
                const input = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'))
                URL.createObjectURL = function (blob) {
                    const url = create.call(this, blob)
                    made.push(url)
                    return url
                }
                URL.revokeObjectURL = function (src) {
                    events.push(['revoke', src])
                    revoke.call(this, src)
                }
                proto.toBlob = function (done, mime, quality) {
                    events.push(['serialize', this.width, this.height, mime, quality])
                    return toBlob.call(this, done, mime, quality)
                }
                function run(...args) {
                    return new Promise(resolve => {
                        const ret = compress(...args, (...result) => resolve([ret, result]))
                    })
                }
                async function dimensions(blob) {
                    const bitmap = await createImageBitmap(blob)
                    try {
                        const sample = document.createElement('canvas').getContext('2d')
                        sample.drawImage(bitmap, 0, 0)
                        return [bitmap.width, bitmap.height, blob.type, [...sample.getImageData(0, 0, 1, 1).data]]
                    } finally { bitmap.close() }
                }
                try {
                    const file = new File([input], 'synthetic.png', { type: 'image/png' })
                    const caps = { maxWidth: 7, maxHeight: 3 }
                    const [ret, capped] = await run(file, caps)
                    const blobTrace = events.splice(0)
                    const url = URL.createObjectURL(input)
                    const explicit = { width: 5, height: 99, maxWidth: 1, maxHeight: 1, mimeType: 'image/png', quality: 0.42 }
                    const [, resized] = await run(url, explicit)
                    const urlTrace = events.splice(0).map(event => event[0] === 'revoke' ? ['revoke', event[1] === url] : event)
                    const [, unchanged] = await run(input)
                    const [, heightOnly] = await run(input, { height: 5, maxWidth: 1 })
                    const [, failed] = await run('data:image/png;base64,AAAA')
                    proto.toBlob = undefined
                    const [, missing] = await run(input)
                    const error = new Error('synthetic serializer failure')
                    proto.toBlob = () => { throw error }
                    const [, thrown] = await run(input)
                    proto.toBlob = cb => cb(null)
                    const [, nullBlob] = await run(input)
                    return {
                        returnWasVoid: ret === undefined,
                        caps, explicit,
                        blobTrace, urlTrace,
                        capped: [capped.length, capped[0], await dimensions(capped[1])],
                        resized: [resized.length, resized[0], await dimensions(resized[1])],
                        unchanged: [unchanged.length, unchanged[0], await dimensions(unchanged[1])],
                        heightOnly: [heightOnly.length, heightOnly[0], await dimensions(heightOnly[1])],
                        failed: [failed.length, failed[0].type],
                        missing: [missing.length, missing[0].message],
                        thrown: [thrown.length, thrown[0] === error],
                        nullBlob,
                    }
                } finally {
                    URL.createObjectURL = create
                    URL.revokeObjectURL = revoke
                    proto.toBlob = toBlob
                    for (const url of made) revoke.call(URL, url)
                }
            })
            assert.deepEqual(result, {
                returnWasVoid: true,
                caps: { maxWidth: 7, maxHeight: 3, mimeType: 'image/png', quality: 0.8 },
                explicit: { width: 5, height: 99, maxWidth: 1, maxHeight: 1, mimeType: 'image/png', quality: 0.42, isUrl: true },
                blobTrace: [['serialize', 4, 3, 'image/png', 0.8]],
                urlTrace: [['revoke', true], ['serialize', 5, 3, 'image/png', 0.42]],
                capped: [2, null, [4, 3, 'image/png', [255, 0, 0, 255]]],
                resized: [2, null, [5, 3, 'image/png', [255, 0, 0, 255]]],
                unchanged: [2, null, [12, 8, 'image/png', [255, 0, 0, 255]]],
                heightOnly: [2, null, [7, 5, 'image/png', [255, 0, 0, 255]]],
                failed: [1, 'error'],
                missing: [1, 'Canvas toBlob is not supported'],
                thrown: [1, true],
                nullBlob: [null, null],
            })
        })
    } finally {
        await browser.close()
    }
})
