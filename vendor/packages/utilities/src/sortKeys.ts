// SPDX-License-Identifier: MIT
/* module
 * env: all
 * since: 1.17.0
 * callMode: legacy
 */

import defaults = require('./defaults')
import isArr = require('./isArr')
import isObj = require('./isObj')
import isSorted = require('./isSorted')
import keys = require('./keys')
import type types = require('./types')

type Options = { deep?: boolean; comparator?: types.AnyFn }
const defaultOptions = {
    deep: false,
    comparator: (isSorted as { defComparator?: types.AnyFn }).defComparator!,
}

function sortKeys(obj: object, options?: Options): object
function sortKeys(obj: object): object {
    const provided: Options | undefined = arguments.length > 1 ? arguments[1] : undefined
    const options = provided === undefined ? {} : provided
    defaults(options, defaultOptions)
    const { deep, comparator } = options
    const copies: { source: object; target: any }[] = []
    return clone(obj)

    function copyValue(value: any): any {
        return deep && isObj(value) ? clone(value) : value
    }

    function clone(source: any): any {
        for (let index = 0; index < copies.length; index++) {
            if (copies[index].source === source) return copies[index].target
        }
        const array = isArr(source)
        const target = array ? [] : {}
        // Register first so nested references and cycles can reuse the clone.
        copies.push({ source, target })
        if (array) {
            const output = target as any[]
            for (let index = 0, size = source.length; index < size; index++) {
                output[index] = copyValue(source[index])
            }
        } else {
            const output = target as Record<string, any>
            const orderedKeys = keys(source).sort(comparator)
            for (let index = 0, size = orderedKeys.length; index < size; index++) {
                const key = orderedKeys[index]
                output[key] = copyValue(source[key])
            }
        }
        return target
    }
}

export = sortKeys
