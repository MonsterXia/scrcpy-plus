// SPDX-License-Identifier: MIT
/* Define a module, should be used along with use.
 *
 * |Name    |Desc        |
 * |--------|------------|
 * |name    |Module name |
 * |requires|Dependencies|
 * |method  |Module body |
 *
 * The module won't be executed until it's used by use function.
 */

/* example
 * define('A', function() {
 *     return 'A';
 * });
 * define('B', ['A'], function(A) {
 *     return 'B' + A;
 * });
 */

/* module
 * env: all
 */

import toArr = require('./toArr')
import type types = require('./types')

interface Registration {
    requires: string[]
    body: types.AnyFn | undefined
}

const modules: Record<string, Registration> = {}

function define(name: string, requires: string[], method: types.AnyFn): void
function define(name: string, method: types.AnyFn): void
function define(name: string, requires: string[] | types.AnyFn, method?: types.AnyFn): void {
    modules[name] = arguments.length === 2
        ? { requires: [], body: requires as types.AnyFn }
        : { requires: toArr(requires as string[]), body: method }
}

// The sibling use module reads and updates the live registry.
const registration = define as typeof define & { _modules: typeof modules }
registration._modules = modules

export = define
