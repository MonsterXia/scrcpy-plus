// SPDX-License-Identifier: MIT
import findIdx = require('./findIdx')
import findKey = require('./findKey')
import isArrLike = require('./isArrLike')
import type types = require('./types')

// The runtime signature accepts context, even though the findIdx declaration
// historically only exposes two parameters.
const scanList: (list: any[], predicate: types.AnyFn, ctx?: any) => number = findIdx

function find<T>(object: types.List<T>, iterator: types.ListIterator<T, boolean>, context?: any): T | undefined
function find<T>(object: types.Dictionary<T>, iterator: types.ObjectIterator<T, boolean>, context?: any): T | undefined
function find(obj: any, predicate: any, ctx?: any): any {
    const index = isArrLike(obj) ? scanList(obj, predicate, ctx) : findKey(obj, predicate, ctx)
    return index === undefined || index === -1 ? undefined : obj[index]
}

export = find
