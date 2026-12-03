// SPDX-License-Identifier: MIT
/* module
 * env: all
 * since: 1.4.5
 * callMode: legacy
 */

import Class = require('./Class')

declare class QuickLru {
    constructor(max: number)
    has(key: string): boolean
    remove(key: string): void
    get(key: string): any
    set(key: string, val: any): void
    clear(): void
}

type Slots = Record<string, any>
type Cache = QuickLru & { _max: number; _cache: Slots; _oldCache: Slots; _size: number; _update(key: string, val: any): void }

const QuickLruConstructor = Class({
    initialize: function QuickLru(this: Cache, max: number) {
        this._max = max
        this._cache = {}
        this._oldCache = {}
        this._size = 0
    },
    has(this: Cache, key: string) { return this._cache[key] !== undefined || this._oldCache[key] !== undefined },
    remove(this: Cache, key: string) {
        // Preserve tombstones, including for inherited keys.
        if (this._cache[key] !== undefined) this._cache[key] = undefined
        if (this._oldCache[key] !== undefined) this._oldCache[key] = undefined
    },
    get(this: Cache, key: string) {
        if (this._cache[key] !== undefined) return this._cache[key]
        const previous = this._oldCache[key]
        if (previous === undefined) return undefined
        this._update(key, previous)
        return previous
    },
    set(this: Cache, key: string, val: any) {
        if (this._cache[key] === undefined) this._update(key, val)
        else this._cache[key] = val
    },
    clear(this: Cache) {
        // The generation counter deliberately survives a clear.
        this._cache = {}
        this._oldCache = {}
    },
    _update(this: Cache, key: string, val: any) {
        this._cache[key] = val
        this._size++
        if (!(this._size > this._max)) return
        this._size = 0
        this._oldCache = this._cache
        this._cache = {}
    },
}) as unknown as typeof QuickLru

type QuickLruConstructor = QuickLru
export = QuickLruConstructor
