// SPDX-License-Identifier: MIT
import repeat = require('./repeat')
import toStr = require('./toStr')

function lpad(str: string, len: number, chars?: string): string {
    const text = toStr(str)
    if (text.length < len) {
        const padding = repeat(chars || ' ', len - text.length)
        return (padding + text).slice(-len)
    }
    return text
}

export = lpad
