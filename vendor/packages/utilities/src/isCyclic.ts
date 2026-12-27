// SPDX-License-Identifier: MIT
/* module
 * env: all
 * since: 1.30.0
 * callMode: legacy
 */

import isObj = require('./isObj');
import keys = require('./keys');

class Ancestor {
    constructor(readonly val: unknown, readonly next?: Ancestor) {}

    contains(value: unknown): boolean {
        for (let link: Ancestor | undefined = this; link; link = link.next) {
            if (link.val === value) return true;
        }
        return false;
    }
}

function walk(value: unknown, ancestors?: Ancestor): boolean {
    if (!isObj(value)) return false;
    if (ancestors && ancestors.contains(value)) return true;

    const path = new Ancestor(value, ancestors);
    const record = value as Record<string, unknown>;
    const names = keys(value);
    for (let i = 0, count = names.length; i < count; i++) {
        if (walk(record[names[i]], path)) return true;
    }
    return false;
}

function isCyclic(val: any): boolean;
function isCyclic(val: unknown, ancestors?: Ancestor): boolean {
    return walk(val, ancestors);
}

export = isCyclic;
