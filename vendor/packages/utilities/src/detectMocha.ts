// SPDX-License-Identifier: MIT
/* Detect if mocha is running.
 */

/* example
 * detectMocha(); // -> True if mocha is running.
 */

/* module
 * env: all
 */

import root = require('./root')

const hooks = ['afterEach', 'after', 'beforeEach', 'before', 'describe', 'it']

function detectMocha(): boolean {
    for (const hook of hooks) {
        if (typeof root[hook] !== 'function') return false
    }
    return true
}

export = detectMocha
