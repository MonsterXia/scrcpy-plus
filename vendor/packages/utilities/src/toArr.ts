// SPDX-License-Identifier: MIT
import identity = require('./identity')
import isArr = require('./isArr')
import isArrLike = require('./isArrLike')
import isStr = require('./isStr')
import map = require('./map')

function toArr(val: null | undefined): any[]
function toArr(val: string): string[]
function toArr<T>(val: T[]): T[]
function toArr<T>(val: ArrayLike<T>): T[]
function toArr<T>(val: T): T[]
function toArr(val: any): any[] {
    if (!val) return []
    if (isArr(val)) return val
    // Map visits holes and inherited entries, unlike native Array#map.
    return isArrLike(val) && !isStr(val) ? map(val, identity) : [val]
}

export = toArr
