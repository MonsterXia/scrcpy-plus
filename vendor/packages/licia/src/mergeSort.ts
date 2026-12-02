// SPDX-License-Identifier: MIT
/* module
 * env: all
 */

import isSorted = require('./isSorted')
import type types = require('./types')

const floor = Math.floor

function mergeSort(arr: any[], cmp?: types.AnyFn): any[]
function mergeSort(arr: any[]): any[] {
    const provided: types.AnyFn | undefined = arguments.length > 1 ? arguments[1] : undefined
    const compare = provided === undefined
        ? (isSorted as { defComparator?: types.AnyFn }).defComparator! : provided
    if (arr.length <= 1) return arr

    const split = floor(arr.length / 2)
    const left = arr.slice(0, split)
    const right = arr.slice(split)
    // Slice both halves before any recursive comparison.
    return interleave(mergeSort(left, compare), mergeSort(right, compare), compare)
}

function interleave(left: any[], right: any[], compare: types.AnyFn): any[] {
    const values: any[] = []
    let l = 0
    let r = 0
    while (l < left.length && r < right.length) {
        // Ties (and NaN comparator results) take the right half first.
        if (compare(left[l], right[r]) < 0) values.push(left[l++])
        else values.push(right[r++])
    }
    append(left, l)
    append(right, r)
    return values

    function append(source: any[], index: number): void {
        for (; index < source.length; index++) values.push(source[index])
    }
}

export = mergeSort
