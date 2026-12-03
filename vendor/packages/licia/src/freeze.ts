// SPDX-License-Identifier: MIT
import keys = require('./keys')

function freeze<T>(obj: T): T {
    if (Object.freeze) return Object.freeze(obj)

    // Old hosts can lock existing configurable own keys, but additions and
    // mutations of nested values are deliberately not blocked by this fallback.
    for (const key of keys(obj)) {
        if (Object.getOwnPropertyDescriptor(obj, key)!.configurable) {
            Object.defineProperty(obj, key, { configurable: false, writable: false })
        }
    }
    return obj
}

export = freeze
