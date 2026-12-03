// SPDX-License-Identifier: MIT
/* module
 * env: all
 * callMode: legacy
 */

import Class = require('./Class')
import reverse = require('./reverse')
import type types = require('./types')

declare class Stack {
    size: number
    clear(): void
    push(item: any): number
    pop(): any
    peek(): any
    forEach(iterator: types.AnyFn, context?: any): void
    toArr(): any[]
}

type State = Stack & { _items: any[] }
const StackConstructor = Class({
    initialize: function Stack(this: State) { this.clear() },
    clear(this: State) {
        this._items = []
        this.size = 0
    },
    push(this: State, item: any) {
        this._items.push(item)
        return ++this.size
    },
    pop(this: State) {
        if (!this.size) return undefined
        --this.size
        return this._items.pop()
    },
    peek(this: State) { return this._items[this.size - 1] },
    forEach(this: State, iterator: types.AnyFn, context?: any) {
        const receiver = arguments.length > 1 ? context : this
        const storage = this._items
        let offset = 0
        for (let index = this.size - 1; index >= 0; index--) {
            iterator.call(receiver, storage[index], offset++, this)
        }
    },
    toArr(this: State) { return reverse(this._items) },
}) as unknown as typeof Stack

type StackConstructor = Stack
export = StackConstructor
