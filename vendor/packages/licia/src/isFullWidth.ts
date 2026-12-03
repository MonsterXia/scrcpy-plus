// SPDX-License-Identifier: MIT
/* module
 * since: 1.24.0
 */
import isInt = require('./isInt')

// Historical W/F ranges, adapted from sindresorhus/is-fullwidth-code-point.
// These are intentionally not the current Unicode East Asian Width table.
const ranges: ReadonlyArray<readonly [number, number]> = [
    [0x1100, 0x115f], [0x2e80, 0x3247],
    [0x3250, 0x4dbf], [0x4e00, 0xa4c6], [0xa960, 0xa97c], [0xac00, 0xd7a3],
    [0xf900, 0xfaff], [0xfe10, 0xfe19], [0xfe30, 0xfe6b], [0xff01, 0xff60],
    [0xffe0, 0xffe6], [0x1b000, 0x1b001], [0x1f200, 0x1f251], [0x20000, 0x3fffd],
]

function isFullWidth(codePoint: number): boolean {
    if (!isInt(codePoint)) return false
    // These exceptions used strict equality; boxed numbers go through the ranges.
    if (codePoint === 0x2329 || codePoint === 0x232a) return true
    if (codePoint === 0x303f) return false
    for (const [first, last] of ranges) {
        if (codePoint < first) return false
        if (codePoint <= last) return true
    }
    return false
}

export = isFullWidth
