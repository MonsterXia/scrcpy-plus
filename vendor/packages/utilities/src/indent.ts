// SPDX-License-Identifier: MIT
import isNum = require('./isNum')
import repeat = require('./repeat')

function indent(str: string, char?: string, len?: number): string
function indent(str: string, char?: string | number, len?: number): string {
    const numericWidth = isNum(char)
    const count = numericWidth ? char : len
    const unit = numericWidth || char === undefined ? ' ' : char
    const prefix = repeat(unit, count === undefined ? 4 : count)
    // Preserve multiline anchors and replacement-string tokens in the prefix.
    return str.replace(/^(?!\s*$)/gm, prefix)
}

export = indent
