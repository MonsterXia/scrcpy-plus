// SPDX-License-Identifier: MIT
/* module
 * callMode: legacy
 */
import Emitter = require('./Emitter')
import each = require('./each')
import isObj = require('./isObj')
import isStr = require('./isStr')
import toArr = require('./toArr')

declare class Store extends Emitter {
    constructor(data?: Record<string, any>)
    set<T>(key: string, val: T): void
    set(values: Record<string, any>): void
    get<T = any>(key: string): T
    get(keys: string[]): Record<string, any>
    remove(key: string): void
    remove(keys: string[]): void
    clear(): void
    each(fn: (val: any, key: string) => void): void
}

type Data = Record<string, any>
type Host = Store & {
    _data: Data
    save(data: Data): void
    callSuper(parent: unknown, name: string, args: ArrayLike<unknown>): void
}
const legacyEmitter = Emitter as typeof Emitter & { extend(methods: object): typeof Store }
const StoreConstructor = legacyEmitter.extend({
    initialize: function Store(this: Host, data?: Data) {
        this.callSuper(Emitter, 'initialize', arguments)
        this._data = data || {}
        this.save(this._data)
    },
    set(this: Host, key: any, val?: unknown) {
        let updates: unknown
        if (isStr(key)) {
            const single: Data = {}
            single[key] = val
            updates = single
        } else if (isObj(key)) {
            updates = key
        }
        each(updates as Data, (value: unknown, name: string) => {
            const previous = this._data[name]
            this._data[name] = value
            this.emit('change', name, value, previous)
        })
        this.save(this._data)
    },
    get(this: Host, key: string | string[]) {
        const data = this._data
        if (isStr(key)) return data[key]
        const selected: Data = {}
        each(key, name => { selected[name] = data[name] })
        return selected
    },
    remove(this: Host, key: string | string[]) {
        const selected = toArr(key) as string[]
        const data = this._data
        each(selected, name => { delete data[name] })
        this.save(data)
    },
    clear(this: Host) {
        this._data = {}
        this.save(this._data)
    },
    each(this: Host, fn: (val: any, key: string) => void) {
        each(this._data, fn)
    },
    save(this: Host, data: Data) {
        this._data = data
    },
})

type StoreConstructor = Store
export = StoreConstructor
