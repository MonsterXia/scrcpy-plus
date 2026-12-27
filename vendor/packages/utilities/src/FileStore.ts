// SPDX-License-Identifier: MIT
/* module
 * env: node
 * callMode: legacy
 */
import Store = require('./Store')
import debounce = require('./debounce')
import defaults = require('./defaults')
import isEmpty = require('./isEmpty')
import isObj = require('./isObj')
import noop = require('./noop')
import stringify = require('./stringify')

declare function require(module: 'fs'): {
    existsSync(path: string): boolean
    readFileSync(path: string, encoding: 'utf8'): string
    writeFile(path: string, contents: string, encoding: 'utf8', callback: (error: unknown) => void): void
    unlink(path: string, callback: (error: unknown) => void): void
}
const fs = require('fs')

declare class FileStore extends Store {
    constructor(path: string, data?: any)
}
type FileHost = FileStore & {
    _path: string
    save(data: unknown): void
    callSuper(parent: unknown, name: string, args: ArrayLike<unknown>): void
}

function loadProfile(path: string): any {
    if (fs.existsSync(path)) {
        try {
            const data: unknown = JSON.parse(fs.readFileSync(path, 'utf8'))
            if (isObj(data)) return data
        } catch {
            // An unreadable or invalid profile is reconstructed from defaults.
        }
    }
    return {}
}

const legacyStore = Store as typeof Store & { extend(methods: object): typeof FileStore }
const FileStoreConstructor = legacyStore.extend({
    initialize: function FileStore(this: FileHost, path: string, data?: Record<string, unknown>) {
        this._path = path
        const fallback = data || {}
        const initial = defaults(loadProfile(path), fallback)
        this.save = debounce((snapshot: unknown) => {
            if (isEmpty(snapshot)) fs.unlink(this._path, noop)
            else fs.writeFile(this._path, stringify(snapshot), 'utf8', noop)
        }, 300)
        this.callSuper(Store, 'initialize', [initial])
    },
})

type FileStoreConstructor = FileStore
export = FileStoreConstructor
