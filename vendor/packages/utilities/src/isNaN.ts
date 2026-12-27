// SPDX-License-Identifier: MIT
import isNum = require('./isNum')

function isNaN(val: any): boolean {
    // A boxed number is not identical to its primitive numeric conversion.
    return isNum(val) && val !== +val
}

export = isNaN
