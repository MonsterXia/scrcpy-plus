// SPDX-License-Identifier: MIT
/* module
 * since: 1.5.4
 */
import isStr = require('./isStr')
import map = require('./map')
import min = require('./min')
import toArr = require('./toArr')
import trim = require('./trim')

function stripIndent(str: string): string
function stripIndent(literals: TemplateStringsArray, ...placeholders: any[]): string
function stripIndent(literals: string | TemplateStringsArray, ...placeholders: any[]): string {
    const parts = isStr(literals) ? toArr(literals) : literals
    let text = ''
    for (let index = 0, length = parts.length; index < length; index++) {
        text += parts[index]
        // Tag substitutions are appended only when truthy, before splitting lines.
        const value = placeholders[index]
        if (value) text += value
    }

    const lines = text.split('\n')
    const widths: number[] = []
    for (const line of lines) {
        // Blank lines and already flush-left lines do not contribute a width.
        const leading = /^\s+(?=\S)/.exec(line)
        if (leading) widths.push(leading[0].length)
    }
    const width = widths.length ? min.apply(null, widths) : 0
    // Tabs and other whitespace contribute to the minimum, but only lines
    // starting with an ASCII space are shortened before the outer trim.
    return trim(map(lines, line => line[0] === ' ' ? line.slice(width) : line).join('\n'))
}

export = stripIndent
