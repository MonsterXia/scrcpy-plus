// SPDX-License-Identifier: MIT
import each = require('./each')
import isArr = require('./isArr')
import isNum = require('./isNum')
import isObj = require('./isObj')
import isStr = require('./isStr')

type Name = string | number | boolean | null | undefined | { [key: string]: any } | Array<any>

function className(...names: Name[]): string {
    const segments: unknown[] = []
    for (const name of names) {
        if (!name) continue
        if (isStr(name) || isNum(name)) {
            segments.push(name)
        } else if (isArr(name)) {
            // Keep a group as one segment, even when its inner result is empty.
            segments.push(className.apply(undefined, name))
        } else if (isObj(name)) {
            // The public API also accepts array-like flag objects.
            each(name as { [key: string]: any }, (enabled, key) => {
                if (enabled) segments.push(key)
            })
        }
    }
    return segments.join(' ')
}

export = className
