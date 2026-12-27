// SPDX-License-Identifier: MIT
/* module
 * callMode: legacy
 */
import each = require('./each')

function invert(obj: any): any {
    const result: Record<PropertyKey, string | number> = {}
    each(obj, (value: PropertyKey, key: string | number) => {
        result[value] = key
    })
    return result
}

export = invert
