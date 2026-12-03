// SPDX-License-Identifier: MIT
/* module
 * env: all
 */

import isSorted = require('./isSorted')
import swap = require('./swap')
import type types = require('./types')

function bubbleSort(arr: any[], cmp?: types.AnyFn): any[]
function bubbleSort(arr: any[]): any[] {
    const provided: types.AnyFn | undefined = arguments.length > 1 ? arguments[1] : undefined
    const compare = provided === undefined
        ? (isSorted as { defComparator?: types.AnyFn }).defComparator! : provided
    const size = arr.length
    for (let end = 0; end < size; end++) {
        // Visit every preceding pair, even if a pair is already in order.
        let right = end
        while (right > 0) {
            const left = right - 1
            if (compare(arr[right], arr[left]) < 0) swap(arr, right, left)
            right = left
        }
    }
    return arr
}

export = bubbleSort
