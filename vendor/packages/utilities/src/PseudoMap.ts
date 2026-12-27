// SPDX-License-Identifier: MIT
/* module
 * env: all
 * callMode: legacy
 */

/// <reference lib="es2015.collection" />
import Class = require('./Class')
import defineProp = require('./defineProp')
import each = require('./each')
import isArr = require('./isArr')
import keys = require('./keys')
import root = require('./root')
import type types = require('./types')

declare const UTILITY_TEST_FALLBACK: boolean

type LegacyMap = {
    _data: Record<string, any>
    clear(): void
    set(key: string, value: any): void
    forEach(callback: types.AnyFn, ctx?: any): void
}

type LegacyConstructor = { new(data?: any): LegacyMap }

function buildFallback(): typeof Map {
    const defineSize = (map: LegacyMap) => defineProp(map, 'size', {
        get() { return keys(map._data).length },
        set() {},
        enumerable: true,
        configurable: true,
    })
    const constructor = Class({
        initialize: function PseudoMap(this: LegacyMap, data: any) {
            this.clear()
            defineSize(this)
            if (data instanceof constructor) {
                data.forEach(function (this: LegacyMap, value: any, key: string) { this.set(key, value) }, this)
            } else if (isArr(data)) {
                each(data, function (this: LegacyMap, entry: any) { this.set(entry[0], entry[1]) }, this)
            }
        },
        forEach(this: LegacyMap, fn: types.AnyFn, ctx?: any) {
            each(this._data, function (this: unknown, value: any, key: string) { fn.call(this, value, key) }, ctx)
        },
        has(this: LegacyMap, key: string) { return this._data[key] !== undefined },
        get(this: LegacyMap, key: string) { return this._data[key] },
        set(this: LegacyMap, key: string, value: any) { this._data[key] = value },
        delete(this: LegacyMap, key: string) { delete this._data[key] },
        clear(this: LegacyMap) { this._data = {} },
    }) as unknown as LegacyConstructor
    // The declaration historically describes the native branch, even though
    // the fallback has object-key coercion and no chaining or iterators.
    return constructor as unknown as typeof Map
}

const PseudoMap: typeof Map = root.Map && !UTILITY_TEST_FALLBACK ? root.Map : buildFallback()
export = PseudoMap
