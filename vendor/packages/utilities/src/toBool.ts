// SPDX-License-Identifier: MIT
import isStr = require('./isStr')

function toBool(val: any): boolean {
    if (!isStr(val)) return !!val
    const text = val.toLowerCase()
    return text !== '0' && text !== '' && text !== 'false'
}

export = toBool
