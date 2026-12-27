// SPDX-License-Identifier: MIT
/* module
 * env: all
 * test: node
 */
import isFn = require('./isFn')

function isBuffer(val: any): boolean {
    if (val == null) return false
    if (val._isBuffer) return true
    // Keep short-circuit results (a missing constructor returns undefined),
    // and call the constructor's method with the constructor as its receiver.
    return val.constructor && isFn(val.constructor.isBuffer) && val.constructor.isBuffer(val)
}

export = isBuffer
