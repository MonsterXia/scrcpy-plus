// SPDX-License-Identifier: MIT
import toStr = require('./toStr')

const lineEscapes: Record<string, string> = {
    '\n': '\\n',
    '\r': '\\r',
    '\u2028': '\\u2028',
    '\u2029': '\\u2029',
}

function escapeJsStr(str: string): string {
    const text = toStr(str)
    return text.replace(/["'\\\n\r\u2028\u2029]/g, unit => lineEscapes[unit] || '\\' + unit)
}

export = escapeJsStr
