// SPDX-License-Identifier: MIT
import reduce = require('./reduce')
import type types = require('./types')

type RightReducer = <T, TResult>(list: types.Collection<T>, iterator: types.MemoIterator<T, TResult>, memo?: TResult, context?: any) => TResult
const factory = reduce as unknown as { create(step: number): RightReducer }
const reduceRight: RightReducer = factory.create(-1)

export = reduceRight
