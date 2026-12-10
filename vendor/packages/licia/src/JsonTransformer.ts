// SPDX-License-Identifier: MIT
/* module
 * env: all
 */
import Class = require('./Class')
import each = require('./each')
import filter = require('./filter')
import isFn = require('./isFn')
import map = require('./map')
import safeDel = require('./safeDel')
import safeGet = require('./safeGet')
import safeSet = require('./safeSet')
import toArr = require('./toArr')
import type types = require('./types')

declare class JsonTransformer {
    constructor(data?: any)
    set(data: any): JsonTransformer
    set(key: string, val: any): JsonTransformer
    get(key?: string): any
    map(from: string, to: string, fn: types.AnyFn): JsonTransformer
    map(from: string, fn: types.AnyFn): JsonTransformer
    map(fn: types.AnyFn): JsonTransformer
    filter(from: string, to: string, fn: types.AnyFn): JsonTransformer
    filter(from: string, fn: types.AnyFn): JsonTransformer
    filter(fn: types.AnyFn): JsonTransformer
    remove(keys: string | string[]): JsonTransformer
    compute(from: string | string[], to: string, fn: types.AnyFn): JsonTransformer
    compute(from: string, fn: types.AnyFn): JsonTransformer
    compute(fn: types.AnyFn): JsonTransformer
    toString(): string
}

type Fn = types.AnyFn
type CollectionOp = (data: any, iterate: Fn, receiver: Host) => any[]
interface Host {
    _data: any
    get(key?: string): any
    set(key: any, value?: any): JsonTransformer
}

function transform(operation: CollectionOp, host: Host, from: string | Fn, to?: string | Fn, fn?: Fn) {
    if (isFn(from)) return host.set(operation(host._data, from, host))
    if (isFn(to)) return host.set(from, operation(host.get(from), to, host))
    return host.set(to, operation(host.get(from), fn!, host))
}

const JsonTransformerConstructor = Class({
    className: 'JsonTransformer',
    initialize(this: Host, data: any) {
        this._data = data || {}
    },
    set(this: Host, key: any, value?: any) {
        // Runtime also accepts one argument to replace the root, even if it is a string.
        if (arguments.length === 1) this._data = key
        else safeSet(this._data, key, value)
        return this
    },
    get(this: Host, key?: string) {
        return key == null ? this._data : safeGet(this._data, key)
    },
    map(this: Host, from: string | Fn, to?: string | Fn, fn?: Fn) {
        return transform(map, this, from, to, fn)
    },
    filter(this: Host, from: string | Fn, to?: string | Fn, fn?: Fn) {
        return transform(filter, this, from, to, fn)
    },
    remove(this: Host, keys: string | string[]) {
        const data = this._data
        each(toArr(keys) as string[], key => { safeDel(data, key) })
        return this
    },
    compute(this: Host, from: string | string[] | Fn, to?: string | Fn, fn?: Fn) {
        if (isFn(from)) return this.set(from.call(this, this._data))
        if (isFn(to)) return this.set(from, to.call(this, this.get(from as string)))
        const args = map(toArr(from) as string[], key => safeGet(this._data, key))
        return this.set(to, fn!.apply(this, args))
    },
    toString(this: Host) {
        return JSON.stringify(this._data)
    },
}) as unknown as typeof JsonTransformer

type JsonTransformerConstructor = JsonTransformer
export = JsonTransformerConstructor
