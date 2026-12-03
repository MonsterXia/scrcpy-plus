// SPDX-License-Identifier: MIT
/* module
 * env: browser
 */
import Store = require('./Store')
import defaults = require('./defaults')
import isEmpty = require('./isEmpty')
import isObj = require('./isObj')
import safeStorage = require('./safeStorage')
import stringify = require('./stringify')

declare class LocalStore extends Store {
    constructor(name: string, data?: Record<string, any>)
}

type Host = LocalStore & {
    _name: string
    callSuper(parent: typeof Store, method: string, args: unknown[]): void
}

// Select a backend at module load, not separately for each new store.
const storage = safeStorage('local')
const parent = Store as typeof Store & { extend(methods: object): typeof LocalStore }

function load(name: string): unknown {
    const stored = storage.getItem(name)
    try {
        const parsed: unknown = JSON.parse(stored as string)
        if (isObj(parsed)) return parsed
    } catch {
        // A malformed stored value is replaced on initialization.
    }
    return {}
}

const LocalStoreConstructor = parent.extend({
    initialize: function LocalStore(this: Host, name: string, data?: Record<string, any>) {
        this._name = name
        const initial = defaults(load(name), data || {})
        this.callSuper(Store, 'initialize', [initial])
    },
    save(this: Host, data: unknown) {
        if (isEmpty(data)) return storage.removeItem(this._name)
        storage.setItem(this._name, stringify(data))
    },
})

type LocalStoreConstructor = LocalStore
export = LocalStoreConstructor
