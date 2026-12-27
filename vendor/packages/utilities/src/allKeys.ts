// SPDX-License-Identifier: MIT
import getProto = require('./getProto')
import keys = require('./keys')
import unique = require('./unique')

// Symbols are optional on older hosts and absent from Utilities's ES5 build lib.
type Key = string | Symbol
const ownNames = Object.getOwnPropertyNames
const ownSymbols = (Object as ObjectConstructor & {
    getOwnPropertySymbols?: (value: any) => Symbol[]
}).getOwnPropertySymbols

declare namespace allKeys {
    interface IOptions {
        prototype?: boolean
        unenumerable?: boolean
    }
}

function allKeys(obj: any, options: { symbol: true } & allKeys.IOptions): Array<string | Symbol>
function allKeys(obj: any, options?: ({ symbol: false } & allKeys.IOptions) | allKeys.IOptions): string[]
function allKeys(obj: any, { prototype = true, unenumerable = false, symbol = false }:
    allKeys.IOptions & { symbol?: boolean } = {}): Key[] {
    if ((!unenumerable && !symbol) || !ownNames) {
        if (!prototype) return keys(obj)
        const enumerable: string[] = []
        for (const name in obj) enumerable.push(name)
        return enumerable
    }

    const enumerate = unenumerable ? ownNames : keys
    let names: Key[] = []
    let level = obj
    for (;;) {
        names = names.concat(enumerate(level))
        if (symbol && ownSymbols) names = names.concat(ownSymbols(level))
        if (!prototype) break
        level = getProto(level)
        if (!level || level === Object.prototype) break
    }
    // Utilities's unique retains the last duplicate, including inherited keys.
    return unique(names)
}

export = allKeys
