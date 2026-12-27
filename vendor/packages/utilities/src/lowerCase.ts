// SPDX-License-Identifier: MIT
import toStr = require('./toStr')

function lowerCase(str: string): string {
    return toStr(str).toLocaleLowerCase()
}

export = lowerCase
