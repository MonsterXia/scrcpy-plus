// SPDX-License-Identifier: MIT
/* module
 * env: all
 * since: 1.10.0
 * callMode: legacy
 */

import Class = require('./Class')
import each = require('./each')
import fnv1a = require('./fnv1a')
import some = require('./some')
import strHash = require('./strHash')

declare class BloomFilter {
    constructor(size?: number, k?: number)
    add(val: string): void
    test(val: string): boolean
}

type Filter = BloomFilter & {
    _buckets: number[]
    _k: number
    _size: number
    _locations(val: string): number[]
}

// Double hashing, as used by jasondavies/bloomfilter.js.
const BloomFilterConstructor = Class({
    initialize: function (this: Filter) {
        const size: number = arguments.length <= 0 || arguments[0] === undefined ? 1024 : arguments[0]
        const hashes: number = arguments.length <= 1 || arguments[1] === undefined ? 3 : arguments[1]
        const buckets = new Array<number>(size)
        for (let slot = 0; slot < buckets.length; slot++) buckets[slot] = 0
        this._buckets = buckets
        this._k = hashes
        this._size = size
    },
    add(this: Filter, val: string) {
        each(this._locations(val), (index) => { this._buckets[index] = 1 })
    },
    test(this: Filter, val: string) {
        // Untouched real buckets are zero; out-of-range slots are not zero.
        return !some(this._locations(val), (index: number) => this._buckets[index] === 0)
    },
    _locations(this: Filter, val: string) {
        const size = this._size
        const start = fnv1a(val)
        const stride = strHash(val)
        const slots: number[] = []
        for (let hash = 0; hash < this._k; hash++) slots[hash] = (start + hash * stride) % size
        return slots
    },
}) as unknown as typeof BloomFilter

type BloomFilterConstructor = BloomFilter
export = BloomFilterConstructor
