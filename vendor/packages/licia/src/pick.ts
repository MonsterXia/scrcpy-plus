// SPDX-License-Identifier: MIT
/* module
 * callMode: legacy
 */
import contain = require('./contain')
import each = require('./each')
import isArr = require('./isArr')
import isStr = require('./isStr')

type Selector = string | string[] | Function
function pick(object: any, filter: Selector): any
function pick(object: any, filter: Selector, invert?: boolean): any {
    const candidates = isStr(filter) ? [filter as string] : filter
    const matches = isArr(candidates)
        ? (_value: unknown, key: string) => contain(candidates, key)
        : candidates as Function
    const result: Record<string, unknown> = {}
    each(object as Record<string, unknown>, (value, key) => {
        if (!!matches(value, key) !== !!invert) result[key] = value
    })
    return result
}

export = pick
