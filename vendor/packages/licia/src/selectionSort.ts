// SPDX-License-Identifier: MIT
/* module
 * env: all
 */

import isSorted = require('./isSorted')
import swap = require('./swap')
import type types = require('./types')

function selectionSort(arr: any[], cmp?: types.AnyFn): any[]
function selectionSort(arr: any[]): any[] {
    const provided: types.AnyFn | undefined = arguments.length > 1 ? arguments[1] : undefined
    const compare = provided === undefined
        ? (isSorted as { defComparator?: types.AnyFn }).defComparator! : provided
    const size = arr.length
    for (let start = 0; start < size; start++) {
        let smallest = start
        let scan = start
        while (++scan < size) {
            if (compare(arr[scan], arr[smallest]) < 0) smallest = scan
        }
        if (smallest !== start) swap(arr, start, smallest)
    }
    return arr
}

export = selectionSort
