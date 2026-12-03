// SPDX-License-Identifier: MIT
/* module
 * callMode: legacy
 */
import keys = require('./keys')

function pairs(obj: any): Array<any[]> {
    const names = keys(obj)
    const length = names.length
    const result = new Array<any[]>(length)
    for (let i = 0; i < length; i++) {
        const key = names[i]
        result[i] = [key, obj[key]]
    }
    return result
}

export = pairs
