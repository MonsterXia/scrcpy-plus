// SPDX-License-Identifier: MIT
/* Get a function parameter's names.
 *
 * |Name  |Desc                      |
 * |------|--------------------------|
 * |fn    |Function to get parameters|
 * |return|Names                     |
 */

/* example
 * fnParams(function(a, b) {}); // -> ['a', 'b']
 */

/* module
 * env: all
 */

import isStr = require('./isStr')
import startWith = require('./startWith')
import stripCmt = require('./stripCmt')
import toSrc = require('./toSrc')
import type types = require('./types')

function fnParams(fn: types.AnyFn | string): string[] {
    const source = stripCmt(isStr(fn) ? fn : toSrc(fn))
    const parenthesized = startWith(source, '(') || startWith(source, 'function') || startWith(source, 'async')
    const parameters = parenthesized
        ? source.slice(source.indexOf('(') + 1, source.indexOf(')'))
        : source.slice(0, source.indexOf('=>'))
    return parameters.match(/[^\s,]+/g) || []
}

export = fnParams
