// SPDX-License-Identifier: MIT
import isArrLike = require('./isArrLike')
import keys = require('./keys')
import safeCb = require('./safeCb')
import type types = require('./types')

function every<T>(object: types.List<T>, iterator?: types.ListIterator<T, boolean>, context?: any): boolean
function every<T>(object: types.Dictionary<T>, iterator?: types.ObjectIterator<T, boolean>, context?: any): boolean
function every(source: any, iterator?: types.AnyFn, context?: any): boolean {
  const accepts = safeCb(iterator, context)
  const names = isArrLike(source) ? undefined : keys(source)
  const end = names ? names.length : source.length
  for (let index = 0; index < end; index++) {
    const key = names ? names[index] : index
    if (!accepts(source[key], key, source)) return false
  }
  return true
}

export = every
