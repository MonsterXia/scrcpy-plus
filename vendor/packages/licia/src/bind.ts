// SPDX-License-Identifier: MIT
/* Create a function bound to a given object.
 *
 * |Name  |Desc                    |
 * |------|------------------------|
 * |fn    |Function to bind        |
 * |ctx   |This binding of given fn|
 * |args  |Optional arguments      |
 * |return|New bound function      |
 */

/* example
 * const fn = bind(
 *     function(msg) {
 *         console.log(this.name + ':' + msg);
 *     },
 *     { name: 'eustia' },
 *     'I am a utility library.'
 * );
 * fn(); // -> 'eustia: I am a utility library.'
 */

/* module
 * env: all
 */

import slice = require('./slice')
import type types = require('./types')

function bind(fn: types.AnyFn, ctx: any, ...args: any[]): types.AnyFn
function bind(...values: [types.AnyFn, any, ...any[]]): types.AnyFn {
    const [fn, ctx] = values
    const args = slice(values, 2)
    return function (...callArgs: any[]) {
        return fn.apply(ctx, args.concat(callArgs))
    }
}

export = bind
