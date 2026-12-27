// SPDX-License-Identifier: MIT
import extendOwn = require('./extendOwn')
import isMatch = require('./isMatch')
import type types = require('./types')

function matcher(attrs: any): types.AnyFn {
    const criteria = extendOwn({}, attrs)
    return (value: any) => isMatch(value, criteria)
}

export = matcher
