// SPDX-License-Identifier: MIT
/* module
 * env: all
 */

import map = require('./map')
import pluck = require('./pluck')
import safeCb = require('./safeCb')

type Ranked<T> = { val: T; idx: number; criteria: any }

function sortBy<T>(arr: T[], iterator?: keyof T | ((item: T, index: number, list: T[]) => any), ctx?: any): T[] {
    const criterion = safeCb(iterator, ctx)
    let order = 0
    const ranked = map<T, Ranked<T>>(arr, (value, index) => ({
        val: value,
        idx: order++,
        criteria: criterion(value, index, arr),
    }))
    return pluck(ranked.sort(compareRanks), 'val')
}

function compareRanks(left: Ranked<unknown>, right: Ranked<unknown>): number {
    const a = left.criteria
    const b = right.criteria
    if (a !== b) {
        if (a > b || a === undefined) return 1
        if (a < b || b === undefined) return -1
    }
    return left.idx - right.idx
}

export = sortBy
