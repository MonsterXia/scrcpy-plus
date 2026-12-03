// SPDX-License-Identifier: MIT
import safeCb = require('./safeCb')
import type types = require('./types')

type Spliceable<T> = types.List<T> & { splice(start: number, count: number): unknown }
function remove<T>(list: types.List<T>, iterator: types.ListIterator<T, boolean>, context?: any): T[] {
    const source = list as Spliceable<T>
    const matches = safeCb(iterator, context)
    const removed: T[] = []
    const originalLength = source.length
    let cursor = 0
    for (let index = 0; index < originalLength; ++index) {
        const item = source[cursor]
        if (matches(item, index, source)) {
            removed.push(item)
            source.splice(cursor, 1)
        } else ++cursor
    }
    return removed
}

export = remove
