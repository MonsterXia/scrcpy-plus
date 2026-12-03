// SPDX-License-Identifier: MIT
/* Convert function to its source code.
 *
 * |Name  |Desc               |
 * |------|-------------------|
 * |fn    |Function to convert|
 * |return|Source code        |
 */

/* example
 * toSrc(Math.min); // -> 'function min() { [native code] }'
 * toSrc(function() {}); // -> 'function () { }'
 */

/* module
 * env: all
 */

import type types = require('./types')

const functionToString = Function.prototype.toString

function toSrc(fn: types.AnyFn): string {
    if (fn == null) return ''
    try {
        return functionToString.call(fn)
    } catch {
        try {
            return fn + ''
        } catch {
            return ''
        }
    }
}

export = toSrc
