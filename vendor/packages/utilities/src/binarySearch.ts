// SPDX-License-Identifier: MIT
/* module
 * env: all
 * since: 1.4.0
 */

import isSorted = require('./isSorted')
import type types = require('./types')

function binarySearch(array: any[], val: any, cmp?: types.AnyFn): number
function binarySearch(array: any[], val: any): number {
    const provided: types.AnyFn | undefined = arguments.length > 2 ? arguments[2] : undefined
    const compare = provided === undefined
        ? (isSorted as { defComparator?: types.AnyFn }).defComparator! : provided
    let low = 0
    let high = array.length - 1
    while (low <= high) {
        const index = low + Math.floor((high - low) / 2)
        const candidate = array[index]
        // Reuse the candidate, but not the result: a miss compares twice.
        if (compare(candidate, val) === 0) return index
        if (compare(candidate, val) < 0) low = index + 1
        else high = index - 1
    }
    return -1
}

export = binarySearch
