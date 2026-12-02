// SPDX-License-Identifier: MIT
import extend = require('./extend')
import isArr = require('./isArr')
import isObj = require('./isObj')

function clone<T>(val: T): T {
    if (!isObj(val)) return val
    // extend intentionally includes inherited enumerable properties.
    return (isArr(val) ? val.slice() : extend({}, val)) as T
}

export = clone
