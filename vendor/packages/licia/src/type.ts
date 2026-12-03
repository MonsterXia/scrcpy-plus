// SPDX-License-Identifier: MIT
import isBuffer = require('./isBuffer')
import isNaN = require('./isNaN')
import lowerCase = require('./lowerCase')
import objToStr = require('./objToStr')

function type(val: any, lowerCase?: boolean): string
function type(val: any): string {
    // Match the original arity: its optional second parameter had a default.
    const lower = arguments[1] === undefined ? true : arguments[1]
    let label = val === null ? 'Null' : val === undefined ? 'Undefined' : ''
    if (isNaN(val)) label = 'NaN'
    if (isBuffer(val)) label = 'Buffer'
    if (!label) {
        const tag = /^\[object\s+(.*?)]$/.exec(objToStr(val))
        if (tag) label = tag[1]
    }
    return lower && label ? lowerCase(label) : label
}

export = type
