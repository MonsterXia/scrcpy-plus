// SPDX-License-Identifier: MIT
/* module
 * callMode: legacy
 */
import each = require('./each')
import isFn = require('./isFn')

function arrToMap<T>(arr: string[], val?: T): Record<string, T> {
    const value = val === undefined ? true : val
    const compute = isFn(value) ? value as (key: string) => T : () => value as T
    const result: Record<string, T> = {}
    each(arr, key => { result[key] = compute(key) })
    return result
}

export = arrToMap
