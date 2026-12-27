// SPDX-License-Identifier: MIT
/* module
 * since: 1.24.0
 */
import isFullWidth = require('./isFullWidth')
import stripAnsi = require('./stripAnsi')

function strWidth(str: string): number {
    const text = stripAnsi(str)
    let width = 0
    // Advance by code unit even after reading a full supplementary code point.
    // The trailing surrogate therefore contributes a separate cell.
    for (let index = 0, length = text.length; index < length; index++) {
        const point = text.codePointAt(index)!
        if (point <= 31 || point === 127) continue
        width += isFullWidth(point) ? 2 : 1
    }
    return width
}

export = strWidth
