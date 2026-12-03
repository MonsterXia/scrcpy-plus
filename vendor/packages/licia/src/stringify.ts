// SPDX-License-Identifier: MIT
import isFn = require('./isFn')
import isRegExp = require('./isRegExp')
import toStr = require('./toStr')
import type = require('./type')
import upperFirst = require('./upperFirst')

function stringify(obj: any, spaces?: number): string {
    const parents: any[] = []
    const path: string[] = []
    return JSON.stringify(obj, function (key, value) {
        if (!parents.length) {
            parents.push(value)
        } else {
            // JSON visits object properties depth-first. Drop the previous
            // branch, so aliases in sibling branches still serialize normally.
            const parent = parents.indexOf(this)
            if (parent >= 0) {
                parents.length = parent + 1
                path.length = parent
                path.push(key)
            } else {
                parents.push(this)
                path.push(key)
            }
            const cycle = parents.indexOf(value)
            if (cycle === 0) return '[Circular ~]'
            if (cycle > 0) return '[Circular ~.' + path.slice(0, cycle).join('.') + ']'
        }
        if (isRegExp(value) || isFn(value)) return '[' + upperFirst(type(value)) + ' ' + toStr(value) + ']'
        return value === undefined ? null : value
    }, spaces)
}

export = stringify
