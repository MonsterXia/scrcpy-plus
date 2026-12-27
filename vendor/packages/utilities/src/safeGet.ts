// SPDX-License-Identifier: MIT
import castPath = require('./castPath')

function safeGet(obj: any, path: string | string[]): any {
    const segments = castPath(path, obj)
    let value = obj
    // Consume the provided array as before, stopping on an undefined segment.
    for (let next = segments.shift(); next !== undefined; next = segments.shift()) {
        value = value[next]
        if (value == null) return undefined
    }
    return value
}

export = safeGet
