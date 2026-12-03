// SPDX-License-Identifier: MIT
import isFn = require('./isFn')
import isNum = require('./isNum')
import isObj = require('./isObj')

function toNum(value: any): number {
    if (isNum(value)) return value
    if (!isObj(value)) return +value

    const result: unknown = isFn(value.valueOf) ? value.valueOf() : value
    // Object-valued valueOf results use the default primitive hint, not
    // the string hint from String(result) or the number hint from +result.
    if (isObj(result)) return +((result as string) + '')
    return +(result as number)
}

export = toNum
