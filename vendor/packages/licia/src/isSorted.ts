// SPDX-License-Identifier: MIT
/* module
 * env: all
 */

import type types = require('./types')

function isSorted(arr: any[], cmp?: types.AnyFn): boolean
function isSorted(arr: any[]): boolean {
    const supplied: types.AnyFn | undefined = arguments.length > 1 ? arguments[1] : undefined
    const compare = supplied === undefined ? runtime.defComparator : supplied
    const size = arr.length
    for (let left = 0; left < size - 1; left++) {
        if (compare(arr[left], arr[left + 1]) > 0) return false
    }
    return true
}

// This writable runtime property predates the public declaration. Look it up
// on every defaulted call so other sorting modules can see replacements too.
const runtime = isSorted as typeof isSorted & { defComparator: types.AnyFn }
runtime.defComparator = function (a: any, b: any): number {
    if (a < b) return -1
    return a > b ? 1 : 0
}

export = isSorted
