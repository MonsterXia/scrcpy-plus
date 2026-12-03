// SPDX-License-Identifier: MIT
import escape = require('./escape')
import invert = require('./invert')
import keys = require('./keys')

// The legacy escape helper exposes the entity table to this module at runtime.
const encoded = (escape as typeof escape & { map: Record<string, string> }).map
const decoded: Record<string, string> = invert(encoded)
const alternatives = '(?:' + keys(decoded).join('|') + ')'
const hasEntity = new RegExp(alternatives)
const entities = new RegExp(alternatives, 'g')

function unescape(str: string): string {
    // One pass only, and return the original value if it has no known entity.
    if (!hasEntity.test(str)) return str
    return str.replace(entities, entity => decoded[entity])
}

export = unescape
