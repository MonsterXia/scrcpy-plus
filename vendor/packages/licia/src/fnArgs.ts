// SPDX-License-Identifier: MIT
/* Validate function arguments.
 *
 * |Name |Desc           |
 * |-----|---------------|
 * |types|Argument types |
 * |args |Argument object|
 *
 * It throws an exception when validation failed.
 */

/* example
 * function test(a, b, c) {
 *     fnArgs(['number|string', '?Function', '...number'], arguments);
 *     // Do something.
 * }
 * // @ts-ignore
 * test(15);
 * // @ts-ignore
 * test('test', () => {});
 * test('test', () => {}, 5);
 * // @ts-ignore
 * test(); // Throw error
 * // @ts-ignore
 * test('test', 'test'); // Throw error
 * // @ts-ignore
 * test('test', () => {}, 5, 'test'); // Throw error
 */

/* module
 * env: all
 * since: 1.5.3
 * callMode: legacy
 */

import isObj = require('./isObj')
import lowerCase = require('./lowerCase')
import some = require('./some')
import startWith = require('./startWith')
import type = require('./type')

function fnArgs(types: string[], args: any): void {
    const count = args.length
    const rules = types.length
    const parsed = types as unknown as string[][]
    let minimum = rules
    let variadic = false

    for (let index = 0; index < rules; index++) {
        const alternatives = types[index].split('|')
        const optional = startWith(alternatives[0], '?')
        if (optional) alternatives[0] = alternatives[0].slice(1)
        variadic = index === rules - 1 && startWith(alternatives[0], '...')
        if (variadic) alternatives[0] = alternatives[0].slice(3)
        if ((optional || variadic) && minimum === rules) minimum = index
        // The legacy validator stores the normalized rules in the caller's list.
        parsed[index] = alternatives
    }

    if (count < minimum) throw Error('Expected at least ' + minimum + ' args but got ' + count)
    if (!variadic && count > rules) throw Error('Expected at most ' + rules + ' args but got ' + count)

    for (let index = 0; index < count; index++) {
        const alternatives = parsed[Math.min(index, rules - 1)]
        const value = args[index]
        const valid = some(alternatives, alternative => {
            const name = lowerCase(alternative)
            return name === 'any' || (name === 'object' && isObj(value)) || type(value) === name
        })
        if (!valid) throw TypeError('Argument ' + index + ' should be type ' + alternatives.join('|'))
    }
}

export = fnArgs
