// SPDX-License-Identifier: MIT
/* Extract block comments from source code.
 *
 * |Name  |Desc             |
 * |------|-----------------|
 * |str   |String to extract|
 * |return|Block comments   |
 */

/* example
 * extractBlockCmts('\/*utilities*\/'); // -> ['utilities']
 */

/* module
 * env: all
 */

import map = require('./map')
import trim = require('./trim')

function extractBlockCmts(str: string): string[] {
    const comments = str.match(/\/\*[\s\S]*?\*\//g) || []
    return map(comments, comment => {
        const lines = comment.split('\n')
        return trim(map(lines, line => trim(line).replace(/^\/\*+|\*+\/$|^\*+/g, '')).join('\n'))
    })
}

export = extractBlockCmts
