// SPDX-License-Identifier: MIT
import each = require('./each')
import safeCb = require('./safeCb')
import type types = require('./types')

function filter<T>(list: types.List<T>, iterator: types.ListIterator<T, boolean>, context?: any): T[]
function filter<T>(object: types.Dictionary<T>, iterator: types.ObjectIterator<T, boolean>, context?: any): T[]
function filter(obj: any, predicate: any, ctx?: any): any[] {
    const includes = safeCb(predicate, ctx)
    const selected: any[] = []
    each(obj, (value, key, source) => {
        if (includes(value, key, source)) selected.push(value)
    })
    return selected
}

export = filter
