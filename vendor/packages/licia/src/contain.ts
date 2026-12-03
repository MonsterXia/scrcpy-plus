// SPDX-License-Identifier: MIT
import idxOf = require('./idxOf')
import isArrLike = require('./isArrLike')
import isStr = require('./isStr')
import values = require('./values')

function contain(arr: readonly any[] | {} | string, val: any): boolean {
    if (isStr(arr)) return arr.indexOf(val) > -1
    const list = isArrLike(arr) ? arr as ArrayLike<any> : values(arr)
    // idxOf also accepts array-like inputs at runtime.
    return idxOf(list as any[], val) >= 0
}

export = contain
