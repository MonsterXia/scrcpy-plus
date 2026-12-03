// SPDX-License-Identifier: MIT
/* module
 * env: all
 * since: 1.4.5
 * callMode: legacy
 */

import Class = require('./Class')
import LinkedList = require('./LinkedList')
import PseudoMap = require('./PseudoMap')

declare class Lru {
    constructor(max: number)
    has(key: string): boolean
    remove(key: string): void
    get(key: string): any
    set(key: string, val: any): void
    clear(): void
}

type Item = { key: string; val: any }
type List = LinkedList & { rmNode(node: LinkedList.Node): void }
type Index = Map<string, LinkedList.Node>
type Cache = Lru & { _list: List; _map: Index; _max: number }

function prepend(list: List, map: Index, key: string, entry: Item): void {
    list.unshift(entry)
    map.set(key, list.head)
}

const LruConstructor = Class({
    initialize: function Lru(this: Cache, max: number) {
        this._max = max
        this._list = new LinkedList() as List
        this._map = new PseudoMap()
    },
    has(this: Cache, key: string) { return this._map.has(key) },
    remove(this: Cache, key: string) {
        const map = this._map
        if (!this.has(key)) return
        const node = map.get(key)!
        this._list.rmNode(node)
        map.delete(key)
    },
    get(this: Cache, key: string) {
        const { _list: list, _map: map } = this
        if (!this.has(key)) return undefined
        const hit = map.get(key)!
        const value = hit.value.val
        list.rmNode(hit)
        prepend(list, map, key, hit.value)
        return value
    },
    set(this: Cache, key: string, val: any) {
        const { _list: list, _map: map } = this
        const replaced = this.has(key)
        if (replaced) list.rmNode(map.get(key)!)
        prepend(list, map, key, { key, val })
        if (!replaced && list.size > this._max) map.delete(list.pop().key)
    },
    clear(this: Cache) {
        this._map = new PseudoMap()
        this._list = new LinkedList() as List
    },
}) as unknown as typeof Lru

type LruConstructor = Lru
export = LruConstructor
