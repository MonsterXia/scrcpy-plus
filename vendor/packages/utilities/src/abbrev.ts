// SPDX-License-Identifier: MIT
import isSorted = require('./isSorted')
import type types = require('./types')

const order = isSorted as typeof isSorted & { defComparator(a: string, b: string): number }

function abbrev(...names: string[]): types.PlainObj<string> {
    names.sort(order.defComparator)
    const abbreviations: types.PlainObj<string> = {}
    const reserved: types.PlainObj<boolean> = {}
    for (let index = 0; index < names.length; index++) {
        const name = names[index]
        const next = names[index + 1] || ''
        if (name === next) continue

        // The full name is eligible even if it is a prefix of its neighbor.
        let minimum = 0
        while (minimum + 1 < name.length && name[minimum] === next[minimum]) minimum++
        let prefix = ''
        for (let unit = 0; unit < name.length; unit++) {
            prefix += name[unit]
            if (unit < minimum) reserved[prefix] = true
            // Ordinary objects intentionally suppress inherited property names.
            else if (!abbreviations[prefix] && !reserved[prefix]) abbreviations[prefix] = name
        }
    }
    return abbreviations
}

export = abbrev
