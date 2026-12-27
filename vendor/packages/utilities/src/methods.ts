// SPDX-License-Identifier: MIT
import isFn = require('./isFn')

function methods(obj: any): string[] {
    const result: string[] = []
    // Include inherited enumerable methods, and read values before sorting.
    for (const name in obj) {
        if (isFn(obj[name])) result.push(name)
    }
    return result.sort()
}

export = methods
