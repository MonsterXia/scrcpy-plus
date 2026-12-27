// SPDX-License-Identifier: MIT
import isArrLike = require('./isArrLike')
import keys = require('./keys')
import optimizeCb = require('./optimizeCb')
import type types = require('./types')

function each<T>(list: types.List<T>, iterator: types.ListIterator<T, void>, ctx?: any): types.List<T>
function each<T>(object: types.Dictionary<T>, iterator: types.ObjectIterator<T, void>, ctx?: any): types.Collection<T>
function each(obj: any, iterator: types.AnyFn, ctx?: any): any {
    const visit = optimizeCb(iterator, ctx)
    if (isArrLike(obj)) {
        // Snapshot length, not values; holes are visited as in other list APIs.
        const length = obj.length
        for (let index = 0; index < length; index++) visit(obj[index], index, obj)
        return obj
    }
    for (const key of keys(obj)) visit(obj[key], key, obj)
    return obj
}

export = each
