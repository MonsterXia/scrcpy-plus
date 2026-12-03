// SPDX-License-Identifier: MIT
/* module
 * env: all
 * callMode: legacy
 */

import defaults = require('./defaults')
import invert = require('./invert')
import toBool = require('./toBool')
import toNum = require('./toNum')

type Options = { names: any; shorthands: any }
const defaultOptions = { names: {}, shorthands: {} }
const longOption = /^--(.+)/
const shortOption = /^-([^-]+)/
const dash = /^-/

function parseArgs(args: string[], options: Options): any {
    const { names, shorthands } = defaults(options || {}, defaultOptions)
    const shorts = invert(shorthands)
    const remain: string[] = []
    const parsed: Record<string, any> = { remain }

    function store(name: string, value: string | boolean): void {
        switch (names[name]) {
            case 'number': parsed[name] = toNum(value); break
            case 'boolean': parsed[name] = toBool(value as string); break
            default: parsed[name] = value
        }
    }

    for (let i = 0, length = args.length; i < length; i++) {
        const token = args[i]
        const next = args[i + 1]
        const long = token.match(longOption)
        if (long) {
            const name = long[1]
            const kind = names[name]
            if (!kind) {
                remain.push(token)
            } else if (next && !dash.test(next)) {
                store(name, next)
                i++
            } else if (kind === 'boolean') {
                // A bare long boolean advances once more even if the next
                // token is another flag. This is the legacy parser's behavior.
                store(name, true)
                i++
            }
            continue
        }
        const short = token.match(shortOption)
        if (!short) {
            remain.push(token)
            continue
        }
        const group = short[1]
        for (let j = 0; j < group.length; j++) {
            const letter = group[j]
            const name = shorts[letter]
            if (name && names[name] === 'boolean') store(shorts[letter], true)
        }
    }
    return parsed
}

export = parseArgs
