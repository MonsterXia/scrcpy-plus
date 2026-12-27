// SPDX-License-Identifier: MIT
import toInt = require('./toInt')
import toNum = require('./toNum')
import toStr = require('./toStr')

function json(value: unknown): string | undefined {
    try { return JSON.stringify(value) }
    catch { return '[Error Stringify]' }
}

function format(str: string, ...values: any[]): string
function format(...[str, ...values]: [string, ...any[]]): string {
    let formatted = ''
    let argument = 0
    for (let position = 0, end = str.length; position < end; position++) {
        const unit = str[position]
        if (unit !== '%' || argument === values.length) {
            formatted += unit
            continue
        }
        const value = values[argument]
        switch (str[position + 1]) {
            case 'i':
            case 'd': formatted += toInt(value); break
            case 'f': formatted += toNum(value); break
            case 's': formatted += toStr(value); break
            case 'o': formatted += json(value); break
            default:
                // An unknown % token (including %%) consumes no argument.
                formatted += unit
                continue
        }
        argument++
        position++
    }
    return formatted
}

export = format
