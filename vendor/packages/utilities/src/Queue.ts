// SPDX-License-Identifier: MIT
/* module
 * env: all
 * callMode: legacy
 */

import Class = require('./Class')
import type types = require('./types')

declare class Queue {
    size: number
    clear(): void
    enqueue(item: any): number
    dequeue(): any
    peek(): any
    forEach(iterator: types.AnyFn, context?: any): void
    toArr(): any[]
}

type State = Queue & { _items: any[] }
const QueueConstructor = Class({
    initialize: function Queue(this: State) { this.clear() },
    clear(this: State) {
        this._items = []
        this.size = 0
    },
    enqueue(this: State, item: any) {
        this._items.push(item)
        return ++this.size
    },
    dequeue(this: State) {
        if (!this.size) return undefined
        --this.size
        return this._items.shift()
    },
    peek(this: State) { return this.size ? this._items[0] : undefined },
    forEach(this: State, iterator: types.AnyFn, context?: any) {
        const receiver = arguments.length > 1 ? context : this
        // Keep visiting this storage and this many slots if the callback clears
        // the queue, but read each element when it is reached.
        const storage = this._items
        const count = this.size
        for (let index = 0; index < count; index++) iterator.call(receiver, storage[index], index, this)
    },
    toArr(this: State) { return this._items.slice(0) },
}) as unknown as typeof Queue

type QueueConstructor = Queue
export = QueueConstructor
