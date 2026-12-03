// SPDX-License-Identifier: MIT
/* module
 * callMode: legacy
 * since: 1.1.0
 */

function combine(keys: string[], values: any[]): any {
    const result: Record<string, unknown> = {}
    const length = keys.length
    let index = 0
    while (index < length) {
        const key = keys[index]
        result[key] = values[index]
        ++index
    }
    return result
}

export = combine
