// SPDX-License-Identifier: MIT
import keys = require('./keys')
import safeCb = require('./safeCb')
import type types = require('./types')

function findKey(obj: any, predicate: types.AnyFn, ctx?: any): string | undefined {
    const matches = safeCb(predicate, ctx)
    for (const name of keys(obj)) {
        if (matches(obj[name], name, obj)) return name
    }
    return undefined
}

export = findKey
