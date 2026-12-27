// SPDX-License-Identifier: MIT
/* module
 * env: all
 * since: 1.30.0
 */

import root = require('./root')
import startWith = require('./startWith')
import toStr = require('./toStr')

declare namespace naturalSort {
    interface INaturalSort {
        <T extends any[]>(arr: T): T
        comparator(a: any, b: any): number
    }
}

const naturalSort: naturalSort.INaturalSort = function <T extends any[]>(arr: T): T {
    // Native sort retains its handling of holes, undefined and an overridden sort.
    return arr.sort(naturalOrderComparator)
}
naturalSort.comparator = naturalOrderComparator

function naturalOrderComparator(left: any, right: any): number {
    let a = toStr(left)
    let b = toStr(right)
    if (startWith(a, '_') && !startWith(b, '_')) return 1
    if (startWith(b, '_') && !startWith(a, '_')) return -1

    const run = /^\d+|^\D+/
    while (a && b) {
        const leftRun = a.match(run)![0]
        const rightRun = b.match(run)![0]
        const order = compareRuns(leftRun, rightRun)
        if (order !== undefined) return order
        a = a.substring(leftRun.length)
        b = b.substring(rightRun.length)
    }
    return a ? 1 : b ? -1 : 0
}

function compareRuns(left: string, right: string): number | undefined {
    // Coercion classifies whitespace as numeric too, not just digit runs.
    const leftNumber = !root.isNaN(left)
    const rightNumber = !root.isNaN(right)
    if (leftNumber !== rightNumber) return leftNumber ? -1 : 1
    if (!leftNumber) return left === right ? undefined : left < right ? -1 : 1

    const difference = (left as unknown as number) - (right as unknown as number)
    if (difference) return difference
    if (left.length !== right.length) {
        return !+left && !+right ? left.length - right.length : right.length - left.length
    }
}

export = naturalSort
