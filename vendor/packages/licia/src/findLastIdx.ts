// SPDX-License-Identifier: MIT
import findIdx = require('./findIdx')
import type types = require('./types')

const scan: (arr: any[], predicate: types.AnyFn, context: any, direction: number) => number = findIdx

function findLastIdx(arr: any[], predicate: types.AnyFn): number
function findLastIdx(arr: any[], predicate: types.AnyFn, context?: any): number {
    return scan(arr, predicate, context, -1)
}

export = findLastIdx
