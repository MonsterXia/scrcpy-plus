// SPDX-License-Identifier: MIT
/* module
 * env: all
 * since: 1.11.0
 * callMode: legacy
 */

import Class = require('./Class')
import Heap = require('./Heap')
import isSorted = require('./isSorted')
import wrap = require('./wrap')
import type types = require('./types')

declare class PriorityQueue {
    size: number
    constructor(cmp?: types.AnyFn)
    clear(): void
    enqueue(item: any): number
    dequeue(): any
    peek(): any
}

type State = PriorityQueue & { _heap: Heap }
const compareDefaults = isSorted as typeof isSorted & { defComparator: types.AnyFn }
const reverseComparison = (compare: types.AnyFn, a: any, b: any): number => compare(a, b) * -1

const PriorityQueueConstructor = Class({
    initialize: function PriorityQueue(this: State) {
        const compare: types.AnyFn = arguments.length <= 0 || arguments[0] === undefined ? compareDefaults.defComparator : arguments[0]
        this._heap = new Heap(wrap(compare, reverseComparison))
        this.size = 0
    },
    clear(this: State) {
        this._heap.clear()
        this.size = 0
    },
    enqueue(this: State, item: any) {
        this._heap.add(item)
        this.size++
        return this.size
    },
    dequeue(this: State) {
        const best = this._heap.poll()
        // Compatibility: removing a falsy item changes the heap but not size.
        if (!best) return undefined
        this.size--
        return best
    },
    peek(this: State) { return this._heap.peek() },
}) as unknown as typeof PriorityQueue

type PriorityQueueConstructor = PriorityQueue
export = PriorityQueueConstructor
