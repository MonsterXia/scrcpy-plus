// SPDX-License-Identifier: MIT
/* module
 * callMode: legacy
 */
import type types = require('./types')

function restArgs(fn: types.AnyFn, startIndex?: number): types.AnyFn {
    const offset = startIndex == null ? fn.length - 1 : +startIndex
    return function (this: any) {
        // Allocate the exact legacy array length: invalid fractional offsets
        // can throw instead of silently rounding as Array#slice would.
        const tail = new Array(Math.max(arguments.length - offset, 0))
        for (let index = 0; index < tail.length; index++) {
            tail[index] = arguments[offset + index]
        }
        if (offset === 0) return fn.call(this, tail)
        if (offset === 1) return fn.call(this, arguments[0], tail)
        if (offset === 2) return fn.call(this, arguments[0], arguments[1], tail)

        const leading = new Array(offset + 1)
        for (let index = 0; index < offset; index++) leading[index] = arguments[index]
        leading[offset] = tail
        return fn.apply(this, leading)
    }
}

export = restArgs
