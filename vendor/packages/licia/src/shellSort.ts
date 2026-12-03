// SPDX-License-Identifier: MIT
/* module
 * env: all
 * since: 1.5.0
 */

import isSorted = require('./isSorted')
import swap = require('./swap')
import type types = require('./types')

function shellSort(arr: any[], cmp?: types.AnyFn): any[]
function shellSort(arr: any[]): any[] {
    const provided: types.AnyFn | undefined = arguments.length > 1 ? arguments[1] : undefined
    const compare = provided === undefined
        ? (isSorted as { defComparator?: types.AnyFn }).defComparator! : provided
    const size = arr.length
    for (let gap = Math.floor(size / 2); gap > 0; gap = Math.floor(gap / 2)) {
        // These are the original bounds, including possible negative predecessor
        // properties in the first passes, not a textbook Shell sort traversal.
        for (let start = gap; start <= size - gap; start++) {
            let slot = start
            while (slot > 0 && compare(arr[slot], arr[slot - gap]) < 0) {
                swap(arr, slot, slot - gap)
                slot -= gap
            }
        }
    }
    return arr
}

export = shellSort
