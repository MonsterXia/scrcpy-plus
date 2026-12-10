// SPDX-License-Identifier: MIT
/* module
 * env: all
 * callMode: legacy
 */

import Class = require('./Class')
import type types = require('./types')

declare namespace LinkedList {
    class Node {
        value: any
        prev: Node | null
        next: Node | null
    }
}

declare class LinkedList {
    size: number
    head: LinkedList.Node | null
    tail: LinkedList.Node | null
    push(val: any): number
    pop(): any
    unshift(val: any): number
    shift(): any
    find(fn: types.AnyFn): LinkedList.Node | void
    rmNode(node: LinkedList.Node): void
    delNode(node: LinkedList.Node): void
    forEach(iterator: types.AnyFn, ctx?: any): any
    toArr(): any[]
}

type Entry = LinkedList.Node & { list: List | null; prev: Entry | null; next: Entry | null }
type List = Omit<LinkedList, 'head' | 'tail'> & { head: Entry | null; tail: Entry | null }
const EntryConstructor = Class({
    initialize: function Node(this: Entry, val: any, prev: Entry | null, next: Entry | null, list: List) {
        this.value = val
        this.list = list
        if (prev) prev.next = this
        this.prev = prev || null
        if (next) next.prev = this
        this.next = next || null
    },
}) as unknown as { new(val: any, prev: Entry | null, next: Entry | null, list: List): Entry }

const LinkedListConstructor = Class({
    initialize: function LinkedList(this: List) {
        this.tail = null
        this.head = null
        this.size = 0
    },
    push(this: List, val: any) {
        const tail = new EntryConstructor(val, this.tail, null, this)
        this.tail = tail
        this.head = this.head || tail
        this.size++
        return this.size
    },
    pop(this: List) {
        if (!this.tail) return undefined
        const node = this.tail
        this.tail = node.prev
        if (this.tail) this.tail.next = null
        else this.head = null
        this.size--
        return node.value
    },
    unshift(this: List, val: any) {
        const head = new EntryConstructor(val, null, this.head, this)
        this.head = head
        this.tail = this.tail || head
        this.size++
        return this.size
    },
    shift(this: List) {
        if (!this.head) return undefined
        const node = this.head
        this.head = node.next
        if (this.head) this.head.prev = null
        else this.tail = null
        this.size--
        return node.value
    },
    rmNode(this: List, node: Entry) {
        const { next, prev } = node
        // End removal leaves the node's previous links visible to callers.
        // Only the live list's reciprocal links establish membership.
        if (node.list !== this || (prev ? prev.next !== node : node !== this.head) ||
            (next ? next.prev !== node : node !== this.tail)) {
            throw Error('Node does not belong to this list')
        }
        if (next) next.prev = prev
        if (prev) prev.next = next
        if (node === this.head) this.head = next
        if (node === this.tail) this.tail = prev
        // Unlike endpoint removal, explicit removal clears the detached node.
        node.list = null
        node.prev = null
        node.next = null
        this.size--
    },
    delNode(this: List, node: Entry) {
        this.rmNode(node)
    },
    find(this: List, test: types.AnyFn) {
        for (let node = this.head; node !== null; node = node.next) {
            if (test(node.value)) return node
        }
    },
    forEach(this: List, iterator: types.AnyFn, ctx?: any) {
        const receiver = arguments.length > 1 ? ctx : this
        let index = 0
        for (let node = this.head; node !== null; node = node.next) {
            iterator.call(receiver, node.value, index++, this)
        }
    },
    toArr(this: List) {
        const values = new Array<any>(this.size)
        let index = 0
        for (let node = this.head; node !== null; node = node.next) values[index++] = node.value
        return values
    },
}) as unknown as typeof LinkedList
;(LinkedListConstructor as { Node: unknown }).Node = EntryConstructor

type LinkedListConstructor = LinkedList
declare namespace LinkedListConstructor {
    type Node = LinkedList.Node
}
export = LinkedListConstructor
