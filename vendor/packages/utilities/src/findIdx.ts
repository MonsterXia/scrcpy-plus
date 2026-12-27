// SPDX-License-Identifier: MIT
import safeCb = require('./safeCb')

function findIdx<T>(arr: T[], predicate: (val: T, idx: number, arr: T[]) => boolean): number
function findIdx(arr: any, predicate: any, ctx?: any, dir?: number): number {
    // Legacy consumers such as findLastIdx also supply context and direction.
    const step = dir || 1
    const matches = safeCb(predicate, ctx)
    const length = arr.length
    for (let index = step > 0 ? 0 : length - 1; index >= 0 && index < length; index += step) {
        if (matches(arr[index], index, arr)) return index
    }
    return -1
}

export = findIdx
