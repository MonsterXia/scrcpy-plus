// SPDX-License-Identifier: MIT
/* module
 * env: all
 * since: 1.14.0
 */

import isArr = require('./isArr')
import isBuffer = require('./isBuffer')
import keys = require('./keys')

function sizeof(obj: any): number {
    const seen: object[] = []
    return visit(obj)

    function visit(value: any): number {
        const kind = typeof value
        if (kind === 'string') return value.length * 2
        if (kind === 'number') return 8
        if (kind === 'boolean') return 4

        let estimate = 0
        if (kind === 'object' && value !== null) {
            if (seen.indexOf(value) >= 0) return 0
            seen.push(value)
            if (isArr(value)) {
                for (let i = 0, length = value.length; i < length; i++) estimate += visit(value[i])
            } else {
                const names = keys(value)
                for (let i = 0, length = names.length; i < length; i++) {
                    const name = names[i]
                    estimate += name.length * 2 + visit(value[name])
                }
            }
        }
        // Keep visiting enumerable Buffer keys before applying its length rule.
        return isBuffer(value) ? value.length : estimate
    }
}

export = sizeof
