// SPDX-License-Identifier: MIT
/* Node.js util.deprecate with browser support.
 *
 * |Name  |Desc                     |
 * |------|-------------------------|
 * |fn    |Function to be deprecated|
 * |msg   |Warning message          |
 * |return|Deprecated function      |
 */

/* example
 * const fn = () => {};
 * const obsoleteFn = deprecate(fn, 'obsoleteFn is deprecated.');
 * obsoleteFn();
 */

/* module
 * env: all
 * since: 1.5.0
 * callMode: legacy
 */

import isNode = require('./isNode')
import memStorage = require('./memStorage')
import root = require('./root')
import type types = require('./types')

type Deprecator = (fn: types.AnyFn, msg: string) => types.AnyFn
type NodeUtil = { deprecate: Deprecator }
type CommonJsOwner = { require(id: 'util'): NodeUtil }
declare const module: CommonJsOwner
declare const process: {
    getBuiltinModule?(id: 'util'): NodeUtil
    mainModule?: CommonJsOwner
}

function browserDeprecation(storage: Storage): Deprecator {
    return (fn, msg) => {
        if (storage.getItem('noDeprecation')) return fn

        let warned = false
        function deprecated(this: any, ...args: any[]) {
            if (!warned) {
                warned = true
                console.warn(msg)
            }
            return fn.apply(this, args)
        }

        const host = Object as ObjectConstructor & { setPrototypeOf(obj: object, proto: object): void }
        host.setPrototypeOf(deprecated, fn)
        if (fn.prototype) deprecated.prototype = fn.prototype
        return deprecated
    }
}

function nodeDeprecation(): Deprecator {
    // Rollup can supply a synthetic module without its own require.
    if (process.getBuiltinModule) return process.getBuiltinModule('util').deprecate
    const local = module
    if (typeof local.require === 'function') return local.require('util').deprecate
    const main = process.mainModule
    if (main && typeof main.require === 'function') return main.require('util').deprecate
    // Older bundles without an entry module can use the enclosing CommonJS loader.
    return eval('require')('util').deprecate
}

const deprecate: Deprecator = isNode
    ? nodeDeprecation()
    : browserDeprecation(root.localStorage || memStorage)

export = deprecate
