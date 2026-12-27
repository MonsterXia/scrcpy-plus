// SPDX-License-Identifier: MIT
import isArgs = require('./isArgs')
import isArr = require('./isArr')
import isArrLike = require('./isArrLike')
import isStr = require('./isStr')
import keys = require('./keys')

function isEmpty(val: any): boolean {
    if (val == null) return true
    if (!isArrLike(val) || !(isArr(val) || isStr(val) || isArgs(val))) return keys(val).length === 0
    return val.length === 0
}

export = isEmpty
