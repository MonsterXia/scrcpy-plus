// SPDX-License-Identifier: MIT
import isArrLike = require('./isArrLike')
import keys = require('./keys')
import safeCb = require('./safeCb')
import type types = require('./types')

function map<T, TResult>(list: types.List<T>, iterator: types.ListIterator<T, TResult>, ctx?: any): TResult[]
function map<T, TResult>(object: types.Dictionary<T>, iterator: types.ObjectIterator<T, TResult>, ctx?: any): TResult[]
function map(obj: any, iterator?: any, ctx?: any): any[] {
    const transform = safeCb(iterator, ctx)
    const names = isArrLike(obj) ? undefined : keys(obj)
    const length = names ? names.length : obj.length
    const result = Array(length)
    for (let index = 0; index < length; index++) {
        const key = names ? names[index] : index
        result[index] = transform(obj[key], key, obj)
    }
    return result
}

export = map
