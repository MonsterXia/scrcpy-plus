// SPDX-License-Identifier: MIT
/* module
 * env: all
 * since: 1.11.0
 * callMode: legacy
 */

import Heap = require('./Heap')
import isSorted = require('./isSorted')
import type types = require('./types')

function heapSort(arr: any[], cmp?: types.AnyFn): any[]
function heapSort(arr: any[]): any[] {
    const provided: types.AnyFn | undefined = arguments.length > 1 ? arguments[1] : undefined
    const queue = new Heap(provided === undefined
        ? (isSorted as { defComparator?: types.AnyFn }).defComparator! : provided)
    const size = arr.length
    // Fill the existing Utilities heap before overwriting any of the input. Its
    // comparator trace is not the same as that of a bottom-up heap sort.
    let read = 0
    while (read < size) {
        queue.add(arr[read])
        read++
    }
    for (let write = 0; write < size; write++) arr[write] = queue.poll()
    return arr
}

export = heapSort
