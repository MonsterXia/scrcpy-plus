// SPDX-License-Identifier: MIT
/* module
 * env: all
 * since: 1.13.0
 * callMode: legacy
 */

import Class = require('./Class')
import LinkedList = require('./LinkedList')
import has = require('./has')
import map = require('./map')
import strHash = require('./strHash')

declare class HashTable {
    constructor(size?: number)
    set(key: string, val: any): void
    get(key: string): any
    has(key: string): boolean
    delete(key: string): void
}

type Entry = { key: string; value: any }
type Bucket = LinkedList & { rmNode(node: LinkedList.Node): void }
type Table = HashTable & { _buckets: Bucket[]; _keys: Record<string, number>; _hash(key: string): number }

function lookup(bucket: Bucket, key: string) {
    return bucket.find((entry: Entry) => entry.key === key)
}

const HashTableConstructor = Class({
    initialize: function HashTable(this: Table) {
        const size: number = arguments.length <= 0 || arguments[0] === undefined ? 32 : arguments[0]
        this._buckets = map(new Array<Bucket>(size), () => new LinkedList() as Bucket)
        this._keys = {}
    },
    set(this: Table, key: string, val: any) {
        const slot = this._hash(key)
        this._keys[key] = slot
        const bucket = this._buckets[slot]
        const found = lookup(bucket, key)
        if (found) found.value.value = val
        else bucket.push({ key, value: val })
    },
    get(this: Table, key: string) {
        const node = lookup(this._buckets[this._hash(key)], key)
        return node ? node.value.value : undefined
    },
    has(this: Table, key: string) { return has(this._keys, key) },
    delete(this: Table, key: string) {
        const slot = this._hash(key)
        delete this._keys[key]
        const bucket = this._buckets[slot]
        const node = lookup(bucket, key)
        if (node) bucket.rmNode(node)
    },
    _hash(this: Table, key: string) { return strHash(key) % this._buckets.length },
}) as unknown as typeof HashTable

type HashTableConstructor = HashTable
export = HashTableConstructor
