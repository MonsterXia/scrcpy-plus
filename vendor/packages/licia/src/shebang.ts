// SPDX-License-Identifier: MIT
/* module
 * since: 1.23.0
 */
import trim = require('./trim')

function shebang(str: string): string | void {
    // A shebang starts at the first code unit and stops at any JS line ending.
    const line = str.match(/^#!([^\n\r\u2028\u2029]*)/)
    if (line) return trim(line[1])
    return undefined
}

export = shebang
