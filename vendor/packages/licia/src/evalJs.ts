// SPDX-License-Identifier: MIT
/* Execute js in given context.
 *
 * |Name      |Desc           |
 * |----------|---------------|
 * |js        |JavaScript code|
 * |ctx=global|Context        |
 */

/* example
 * evalJs('5+2'); // -> 7
 * evalJs('this.a', { a: 2 }); // -> 2
 */

/* module
 * env: node browser
 * test: all
 */

import root = require('./root')

function evalJs(js: string, ctx?: any): void {
    const receiver = ctx || root

    // Legacy callers rely on retries after evaluation errors as well as syntax errors.
    const expressions = [['return (', ');'], ['return ', '']]
    for (const [prefix, suffix] of expressions) {
        try {
            return new Function(prefix + js + suffix).call(receiver)
        } catch {
            // Try the next legacy interpretation of the source.
        }
    }
    return new Function(js).call(receiver)
}

export = evalJs
