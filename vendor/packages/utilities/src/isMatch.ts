// SPDX-License-Identifier: MIT
import keys = require('./keys')

function isMatch(obj: any, src: any): boolean {
    const names = keys(src)
    if (obj == null) return names.length === 0

    const target = Object(obj)
    for (const name of names) {
        // Read the properties before testing for presence, as in the public predicate.
        if (src[name] !== target[name] || !(name in target)) return false
    }
    return true
}

export = isMatch
