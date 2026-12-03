// SPDX-License-Identifier: MIT
import repeat = require('./repeat')
import toStr = require('./toStr')

function rpad(str: string, len: number, chars?: string): string {
    const text = toStr(str)
    const length = text.length
    if (length < len) {
        const padding = repeat(chars || ' ', len - length)
        return (text + padding).slice(0, len)
    }
    return text
}

export = rpad
