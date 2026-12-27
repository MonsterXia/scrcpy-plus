// SPDX-License-Identifier: MIT
import isArrLike = require('./isArrLike')
import keys = require('./keys')
import safeCb = require('./safeCb')
import type types = require('./types')

function some<T>(list: types.List<T>, iterator?: types.ListIterator<T, boolean>, context?: any): boolean
function some<T>(object: types.Dictionary<T>, iterator?: types.ObjectIterator<T, boolean>, context?: any): boolean
function some(collection: any, iterator?: any, context?: any): boolean {
    const accept = safeCb(iterator, context)
    const names = isArrLike(collection) ? undefined : keys(collection)
    const count = names ? names.length : collection.length
    for (let index = 0; index < count; index++) {
        const key = names ? names[index] : index
        if (accept(collection[key], key, collection)) return true
    }
    return false
}

export = some
