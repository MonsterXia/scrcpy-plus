// SPDX-License-Identifier: MIT
import toStr = require('./toStr')

function upperCase(str: string): string {
    // Use the host locale, unlike capitalize's locale-independent first unit.
    const text = toStr(str)
    return text.toLocaleUpperCase()
}

export = upperCase
