// SPDX-License-Identifier: MIT
/* module
 * env: node
 * since: 1.32.0
 * callMode: legacy
 */
import Emitter = require('./Emitter')
import each = require('./each')
import isObj = require('./isObj')
import isStr = require('./isStr')
import keys = require('./keys')
import toArr = require('./toArr')
import unique = require('./unique')
import type types = require('./types')

// The package compiler excludes ambient Node types from the browser build.
// @ts-ignore The public Node declaration still uses the consumer's Buffer type.
type Buffer = import('node:buffer').Buffer
interface BlobBytes {
    readonly length: number
    slice(start?: number, end?: number): BlobBytes
}
declare const Buffer: { alloc(size: number): BlobBytes; concat(buffers: BlobBytes[]): BlobBytes }
declare const Symbol: { readonly iterator: symbol }
declare function require(module: 'fs'): {
    existsSync(path: string): boolean
    readFileSync(path: string): BlobBytes
    writeFileSync(path: string, data: string | BlobBytes, options?: { flag: string }): void
    unlinkSync(path: string): void
}
const fs = require('fs')

declare class FileBlobStore extends Emitter {
    constructor(path: string, data?: types.PlainObj<Buffer>)
    set(key: string, buf: Buffer): void
    set(values: types.PlainObj<Buffer>): void
    get(key: string): Buffer | void
    get(keys: string[]): types.PlainObj<Buffer>
    remove(key: string): void
    remove(keys: string[]): void
    clear(): void
    each(fn: (val: Buffer, key: string) => void): void
    save(): void
}

type Blobs = types.PlainObj<BlobBytes | undefined>
type Offsets = Record<string, [number, number]>
type Dump = [BlobBytes[], Offsets]
interface Host extends FileBlobStore {
    _path: string
    _mapPath: string
    _lockPath: string
    _data: Blobs
    _storedBlob: BlobBytes
    _storedBlobMap: Offsets
    _get(key: string): BlobBytes | undefined
    _getFromStorage(key: string): BlobBytes | undefined
    _getKeys(): string[]
    _getDump(): Dump
    callSuper(parent: typeof Emitter, method: string, args: IArguments): void
}

function readSnapshot(path: string, mapPath: string): [BlobBytes, Offsets] {
    if (fs.existsSync(path) && fs.existsSync(mapPath)) {
        try {
            const bytes = fs.readFileSync(path)
            // JSON.parse historically coerces the map Buffer to text itself.
            return [bytes, JSON.parse(fs.readFileSync(mapPath) as unknown as string)]
        } catch {
            // Both parts belong to the same snapshot; never reuse only one.
        }
    }
    return [Buffer.alloc(0), {}]
}

function writeSnapshot(path: string, mapPath: string, lockPath: string, bytes: BlobBytes, offsets: string) {
    let acquired = false
    try {
        fs.writeFileSync(lockPath, 'LOCK', { flag: 'wx' })
        acquired = true
        fs.writeFileSync(path, bytes)
        fs.writeFileSync(mapPath, offsets)
    } catch (error) {
        if ((error as { code?: string }).code !== 'EEXIST') throw error
    } finally {
        if (acquired) fs.unlinkSync(lockPath)
    }
}

const parent = Emitter as typeof Emitter & { extend(methods: object): typeof FileBlobStore }
const FileBlobStoreConstructor = parent.extend({
    initialize: function FileBlobStore(this: Host, path: string, data?: Blobs) {
        this.callSuper(Emitter, 'initialize', arguments)
        this._path = path
        this._mapPath = path + '.MAP'
        this._lockPath = path + '.LOCK'
        this._data = data || {}
        const [bytes, offsets] = readSnapshot(path, this._mapPath)
        this._storedBlob = bytes
        this._storedBlobMap = offsets
    },
    set(this: Host, key: string | Blobs, buffer?: BlobBytes) {
        let changes: Blobs | undefined
        if (isStr(key)) {
            changes = {}
            changes[key] = buffer
        } else if (isObj(key)) {
            changes = key as Blobs
        }
        each(changes as Blobs, (value, name) => {
            const previous = this.get(name)
            this._data[name] = value
            this.emit('change', name, value, previous)
        })
    },
    get(this: Host, key: string | string[]) {
        if (isStr(key)) return this._get(key)
        const result: Blobs = {}
        each(key, name => { result[name] = this._get(name) })
        return result
    },
    remove(this: Host, key: string | string[]) {
        const data = this._data
        const offsets = this._storedBlobMap
        each(toArr(key) as string[], name => {
            delete data[name]
            delete offsets[name]
        })
    },
    clear(this: Host) {
        this._data = {}
        this._storedBlob = Buffer.alloc(0)
        this._storedBlobMap = {}
    },
    each(this: Host, fn: (val: BlobBytes, key: string) => void) {
        each(this._getKeys(), name => { fn(this._get(name)!, name) })
    },
    save(this: Host) {
        const [parts, offsets] = this._getDump()
        const bytes = Buffer.concat(parts)
        const map = JSON.stringify(offsets)
        writeSnapshot(this._path, this._mapPath, this._lockPath, bytes, map)
    },
    _get(this: Host, key: string) {
        return this._data[key] || this._getFromStorage(key)
    },
    _getFromStorage(this: Host, key: string) {
        const range = this._storedBlobMap[key]
        if (!range) return
        // A truthy but non-iterable map entry used to fail during destructuring.
        const iterable = range as unknown as { [key: symbol]: () => {
            next(): { done?: boolean; value?: number }
            return?(): unknown
        } }
        const iterator = iterable[Symbol.iterator]()
        const first = iterator.next()
        if (first.done) return this._storedBlob.slice(undefined, undefined)
        const start = first.value
        const second = iterator.next()
        const end = second.done ? undefined : second.value
        if (!second.done && iterator.return) iterator.return()
        return this._storedBlob.slice(start, end)
    },
    _getDump(this: Host): Dump {
        const parts: BlobBytes[] = []
        const offsets: Offsets = {}
        let size = 0
        this.each((value, name) => {
            parts.push(value)
            const end = size + value.length
            offsets[name] = [size, end]
            size = end
        })
        return [parts, offsets]
    },
    _getKeys(this: Host) {
        // Memory keys come first, including overrides of on-disk keys.
        return unique(keys(this._data).concat(keys(this._storedBlobMap)))
    },
})

type FileBlobStoreConstructor = FileBlobStore
export = FileBlobStoreConstructor
