// SPDX-License-Identifier: MIT
/* module
 * env: node
 */
import isFn = require('./isFn')
import isObj = require('./isObj')

function isStream(val: any): boolean {
    if (val === null || !isObj(val)) return false
    return isFn(val.pipe)
}

export = isStream
