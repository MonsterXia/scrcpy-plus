// SPDX-License-Identifier: MIT
/* module
 * env: all
 */

import isSorted = require('./isSorted')
import swap = require('./swap')
import type types = require('./types')

function insertionSort(arr: any[], cmp?: types.AnyFn): any[]
function insertionSort(arr: any[]): any[] {
    const provided: types.AnyFn | undefined = arguments.length > 1 ? arguments[1] : undefined
    const compare = provided === undefined
        ? (isSorted as { defComparator?: types.AnyFn }).defComparator! : provided
    const size = arr.length
    for (let next = 1; next < size; next++) {
        let slot = next
        // Swap rather than shifting a cached item: later comparisons see writes.
        while (slot > 0 && compare(arr[slot], arr[slot - 1]) < 0) {
            swap(arr, slot, slot - 1)
            slot--
        }
    }
    return arr
}

export = insertionSort
