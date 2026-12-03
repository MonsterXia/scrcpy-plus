// SPDX-License-Identifier: MIT
import isFn = require('./isFn')
import isObj = require('./isObj')

function isPromise(val: any): boolean {
    if (!isObj(val) || !isFn(val.then)) return false
    return isFn(val.catch)
}

export = isPromise
