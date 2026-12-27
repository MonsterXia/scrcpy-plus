// SPDX-License-Identifier: MIT
/* module
 * env: all
 * since: 1.4.8
 */
import randomBytes = require('./randomBytes')

const alphabet = 'ModuleSymbhasOwnPr-0123456789ABCDEFGHIJKLNQRTUVWXYZ_cfgijkpqtvxz'

function randomId(size?: number, symbols?: string): string
function randomId(...[size = 21, symbols = alphabet]: [number?, string?]): string {
    const symbolCount = symbols.length
    const bytes = randomBytes(size)
    let output = ''
    // Existing IDs consume bytes from the last position to the first.
    for (let index = size - 1; index > -1; index--) {
        output += symbols[bytes[index] % symbolCount]
    }
    return output
}

export = randomId
