// SPDX-License-Identifier: MIT
import isArrLike = require('./isArrLike')
import keys = require('./keys')
import optimizeCb = require('./optimizeCb')
import type types = require('./types')

interface Reducer {
  <T, TResult>(list: types.List<T>, iterator: types.MemoIterator<T, TResult>, memo?: TResult, context?: any): TResult
  <T, TResult>(list: types.Dictionary<T>, iterator: types.MemoObjectIterator<T, TResult>, memo?: TResult, context?: any): TResult
}

function createReducer(step: number): Reducer {
  return function (source: any, iterator: types.AnyFn, memo?: any, context?: any) {
    // Keep optimizeCb's default arity: a bound callback gets no source arg.
    const visit = optimizeCb(iterator, context)
    const names = isArrLike(source) ? undefined : keys(source)
    const end = names ? names.length : source.length
    let index = step > 0 ? 0 : end - 1
    if (memo === undefined) {
      memo = source[names ? names[index] : index]
      index += step
    }
    for (; index < end && index >= 0; index += step) {
      const key = names ? names[index] : index
      memo = visit(memo, source[key], key, source)
    }
    return memo
  }
}

// reduceRight calls the runtime factory, which was not in the public .d.ts.
const runtime = createReducer(1) as Reducer & { create: typeof createReducer }
runtime.create = createReducer
const reduce: Reducer = runtime

export = reduce
