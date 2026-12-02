// SPDX-License-Identifier: MIT
import isArr = require('./isArr')
import longest = require('./longest')
import lpad = require('./lpad')
import map = require('./map')

const floor = Math.floor

function centerAlign(str: string | string[], width?: number): string {
    const lines = isArr(str) ? str : str.split(/\n/g)
    // The implicit width is the original input's longest *item*, not its length.
    // A string is indexed by code unit there; subtraction later coerces the item.
    const alignWidth = width === undefined ? longest(str as string[]) : width
    return map<string, string>(lines, line => {
        const length = line.length
        const leftPadding = floor(((alignWidth as number) - length) / 2)
        return lpad(line, leftPadding + length)
    }).join('\n')
}

export = centerAlign
