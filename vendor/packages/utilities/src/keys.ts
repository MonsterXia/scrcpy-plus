// SPDX-License-Identifier: MIT
import has = require('./has')

declare const UTILITY_TEST_FALLBACK: boolean

function ownEnumerableNames(obj: any): string[] {
    const names: string[] = []
    for (const name in obj) {
        if (has(obj, name)) names.push(name)
    }
    return names
}

const host = Object as { keys?: (obj: any) => string[] }
const keys: (obj: any) => string[] = host.keys && !UTILITY_TEST_FALLBACK ? host.keys : ownEnumerableNames

export = keys
