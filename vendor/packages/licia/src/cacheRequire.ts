// SPDX-License-Identifier: MIT
/* module
 * env: node
 * test: manual
 * since: 1.32.0
 * callMode: legacy
 */
import defaults = require('./defaults')
import md5 = require('./md5')
import safeGet = require('./safeGet')
import FileStore = require('./FileStore')
import FileBlobStore = require('./FileBlobStore')
import mkdir = require('./mkdir')

interface LoadedModule {
    filename: string
    exports: unknown
    require(id: string): unknown
    _compile(source: string, filename: string): unknown
}
type Resolve = (id: string, parent: LoadedModule, isMain: boolean, options?: unknown) => string
type ResolvePaths = (id: string, parent: LoadedModule, legacy: boolean) => unknown
type Extension = (mod: LoadedModule, filename: string) => unknown
interface ModuleHost {
    _resolveFilename: Resolve
    _resolveLookupPaths: ResolvePaths
    _extensions: Record<string, Extension>
    _cache: Record<string, LoadedModule>
    prototype: LoadedModule
    wrap(source: string): string
}
interface Script {
    cachedData?: Uint8Array
    cachedDataProduced?: boolean
    cachedDataRejected?: boolean
    runInThisContext(options: object): (...args: unknown[]) => unknown
}
interface BlobCache {
    get(key: string): Uint8Array | undefined
    set(key: string, data: Uint8Array | undefined): void
    delete(key: string): void
    save(): void
}

declare function require(id: 'module'): ModuleHost
declare function require(id: 'fs'): { existsSync(path: string): boolean; readFileSync(path: string, encoding: 'utf8'): string }
declare function require(id: 'path'): { resolve(...segments: string[]): string; dirname(path: string): string }
declare function require(id: 'vm'): { Script: new (source: string, options: object) => Script }
declare function require(id: 'os'): { tmpdir(): string }
declare const module: unknown
declare const global: unknown
declare const Buffer: unknown
declare const process: { mainModule?: LoadedModule; once(event: 'exit', listener: () => void): void }

const defaultOptions = { requirePath: true, code: false, compileCache: true }
let enabled = false

const cacheRequire: (options?: {
    dir?: string
    requirePath?: boolean
    code?: boolean
    compileCache?: boolean
}) => void = function exports() {
    if (enabled) return
    enabled = true
    const options: NonNullable<Parameters<typeof cacheRequire>[0]> = arguments[0] === undefined ? {} : arguments[0]
    defaults(options, defaultOptions)

    const Module = require('module')
    const fs = require('fs')
    const path = require('path')
    const vm = require('vm')
    const dir = options.dir || defaultCacheDir()
    if (!fs.existsSync(dir)) mkdir.sync(dir)

    if (options.requirePath) {
        const resolve = Module._resolveFilename
        const store = new FileStore(path.resolve(dir, 'require-path.json'))
        Module._resolveFilename = function (id, parent, isMain, options) {
            let entries = store.get(parent.filename) as Record<string, string> | undefined
            if (!entries) {
                entries = {}
                store.set(parent.filename, entries)
            }
            if (entries[id]) return entries[id]
            const resolved = resolve(id, parent, isMain, options)
            entries[id] = resolved
            return resolved
        }
    }

    if (options.code) {
        const store = new FileStore(path.resolve(dir, 'require-file.json'))
        Module._extensions['.js'] = function (mod, filename) {
            let source: string
            if (store.get(filename)) source = store.get(filename)
            else {
                source = fs.readFileSync(filename, 'utf8')
                store.set(filename, source)
            }
            return mod._compile(source, filename)
        }
    }

    if (options.compileCache) {
        const store: BlobCache = new FileBlobStore(path.resolve(dir, 'compile-cache')) as unknown as BlobCache
        process.once('exit', () => store.save())
        Module.prototype._compile = function (this: LoadedModule, source, filename) {
            const mod = this
            function require(id: string) { return mod.require(id) }
            function resolve(id: string, options?: unknown) { return Module._resolveFilename(id, mod, false, options) }
            resolve.paths = function paths(id: string) { return Module._resolveLookupPaths(id, mod, true) }
            require.resolve = resolve
            require.main = process.mainModule
            require.extensions = Module._extensions
            require.cache = Module._cache

            const dirname = path.dirname(filename)
            const wrapper = Module.wrap(source)
            const script = new vm.Script(wrapper, {
                filename, lineOffset: 0, displayErrors: true, cachedData: store.get(filename), produceCachedData: true,
            })
            if (script.cachedDataProduced) store.set(filename, script.cachedData)
            else if (script.cachedDataRejected) store.delete(filename)
            const run = script.runInThisContext({ filename, lineOffset: 0, columnOffset: 0, displayErrors: true })
            return run.apply(mod.exports, [mod.exports, require, mod, filename, dirname, process, global, Buffer])
        }
    }
}

function defaultCacheDir(): string {
    const os = require('os')
    const version = safeGet(process, 'versions.v8') || ''
    const main = safeGet(require, 'main.filename') || safeGet(module, 'parent.filename') || ''
    return `${os.tmpdir()}/${md5(`${version}${main}`)}`
}

export = cacheRequire
