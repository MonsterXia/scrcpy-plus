// SPDX-License-Identifier: MIT
import filter = require('./filter')
import type types = require('./types')

type Comparator = (a: any, b: any) => boolean | number
const strictlyEqual: Comparator = (left, right) => left === right

function unique(arr: any[], cmp?: Comparator): any[] {
    const same = cmp || strictlyEqual
    return filter(arr, (value: any, index: number, list: types.List<any>) => {
        // Keeping the last occurrence preserves both the returned reference
        // and the legacy ordering of calls to a user-supplied comparator.
        const end = list.length
        // filter may pass a string key when an array-like uses object traversal.
        for (let later = +index; ++later < end;) {
            if (same(value, list[later])) return false
        }
        return true
    })
}

export = unique
