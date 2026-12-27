// SPDX-License-Identifier: MIT
/* module
 * env: all
 */

import isSorted = require('./isSorted')
import swap = require('./swap')
import type types = require('./types')

const floor = Math.floor

function quickSort(arr: any[], cmp?: types.AnyFn): any[]
function quickSort(arr: any[]): any[] {
    const provided: types.AnyFn | undefined = arguments.length > 1 ? arguments[1] : undefined
    const compare = provided === undefined
        ? (isSorted as { defComparator?: types.AnyFn }).defComparator! : provided
    visit(0, arr.length - 1)
    return arr

    function visit(low: number, high: number): void {
        if (arr.length <= 1) return
        const split = partition(low, high)
        // Keep the historical recursive failure behavior if accessors or an
        // inconsistent comparator prevent a partition from making progress.
        if (low < split - 1) visit(low, split - 1)
        if (split < high) visit(split, high)
    }

    function partition(left: number, right: number): number {
        const pivot = arr[floor((right + left) / 2)]
        while (left <= right) {
            while (compare(arr[left], pivot) < 0) left++
            while (compare(arr[right], pivot) > 0) right--
            if (left > right) break
            // Self-swaps write holes back as explicit undefined values.
            swap(arr, left, right)
            left++
            right--
        }
        return left
    }
}

export = quickSort
