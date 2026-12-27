// SPDX-License-Identifier: MIT
/* module
 * env: all
 * since: 1.9.0
 * callMode: legacy
 */

import Class = require('./Class')
import keys = require('./keys')
import lowerCase = require('./lowerCase')

declare class Caseless {
    constructor(obj: any)
    getKey(key: string): string | void
    set(key: string, val: any): void
    get(key: string): any
    remove(key: string): void
    has(key: string): boolean
}

type Target = Caseless & { _target: Record<string, any> }
const CaselessConstructor = Class({
    initialize: function (this: Target, obj: Record<string, any>) { this._target = obj },
    set(this: Target, key: string, val: any) {
        const matched = this.getKey(key)
        this._target[matched || key] = val
    },
    get(this: Target, key: string) {
        const matched = this.getKey(key)
        return matched ? this._target[matched] : undefined
    },
    getKey(this: Target, key: string) {
        const folded = lowerCase(key)
        // Find the first current spelling; the caller can edit the target at any time.
        for (const original of keys(this._target)) {
            if (lowerCase(original) === folded) return original
        }
    },
    remove(this: Target, key: string) {
        // A miss still looks up the property named "undefined" when deleting.
        const target = this._target
        delete target[this.getKey(key) as string]
    },
    has(this: Target, key: string) { return Boolean(this.getKey(key)) },
}) as unknown as typeof Caseless

type CaselessConstructor = Caseless
export = CaselessConstructor
